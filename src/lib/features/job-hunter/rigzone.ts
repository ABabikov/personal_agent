import { IT_TERMS } from "@/lib/features/job-hunter/lanes";
import { clip, fetchText, isFreshEnough, normalizeUrl, stripHtml } from "@/lib/features/job-hunter/text";
import type { JobCandidate } from "@/lib/features/job-hunter/types";

export type RigzoneSlice = {
  id: string;
  skill: string;
  label: string;
};

/** Целевые срезы IT и геологии. Страница категории сама вакансии не отдаёт. */
export const RIGZONE_SLICES: RigzoneSlice[] = [
  { id: "geology", skill: "geologist", label: "Geologist" },
  { id: "geophysics", skill: "geophysicist", label: "Geophysicist" },
  { id: "petrophysics", skill: "petrophysics", label: "Petrophysics" },
  { id: "formation", skill: "formation-evaluation", label: "Formation Evaluation" },
  { id: "reservoir-geology", skill: "reservoir-geologist", label: "Reservoir Geologist" },
  { id: "operations-geology", skill: "operations-geology", label: "Operations Geology" },
  { id: "wellsite", skill: "well-site-geologist", label: "Well Site Geologist" },
  { id: "wireline", skill: "wireline", label: "Wireline" },
  { id: "well-logging", skill: "well-logging", label: "Well Logging" },
  { id: "petroleum", skill: "petroleum-engineering", label: "Petroleum Engineering" },
  { id: "software", skill: "software-engineer", label: "Software Engineer" },
  { id: "python", skill: "python", label: "Python" },
  { id: "data", skill: "data-scientist", label: "Data Scientist" },
  { id: "ml", skill: "machine-learning", label: "Machine Learning" },
  { id: "exploration-software", skill: "exploration-software", label: "Exploration Software" },
  { id: "technical-data", skill: "technical-data-management", label: "Technical Data Management" },
  { id: "data-management", skill: "data-management", label: "Data Management" },
];

const GEO_TITLE_RE =
  /\b(geolog\w*|geophys\w*|petrophys\w*|geoscience|geoscientist|reservoir|formation evaluation|wireline|lwd|mwd|well log\w*|mud log\w*|landmark|petrel)\b/i;

const IT_TITLE_RE =
  /\b(data scien\w*|machine learning|software|developer|python|digital|analyst|architect)\b/i;

const DOMAIN_RE =
  /\b(geolog\w*|geophys\w*|petrophys\w*|wireline|lwd|mwd|petroleum|reservoir|drilling|oilfield|oil|gas|subsurface|seismic|geoscience|geoscientist|formation evaluation|wellsite|well site|mud log\w*)\b/i;

const ENERGY_RE =
  /\b(energy|oil|gas|petroleum|reservoir|drilling|oilfield|subsurface|seismic|geoscience|landmark|slb|schlumberger|halliburton|baker hughes|baker|weatherford|aramco|equinor|shell|bp|adnoc|qatarenergy|eni)\b/i;

const MONTHS: Record<string, string> = {
  january: "01",
  february: "02",
  march: "03",
  april: "04",
  may: "05",
  june: "06",
  july: "07",
  august: "08",
  september: "09",
  october: "10",
  november: "11",
  december: "12",
};

export type RigzoneListing = {
  id: string;
  title: string;
  company: string;
  location: string | null;
  description: string;
  publishedAt: string | null;
  url: string;
  skills: string;
  lane: string;
};

export function parseRigzonePostedDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = value.trim().match(/^([A-Za-z]+)\s+(\d{1,2}),\s+(\d{4})$/);
  if (!match) {
    const ts = Date.parse(value);
    return Number.isFinite(ts) ? new Date(ts).toISOString() : null;
  }
  const month = MONTHS[match[1].toLowerCase()];
  if (!month) return null;
  const day = match[2].padStart(2, "0");
  return `${match[3]}-${month}-${day}T00:00:00.000Z`;
}

export function isRigzoneRelevant(job: Pick<RigzoneListing, "title" | "company" | "location" | "description" | "skills" | "lane">): boolean {
  const hay = `${job.title} ${job.company} ${job.location ?? ""} ${job.description} ${job.skills}`;
  if (GEO_TITLE_RE.test(job.title)) return true;
  const energy = DOMAIN_RE.test(hay) || ENERGY_RE.test(hay);
  if (IT_TITLE_RE.test(job.title) && energy) return true;
  const domain = DOMAIN_RE.test(hay);
  const it = IT_TERMS.some((term) => term.length > 2 && !["engineer", "data"].includes(term) && hay.toLowerCase().includes(term));
  return domain && it && IT_TITLE_RE.test(job.title);
}

export async function fetchRigzoneSlice(
  slice: RigzoneSlice,
  daysBack: number,
  notes: string[]
): Promise<RigzoneListing[]> {
  const found: RigzoneListing[] = [];
  const seen = new Set<string>();
  for (let page = 1; page <= 8; page += 1) {
    const payload = new URLSearchParams({
      a: slice.skill,
      b: "",
      fe: "",
      fl: "",
      fc: "",
      sort: "date",
      page: String(page),
      ll: "",
      ld: "",
      IsAjaxCallJobSearch: "true",
      testPage: "false",
    });
    const result = await fetchText("https://www.rigzone.com/oil/jobs/LandingJobsAjaxWorkerThread", {
      method: "POST",
      timeoutMs: 15000,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        Referer: `https://www.rigzone.com/a-${slice.skill}-jobs/`,
      },
      body: payload.toString(),
    });
    if (!result.ok) {
      notes.push(`Rigzone «${slice.label}» не ответил (${result.status || "сеть"}).`);
      break;
    }
    let json: unknown;
    try {
      json = JSON.parse(result.text);
    } catch {
      notes.push(`Rigzone «${slice.label}» вернул не JSON.`);
      break;
    }
    const rows = json && typeof json === "object" ? (json as { SolrJobs?: unknown }).SolrJobs : null;
    if (!Array.isArray(rows) || rows.length === 0) break;

    let freshOnPage = 0;
    for (const row of rows) {
      const listing = toListing(row, slice.id);
      if (!listing || seen.has(listing.id)) continue;
      seen.add(listing.id);
      if (!isFreshEnough(listing.publishedAt, daysBack)) continue;
      freshOnPage += 1;
      if (!isRigzoneRelevant(listing)) continue;
      found.push(listing);
    }
    if (freshOnPage === 0) break;
  }
  return found;
}

export function listingToCandidate(listing: RigzoneListing): JobCandidate {
  return {
    source: "rigzone",
    externalKey: `rigzone:${listing.id}`,
    title: clip(listing.title, 180),
    company: clip(listing.company || "не указана", 120),
    location: listing.location,
    url: listing.url,
    description: clip(stripHtml(listing.description || listing.title), 8000),
    salaryText: null,
    publishedAt: listing.publishedAt,
    lane: listing.lane,
    aggregatorUrl: listing.url,
    original: false,
  };
}

function toListing(row: unknown, lane: string): RigzoneListing | null {
  if (!row || typeof row !== "object") return null;
  const item = row as {
    PostingID?: unknown;
    JobTitle?: unknown;
    CompanyName?: unknown;
    JobLocation?: unknown;
    JobDescription?: unknown;
    PostedDate?: unknown;
    PostingUrl?: unknown;
    SEOName?: unknown;
    SkillList?: unknown;
  };
  const id = item.PostingID != null ? String(item.PostingID) : "";
  const title = typeof item.JobTitle === "string" ? item.JobTitle.trim() : "";
  if (!id || !title || id === "0") return null;
  const path =
    typeof item.PostingUrl === "string" && item.PostingUrl
      ? item.PostingUrl
      : `/oil/jobs/postings/${id}_${typeof item.SEOName === "string" ? item.SEOName : "job"}`;
  const url = normalizeUrl(path.startsWith("http") ? path.split("?")[0] : `https://www.rigzone.com${path.split("?")[0]}`);
  return {
    id,
    title,
    company: typeof item.CompanyName === "string" && item.CompanyName.trim() ? item.CompanyName.trim() : "не указана",
    location: typeof item.JobLocation === "string" && item.JobLocation.trim() ? item.JobLocation.trim() : null,
    description: typeof item.JobDescription === "string" ? item.JobDescription : title,
    publishedAt: parseRigzonePostedDate(typeof item.PostedDate === "string" ? item.PostedDate : null),
    url,
    skills: typeof item.SkillList === "string" ? item.SkillList : "",
    lane,
  };
}
