import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextAuthConfig } from "next-auth";
import type { JWT } from "next-auth/jwt";

const { configure, findUser } = vi.hoisted(() => ({
  configure: vi.fn(),
  findUser: vi.fn(),
}));

vi.mock("next-auth", () => ({
  default: (config: NextAuthConfig) => {
    configure(config);
    return {};
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: findUser } } }));

import "@/lib/auth";

const { callbacks } = configure.mock.calls[0][0] as NextAuthConfig;
const jwt = callbacks!.jwt!;
function resolveExistingSession(token: JWT) {
  // Auth.js supplies only the token on ordinary session reads.
  return jwt({ token } as Parameters<typeof jwt>[0]);
}

const user = {
  id: "local-user",
  sessionVersion: 0,
  email: "fixture@example.test",
  name: "Fixture",
  role: "INTERVIEWER" as const,
  avatarColor: "#111111",
  timezone: "America/Los_Angeles",
};

describe("verified session data", () => {
  beforeEach(() => findUser.mockReset());

  it("uses the current role and timezone, selecting only session fields", async () => {
    findUser.mockResolvedValue(user);
    const token = await resolveExistingSession({ id: user.id, role: "ADMIN", timezone: "UTC" });
    expect(token).toMatchObject({ role: "INTERVIEWER", timezone: user.timezone });
    expect(findUser).toHaveBeenCalledOnce();
    expect(findUser.mock.calls[0][0]).toMatchObject({
      where: { id: user.id },
      select: { timezone: true, role: true },
    });
    expect(findUser.mock.calls[0][0].select).not.toHaveProperty("passwordHash");
  });

  it("does not accept stale session identity for a missing account", async () => {
    findUser.mockResolvedValue(null);
    const token = await resolveExistingSession({ id: "removed", email: user.email, role: "ADMIN" });
    expect(token).toBeNull();
    expect(findUser).toHaveBeenCalledOnce();
    expect(findUser).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "removed" } }));
  });

  it("rejects email-only cookies and invalidates earlier versions after changes", async () => {
    await expect(resolveExistingSession({ email: user.email })).resolves.toBeNull();
    expect(findUser).not.toHaveBeenCalled();
    findUser.mockResolvedValue({ ...user, sessionVersion: 1 });
    await expect(resolveExistingSession({ id: user.id, sessionVersion: 0 })).resolves.toBeNull();
    await expect(resolveExistingSession({ id: user.id })).resolves.toBeNull();
    await expect(resolveExistingSession({ id: user.id, sessionVersion: 1 })).resolves.toMatchObject({ id: user.id, role: user.role });
  });
});
