import { NextResponse } from "next/server";
import { runAgent } from "@/lib/agent/loop";
import { getChatProvider } from "@/lib/agent/llm/models";
import { isSiteAuthConfigured } from "@/lib/auth/site-session";
import { safeParseClientMealPlanPayload } from "@/lib/features/meal-plan/mealPlanMerge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(req: Request) {
  const cursor = getChatProvider() === "cursor";
  // Сессию проверяет middleware. Не открываем платный чат при отключённом входе.
  if (cursor && (!isSiteAuthConfigured() || !process.env.CURSOR_API_KEY?.trim())) {
    return NextResponse.json(
      { error: "Для Cursor нужны CURSOR_API_KEY, SITE_PASSWORD и SITE_AUTH_SECRET" },
      { status: 503 }
    );
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad JSON" }, { status: 400 });
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Bad body" }, { status: 400 });
  }
  const obj = body as Record<string, unknown>;
  const userId = typeof obj.userId === "string" ? obj.userId : "";
  const conversationId =
    typeof obj.conversationId === "string" ? obj.conversationId : "";
  const message = typeof obj.message === "string" ? obj.message : "";
  const pageContext =
    typeof obj.pageContext === "string" ? obj.pageContext.trim() : "";
  const mealPlanClient = safeParseClientMealPlanPayload(obj.mealPlan);

  if (!userId || !conversationId || !message.trim()) {
    return NextResponse.json(
      { error: "Нужны поля userId, conversationId, message" },
      { status: 400 }
    );
  }

  try {
    const result = await runAgent({
      userId,
      conversationId,
      userMessage: message,
      pageContext: pageContext || undefined,
      mealPlanClient: mealPlanClient ?? null,
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(110_000)]),
    });
    return NextResponse.json(result);
  } catch (e) {
    if (cursor) {
      console.error("[api/chat] Cursor:", e instanceof Error ? e.name : "error");
      return NextResponse.json(
        { error: "Чат Cursor не завершил запрос. Проверь подключение, ключ и лимит подписки. OpenRouter не запускался автоматически." },
        { status: 502 }
      );
    }
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[api/chat] runAgent failed:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
