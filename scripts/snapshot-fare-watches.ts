/**
 * Суточный снимок цен по активным направлениям.
 * Модель не вызывает. Запуск: npm run fare-watch:snapshot
 */
import { loadEnvFromDotenv } from "./lib/supabase-backup-core";
import {
  createFareWatchClient,
  serverFareWatchUserId,
  snapshotUserFareWatches,
} from "../src/lib/features/travel/fareWatch";

async function main() {
  loadEnvFromDotenv();
  const userId = serverFareWatchUserId();
  if (!userId) {
    throw new Error("Нужен WORKOUT_USER_ID или NEXT_PUBLIC_WORKOUT_USER_ID.");
  }
  const result = await snapshotUserFareWatches(createFareWatchClient(), userId);
  if ("error" in result) {
    throw new Error(result.error);
  }
  console.log(`watches ${result.cards.length}`);
  for (const note of result.notes) console.log(note);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
