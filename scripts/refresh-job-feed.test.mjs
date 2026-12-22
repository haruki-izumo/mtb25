import { describe, expect, it, vi } from "vitest";
import { refreshJobFeed } from "./refresh-job-feed.mjs";

const endpoint = "https://example.test/api/job-postings/sync";
const secret = "local-test-secret-only-not-production";

describe("scheduled feed refresh", () => {
  it("uses a bounded authenticated POST and returns only aggregate states", async () => {
    const request = vi.fn(async () => Response.json({
      sources: [{ status: "synced" }, { status: "skipped" }, { status: "partial" }],
    }));
    await expect(refreshJobFeed({ endpoint, secret, request }))
      .resolves.toEqual({ synced: 1, skipped: 1, partial: 1, failed: 0 });
    expect(request).toHaveBeenCalledWith(new URL(endpoint), expect.objectContaining({
      method: "POST", redirect: "error", signal: expect.any(AbortSignal),
      headers: { authorization: `Bearer ${secret}`, accept: "application/json" },
    }));
  });

  it("refuses insecure or malformed configuration without sending the secret", async () => {
    const request = vi.fn();
    await expect(refreshJobFeed({ endpoint: endpoint.replace("https:", "http:"), secret, request })).rejects.toThrow("HTTPS");
    await expect(refreshJobFeed({ endpoint: endpoint + "?secret=bad", secret, request })).rejects.toThrow("HTTPS");
    await expect(refreshJobFeed({ endpoint, secret: "short", request })).rejects.toThrow("32 characters");
    expect(request).not.toHaveBeenCalled();
  });

  it("raises an HTTP failure without including response bodies", async () => {
    const request = vi.fn(async () => new Response("private response", { status: 503 }));
    await expect(refreshJobFeed({ endpoint, secret, request })).rejects.toThrow("HTTP 503");
  });
});
