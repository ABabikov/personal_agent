import { chatCompletion } from "@/lib/agent/llm/openrouter";
import { hasLlmApiKey } from "@/lib/agent/llm/models";
import { loadJobApplication, saveTailoredMaterials } from "@/lib/db/jobHunter";
import { loadProfessionalProfile, professionalFactsForPrompt } from "@/lib/features/job-hunter/profile";
import { clip } from "@/lib/features/job-hunter/text";

export async function generateTailoredMaterials(
  userId: string,
  applicationId: string
): Promise<{ applicationId: string; matchScore: number; coverLetter: string; tailoredCv: string; why: string } | { error: string }> {
  if (!hasLlmApiKey()) return { error: "Нет ключа модели, резюме собрать нельзя." };
  const loaded = await loadJobApplication(userId, applicationId);
  if ("error" in loaded) return loaded;
  const profile = await loadProfessionalProfile(userId, loaded.profileSummary);
  const job = loaded.job;
  try {
    const completion = await chatCompletion({
      messages: [
        {
          role: "system",
          content:
            'Prepare a resume draft for one job. JSON only: {"match_score":80,"cover_letter":"string","tailored_cv":"string","why":"string"}. No phone, email, telegram or address. Use only given professional facts. Write in the language of the job posting.',
        },
        {
          role: "user",
          content: [
            professionalFactsForPrompt(profile),
            "",
            `Job: ${job.title}`,
            `Company: ${job.company}`,
            `Location: ${job.location ?? ""}`,
            `URL: ${job.url}`,
            clip(job.description ?? job.title, 6000),
          ].join("\n"),
        },
      ],
      temperature: 0.3,
      maxTokens: 2200,
    });
    const parsed = parseTailor(completion.content ?? "");
    if (!parsed) return { error: "Модель вернула черновик в неожиданном формате." };
    const saved = await saveTailoredMaterials(userId, applicationId, parsed);
    if ("error" in saved) return saved;
    return { applicationId, ...parsed };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Не удалось собрать резюме." };
  }
}

function parseTailor(content: string) {
  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const json = JSON.parse(content.slice(start, end + 1)) as Record<string, unknown>;
    const coverLetter = typeof json.cover_letter === "string" ? json.cover_letter.trim() : "";
    const tailoredCv = typeof json.tailored_cv === "string" ? json.tailored_cv.trim() : "";
    const why = typeof json.why === "string" ? json.why.trim() : "";
    const score = typeof json.match_score === "number" ? json.match_score : Number(json.match_score);
    if (coverLetter.length < 40 || tailoredCv.length < 40 || !Number.isFinite(score)) return null;
    return {
      matchScore: Math.max(0, Math.min(100, Math.round(score))),
      coverLetter: clip(coverLetter, 4000),
      tailoredCv: tailoredCv.slice(0, 8000),
      why: clip(why, 400),
    };
  } catch {
    return null;
  }
}
