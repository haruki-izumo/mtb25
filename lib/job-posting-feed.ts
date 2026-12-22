import { JOB_POSTING_MARKETS, JOB_FEED_SOURCES, normalizeJobPostingUrl } from "./job-posting-rules";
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
  expiresAt: Date | null;
};

const EU = new Set("austria belgium bulgaria croatia cyprus czechia denmark estonia finland france germany greece hungary ireland italy latvia lithuania luxembourg malta netherlands poland portugal romania slovakia slovenia spain sweden".split(" "));

const entityText: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'", nbsp: " ",
};

function plainText(value: unknown, limit: number): string {
  if (typeof value !== "string") return "";
  return value.slice(0, 40_000).replace(/\0/g, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(amp|lt|gt|quot|apos|#39|nbsp);/g, (entity, code: string) => entityText[code] ?? entity)
    .replace(/\s+/gu, " ").trim().slice(0, limit);
}

const FULL_DESCRIPTION_LIMIT = 40_000;

export function plainJobDescription(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const text = value.slice(0, 180_000).replace(/\0/g, "")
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

export type JobFeedSource = typeof JOB_FEED_SOURCES[number]["name"];
type Row = Record<string, unknown>;
type Options = { request?: typeof fetch; now?: Date; cursor?: string | null };
type Page = { rows: Row[]; next: string | null };
type Result = { jobs: FeedJobPosting[]; removedIds: string[]; cursor: string | null; partial: boolean };
const DAY = 86_400_000;

function advertisedRegions(location: string): JobFeedRegion[] {
  const values = location.toLowerCase().split(/[,;|\/]/)
    .map((part) => part.trim().replace(/^(?:remote\s*[-–:]\s*|remote\s*\(\s*)|\)\s*$|\s+only$/g, "").trim());
  if (values.some((v) => /^(?:anywhere(?: in the world)?|worldwide|global)$/.test(v))) return ["US", "EU", "PH"];
  return JOB_POSTING_MARKETS.map(({ id }) => id).filter((region) => values.some((v) => {
    if (region === "US") return /^(?:usa|us|u\.s\.?|united states|united states of america)$/.test(v);
    if (region === "PH") return /^(?:philippines|the philippines|ph)$/.test(v);
    return EU.has(v) || /^(?:eu|europe|european union|czech republic|the netherlands)$/.test(v);
  }));
}

export function matchesJobicyMarket(location: string, region: JobFeedRegion): boolean {
  return advertisedRegions(location).includes(region);
}

function asRow(raw: unknown): raw is Row {
  return !!raw && typeof raw === "object" && !Array.isArray(raw);
}

function toDate(value: unknown): Date | null {
  const date = typeof value === "number" ? new Date(value * 1000)
    : typeof value === "string" && value.trim()
      ? new Date(value.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/, "$1T$2Z"))
      : null;
  return date && Number.isFinite(date.getTime()) ? date : null;
}

function sourceLink(value: unknown, source: JobFeedSource): string | null {
  const clean = typeof value === "string" && normalizeJobPostingUrl(value);
  if (!clean || !clean.startsWith("https://")) return null;
  const url = new URL(clean);
  if (url.port || url.username || url.password) return null;
  if (source === "Jobicy" && (url.hostname !== "jobicy.com" || !/^\/jobs\/[^/]+\/?$/.test(url.pathname))) return null;
  if (source === "Himalayas" && (url.hostname !== "himalayas.app" || !/^\/companies\/[^/]+\/jobs\/[^/]+\/?$/.test(url.pathname))) return null;
  if (source === "Remote OK" && (url.hostname !== "remoteok.com" || !/^\/remote-jobs\/[^/]+\/?$/.test(url.pathname))) return null;
  return source === "Jobicy" ? clean : new URL(String(value).trim()).href;
}

function explicitlyNotRemote(raw: Row, title: string, location: string, text: string): boolean {
  if (raw.remote === false || raw.isRemote === false || raw.isHybrid === true || raw.hybrid === true) return true;
  const labels = [title, location, raw.workplaceType, raw.workplace, raw.workMode].filter((v) => typeof v === "string").join(" ");
  if (/\b(?:hybrid|on[ -]site|in[ -]office|in[ -]person)\b/i.test(labels)) return true;
  // Catch explicit policies without rejecting remote roles that say "no office"
  // or mention, for example, on-site customer equipment or optional retreats.
  return /(?:^|[\n.!?•])\s*(?:(?:work(?:place| model| arrangement| location)?|location)\s*:\s*)?(?:hybrid|on[ -]site|in[ -]office)\b(?!\s+(?:cloud|system|equipment|customer|experience|training|optional))|\b(?:this (?:role|position|job) is (?:a )?(?:hybrid|on[ -]site|in[ -]office)|not (?:a )?remote (?:role|position|job)|(?:fully )?remote (?:work )?is not (?:allowed|available)|(?:must|required to) (?:work|be|report) (?:on[ -]site|in (?:the |our |an )?office)|(?:\d|one|two|three|four|five) days? (?:a week )?in (?:the |our |an )?office)\b/im.test(text);
}

function normalizeRaw(raw: Row, source: JobFeedSource, now: Date): { id: string | null; job: FeedJobPosting | null } {
  const hj = source === "Himalayas";
  const rok = source === "Remote OK";
  const sourceUrl = sourceLink(hj ? raw.applicationLink : raw.url, source);
  const guid = hj && (sourceLink(raw.guid, source) || sourceUrl);
  const id = hj ? guid ? new URL(guid).pathname.replace(/\/$/, "") : null
    : rok ? (typeof raw.id === "string" && /^\d{1,20}$/.test(raw.id) ? raw.id : null)
    : typeof raw.id === "number" && Number.isSafeInteger(raw.id) && raw.id > 0 ? String(raw.id) : null;
  const title = plainText(hj ? raw.title : rok ? raw.position : raw.jobTitle, 160);
  const company = plainText(rok ? raw.company : raw.companyName, 160);
  const tzRestricted = Array.isArray(raw.timezoneRestrictions) && raw.timezoneRestrictions.length > 0;
  let locations = hj && Array.isArray(raw.locationRestrictions) && raw.locationRestrictions.every((v) => typeof v === "string")
    ? raw.locationRestrictions.join(", ") || (tzRestricted ? "" : "Worldwide")
    : rok ? raw.location : raw.jobGeo;
  locations = plainText(locations, 12_000);
  const location = String(locations);
  const fullDescription = plainJobDescription(hj || rok ? raw.description : raw.jobDescription);
  const description = plainText(hj ? raw.excerpt : rok ? fullDescription : raw.jobExcerpt, 2000);
  const publishedAt = toDate(rok ? raw.date : raw.pubDate);
  const expiresAt = toDate(raw.expiryDate);
  const regions = advertisedRegions(location);
  if (!id || !sourceUrl || !title || !company || !publishedAt || !regions.length ||
    (expiresAt && expiresAt <= now) || explicitlyNotRemote(raw, title, location, fullDescription ?? description)) {
    return { id, job: null };
  }
  const period = typeof raw.salaryPeriod === "string" ? raw.salaryPeriod.toLowerCase() : "";
  const salaryPeriod = ({ annual: "yearly", year: "yearly", month: "monthly", week: "weekly", day: "daily", hour: "hourly" } as Record<string, string>)[period] ?? period;
  const displayLocation = location.length > 195 ? location.slice(0, 192).trimEnd() + "…" : location;
  return { id, job: {
    ...jobMetadata(hj ? { jobType: [raw.employmentType], salaryMin: raw.minSalary, salaryMax: raw.maxSalary, salaryCurrency: raw.currency, salaryPeriod }
      : rok ? {} : { ...raw, salaryPeriod }),
    source, sourceId: id, title, company, location: (displayLocation + (tzRestricted ? " · Timezone restrictions apply" : "")).slice(0, 238),
    sourceUrl, description, fullDescription, regions, publishedAt, expiresAt,
  } };
}

async function bodyText(url: URL, request: typeof fetch, timeout: AbortSignal, accept: string, key?: string) {
  const response = await request(url, {
    signal: AbortSignal.any([timeout, AbortSignal.timeout(8_000)]), redirect: "error", cache: "no-store",
    headers: { Accept: accept, ...(key ? { Authorization: "Bearer " + key } : {}) },
  });
  if (!response.ok) throw new Error(`Feed returned HTTP ${response.status}`);
  const limit = 5_000_000;
  if (Number(response.headers.get("content-length")) > limit || !response.body) {
    await response.body?.cancel();
    throw new Error("Missing or oversized feed");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return text + decoder.decode();
      total += value.byteLength;
      if (total > limit) { await reader.cancel(); throw new Error("Oversized feed"); }
      text += decoder.decode(value, { stream: true });
    }
  } finally { reader.releaseLock(); }
}

async function getPage(source: JobFeedSource, cursor: string | null, request: typeof fetch, timeout: AbortSignal): Promise<Page> {
  const url = source === "Jobicy" ? new URL("https://jobicy.com/api/jobs?count=100")
    : source === "Himalayas" ? new URL("https://himalayas.app/jobs/api?limit=20") : new URL("https://remoteok.com/api");
  if (cursor) url.searchParams.set("cursor", cursor);
  const body = await bodyText(url, request, timeout, "application/json",
    source === "Himalayas" ? process.env.HIMALAYAS_API_KEY?.trim() : undefined);
  const page: unknown = JSON.parse(body);
  if (source === "Remote OK" && Array.isArray(page) && asRow(page[0]) && typeof page[0].legal === "string") {
    return { rows: page.slice(1).filter(asRow), next: null };
  }
  if (!asRow(page) || !Array.isArray(page.jobs) || page.success === false) throw new Error("Invalid job feed");
  const next = page.nextCursor;
  if ((next != null && (typeof next !== "string" || !next || next.length > 2048)) ||
      (page.hasMore === true && !next)) throw new Error("Invalid feed cursor");
  return { rows: page.jobs.filter(asRow), next: typeof next === "string" ? next : null };
}

export async function fetchJobPostingSource(source: JobFeedSource, options: Options = {}): Promise<Result> {
  const { request = fetch, now = new Date() } = options;
  const recent = now.getTime() - 7 * DAY;
  const timeout = AbortSignal.timeout(45_000);
  const jobs = new Map<string, FeedJobPosting>();
  const removedIds = new Set<string>();
  let partial = false;
  // Refresh the newest listings first; use remaining pages for a rolling
  // Himalayas backfill, rather than recrawling the entire historical archive.
  async function walk(start: string | null, maximum: number) {
    let cursor = start;
    const visited = new Set<string>();
    for (let i = 0; i < maximum; i++) {
      if (cursor) visited.add(cursor);
      let page: Page;
      try { page = await getPage(source, cursor, request, timeout); }
      catch (error) {
        if (jobs.size === 0 && removedIds.size === 0 && i === 0 && !start) throw error;
        partial = true;
        return { cursor: error instanceof Error && error.message.endsWith("HTTP 400") ? null : cursor, failed: true };
      }
      for (const raw of page.rows) {
        const date = toDate(raw.pubDate);
        if (source === "Himalayas" && date && date.getTime() < recent) continue;
        const { id, job } = normalizeRaw(raw, source, now);
        if (job) { jobs.set(job.sourceId, job); removedIds.delete(job.sourceId); }
        else if (id && !jobs.has(id)) removedIds.add(id);
      }
      if (!page.next || !page.rows.length || (source === "Himalayas" &&
        page.rows.every((row) => (toDate(row.pubDate)?.getTime() ?? recent) < recent))) return { cursor: null, failed: false };
      if (visited.has(page.next)) throw new Error("Repeated job feed cursor");
      cursor = page.next;
    }
    return { cursor, failed: false };
  }
  const front = await walk(null, source === "Himalayas" ? 6 : 32);
  let cursor: string | null = null;
  if (source === "Himalayas" && !front.failed && front.cursor) {
    const back = await walk(options.cursor || front.cursor, 14);
    cursor = back.cursor;
  } else if (source === "Himalayas" && front.failed) {
    cursor = options.cursor ?? null;
  }
  return { jobs: [...jobs.values()], removedIds: [...removedIds], cursor, partial: partial || !!(source === "Jobicy" && front.cursor) };
}
