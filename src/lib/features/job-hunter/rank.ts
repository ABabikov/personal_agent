import { chatCompletion } from "@/lib/agent/llm/openrouter";
import { hasLlmApiKey } from "@/lib/agent/llm/models";
import { embedText } from "@/lib/agent/llm/embeddings";
import { DOMAIN_TERMS, IT_TERMS, NOISE_TERMS } from "@/lib/features/job-hunter/lanes";
import { professionalFactsForPrompt, type ProfessionalProfile } from "@/lib/features/job-hunter/profile";
import { clip } from "@/lib/features/job-hunter/text";
import type { JobCandidate, RankedJob } from "@/lib/features/job-hunter/types";

export function scoreHeuristic(candidate: JobCandidate, profileText: string): RankedJob {
  const hay = `${candidate.title} ${candidate.company} ${candidate.location ?? ""} ${candidate.description}`.toLowerCase();
  const domainHits = countHits(hay, DOMAIN_TERMS);
  const itHits = countHits(hay, IT_TERMS);
  const noiseHits = countHits(hay, NOISE_TERMS);
  let score = 18 + domainHits * 7 + itHits * 5 + overlapScore(hay, profileText.toLowerCase());
  if (domainHits > 0 && itHits > 0) score += 18;
  if (candidate.original) score += 4;
  if (noiseHits > 0) score -= 22;
  const matchScore = clampScore(score);
  return {
    ...candidate,
    matchScore,
    matchWhy: heuristicWhy(domainHits, itHits, noiseHits),
    embedding: null,
  };
}

export async function rankJobMarket(input: {
  profile: ProfessionalProfile;
  candidates: JobCandidate[];
}): Promise<{ jobs: RankedJob[]; digest: string; rankedByModel: boolean }> {
  if (input.candidates.length === 0) {
    return { jobs: [], digest: "По срезам рынка за выбранное окно вакансий не нашлось.", rankedByModel: false };
  }
  const heuristically = input.candidates.map((candidate) => scoreHeuristic(candidate, input.profile.text));
  const profileEmbedding = (await embedText(input.profile.text.slice(0, 4000)))?.embedding ?? null;
  const withVectors = await attachEmbeddings(heuristically, profileEmbedding);
  const ordered = [...withVectors].sort((a, b) => b.matchScore - a.matchScore);

  if (hasLlmApiKey()) {
    const modeled = await rankWithModel(input.profile, ordered.slice(0, 24));
    if (modeled) {
      const byKey = new Map(modeled.picks.map((pick) => [pick.key, pick]));
      const merged = ordered.map((job, index) => {
        const pick = index < 24 ? byKey.get(`j${index + 1}`) : undefined;
        if (!pick) return job;
        return {
          ...job,
          matchScore: clampScore(Math.round(job.matchScore * 0.35 + pick.score * 0.65)),
          matchWhy: pick.why || job.matchWhy,
        };
      });
      const jobs = merged.sort((a, b) => b.matchScore - a.matchScore);
      return { jobs, digest: modeled.digest || digestFromJobs(jobs), rankedByModel: true };
    }
  }
  return { jobs: ordered, digest: digestFromJobs(ordered), rankedByModel: false };
}

async function attachEmbeddings(jobs: RankedJob[], profileEmbedding: number[] | null): Promise<RankedJob[]> {
  if (!profileEmbedding) return jobs;
  const topKeys = new Set(
    jobs.slice().sort((a, b) => b.matchScore - a.matchScore).slice(0, 30).map((job) => job.externalKey)
  );
  return Promise.all(
    jobs.map(async (job) => {
      if (!topKeys.has(job.externalKey)) return job;
      const emb = await embedText(`${job.title}\n${job.company}\n${job.description}`.slice(0, 3500));
      if (!emb) return job;
      const vectorScore = clampScore(Math.round((1 - cosineDistance(profileEmbedding, emb.embedding)) * 100));
      return {
        ...job,
        embedding: emb.embedding,
        matchScore: clampScore(Math.round(job.matchScore * 0.55 + vectorScore * 0.45)),
      };
    })
  );
}

async function rankWithModel(
  profile: ProfessionalProfile,
  jobs: RankedJob[]
): Promise<{ digest: string; picks: { key: string; score: number; why: string }[] } | null> {
  try {
    const completion = await chatCompletion({
      messages: [
        {
          role: "system",
          content:
            'Rank jobs for this profile. Reply JSON only: {"digest":"string","picks":[{"key":"j1","score":80,"why":"string"}]}. Score 0-100. Return every key.',
        },
        {
          role: "user",
          content: [
            professionalFactsForPrompt(profile),
            "",
            ...jobs.map(
              (job, index) =>
                `j${index + 1} | ${job.source} | ${job.title} | ${job.company} | ${job.location ?? ""} | ${clip(job.description, 360)}`
            ),
          ].join("\n"),
        },
      ],
      temperature: 0.2,
      maxTokens: 2400,
    });
    return parseRank(completion.content ?? "", jobs.length);
  } catch (error) {
    console.warn("[job-hunter] rank failed", error instanceof Error ? error.message : error);
    return null;
  }
}

function parseRank(content: string, count: number) {
  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const json = JSON.parse(content.slice(start, end + 1)) as { digest?: unknown; picks?: unknown };
    if (!Array.isArray(json.picks)) return null;
    const picks = [];
    for (const row of json.picks) {
      if (!row || typeof row !== "object") continue;
      const pick = row as { key?: unknown; score?: unknown; why?: unknown };
      if (typeof pick.key !== "string") continue;
      const score = typeof pick.score === "number" ? pick.score : Number(pick.score);
      if (!Number.isFinite(score)) continue;
      picks.push({ key: pick.key, score: clampScore(score), why: clip(typeof pick.why === "string" ? pick.why : "", 360) });
    }
    if (picks.length === 0 || count === 0) return null;
    return { digest: typeof json.digest === "string" ? clip(json.digest, 1200) : "", picks };
  } catch {
    return null;
  }
}

function digestFromJobs(jobs: RankedJob[]): string {
  const strong = jobs.filter((job) => job.matchScore >= 70).length;
  const leaders = jobs.slice(0, 5).map((job) => `${job.title} — ${job.company} (${job.matchScore})`);
  return `Собрано ${jobs.length} вакансий. Сильных совпадений (70+): ${strong}. Выше остальных: ${leaders.join("; ")}.`;
}

function heuristicWhy(domainHits: number, itHits: number, noiseHits: number): string {
  if (noiseHits > 0) return "В тексте много шума, к целевому рынку роль почти не относится.";
  if (domainHits > 0 && itHits > 0) return "В роли одновременно видны домен и инженерная работа.";
  if (domainHits > 0) return "Роль ближе к домену геологии или нефтегаза.";
  if (itHits > 0) return "Роль ближе к IT или данным.";
  return "Слабое пересечение с текущим профилем поиска.";
}

function countHits(hay: string, terms: string[]): number {
  return terms.reduce((sum, term) => sum + (hay.includes(term) ? 1 : 0), 0);
}

function overlapScore(jobHay: string, profileHay: string): number {
  const tokens = [...new Set(profileHay.split(/[^a-zA-Zа-яА-Я0-9+]{2,}/).filter((token) => token.length >= 4))];
  return Math.min(16, tokens.slice(0, 40).filter((token) => jobHay.includes(token)).length * 2);
}

function cosineDistance(a: number[], b: number[]): number {
  if (a.length !== b.length) return 1;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom === 0 ? 1 : 1 - dot / denom;
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}
