import { supabase } from "@/lib/db/supabase";
import { DEFAULT_EMPLOYER_BOARDS, DEFAULT_PROFILE_SUMMARY } from "@/lib/features/job-hunter/lanes";
import { sameKnownJob } from "@/lib/features/job-hunter/dedup";
import { clip, normalizeUrl } from "@/lib/features/job-hunter/text";
import type {
  EmployerBoard,
  JobApplicationView,
  JobMarketFeed,
  JobSearchSettingsView,
  RankedJob,
} from "@/lib/features/job-hunter/types";
import type { Database, JobApplicationStatus } from "@/types/database";

type SettingsRow = Database["public"]["Tables"]["job_search_settings"]["Row"];
type JobRow = Database["public"]["Tables"]["job_applications"]["Row"];

const STALE_MS = 20 * 60 * 60 * 1000;

export const JOB_STATUSES: JobApplicationStatus[] = [
  "new", "reviewed", "applied", "interview", "offer", "rejected",
];

export async function loadJobMarket(userId: string): Promise<{ feed: JobMarketFeed } | { error: string }> {
  const ensured = await ensureJobHunter(userId);
  if (ensured) return { error: ensured };
  const [settingsRes, jobsRes] = await Promise.all([
    supabase.from("job_search_settings").select("*").eq("user_id", userId).maybeSingle(),
    supabase.from("job_applications").select("*").eq("user_id", userId).order("match_score", { ascending: false }).limit(400),
  ]);
  const failed = settingsRes.error ?? jobsRes.error;
  if (failed) return { error: humanDbError(failed.message) };
  if (!settingsRes.data) return { error: "Не удалось прочитать настройки мониторинга." };
  return {
    feed: {
      settings: toSettings(settingsRes.data),
      jobs: (jobsRes.data ?? []).map(toJob),
      stale: isStale(settingsRes.data.refreshed_at),
    },
  };
}

export async function loadJobApplication(
  userId: string,
  applicationId: string
): Promise<{ job: JobApplicationView; profileSummary: string | null } | { error: string }> {
  const ensured = await ensureJobHunter(userId);
  if (ensured) return { error: ensured };
  const [jobRes, settingsRes] = await Promise.all([
    supabase.from("job_applications").select("*").eq("user_id", userId).eq("id", applicationId).maybeSingle(),
    supabase.from("job_search_settings").select("profile_summary").eq("user_id", userId).maybeSingle(),
  ]);
  if (jobRes.error) return { error: humanDbError(jobRes.error.message) };
  if (!jobRes.data) return { error: "Вакансия не найдена." };
  return { job: toJob(jobRes.data), profileSummary: settingsRes.data?.profile_summary ?? null };
}

export async function saveJobSearchSettings(
  userId: string,
  patch: { profileSummary?: string; daysBack?: number; remoteOnly?: boolean; employerBoards?: EmployerBoard[] }
): Promise<{ settings: JobSearchSettingsView } | { error: string }> {
  const ensured = await ensureJobHunter(userId);
  if (ensured) return { error: ensured };
  const update: Database["public"]["Tables"]["job_search_settings"]["Update"] = { updated_at: new Date().toISOString() };
  if (typeof patch.profileSummary === "string") update.profile_summary = clip(patch.profileSummary, 1200);
  if (typeof patch.daysBack === "number") update.days_back = Math.max(3, Math.min(60, Math.round(patch.daysBack)));
  if (typeof patch.remoteOnly === "boolean") update.remote_only = patch.remoteOnly;
  if (patch.employerBoards) update.employer_boards = patch.employerBoards;
  const { data, error } = await supabase.from("job_search_settings").update(update).eq("user_id", userId).select("*").single();
  if (error) return { error: humanDbError(error.message) };
  return { settings: toSettings(data) };
}

export async function upsertRankedJobs(
  userId: string,
  jobs: RankedJob[],
  digest: string,
  notes: string[]
): Promise<{ ok: true } | { error: string }> {
  const now = new Date().toISOString();
  const existing = await supabase
    .from("job_applications")
    .select("id, external_key, url, company, title, location, status, notes, hidden, cover_letter, tailored_cv, tailored_cv_url, first_seen_at")
    .eq("user_id", userId);
  if (existing.error) return { error: humanDbError(existing.error.message) };
  const known = existing.data ?? [];

  for (const job of jobs) {
    const prev = known.find((row) => sameKnownJob(job, row));
    const payload = {
      user_id: userId,
      source: job.source,
      external_key: prev?.external_key ?? job.externalKey,
      title: job.title,
      company: job.company,
      location: job.location,
      url: normalizeUrl(job.url),
      description_raw: job.description || null,
      salary_text: job.salaryText,
      published_at: job.publishedAt,
      lane: job.lane,
      aggregator_url: job.aggregatorUrl,
      match_score: job.matchScore,
      match_why: job.matchWhy,
      description_embedding: job.embedding,
      status: prev?.status ?? "new",
      notes: prev?.notes ?? null,
      hidden: prev?.hidden ?? false,
      cover_letter: prev?.cover_letter ?? null,
      tailored_cv: prev?.tailored_cv ?? null,
      tailored_cv_url: prev?.tailored_cv_url ?? null,
      first_seen_at: prev?.first_seen_at ?? now,
      last_seen_at: now,
      updated_at: now,
    };
    if (prev) {
      const { error } = await supabase.from("job_applications").update(payload).eq("id", prev.id).eq("user_id", userId);
      if (error) return { error: humanDbError(error.message) };
    } else {
      const { error } = await supabase.from("job_applications").insert(payload);
      if (error) return { error: humanDbError(error.message) };
    }
  }

  const { error: settingsError } = await supabase
    .from("job_search_settings")
    .update({
      last_digest: digest,
      last_notes: notes.join("\n"),
      collected_count: jobs.length,
      ranked_count: jobs.filter((job) => job.matchScore >= 50).length,
      refreshed_at: now,
      updated_at: now,
    })
    .eq("user_id", userId);
  if (settingsError) return { error: humanDbError(settingsError.message) };
  return { ok: true };
}

export async function updateApplicationStatus(
  userId: string,
  applicationId: string,
  status: JobApplicationStatus,
  notes?: string | null
): Promise<{ job: JobApplicationView } | { error: string }> {
  if (!JOB_STATUSES.includes(status)) return { error: "Неизвестный статус." };
  const patch: Database["public"]["Tables"]["job_applications"]["Update"] = {
    status,
    updated_at: new Date().toISOString(),
  };
  if (typeof notes === "string") patch.notes = clip(notes, 2000);
  const { data, error } = await supabase
    .from("job_applications")
    .update(patch)
    .eq("user_id", userId)
    .eq("id", applicationId)
    .select("*")
    .maybeSingle();
  if (error) return { error: humanDbError(error.message) };
  if (!data) return { error: "Вакансия не найдена." };
  return { job: toJob(data) };
}

export async function setJobHidden(
  userId: string,
  applicationId: string,
  hidden: boolean
): Promise<{ job: JobApplicationView } | { error: string }> {
  const { data, error } = await supabase
    .from("job_applications")
    .update({ hidden, updated_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("id", applicationId)
    .select("*")
    .maybeSingle();
  if (error) return { error: humanDbError(error.message) };
  if (!data) return { error: "Вакансия не найдена." };
  return { job: toJob(data) };
}

export async function saveTailoredMaterials(
  userId: string,
  applicationId: string,
  materials: { matchScore: number; coverLetter: string; tailoredCv: string; why: string }
): Promise<{ ok: true } | { error: string }> {
  const current = await supabase
    .from("job_applications")
    .select("status")
    .eq("user_id", userId)
    .eq("id", applicationId)
    .maybeSingle();
  if (current.error) return { error: humanDbError(current.error.message) };
  if (!current.data) return { error: "Вакансия не найдена." };
  const { error } = await supabase
    .from("job_applications")
    .update({
      match_score: materials.matchScore,
      match_why: materials.why || null,
      cover_letter: materials.coverLetter,
      tailored_cv: materials.tailoredCv,
      tailored_cv_url: null,
      status: current.data.status === "new" ? "reviewed" : current.data.status,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId)
    .eq("id", applicationId);
  if (error) return { error: humanDbError(error.message) };
  return { ok: true };
}

export async function markResumeReady(userId: string, applicationId: string): Promise<{ ok: true } | { error: string }> {
  const { error } = await supabase
    .from("job_applications")
    .update({ tailored_cv_url: "ready", updated_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("id", applicationId);
  if (error) return { error: humanDbError(error.message) };
  return { ok: true };
}

export async function rememberJobPipelineFact(userId: string, job: JobApplicationView): Promise<void> {
  await supabase.from("user_context").upsert(
    {
      user_id: userId,
      key: "job_pipeline_last",
      value: clip(`${job.company}: ${job.title} → ${job.status}${job.notes ? `. ${job.notes}` : ""}`, 500),
      source: "tool:update_application_status",
      embedding: null,
    },
    { onConflict: "user_id,key" }
  );
}

async function ensureJobHunter(userId: string): Promise<string | null> {
  const existing = await supabase.from("job_search_settings").select("user_id").eq("user_id", userId).maybeSingle();
  if (existing.error) return humanDbError(existing.error.message);
  if (existing.data) return null;
  const inserted = await supabase.from("job_search_settings").insert({
    user_id: userId,
    profile_summary: DEFAULT_PROFILE_SUMMARY,
    employer_boards: DEFAULT_EMPLOYER_BOARDS,
  });
  if (inserted.error && inserted.error.code !== "23505") return humanDbError(inserted.error.message);
  return null;
}

function toSettings(row: SettingsRow): JobSearchSettingsView {
  return {
    profileSummary: row.profile_summary?.trim() || DEFAULT_PROFILE_SUMMARY,
    daysBack: row.days_back,
    remoteOnly: row.remote_only,
    employerBoards: parseBoards(row.employer_boards),
    lastDigest: row.last_digest,
    lastNotes: (row.last_notes ?? "").split("\n").map((line) => line.trim()).filter(Boolean),
    collectedCount: row.collected_count,
    rankedCount: row.ranked_count,
    refreshedAt: row.refreshed_at,
  };
}

function parseBoards(value: unknown): EmployerBoard[] {
  if (!Array.isArray(value) || value.length === 0) return DEFAULT_EMPLOYER_BOARDS;
  return value.filter((item): item is EmployerBoard => !!item && typeof item === "object" && typeof (item as EmployerBoard).company === "string");
}

function toJob(row: JobRow): JobApplicationView {
  return {
    id: row.id,
    source: row.source,
    title: row.title,
    company: row.company,
    location: row.location,
    url: row.url,
    description: row.description_raw,
    salaryText: row.salary_text,
    publishedAt: row.published_at,
    lane: row.lane,
    aggregatorUrl: row.aggregator_url,
    matchScore: row.match_score,
    matchWhy: row.match_why,
    tailoredCv: row.tailored_cv,
    coverLetter: row.cover_letter,
    resumeReady: Boolean(row.tailored_cv),
    status: row.status,
    notes: row.notes,
    hidden: row.hidden,
    lastSeenAt: row.last_seen_at,
  };
}

function isStale(refreshedAt: string | null): boolean {
  if (!refreshedAt) return true;
  return Date.now() - new Date(refreshedAt).getTime() > STALE_MS;
}

export function humanDbError(message: string): string {
  if (/job_search_settings|job_applications|does not exist|schema cache/i.test(message)) {
    return "Таблиц мониторинга вакансий ещё нет в базе. Примени миграцию supabase/migrations/027_job_hunter.sql.";
  }
  return message;
}
