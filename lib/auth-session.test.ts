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
    expect(token).toMatchObject({ id: undefined, error: "UserNotFound" });
    expect(findUser).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: { email: user.email },
    }));
  });
});
