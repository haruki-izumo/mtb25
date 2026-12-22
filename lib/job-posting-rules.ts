export const JOB_POSTING_MARKETS = [
  { id: "US", label: "United States" },
  { id: "EU", label: "European Union" },
  { id: "PH", label: "Philippines" },
] as const;

export type JobPostingMarket = typeof JOB_POSTING_MARKETS[number]["id"];
export type JobPostingView = "feed" | "saved";
export const JOB_POSTING_PAGE_SIZE = 20;
export const JOB_POSTING_LIMITS = { title: 180, company: 180, location: 180, sourceUrl: 1800, description: 12000 } as const;

export type JobPostingInput = {
  title: string;
  company: string;
  location: string;
  sourceUrl: string;
  description: string;
  regions: JobPostingMarket[];
};

const TRACKING_PARAMS = new Set(["gclid", "fbclid", "msclkid"]);
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

export function parseJobPostingMarket(value: unknown): JobPostingMarket | undefined {
  return JOB_POSTING_MARKETS.find((item) => item.id === value)?.id;
}

export function parseJobPostingView(value: unknown): JobPostingView {
  return value === "saved" ? "saved" : "feed";
}

export function parseJobPostingId(value: unknown): string | null {
  return typeof value === "string" && /^[a-z0-9]{1,64}$/.test(value) ? value : null;
}

export function parseJobPostingPage(value: unknown): number {
  const page = typeof value === "string" && /^[1-9]\d{0,15}$/.test(value) ? Number(value) : 1;
  return Number.isSafeInteger(page) ? page : 1;
}

export function getJobPostingPagination(total: number, requestedPage: number) {
  const totalPages = Math.ceil(total / JOB_POSTING_PAGE_SIZE);
  const page = Math.min(requestedPage, Math.max(1, totalPages));
  return { page, totalPages, skip: (page - 1) * JOB_POSTING_PAGE_SIZE };
}

export function jobPostingsHref(view: JobPostingView, region?: JobPostingMarket, page = 1, filters: Record<string, string> = {}): string {
  const params = new URLSearchParams();
  if (view === "saved") params.set("view", "saved");
  if (region) params.set("region", region);
  if (page > 1) params.set("page", String(page));
  for (const [key, value] of Object.entries(filters)) params.set(key, value);
  const query = params.toString();
  return query ? "/job-postings?" + query : "/job-postings";
}

export function normalizeJobPostingUrl(input: string): string | null {
  const value = input.trim();
  if (!/^https?:\/\//i.test(value) || value.length > JOB_POSTING_LIMITS.sourceUrl || CONTROL_CHARS.test(value)) return null;
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    // Keep source IDs and fragment routes. Strip only recognized tracking fields.
    for (const key of Array.from(url.searchParams.keys())) {
      if (key.toLowerCase().startsWith("utm_") || TRACKING_PARAMS.has(key.toLowerCase())) url.searchParams.delete(key);
    }
    const normalized = url.href;
    return normalized.length <= JOB_POSTING_LIMITS.sourceUrl ? normalized : null;
  } catch {
    return null;
  }
}

export function parseJobPostingForm(form: FormData): { data: JobPostingInput } | { error: string } {
  const read = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" ? value.trim() : "";
  };
  const title = read("title");
  const company = read("company");
  const location = read("location");
  const description = read("description");
  const sourceUrl = normalizeJobPostingUrl(read("sourceUrl"));
  const regions = form.getAll("regions");
  if (!title || title.length > JOB_POSTING_LIMITS.title || CONTROL_CHARS.test(title)) return { error: "Enter a job title of 180 characters or fewer." };
  if (!company || company.length > JOB_POSTING_LIMITS.company || CONTROL_CHARS.test(company)) return { error: "Enter a company name of 180 characters or fewer." };
  if (location.length > JOB_POSTING_LIMITS.location || CONTROL_CHARS.test(location)) return { error: "Keep the optional location to 180 characters or fewer." };
  if (!sourceUrl) return { error: "Enter a full HTTP or HTTPS job posting link, without a username or password." };
  if (description.length > JOB_POSTING_LIMITS.description || description.includes("\0")) return { error: "Keep the optional description to 12,000 characters or fewer without null characters." };
  const marketIds = JOB_POSTING_MARKETS.filter(({ id }) => regions.includes(id)).map(({ id }) => id);
  if (!marketIds.length || regions.some((region) => !parseJobPostingMarket(region))) return { error: "Choose at least one valid region." };
  return { data: { title, company, location, sourceUrl, description, regions: marketIds } };
}

export const JOB_FEED_SOURCES = [
  { name: "Jobicy", url: "https://jobicy.com" },
  { name: "Himalayas", url: "https://himalayas.app" },
  { name: "Remote OK", url: "https://remoteok.com" },
] as const;
export const JOB_POSTING_FEED_MIN_INTERVAL_MS = 60 * 60 * 1000;
export const JOB_POSTING_FEED_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

// Keep the feed, its detail endpoint, and imported save actions consistent.
export function visibleImportedJobs(now = new Date()) {
  return {
    remoteVerified: true,
    source: { in: JOB_FEED_SOURCES.map(({ name }) => name) },
    lastSeenAt: { gte: new Date(now.getTime() - JOB_POSTING_FEED_RETENTION_MS) },
    OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
  };
}
