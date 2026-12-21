import { jobMetadata } from "./job-posting-discovery";

export type JobFeedRegion = "US" | "EU" | "PH";

export type FeedJobPosting = ReturnType<typeof jobMetadata> & {
  source: string;
  sourceId: string;
  title: string;
  company: string;
  sourceUrl: string;
  location: string;
  description: string;
  regions: JobFeedRegion[];
  publishedAt: Date | null;
  fullDescription: string | null;
};

const MARKETS = [
  ["US", "usa"],
  ["EU", "europe"],
  ["PH", "philippines"],
] as const;
const ENDPOINT = "https://jobicy.com/api/jobs";
const ROWS_PER_MARKET = 50;
const EU = new Set("austria belgium bulgaria croatia cyprus czechia denmark estonia finland france germany greece hungary ireland italy latvia lithuania luxembourg malta netherlands poland portugal romania slovakia slovenia spain sweden".split(" "));

const entityText: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'", nbsp: " ",
};

function plainText(value: unknown, limit: number): string {
  if (typeof value !== "string") return "";
  return value.slice(0, 40_000)
    .replace(/<[^>]*>/g, " ")
    .replace(/&(amp|lt|gt|quot|apos|#39|nbsp);/g, (entity, code: string) => entityText[code] ?? entity)
    .replace(/\s+/gu, " ").trim().slice(0, limit);
}

const FULL_DESCRIPTION_LIMIT = 40_000;

export function plainJobDescription(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const text = value.slice(0, 180_000)
    .replace(/<(script|style|template|iframe)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<li\b[^>]*>/gi, "\n• ")
    .replace(/<\/(?:p|div|section|h[1-6]|ul|ol|blockquote)\s*>/gi, "\n\n")
    .replace(/<br\s*\/?\s*>|<\/(?:tr)\s*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#(?:x[0-9a-f]{1,6}|\d{1,7}));/gi, (entity, value: string) => {
      const code = value.toLowerCase();
      if (!code.startsWith("#")) return entityText[code] ?? entity;
      const point = code.startsWith("#x") ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return point >= 32 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff)
        ? String.fromCodePoint(point) : entity;
    })
    .split("\n").map((line) => line.replace(/[^\S\n]+/g, " ").trim()).join("\n")
    .replace(/\n{3,}/g, "\n\n").trim();

  if (!text) return null;
  if (text.length > FULL_DESCRIPTION_LIMIT || value.length > 180_000) {
    return text.slice(0, FULL_DESCRIPTION_LIMIT).trimEnd() + "\n\n[Open the original listing for the rest.]";
  }
  return text;
}

function normalizedLocations(location: string): string[] {
  return location.toLowerCase().split(/[,;|\/]/).map((part) => part.trim());
}

export function matchesJobicyMarket(location: string, region: JobFeedRegion): boolean {
  const values = normalizedLocations(location);
  if (values.some((value) => /^(?:anywhere|worldwide|global)$/.test(value))) return true;
  if (region === "US") return values.some((value) => /^(?:usa|us|united states|united states of america)$/.test(value));
  if (region === "EU") return values.some((value) => EU.has(value) || /^(?:eu|europe|european union|czech republic|the netherlands)$/.test(value));
  // Jobicy's Philippines filter returns broadly advertised APAC roles too.
  // They are discovery leads, not proof that every APAC country qualifies.
  return values.some((value) => /^(?:philippines|the philippines|ph|apac|asia pacific|asia-pacific)$/.test(value));
}

function parseFeed(payload: unknown, region: JobFeedRegion): FeedJobPosting[] {
  if (typeof payload !== "object" || payload === null || !("jobs" in payload) ||
      !Array.isArray(payload.jobs) || ("success" in payload && payload.success === false)) {
    throw new Error("Jobicy returned an invalid feed");
  }
  return payload.jobs.slice(0, ROWS_PER_MARKET).flatMap((raw): FeedJobPosting[] => {
    if (!raw || typeof raw !== "object" || !Number.isSafeInteger(raw.id) || raw.id <= 0 ||
        typeof raw.url !== "string" || raw.url.length > 2000) return [];
    let url: URL;
    try { url = new URL(raw.url); } catch { return []; }
    if (url.protocol !== "https:" || url.port || url.username || url.password ||
        url.hostname !== "jobicy.com" || !url.pathname.startsWith("/jobs/")) return [];
    url.search = "";
    url.hash = "";
    const title = plainText(raw.jobTitle, 160);
    const company = plainText(raw.companyName, 160);
    const location = plainText(raw.jobGeo, 240);
    if (!title || !company || !matchesJobicyMarket(location, region)) return [];
    const dateString = typeof raw.pubDate === "string" ? raw.pubDate : "";
    const date = new Date(dateString.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/, "$1T$2Z"));
    return [{
      ...jobMetadata(raw),
      fullDescription: plainJobDescription(raw.jobDescription),
      source: "Jobicy", sourceId: String(raw.id), title, company, sourceUrl: url.href,
      location, description: plainText(raw.jobExcerpt, 2000),
      regions: [region], publishedAt: Number.isFinite(date.getTime()) ? date : null,
    }];
  });
}

export async function fetchJobPostingFeed(
  request: typeof fetch = fetch,
  pause: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<FeedJobPosting[]> {
  const batches: FeedJobPosting[][] = [];
  let previousStartedAt: number | undefined;
  for (const [region, geo] of MARKETS) {
    // Jobicy caps requests across regions at one per second per public IP.
    if (previousStartedAt !== undefined) {
      const ms = 1_150 - (Date.now() - previousStartedAt);
      if (ms > 0) await pause(ms);
    }
    previousStartedAt = Date.now();
    const url = new URL(ENDPOINT);
    url.searchParams.set("count", String(ROWS_PER_MARKET));
    url.searchParams.set("geo", geo);
    const response = await request(url, {
      signal: AbortSignal.timeout(12_000), redirect: "error", cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!response.ok) throw new Error(`Jobicy feed for ${region} returned HTTP ${response.status}`);
    const declaredLength = Number(response.headers.get("content-length"));
    if (declaredLength > 4_000_000) throw new Error("Jobicy feed exceeded size limit");
    const body = await response.text();
    if (body.length > 4_000_000) throw new Error("Jobicy feed exceeded size limit");
    batches.push(parseFeed(JSON.parse(body) as unknown, region));
  }
  const unique = new Map<string, FeedJobPosting>();
  for (const row of batches.flat()) {
    const existing = unique.get(row.sourceId);
    if (existing) existing.regions = Array.from(new Set([...existing.regions, ...row.regions]));
    else unique.set(row.sourceId, row);
  }
  return [...unique.values()];
}
