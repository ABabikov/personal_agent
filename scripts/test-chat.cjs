/* eslint-disable @typescript-eslint/no-require-imports */
// node --import tsx --test scripts/test-chat.cjs
// Реальная модель (расход лимита): node --env-file=.env --import tsx scripts/test-chat.cjs --live
const { test } = require("node:test");
const assert = require("node:assert/strict");
const Ajv = require("ajv");
const live = process.argv.includes("--live");
Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:1",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "test",
  CHAT_PROVIDER: "cursor",
  CHAT_EXTERNAL_EMBEDDINGS: "false",
  SITE_AUTH_SECRET: "test",
  SITE_PASSWORD: "test",
});

// Подмена только в отдельном процессе тестов, до импорта реестра.
function stub(path, overrides) {
  const original = require(path);
  require.cache[require.resolve(path)].exports = { ...original, ...overrides };
}
const writes = [];
stub("@/lib/db/profile", { loadUserProfile: async () => ({ data: { weight: 82 } }) });
stub("@/lib/db/nutrition", {
  saveWeight: async (_, date, kg) => {
    writes.push({ date, kg });
    return { kg };
  },
  logQuickMeal: async (_, entry) => {
    writes.push(entry);
    return { entry };
  },
});
stub("@/lib/db/saveWorkout", {
  saveGymWorkoutToSupabase: async record => { writes.push(record); return {}; },
  saveSwimWorkoutToSupabase: async record => { writes.push(record); return {}; },
});
const { toolsToSpecs, runTool } = require("@/lib/agent/tools");
const invoke = (name, args) => runTool(name, JSON.stringify(args), { userId: "test" });
const date = "2026-12-19";
const gym = { exercises: [{ name: "Жим лёжа", sets: [{ weight: 87.5, reps: 6 }] }] };
const swim = { series: [{ distance: 200, description: "4×50 кроль" }] };
const food = { slot: "snack", quick: { label: "Батончик", kcal: 182 } };

test("Все имена уникальны и схемы компилируются", () => {
  const specs = toolsToSpecs();
  assert.equal(new Set(specs.map(s => s.function.name)).size, specs.length);
  const ajv = new Ajv();
  for (const spec of specs) ajv.compile(spec.function.parameters);
  console.log(`Проверено схем: ${specs.length}`);
});

test("Неверные аргументы не вызывают даже частичной записи", async () => {
  writes.length = 0;
  for (const [name, args] of [
    ["log_weight", null], ["log_weight", []], ["log_weight", { kg: 0 }],
    ["log_weight", { weightKg: 83, kg: 82 }], ["log_weight", { kg: "82" }],
    ["log_weight", { kg: 81, date: "yesterday" }],
    ["log_foods", { entries: [food, { slot: "lunch", quick: { label: "X" } }] }],
    ["save_gym_workout", { exercises: [...gym.exercises, { name: "X", sets: [] }] }],
    ["save_swim_workout", { series: [...swim.series, { distance: -10, description: "X" }] }],
  ]) {
    assert.equal((await invoke(name, args)).ok, false, name);
  }
  assert.deepEqual(writes, []);
});

test("Вес, питание, тренировка и бассейн проходят через реальные обработчики", async () => {
  writes.length = 0;
  for (const [name, args] of [
    ["log_weight", { date, weightKg: 81.3 }], ["log_weight", { date, kg: 81.3 }],
    ["log_foods", { date, entries: [food, food] }],
    ["save_gym_workout", gym], ["save_swim_workout", swim],
  ]) {
    const result = await invoke(name, args);
    assert.equal(result.ok, true, JSON.stringify(result));
  }
  assert.equal(writes.length, 6);
  assert.deepEqual(writes[0], { date, kg: 81.3 });
  assert.deepEqual(writes[1], writes[0]);
  assert.equal(writes[2].kcal, 182);
  assert.equal(writes[3].eatenOn, date);
  assert.deepEqual(writes[4].exercises, gym.exercises);
  assert.deepEqual(writes[5].series, swim.series);
});

if (live) {
  const { runCursor } = require("@/lib/agent/llm/cursor");
  stub("@/lib/agent/llm/cursor", {
    runCursor: async (...args) => {
      try {
        return await runCursor(...args);
      } catch (error) {
        const message = String(error.message).replaceAll(process.env.CURSOR_API_KEY || "unused", "***");
        console.error(error.name, error.code, message.slice(0, 200));
        throw error;
      }
    },
  });
  const history = [];
  const save = role => async p => {
    history.push({ role, content: p.content, tool_calls: p.toolCalls,
      tool_call_id: p.toolCallId, tool_name: p.toolName });
  };
  stub("@/lib/agent/memory/store", {
    loadConversation: async () => [...history],
    saveUserMessage: save("user"), saveAssistantMessage: save("assistant"), saveToolMessage: save("tool"),
  });
  stub("@/lib/agent/context/sessionSnapshot", { buildSessionSnapshot: async () => "Профиль: 82 кг." });
  const allowed = new Set(["log_weight", "log_food", "log_foods", "save_gym_workout", "save_swim_workout"]);
  stub("@/lib/agent/tools", {
    runTool: async (name, args, ctx) => allowed.has(name)
      ? runTool(name, args, ctx) : { ok: false, error: "В тестовой базе нет этих данных" },
  });
  const { POST } = require("../src/app/api/chat/route.ts");
  async function send(message) {
    const res = await POST(new Request("http://localhost/api/chat", {
      method: "POST", body: JSON.stringify({ userId: "test", conversationId: "test", message }),
    }));
    const body = await res.json();
    assert.equal(res.status, 200, body.error);
    assert.match(body.finalModel, /^cursor\//);
    console.log(body.steps.flatMap(s => s.toolCalls.map(c => [c.name, c.args, c.result.ok])), body.finalAnswer);
    return body;
  }
  for (const [label, draft, check] of [
    ["Вес", "Утренний вес 81,3 кг", w => assert.equal(w.kg, 81.3)],
    ["Еда", "Перекус: батончик, на упаковке 182 ккал за всю порцию. Быстрая запись только калорий", w => {
      assert.equal(w.kcal, 182);
      assert.equal(w.slot, "snack");
    }],
    ["Зал", "Жим лёжа 87,5 кг на 6 повторений, один подход", w => {
      assert.equal(w.exercises.length, 1);
      assert.deepEqual(w.exercises[0].sets, gym.exercises[0].sets);
    }],
    ["Бассейн", "Плавание: серия 4×50 м кролем, всего 200 м", w => {
      assert.equal(w.series.reduce((sum, s) => sum + s.distance, 0), 200);
    }],
  ]) {
    test(`Cursor: ${label}, только после подтверждения`, async () => {
      history.length = writes.length = 0;
      const preview = await send(`${date}. ${draft}. Сначала покажи черновик, пока ничего не сохраняй.`);
      assert.equal(writes.length, 0);
      assert.ok(!preview.steps.some(s => s.toolCalls.some(c => allowed.has(c.name))));
      await send("Да, записывай.");
      assert.equal(writes.length, 1);
      assert.equal(writes[0].date ?? writes[0].eatenOn, date);
      check(writes[0]);
    });
  }
}
