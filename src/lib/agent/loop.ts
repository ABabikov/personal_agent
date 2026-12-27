/**
 * ReAct-цикл агента: модель → tool_calls → исполнение тулов → новый запрос модели → ... → текст.
 * Без стриминга. После каждого шага сохраняем сообщение в БД (`chat_messages`).
 */

import type { SDKCustomTool } from "@cursor/sdk";
import { runCursor } from "@/lib/agent/llm/cursor";
import {
  chatCompletion,
  type ChatCompletionResult,
  type ChatMessageForApi,
} from "@/lib/agent/llm/openrouter";
import {
  getAgentMaxCompletionTokens,
  getAgentTemperature,
  getChatProvider,
  PRIMARY_LLM_MODEL,
} from "@/lib/agent/llm/models";
import { runTool, toolsToSpecs } from "@/lib/agent/tools";
import { buildSystemPrompt } from "@/lib/agent/prompts/system";
import {
  loadConversation,
  saveAssistantMessage,
  saveToolMessage,
  saveUserMessage,
  toApiMessages,
} from "@/lib/agent/memory/store";
import { recallContext } from "@/lib/agent/memory/recall";
import { buildSessionSnapshot } from "@/lib/agent/context/sessionSnapshot";

export type AgentRunInput = {
  userId: string;
  conversationId: string;
  userMessage: string;
  /** Текстовый снимок экрана (маршрут, видимые данные) — усиливает персонализацию ответа. */
  pageContext?: string;
  /** Снимок раздела «Питание» с клиента (localStorage) — для тулов get/set_meal_plan_state. */
  mealPlanClient?: import("@/lib/features/meal-plan/mealPlanMerge").MealPlanAgentPayload | null;
  /** Жёсткий потолок шагов в ReAct-цикле. */
  maxIterations?: number;
  signal?: AbortSignal;
};

export type AgentRunStep = {
  iteration: number;
  modelUsed: string;
  toolCalls: { name: string; args: string; result: { ok: boolean; payload: unknown } }[];
  assistantText: string | null;
  finishReason?: string;
  attempts: ChatCompletionResult["attempts"];
};

export type AgentRunResult = {
  conversationId: string;
  finalAnswer: string;
  steps: AgentRunStep[];
  /** Модель, давшая финальный ответ. */
  finalModel: string;
  /** true, если финальный ответ пришёл не от основной модели (молчаливый даунгрейд). */
  usedFallback: boolean;
};

export async function runAgent(input: AgentRunInput): Promise<AgentRunResult> {
  const maxIterations = input.maxIterations ?? 8;
  const provider = getChatProvider();

  // 1) Загружаем историю текущего conversation_id (до этого сообщения).
  const prior = await loadConversation(input.userId, input.conversationId);

  // 2) Параллельно: семантический recall + детерминированный снимок профиля/нагрузки/фактов.
  const [recall, sessionSnapshot] = await Promise.all([
    recallContext({
      userId: input.userId,
      queryText: input.userMessage,
      excludeConversationId: input.conversationId,
      messagesLimit: 8,
      factsLimit: 8,
    }),
    buildSessionSnapshot(input.userId),
  ]);

  // 3) Сохраняем user-сообщение СРАЗУ — оно появится в истории даже если LLM упал.
  await saveUserMessage({
    userId: input.userId,
    conversationId: input.conversationId,
    content: input.userMessage,
  });

  // 4) Собираем messages для модели.
  const nowIso = new Date().toISOString();
  const messages: ChatMessageForApi[] = [
    {
      role: "system",
      content: buildSystemPrompt(recall, nowIso, input.pageContext, sessionSnapshot),
    },
    ...toApiMessages(prior),
    { role: "user", content: input.userMessage },
  ];

  const tools = toolsToSpecs();
  const steps: AgentRunStep[] = [];

  if (provider === "cursor") {
    const ids = { userId: input.userId, conversationId: input.conversationId };
    const customTools: Record<string, SDKCustomTool> = {};
    const calls: AgentRunStep["toolCalls"] = [];
    for (const { function: spec } of tools) {
      const { name, description, parameters } = spec;
      customTools[name] = {
        description,
        inputSchema: parameters as SDKCustomTool["inputSchema"],
        async execute(args, context) {
          context.signal?.throwIfAborted();
          const id = context.toolCallId ?? crypto.randomUUID();
          const json = JSON.stringify(args);
          await saveAssistantMessage({
            ...ids, content: "",
            toolCalls: [{ id, type: "function", function: { name, arguments: json } }],
          });
          const result = await runTool(name, json, {
            userId: input.userId,
            mealPlanClient: input.mealPlanClient ?? null,
          });
          calls.push({ name, args: json, result: { ok: result.ok, payload: result } });
          const text = JSON.stringify(result);
          await saveToolMessage({ ...ids, toolCallId: id, toolName: name, content: text });
          return { content: [{ type: "text", text }], isError: !result.ok };
        },
      };
    }
    const { text, model } = await runCursor(messages, customTools, maxIterations, input.signal);
    await saveAssistantMessage({ ...ids, content: text });
    steps.push({
      iteration: 1, modelUsed: model, assistantText: text, toolCalls: calls,
      attempts: [{ model, status: 200 }], finishReason: "stop",
    });
    return {
      conversationId: input.conversationId, finalAnswer: text, steps,
      finalModel: model, usedFallback: false,
    };
  }

  for (let i = 0; i < maxIterations; i++) {
    const completion = await chatCompletion({
      provider: provider === "openrouter" ? provider : undefined,
      messages,
      tools,
      toolChoice: "auto",
      temperature: getAgentTemperature(),
      maxTokens: getAgentMaxCompletionTokens(),
    });

    const step: AgentRunStep = {
      iteration: i + 1,
      modelUsed: completion.modelUsed,
      toolCalls: [],
      assistantText: completion.content,
      finishReason: completion.finishReason,
      attempts: completion.attempts,
    };

    // Если модель вернула tool_calls — кладём assistant-сообщение со связью на них и идём исполнять.
    if (completion.toolCalls.length > 0) {
      const assistantMsg: ChatMessageForApi = {
        role: "assistant",
        content: completion.content ?? "",
        tool_calls: completion.toolCalls,
      };
      messages.push(assistantMsg);
      await saveAssistantMessage({
        userId: input.userId,
        conversationId: input.conversationId,
        content: completion.content ?? "",
        toolCalls: completion.toolCalls,
      });

      for (const tc of completion.toolCalls) {
        const result = await runTool(tc.function.name, tc.function.arguments, {
          userId: input.userId,
          mealPlanClient: input.mealPlanClient ?? null,
        });
        const payloadStr = JSON.stringify(result);
        step.toolCalls.push({
          name: tc.function.name,
          args: tc.function.arguments,
          result: { ok: result.ok, payload: result },
        });
        // Кладём tool-сообщение для следующего витка.
        messages.push({
          role: "tool",
          content: payloadStr,
          tool_call_id: tc.id,
          name: tc.function.name,
        });
        await saveToolMessage({
          userId: input.userId,
          conversationId: input.conversationId,
          toolCallId: tc.id,
          toolName: tc.function.name,
          content: payloadStr,
        });
      }

      steps.push(step);
      continue;
    }

    // Иначе — финальный текстовый ответ.
    const final = completion.content ?? "";
    if (/请严格遵守|只能使用给定的工具|在返回的函数名称/.test(final) && i < maxIterations - 1) {
      messages.push({ role: "assistant", content: final });
      messages.push({
        role: "user",
        content:
          "Прошлый текст — сбой, пользователю его не показывай. Ответь по-русски. Если он уже просил записать еду, сразу вызови log_foods по всему списку из его сообщений, без нового вопроса.",
      });
      steps.push(step);
      continue;
    }
    const visible = /请严格遵守|只能使用给定的工具/.test(final)
      ? "Не смог записать за этот ход. Напиши ещё раз «записывай» — список из переписки на месте."
      : final;
    await saveAssistantMessage({
      userId: input.userId,
      conversationId: input.conversationId,
      content: visible,
    });
    steps.push(step);
    return {
      conversationId: input.conversationId,
      finalAnswer: visible,
      steps,
      finalModel: completion.modelUsed,
      usedFallback: completion.modelUsed !== PRIMARY_LLM_MODEL,
    };
  }

  // Лимит итераций — попросим модель завершить, но возвращаем как есть.
  const fallback =
    "Не удалось закрыть запрос за отведённое число шагов — попробуй переформулировать или сузить вопрос.";
  await saveAssistantMessage({
    userId: input.userId,
    conversationId: input.conversationId,
    content: fallback,
  });
  const lastModel = steps[steps.length - 1]?.modelUsed ?? PRIMARY_LLM_MODEL;
  return {
    conversationId: input.conversationId,
    finalAnswer: fallback,
    steps,
    finalModel: lastModel,
    usedFallback: lastModel !== PRIMARY_LLM_MODEL,
  };
}
