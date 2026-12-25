import { rememberJobPipelineFact, updateApplicationStatus as saveStatus } from "@/lib/db/jobHunter";
import type { JobApplicationView } from "@/lib/features/job-hunter/types";
import type { JobApplicationStatus } from "@/types/database";

export async function updateApplicationStatus(
  userId: string,
  applicationId: string,
  status: JobApplicationStatus,
  notes?: string | null
): Promise<{ job: JobApplicationView } | { error: string }> {
  const saved = await saveStatus(userId, applicationId, status, notes);
  if ("error" in saved) return saved;
  await rememberJobPipelineFact(userId, saved.job);
  return saved;
}
