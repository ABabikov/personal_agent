import { MARKET_LANES } from "@/lib/features/job-hunter/lanes";
import { dedupeJobs } from "@/lib/features/job-hunter/dedup";
import { fetchRigzoneKeyword, fetchRigzoneSlice, listingToCandidate, RIGZONE_KEYWORDS, RIGZONE_SLICES } from "@/lib/features/job-hunter/rigzone";
import {
  clip,
  fetchJson,
  fetchText,
  isFreshEnough,
  isOriginalSource,
  looksRemote,
  mapPool,
  normalizeUrl,
  stripHtml,
} from "@/lib/features/job-hunter/text";
import type { EmployerBoard, JobCandidate } from "@/lib/features/job-hunter/types";
import { simplifyTavilyResults, tavilySearchJson } from "@/lib/features/meal-plan/tavilyClient";

export type CollectMarketInput = {
  daysBack: number;
  remoteOnly: boolean;
  employers: EmployerBoard[];
};

export type CollectMarketResult = {
  candidates: JobCandidate[];
  notes: string[];
  sources: Record<string, number>;
};

export async function collectJobMarket(input: CollectMarketInput): Promise<CollectMarketResult> {
  const notes: string[] = [];
  const originals = await collectOriginals(input, notes);
  const aggregators = await collectAggregators(input, notes);
  const merged = dedupeJobs([...originals, ...aggregators]).filter((job) => {
    if (!isFreshEnough(job.publishedAt, input.daysBack)) return false;
    if (input.remoteOnly && !looksRemote(`${job.title} ${job.location ?? ""} ${job.description}`)) return false;
    return true;
  });

  const sources: Record<string, number> = {};
  for (const job of merged) sources[job.source] = (sources[job.source] ?? 0) + 1;
  return { candidates: merged.slice(0, 800), notes: uniqueNotes(notes), sources };
}

async function collectOriginals(input: CollectMarketInput, notes: string[]): Promise<JobCandidate[]> {
  const batches = await mapPool(input.employers, 2, async (board) => {
    const found: JobCandidate[] = [];
    if (board.greenhouse) found.push(...(await collectGreenhouse(board, notes)));
    if (board.lever) found.push(...(await collectLever(board, notes)));
    if (board.workdayHost && board.workdayTenant && board.workdaySite) {
      found.push(...(await collectWorkday(board, notes)));
    }
    if (found.length === 0) found.push(...(await collectEmployerWeb(board, notes)));
    return found;
  });
  return batches.flat();
}

async function collectGreenhouse(board: EmployerBoard, notes: string[]): Promise<JobCandidate[]> {
  const json = await fetchJson(`https://boards-api.greenhouse.io/v1/boards/${board.greenhouse}/jobs?content=true`);
  if (!json || typeof json !== "object" || !Array.isArray((json as { jobs?: unknown }).jobs)) {
    notes.push(`Greenhouse ${board.company} не ответил.`);
    return [];
  }
  const jobs: JobCandidate[] = [];
  for (const row of (json as { jobs: unknown[] }).jobs) {
    if (!row || typeof row !== "object") continue;
    const item = row as { id?: unknown; title?: unknown; absolute_url?: unknown; location?: { name?: unknown }; content?: unknown; updated_at?: unknown };
    const id = item.id != null ? String(item.id) : "";
    const title = typeof item.title === "string" ? clip(item.title, 180) : "";
    const url = typeof item.absolute_url === "string" ? item.absolute_url : "";
    if (!id || !title || !url) continue;
    jobs.push({
      source: "greenhouse",
      externalKey: `greenhouse:${board.greenhouse}:${id}`,
      title,
      company: board.company,
      location: typeof item.location?.name === "string" ? item.location.name : null,
      url: normalizeUrl(url),
      description: clip(stripHtml(typeof item.content === "string" ? item.content : title), 8000),
      salaryText: null,
      publishedAt: typeof item.updated_at === "string" ? item.updated_at : null,
      lane: "employer",
      aggregatorUrl: null,
      original: true,
    });
  }
  return jobs;
}

async function collectLever(board: EmployerBoard, notes: string[]): Promise<JobCandidate[]> {
  const json = await fetchJson(`https://api.lever.co/v0/postings/${board.lever}?mode=json`);
  if (!Array.isArray(json)) {
    notes.push(`Lever ${board.company} не ответил.`);
    return [];
  }
  const jobs: JobCandidate[] = [];
  for (const row of json) {
    if (!row || typeof row !== "object") continue;
    const item = row as { id?: unknown; text?: unknown; hostedUrl?: unknown; categories?: { location?: unknown }; descriptionPlain?: unknown; createdAt?: unknown };
    const id = typeof item.id === "string" ? item.id : "";
    const title = typeof item.text === "string" ? clip(item.text, 180) : "";
    const url = typeof item.hostedUrl === "string" ? item.hostedUrl : "";
    if (!id || !title || !url) continue;
    jobs.push({
      source: "lever",
      externalKey: `lever:${board.lever}:${id}`,
      title,
      company: board.company,
      location: typeof item.categories?.location === "string" ? item.categories.location : null,
      url: normalizeUrl(url),
      description: clip(typeof item.descriptionPlain === "string" ? item.descriptionPlain : title, 8000),
      salaryText: null,
      publishedAt: typeof item.createdAt === "number" ? new Date(item.createdAt).toISOString() : null,
      lane: "employer",
      aggregatorUrl: null,
      original: true,
    });
  }
  return jobs;
}

async function collectWorkday(board: EmployerBoard, notes: string[]): Promise<JobCandidate[]> {
  const jobs: JobCandidate[] = [];
  for (const lane of MARKET_LANES) {
    const url = `https://${board.workdayHost}/wday/cxs/${board.workdayTenant}/${board.workdaySite}/jobs`;
    const result = await fetchText(url, {
      method: "POST",
      timeoutMs: 15000,
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ appliedFacets: {}, limit: 20, offset: 0, searchText: lane.query }),
    });
    if (!result.ok) {
      notes.push(`Workday ${board.company} не ответил (${result.status || "сеть"}).`);
      break;
    }
    let json: unknown;
    try {
      json = JSON.parse(result.text);
    } catch {
      notes.push(`Workday ${board.company} вернул не JSON.`);
      break;
    }
    const postings = json && typeof json === "object" ? (json as { jobPostings?: unknown }).jobPostings : null;
    if (!Array.isArray(postings)) continue;
    for (const row of postings) {
      if (!row || typeof row !== "object") continue;
      const item = row as { title?: unknown; externalPath?: unknown; locationsText?: unknown; bulletFields?: unknown };
      const title = typeof item.title === "string" ? clip(item.title, 180) : "";
      const path = typeof item.externalPath === "string" ? item.externalPath : "";
      if (!title || !path) continue;
      const id = Array.isArray(item.bulletFields) && typeof item.bulletFields[0] === "string" ? item.bulletFields[0] : path;
      const publicUrl = `https://${board.workdayHost}/${board.workdaySite}${path}`;
      jobs.push({
        source: "workday",
        externalKey: `workday:${board.workdayTenant}:${id}`,
        title,
        company: board.company,
        location: typeof item.locationsText === "string" ? item.locationsText : null,
        url: normalizeUrl(publicUrl),
        description: title,
        salaryText: null,
        publishedAt: null,
        lane: lane.id,
        aggregatorUrl: null,
        original: true,
      });
    }
  }
  return jobs;
}

async function collectEmployerWeb(board: EmployerBoard, notes: string[]): Promise<JobCandidate[]> {
  const apiKey = process.env.TAVILY_API_KEY?.trim();
  if (!apiKey) return [];
  try {
    const result = await tavilySearchJson({
      api_key: apiKey,
      query: `${board.company} careers job software OR data OR geologist OR wireline OR "business analyst" OR "systems analyst" OR AI`,
      max_results: 6,
      search_depth: "basic",
      include_answer: false,
    });
    if (!result.ok) {
      notes.push(`Поиск карьерного сайта ${board.company} не удался.`);
      return [];
    }
    return simplifyTavilyResults(result.json)
      .filter((item) => item.url && looksLikeEmployerUrl(item.url, board))
      .map((item) => ({
        source: "employer" as const,
        externalKey: `employer:${normalizeUrl(item.url)}`,
        title: clip(item.title, 180),
        company: board.company,
        location: null,
        url: normalizeUrl(item.url),
        description: clip(item.snippet, 2000),
        salaryText: null,
        publishedAt: null,
        lane: "employer",
        aggregatorUrl: null,
        original: true,
      }));
  } catch {
    notes.push(`Поиск карьерного сайта ${board.company} не удался.`);
    return [];
  }
}

function looksLikeEmployerUrl(url: string, board: EmployerBoard): boolean {
  const host = (() => {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  })();
  if (/myworkdayjobs\.com|greenhouse\.io|lever\.co/.test(host)) return true;
  if (board.careerUrl) {
    try {
      const careerHost = new URL(board.careerUrl).hostname.replace(/^www\./, "");
      if (host === careerHost || host.endsWith(`.${careerHost}`)) return true;
    } catch {
      /* ignore */
    }
  }
  return host.includes(board.company.toLowerCase().replace(/\s+/g, ""));
}

async function collectAggregators(input: CollectMarketInput, notes: string[]): Promise<JobCandidate[]> {
  const [rigzone, remotive, remoteok, web] = await Promise.all([
    collectRigzone(input, notes),
    collectRemotive(notes),
    collectRemoteOk(notes),
    collectWeb(input, notes),
  ]);
  return [...rigzone, ...remotive, ...remoteok, ...web].map((job) => ({ ...job, original: isOriginalSource(job.source) }));
}

async function collectRigzone(input: CollectMarketInput, notes: string[]): Promise<JobCandidate[]> {
  const sliceBatches = await mapPool(RIGZONE_SLICES, 2, async (slice) => fetchRigzoneSlice(slice, input.daysBack, notes));
  const keywordBatches = await mapPool(RIGZONE_KEYWORDS, 2, async (keyword) => fetchRigzoneKeyword(keyword, input.daysBack, notes));
  const byId = new Map<string, JobCandidate>();
  for (const listing of [...sliceBatches.flat(), ...keywordBatches.flat()]) {
    if (!byId.has(listing.id)) byId.set(listing.id, listingToCandidate(listing));
  }
  const listings = [...byId.values()];
  const detailed = await mapPool(listings, 3, async (job) => enrichRigzoneJob(job));
  if (detailed.length === 0) notes.push("Rigzone не отдал карточки вакансий.");
  else notes.push(`Rigzone: срезов ${RIGZONE_SLICES.length}, запросов ${RIGZONE_KEYWORDS.length}, карточек ${detailed.length}.`);
  return detailed;
}

async function enrichRigzoneJob(job: JobCandidate): Promise<JobCandidate> {
  const path = job.url.replace(/^https?:\/\/[^/]+/, "");
  const detailed = await loadRigzonePosting(path.startsWith("/") ? path : `/${path}`, job.lane);
  if (!detailed) return job;
  return {
    ...job,
    title: detailed.title || job.title,
    company: detailed.company || job.company,
    location: detailed.location || job.location,
    description: detailed.description.length >= job.description.length ? detailed.description : job.description,
    publishedAt: detailed.publishedAt || job.publishedAt,
    url: detailed.url || job.url,
    aggregatorUrl: detailed.aggregatorUrl || job.aggregatorUrl,
  };
}

async function loadRigzonePosting(path: string, lane: string): Promise<JobCandidate | null> {
  const url = path.startsWith("http") ? path : `https://www.rigzone.com${path}`;
  const page = await fetchText(url, { timeoutMs: 12000 });
  if (!page.ok) return null;
  const posting = parseJobPosting(page.text);
  const id = path.match(/postings\/(\d+)/)?.[1];
  if (!posting?.title || !id) return null;
  return {
    source: "rigzone",
    externalKey: `rigzone:${id}`,
    title: clip(posting.title, 180),
    company: posting.company || "не указана",
    location: posting.location,
    url: normalizeUrl(url.split("?")[0]),
    description: clip(stripHtml(posting.description || posting.title), 8000),
    salaryText: posting.salary,
    publishedAt: posting.publishedAt,
    lane,
    aggregatorUrl: normalizeUrl(url.split("?")[0]),
    original: false,
  };
}

async function collectRemotive(notes: string[]): Promise<JobCandidate[]> {
  const json = await fetchJson("https://remotive.com/api/remote-jobs");
  if (!json || typeof json !== "object" || !Array.isArray((json as { jobs?: unknown }).jobs)) {
    notes.push("Remotive не ответил.");
    return [];
  }
  const jobs: JobCandidate[] = [];
  for (const row of (json as { jobs: unknown[] }).jobs) {
    if (!row || typeof row !== "object") continue;
    const item = row as { id?: unknown; title?: unknown; company_name?: unknown; url?: unknown; description?: unknown; candidate_required_location?: unknown; publication_date?: unknown; salary?: unknown };
    const id = item.id != null ? String(item.id) : "";
    const title = typeof item.title === "string" ? clip(item.title, 180) : "";
    const url = typeof item.url === "string" ? item.url : "";
    if (!id || !title || !url) continue;
    jobs.push({
      source: "remotive",
      externalKey: `remotive:${id}`,
      title,
      company: typeof item.company_name === "string" ? clip(item.company_name, 120) : "не указана",
      location: typeof item.candidate_required_location === "string" ? item.candidate_required_location : "remote",
      url: normalizeUrl(url),
      description: clip(stripHtml(typeof item.description === "string" ? item.description : ""), 8000),
      salaryText: typeof item.salary === "string" && item.salary ? item.salary : null,
      publishedAt: typeof item.publication_date === "string" ? item.publication_date : null,
      lane: "aggregator",
      aggregatorUrl: normalizeUrl(url),
      original: false,
    });
  }
  return jobs;
}

async function collectRemoteOk(notes: string[]): Promise<JobCandidate[]> {
  const json = await fetchJson("https://remoteok.com/api", { headers: { Accept: "application/json" } });
  if (!Array.isArray(json)) {
    notes.push("Remote OK не ответил.");
    return [];
  }
  const jobs: JobCandidate[] = [];
  for (const row of json) {
    if (!row || typeof row !== "object") continue;
    const item = row as { id?: unknown; position?: unknown; company?: unknown; url?: unknown; description?: unknown; location?: unknown; date?: unknown };
    if (!item.position) continue;
    const id = item.id != null ? String(item.id) : "";
    const title = typeof item.position === "string" ? clip(item.position, 180) : "";
    const url = typeof item.url === "string" ? item.url : "";
    if (!id || !title || !url) continue;
    jobs.push({
      source: "remoteok",
      externalKey: `remoteok:${id}`,
      title,
      company: typeof item.company === "string" ? clip(item.company, 120) : "не указана",
      location: typeof item.location === "string" && item.location ? item.location : "remote",
      url: normalizeUrl(url),
      description: clip(stripHtml(typeof item.description === "string" ? item.description : ""), 8000),
      salaryText: null,
      publishedAt: typeof item.date === "string" ? item.date : null,
      lane: "aggregator",
      aggregatorUrl: normalizeUrl(url),
      original: false,
    });
  }
  return jobs;
}

async function collectWeb(input: CollectMarketInput, notes: string[]): Promise<JobCandidate[]> {
  const apiKey = process.env.TAVILY_API_KEY?.trim();
  if (!apiKey) {
    notes.push("Веб-поиск агрегаторов не настроен (нет TAVILY_API_KEY).");
    return [];
  }
  const batches = await mapPool(MARKET_LANES, 2, async (lane) => {
    try {
      const result = await tavilySearchJson({
        api_key: apiKey,
        query: `${lane.query} job vacancy`,
        max_results: 6,
        search_depth: "basic",
        include_answer: false,
      });
      if (!result.ok) return [] as JobCandidate[];
      return simplifyTavilyResults(result.json)
        .filter((item) => item.url && /job|career|vacanc|greenhouse|lever|myworkdayjobs|rigzone|linkedin\.com\/jobs/i.test(`${item.url} ${item.title}`))
        .map((item) => ({
          source: "web" as const,
          externalKey: `web:${normalizeUrl(item.url)}`,
          title: clip(item.title, 180),
          company: "не указана",
          location: null,
          url: normalizeUrl(item.url),
          description: clip(item.snippet, 2000),
          salaryText: null,
          publishedAt: null,
          lane: lane.id,
          aggregatorUrl: normalizeUrl(item.url),
          original: /greenhouse|lever|myworkdayjobs|careers/i.test(item.url),
        }));
    } catch {
      notes.push(`Веб-поиск «${lane.label}» не удался.`);
      return [] as JobCandidate[];
    }
  });
  void input;
  return batches.flat();
}

function parseJobPosting(html: string): {
  title: string;
  company: string | null;
  location: string | null;
  description: string;
  salary: string | null;
  publishedAt: string | null;
} | null {
  const blocks = [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)];
  for (const block of blocks) {
    try {
      const json = JSON.parse(block[1]) as Record<string, unknown> | Record<string, unknown>[];
      const rows = Array.isArray(json) ? json : [json];
      for (const row of rows) {
        if (row["@type"] !== "JobPosting") continue;
        const org = row.hiringOrganization;
        const company =
          org && typeof org === "object" && typeof (org as { name?: unknown }).name === "string"
            ? String((org as { name: string }).name)
            : null;
        const loc = row.jobLocation;
        let location: string | null = null;
        if (loc && typeof loc === "object") {
          const address = (loc as { address?: { addressLocality?: unknown; addressCountry?: unknown } }).address;
          if (address && typeof address.addressLocality === "string") location = address.addressLocality;
          else if (address && typeof address.addressCountry === "string") location = address.addressCountry;
        }
        return {
          title: typeof row.title === "string" ? row.title : "",
          company,
          location,
          description: typeof row.description === "string" ? row.description : "",
          salary: null,
          publishedAt: typeof row.datePosted === "string" ? row.datePosted : null,
        };
      }
    } catch {
      continue;
    }
  }
  return null;
}

function uniqueNotes(notes: string[]): string[] {
  return [...new Set(notes.filter(Boolean))];
}
