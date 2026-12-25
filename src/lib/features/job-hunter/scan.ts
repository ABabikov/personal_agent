import { loadJobMarket, upsertRankedJobs } from "@/lib/db/jobHunter";
import { collectJobMarket } from "@/lib/features/job-hunter/collect";
import { loadProfessionalProfile } from "@/lib/features/job-hunter/profile";
import { rankJobMarket } from "@/lib/features/job-hunter/rank";
import type { JobMarketScanResult } from "@/lib/features/job-hunter/types";

export async function scanJobMarket(userId: string): Promise<{ result: JobMarketScanResult } | { error: string }> {
  const loaded = await loadJobMarket(userId);
  if ("error" in loaded) return loaded;
  const { settings } = loaded.feed;
  const collected = await collectJobMarket({
    daysBack: settings.daysBack,
    remoteOnly: settings.remoteOnly,
    employers: settings.employerBoards,
  });
  const profile = await loadProfessionalProfile(userId, settings.profileSummary);
  const ranked = await rankJobMarket({ profile, candidates: collected.candidates });
  const notes = [...collected.notes];
  if (!ranked.rankedByModel && collected.candidates.length > 0) {
    notes.push("Модель недоступна, рейтинг посчитан по пересечению с профилем.");
  }
  notes.push(
    `Источники: ${Object.entries(collected.sources).map(([source, count]) => `${source} ${count}`).join(", ") || "пусто"}.`
  );
  const saved = await upsertRankedJobs(userId, ranked.jobs, ranked.digest, notes);
  if ("error" in saved) return saved;
  const again = await loadJobMarket(userId);
  if ("error" in again) return again;
  return {
    result: {
      feed: again.feed,
      notes,
      rankedByModel: ranked.rankedByModel,
      collected: ranked.jobs.length,
    },
  };
}
