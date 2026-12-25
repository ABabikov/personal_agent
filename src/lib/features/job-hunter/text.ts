const TRACKING_PARAMS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "gh_src",
  "lever-source",
  "fbclid",
  "gclid",
  "s",
];

export function clip(value: string, max: number): string {
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

export function stripHtml(value: string): string {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    parsed.hostname = parsed.hostname.replace(/^www\./i, "").toLowerCase();
    for (const key of [...parsed.searchParams.keys()]) {
      if (TRACKING_PARAMS.includes(key) || key.startsWith("utm_")) parsed.searchParams.delete(key);
    }
    const path = parsed.pathname.replace(/\/+$/, "") || "";
    const search = parsed.searchParams.toString();
    return `${parsed.protocol}//${parsed.hostname}${path}${search ? `?${search}` : ""}`;
  } catch {
    return url.trim();
  }
}

export function normalizeToken(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9а-яё]+/gi, " ")
    .replace(/\b(inc|llc|ltd|limited|corp|corporation|plc|sa|ag|ооо|пао|зао)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function looksRemote(text: string): boolean {
  return /remote|удал[её]н|work from home|worldwide|anywhere/i.test(text);
}

export function isFreshEnough(publishedAt: string | null, daysBack: number, now = new Date()): boolean {
  if (!publishedAt) return true;
  const ts = Date.parse(publishedAt);
  if (!Number.isFinite(ts)) return true;
  return ts >= now.getTime() - daysBack * 24 * 60 * 60 * 1000;
}

export function isOriginalSource(source: string): boolean {
  return source === "employer" || source === "greenhouse" || source === "lever" || source === "workday";
}

export async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next;
      next += 1;
      out[index] = await worker(items[index], index);
    }
  }
  const n = Math.max(1, Math.min(concurrency, items.length || 1));
  await Promise.all(Array.from({ length: n }, () => run()));
  return out;
}

export async function fetchText(
  url: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<{ ok: boolean; status: number; text: string }> {
  try {
    const res = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(init?.timeoutMs ?? 15000),
      headers: {
        Accept: "application/json,text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "User-Agent": "Mozilla/5.0 PersonalAgentJobHunter/1.0",
        ...(init?.headers ?? {}),
      },
    });
    return { ok: res.ok, status: res.status, text: await res.text() };
  } catch (error) {
    return { ok: false, status: 0, text: error instanceof Error ? error.message : String(error) };
  }
}

export async function fetchJson(url: string, init?: RequestInit & { timeoutMs?: number }): Promise<unknown | null> {
  const result = await fetchText(url, init);
  if (!result.ok) return null;
  try {
    return JSON.parse(result.text) as unknown;
  } catch {
    return null;
  }
}
