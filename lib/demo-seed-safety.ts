/** Protect the destructive demo seed before opening a database connection. */
export function assertSafeDemoSeed(env: Record<string, string | undefined>): void {
  if (env.NODE_ENV === "production" || env.RENDER === "true" || env.RENDER_SERVICE_ID) {
    throw new Error("Demo seeding is disabled in production and on Render.");
  }
  if (env.ALLOW_DEMO_SEED !== "1") {
    throw new Error("Set ALLOW_DEMO_SEED=1 only for a disposable local demo database.");
  }
  let url: URL;
  try {
    url = new URL(env.DATABASE_URL ?? "");
  } catch {
    throw new Error("Demo seed requires a valid local DATABASE_URL.");
  }

  if (
    !["postgresql:", "postgres:"].includes(url.protocol) ||
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.pathname !== "/interview_manager" ||
    [...url.searchParams].some(([key, value]) => key !== "schema" || value !== "public")
  ) {
    throw new Error("Demo seed requires a loopback PostgreSQL database named interview_manager with the public schema.");
  }
}
