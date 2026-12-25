/**
 * Суточный съём рынка вакансий и пересчёт рейтинга.
 * Запуск: npm run job-market:scan
 */
import { loadEnvFromDotenv } from "./lib/supabase-backup-core";
import { scanJobMarket } from "../src/lib/features/job-hunter/scan";

function serverUserId(): string {
  return process.env.WORKOUT_USER_ID?.trim() || process.env.NEXT_PUBLIC_WORKOUT_USER_ID?.trim() || "";
}

async function main() {
  loadEnvFromDotenv();
  const userId = serverUserId();
  if (!userId) throw new Error("Нужен WORKOUT_USER_ID или NEXT_PUBLIC_WORKOUT_USER_ID.");
  const scanned = await scanJobMarket(userId);
  if ("error" in scanned) throw new Error(scanned.error);
  console.log(`collected ${scanned.result.collected}`);
  console.log(scanned.result.feed.settings.lastDigest ?? "");
  for (const note of scanned.result.notes) console.log(note);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
