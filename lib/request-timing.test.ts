import { afterEach, describe, expect, it, vi } from "vitest";
import { timePagePreparation } from "@/lib/request-timing";
import { onRequestError } from "@/instrumentation";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("request timing", () => {
  it("is silent unless explicitly enabled and returns the original value", async () => {
    vi.stubEnv("MTB25_PERF_LOG", "");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const result = await timePagePreparation("/", (phase) =>
      phase("auth", async () => "not for logs"),
    );
    expect(result).toBe("not for logs");
    expect(info).not.toHaveBeenCalled();
  });

  it("records phase durations without serializing input or output", async () => {
    vi.stubEnv("MTB25_PERF_LOG", "1");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const result = await timePagePreparation("/applications", async (phase) => {
      await phase("auth", async () => ({ session: "test-secret" }));
      return phase("data", async () => ({ email: "private@example.test" }));
    });
    expect(result.email).toBe("private@example.test");
    expect(info).toHaveBeenCalledOnce();
    const line: string = info.mock.calls[0][0];
    expect(JSON.parse(line)).toEqual({
      event: "mtb25.page_preparation",
      route: "/applications",
      completed: true,
      authMs: expect.any(Number),
      dataMs: expect.any(Number),
      elapsedMs: expect.any(Number),
    });
    expect(line).not.toMatch(/secret|email|private/);
  });

  it("preserves redirects and failures without recording their payload", async () => {
    vi.stubEnv("MTB25_PERF_LOG", "1");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const original = new Error("private redirect payload");
    await expect(timePagePreparation("/", (phase) =>
      phase("auth", async () => { throw original; }),
    )).rejects.toBe(original);
    const line: string = info.mock.calls[0][0];
    expect(JSON.parse(line)).toMatchObject({ completed: false, authMs: expect.any(Number) });
    expect(line).not.toContain("private");
  });

  it("logs only the route template, method, and phase for framework errors", async () => {
    vi.stubEnv("MTB25_PERF_LOG", "1");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await onRequestError(
      new Error("sensitive exception"),
      { path: "/api/me/applications/secret-id?token=secret", method: "GET", headers: { cookie: "secret" } },
      { routePath: "/api/me/applications/[id]", routerKind: "App Router", routeType: "route", revalidateReason: undefined },
    );
    const line: string = warn.mock.calls[0][0];
    expect(JSON.parse(line)).toEqual({
      event: "mtb25.request_error",
      route: "/api/me/applications/[id]",
      method: "GET",
      phase: "route",
    });
    expect(line).not.toMatch(/private|sensitive|secret|cookie|token/);
  });
});
