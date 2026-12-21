import type { JobPostingView } from "./job-posting-rules";

export const JOB_TYPES = ["Full-Time", "Part-Time", "Contract", "Internship", "Temporary"] as const;
export const PAY_PERIODS = ["yearly", "monthly", "weekly", "daily", "hourly"] as const;
export const JOB_SORTS = ["newest", "oldest", "salary-high", "salary-low"] as const;
export const MAX_JOB_SEARCH = 120;

type JobType = typeof JOB_TYPES[number];
type JobSort = typeof JOB_SORTS[number];

function option<T extends string>(values: readonly T[], input: unknown): T | undefined {
  return values.find((value) => value === input);
}

function currencyCode(value: unknown): string | undefined {
  const code = typeof value === "string" ? value.trim().toUpperCase() : "";
  return /^[A-Z]{3}$/.test(code) ? code : undefined;
}

function payBound(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 1_000_000_000 ? value : null;
}

function normalizeType(value: unknown): JobType | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toLowerCase().replace(/[-_\s]+/g, "");
  return JOB_TYPES.find((type) => type.toLowerCase().replace("-", "") === normalized);
}

export const EMPTY_JOB_METADATA = {
  jobTypes: [] as JobType[],
  salaryMin: null,
  salaryMax: null,
  salaryAmount: null,
  salaryCurrency: null,
  salaryPeriod: null,
};

export function jobMetadata(raw: Record<string, unknown>) {
  const jobTypes = Array.isArray(raw.jobType)
    ? [...new Set(raw.jobType.slice(0, 20).flatMap((value) => normalizeType(value) ?? []))]
    : [];
  const legacy = raw.salaryMin == null && raw.salaryMax == null;
  const min = payBound(legacy ? raw.annualSalaryMin : raw.salaryMin);
  const max = payBound(legacy ? raw.annualSalaryMax : raw.salaryMax);
  const salaryCurrency = currencyCode(legacy ? raw.annualSalaryCurrency : raw.salaryCurrency);
  const salaryPeriod = legacy ? "yearly" : option(PAY_PERIODS,
    typeof raw.salaryPeriod === "string" ? raw.salaryPeriod.trim().toLowerCase() : undefined);
  const salaryAmount = min ?? max;

  if (salaryAmount === null || !salaryCurrency || !salaryPeriod || (min !== null && max !== null && min > max)) {
    return { ...EMPTY_JOB_METADATA, jobTypes };
  }
  return { jobTypes, salaryMin: min, salaryMax: max, salaryAmount, salaryCurrency, salaryPeriod };
}

export function readJobDiscovery(query: Record<string, unknown>, view: JobPostingView) {
  const keyword = typeof query.q === "string"
    ? Array.from(query.q.slice(0, MAX_JOB_SEARCH * 4), (char) => char.charCodeAt(0) < 32 ? " " : char).join("").trim().replace(/\s+/gu, " ").slice(0, MAX_JOB_SEARCH)
    : "";
  return {
    keyword,
    kind: option(JOB_TYPES, query.kind),
    age: option(["day", "week"] as const, query.age),
    applied: view === "saved" ? option(["yes", "no"] as const, query.applied) : undefined,
    pay: query.pay === "listed",
    sort: option(JOB_SORTS, query.sort) ?? "newest",
    currency: currencyCode(query.currency) ?? "USD",
    period: option(PAY_PERIODS, query.period) ?? "yearly",
  };
}

export type JobDiscovery = ReturnType<typeof readJobDiscovery>;
export function isSalarySort(sort: JobSort) {
  return sort === "salary-high" || sort === "salary-low";
}

export function jobDiscoveryParams(discovery: JobDiscovery): Record<string, string> {
  const { keyword, kind, age, applied, pay, sort, currency, period } = discovery;
  return {
    ...(keyword ? { q: keyword } : {}),
    ...(kind ? { kind } : {}),
    ...(age ? { age } : {}),
    ...(applied ? { applied } : {}),
    ...(pay ? { pay: "listed" } : {}),
    ...(sort !== "newest" ? { sort } : {}),
    ...(currency !== "USD" ? { currency } : {}),
    ...(period !== "yearly" ? { period } : {}),
  };
}

export function jobDiscoveryConditions(discovery: JobDiscovery, now: Date) {
  // Prisma's PostgreSQL contains filter uses LIKE patterns; escape literal user input.
  const AND = discovery.keyword.split(" ").filter(Boolean).slice(0, 8).map((token) => {
    const contains = { contains: token.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const };
    return { OR: [{ title: contains }, { company: contains }, { location: contains }, { description: contains }, { fullDescription: contains }] };
  });
  const comparable = isSalarySort(discovery.sort);
  const shared = {
    ...(AND.length ? { AND } : {}),
    ...(discovery.kind ? { jobTypes: { has: discovery.kind } } : {}),
    ...(comparable || discovery.pay ? { salaryAmount: { not: null } } : {}),
    ...(comparable ? { salaryCurrency: discovery.currency, salaryPeriod: discovery.period } : {}),
  };
  const date = discovery.age ? { gte: new Date(now.getTime() - (discovery.age === "day" ? 1 : 7) * 86_400_000) } : undefined;
  const direction = discovery.sort === "oldest" ? "asc" as const : "desc" as const;
  const salaryOrder = comparable ? [{ salaryAmount: discovery.sort === "salary-high" ? "desc" as const : "asc" as const }] : [];
  return {
    saved: { ...shared, ...(date ? { createdAt: date } : {}),
      ...(discovery.applied ? { markedAppliedAt: discovery.applied === "yes" ? { not: null } : null } : {}) },
    imported: { ...shared, ...(date ? { publishedAt: date } : {}) },
    savedOrder: [...salaryOrder, { createdAt: direction }, { id: "desc" as const }],
    importedOrder: [...salaryOrder, { publishedAt: { sort: direction, nulls: "last" as const } },
      { createdAt: direction }, { id: "desc" as const }],
  };
}

export function formatJobSalary(job: {
  salaryMin: number | null; salaryMax: number | null; salaryCurrency: string | null; salaryPeriod: string | null;
}) {
  const { salaryMin, salaryMax, salaryCurrency, salaryPeriod } = job;
  if (!salaryCurrency || !salaryPeriod || (salaryMin === null && salaryMax === null)) return "Pay not listed";
  const nf = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
  const amount = salaryMin !== null
    ? salaryMax !== null
      ? salaryMin === salaryMax ? nf.format(salaryMin) : `${nf.format(salaryMin)}–${nf.format(salaryMax)}`
      : `From ${nf.format(salaryMin)}`
    : `Up to ${nf.format(salaryMax!)}`;
  return `${amount} ${salaryCurrency} · ${salaryPeriod}`;
}
