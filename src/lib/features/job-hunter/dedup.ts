import { isOriginalSource, normalizeToken, normalizeUrl } from "@/lib/features/job-hunter/text";
import type { JobCandidate } from "@/lib/features/job-hunter/types";

export function mirrorKey(job: Pick<JobCandidate, "company" | "title" | "location">): string {
  const company = normalizeToken(job.company);
  const title = normalizeToken(job.title);
  const location = job.location ? normalizeToken(job.location) : "";
  return location ? `${company}|${title}|${location}` : `${company}|${title}`;
}

export function dedupeJobs(jobs: JobCandidate[]): JobCandidate[] {
  const byUrl = new Map<string, JobCandidate>();
  const byKey = new Map<string, JobCandidate>();
  const byMirror = new Map<string, JobCandidate>();

  for (const raw of jobs) {
    const job = { ...raw, url: normalizeUrl(raw.url) };
    const existing =
      byKey.get(job.externalKey) ??
      byUrl.get(job.url) ??
      findMirror(byMirror, job);

    if (!existing) {
      remember(job, byUrl, byKey, byMirror);
      continue;
    }
    const merged = mergeJobs(existing, job);
    forget(existing, byUrl, byKey, byMirror);
    remember(merged, byUrl, byKey, byMirror);
  }

  return [...new Set(byKey.values())];
}

function findMirror(byMirror: Map<string, JobCandidate>, job: JobCandidate): JobCandidate | undefined {
  const exact = byMirror.get(mirrorKey(job));
  if (exact) return exact;
  if (job.location) {
    const loose = byMirror.get(`${normalizeToken(job.company)}|${normalizeToken(job.title)}`);
    if (loose && (!loose.location || !job.location)) return loose;
  } else {
    return byMirror.get(`${normalizeToken(job.company)}|${normalizeToken(job.title)}`);
  }
  return undefined;
}

function mergeJobs(left: JobCandidate, right: JobCandidate): JobCandidate {
  const preferRight = right.original && !left.original;
  const preferLeft = left.original && !right.original;
  const primary = preferRight ? right : preferLeft ? left : richer(left, right);
  const secondary = primary === left ? right : left;
  const aggregatorUrl =
    primary.aggregatorUrl ||
    secondary.aggregatorUrl ||
    (!primary.original && secondary.original ? primary.url : null) ||
    (primary.original && !secondary.original ? secondary.url : null);

  return {
    ...primary,
    title: primary.title || secondary.title,
    company: primary.company || secondary.company,
    location: primary.location || secondary.location,
    description: primary.description.length >= secondary.description.length ? primary.description : secondary.description,
    salaryText: primary.salaryText || secondary.salaryText,
    publishedAt: primary.publishedAt || secondary.publishedAt,
    aggregatorUrl: aggregatorUrl && aggregatorUrl !== primary.url ? aggregatorUrl : primary.aggregatorUrl,
    original: primary.original || secondary.original,
  };
}

function richer(left: JobCandidate, right: JobCandidate): JobCandidate {
  return right.description.length > left.description.length ? right : left;
}

function remember(
  job: JobCandidate,
  byUrl: Map<string, JobCandidate>,
  byKey: Map<string, JobCandidate>,
  byMirror: Map<string, JobCandidate>
) {
  byUrl.set(job.url, job);
  byKey.set(job.externalKey, job);
  byMirror.set(mirrorKey(job), job);
  if (job.location) byMirror.set(`${normalizeToken(job.company)}|${normalizeToken(job.title)}`, job);
}

function forget(
  job: JobCandidate,
  byUrl: Map<string, JobCandidate>,
  byKey: Map<string, JobCandidate>,
  byMirror: Map<string, JobCandidate>
) {
  byUrl.delete(job.url);
  byKey.delete(job.externalKey);
  byMirror.delete(mirrorKey(job));
  byMirror.delete(`${normalizeToken(job.company)}|${normalizeToken(job.title)}`);
}

export function sameKnownJob(
  incoming: JobCandidate,
  known: { external_key: string; url: string; company: string; title: string; location: string | null }
): boolean {
  if (incoming.externalKey === known.external_key) return true;
  if (normalizeUrl(incoming.url) === normalizeUrl(known.url)) return true;
  return mirrorKey(incoming) === mirrorKey({ company: known.company, title: known.title, location: known.location });
}

export { isOriginalSource };
