/** Запуск: node --env-file=.env --import tsx scripts/diagnose-cursor.ts.
 * Использует лимит Cursor. Не читает данные Jarvis и не обращается к Supabase. */
import { runCursor } from "../src/lib/agent/llm/cursor";

async function main() {
  const value = crypto.randomUUID();
  let called = false;
  const result = await runCursor(
    [
      { role: "system", content: "Use the supplied tool to get the test value." },
      { role: "user", content: "Call test_ping once and return only its value." },
    ],
    {
      test_ping: {
        description: "Return the test value",
        inputSchema: { type: "object", properties: {} },
        execute: async () => {
          called = true;
          return { content: [{ type: "text", text: value }] };
        },
      },
    },
    3,
    AbortSignal.timeout(60_000)
  );
  if (!called || !result.text.includes(value)) throw new Error("Tool check failed");
  console.log(`${result.model}: OK, test_ping выполнен`);
}

main().catch((error: Error) => {
  console.error(error.name, error.message.replaceAll(process.env.CURSOR_API_KEY || "unused", "***").slice(0, 240));
  process.exitCode = 1;
});
