import { loadJobApplication, markResumeReady } from "@/lib/db/jobHunter";
import { buildResumePdf } from "@/lib/features/job-hunter/pdf";
import { loadProfessionalProfile } from "@/lib/features/job-hunter/profile";
import { generateTailoredMaterials } from "@/lib/features/job-hunter/tailor";

export async function buildJobResumeFile(
  userId: string,
  applicationId: string,
  rebuild = false
): Promise<{ bytes: Uint8Array; filename: string } | { error: string }> {
  let loaded = await loadJobApplication(userId, applicationId);
  if ("error" in loaded) return loaded;
  if (!loaded.job.tailoredCv || rebuild) {
    const tailored = await generateTailoredMaterials(userId, applicationId);
    if ("error" in tailored) return tailored;
    loaded = await loadJobApplication(userId, applicationId);
    if ("error" in loaded) return loaded;
  }
  if (!loaded.job.tailoredCv) return { error: "Сначала собери резюме под эту вакансию." };
  const profile = await loadProfessionalProfile(userId, loaded.profileSummary);
  const bytes = await buildResumePdf({
    title: loaded.job.title,
    company: loaded.job.company,
    resumeMarkdown: loaded.job.tailoredCv,
    coverLetter: loaded.job.coverLetter,
    contacts: profile.contacts,
  });
  await markResumeReady(userId, applicationId);
  const safe = `${loaded.job.company}-${loaded.job.title}`.replace(/[^\wа-яА-ЯёЁ-]+/g, "_").slice(0, 60);
  return { bytes, filename: `${safe || "resume"}.pdf` };
}
