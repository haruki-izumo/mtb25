import { getChatMute, setChatMute } from "./chat-mute";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  countDesktopUnread, desktopRegistration, desktopRequestSchema, isBrowserPushEndpoint,
  pushTargets, registerDesktop, sendChatDesktopPush, unregisterDesktop,
} from "./chat-desktop";
import { createChatGroup, changeGroupChat, sendGroupChatMessage } from "./group-chat";
import { changeChatMessage, sendChatMessage } from "./member-chat";

const sendNotification = vi.hoisted(() => vi.fn());
vi.mock("web-push", () => ({ default: { sendNotification } }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasourceUrl: process.env.CHAT_TEST_DATABASE_URL || "postgresql://test:test@127.0.0.1:1/unused" }) };
});

const fcm = (id: string) => `https://fcm.googleapis.com/fcm/send/${id}`;
const keys = { p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 42)]).toString("base64url"), auth: Buffer.alloc(16, 8).toString("base64url") };
const subscribe = (id: string) => ({ action: "subscribe" as const, keys, endpoint: fcm(id) });

describe("safe desktop push inputs", () => {
  it("only allows known HTTPS provider endpoints", () => {
    for (const url of [fcm("token"), "https://fcm.googleapis.com/wp/token",
      "https://wns2-example.notify.windows.com/w/?token=valid"]) expect(isBrowserPushEndpoint(url)).toBe(true);
    for (const url of ["https://127.0.0.1/fcm/send/token", "http://fcm.googleapis.com/fcm/send/token",
      "https://fcm.googleapis.com.internal/fcm/send/token", "https://fcm.googleapis.com@169.254.169.254/fcm/send/token",
      "https://notify.windows.com.evil.example/w/?token=x", "https://fcm.googleapis.com:444/fcm/send/token",
      "https://fcm.googleapis.com/fcm/send/token#fragment", "https://fcm.googleapis.com\\.example/fcm/send/token"])
      expect(isBrowserPushEndpoint(url)).toBe(false);
  });

  it("rejects malformed encryption keys and extra fields", () => {
    expect(desktopRequestSchema.safeParse(subscribe("x")).success).toBe(true);
    expect(desktopRequestSchema.safeParse({ ...subscribe("x"), userId: "forged" }).success).toBe(false);
    expect(desktopRequestSchema.safeParse({ ...subscribe("x"), keys: { ...keys, auth: "abcd" } }).success).toBe(false);
  });
});

describe("desktop service worker", () => {
  async function push(status: number, unread: number) {
    const listeners = new Map<string, (event: unknown) => void>();
    const setAppBadge = vi.fn();
    const clearAppBadge = vi.fn();
    const showNotification = vi.fn();
    const fetch = vi.fn().mockResolvedValue({ ok: status === 200, status, json: async () => ({ unread }) });
    const self = {
      addEventListener: (key: string, handler: (event: unknown) => void) => listeners.set(key, handler),
      navigator: { setAppBadge, clearAppBadge },
      registration: { pushManager: { getSubscription: async () => ({ endpoint: fcm("device") }) }, showNotification },
    };
    runInNewContext(readFileSync("public/chat-worker.js", "utf8"), { self, fetch, AbortSignal });
    let outcome!: Promise<void>;
    listeners.get("push")!({ data: { json: () => ({ type: "chat", registrationId: "registration" }) }, waitUntil: (p: Promise<void>) => { outcome = p; } });
    await outcome;
    return { setAppBadge, clearAppBadge, showNotification, fetch };
  }

  it("sets the unread badge and shows only a generic notification", async () => {
    const result = await push(200, 3);
    expect(result.setAppBadge).toHaveBeenCalledWith(3);
    expect(result.showNotification).toHaveBeenCalledWith("Interview Manager", expect.objectContaining({
      body: "New chat message. Open the app to read it.", tag: "mtb25-chat",
    }));
    expect(result.fetch).toHaveBeenCalledWith("/api/chat/desktop", expect.objectContaining({ credentials: "same-origin", cache: "no-store" }));
  });

  it("does not display a notification if read already, signed out, or subscription doesn't match", async () => {
    for (const [status, count] of [[200, 0], [401, 3], [404, 3]]) {
      const result = await push(status, count);
      expect(result.setAppBadge).not.toHaveBeenCalled();
      expect(result.showNotification).not.toHaveBeenCalled();
    }
  });
});

describe.skipIf(!process.env.CHAT_TEST_DATABASE_URL)("desktop registration and delivery with PostgreSQL", () => {
  const prefix = "desktop_test_" + crypto.randomUUID();
  const teamId = prefix + "_team";
  const [sender, alice, bob, uninvited] = ["A","B","C","D"].map((letter) => prefix + "_" + letter);
  const users = [sender, alice, bob, uninvited];

  beforeAll(async () => {
    const url = new URL(process.env.CHAT_TEST_DATABASE_URL!);
    if (!["127.0.0.1", "localhost"].includes(url.hostname) || !url.pathname.endsWith("_chat_test")) {
      throw new Error("Desktop integration tests require a dedicated loopback database ending in _chat_test.");
    }
    await prisma.team.create({ data: { id: teamId, name: "Desktop test fixture" } });
    await prisma.user.createMany({ data: users.map((id) => ({
      id, name: id, email: id + "@example.invalid", teamId, passwordHash: "fixture-not-a-password",
    })) });
  });

  afterAll(async () => {
    const url = new URL(process.env.CHAT_TEST_DATABASE_URL!);
    if (["127.0.0.1", "localhost"].includes(url.hostname) && url.pathname.endsWith("_chat_test")) {
      await prisma.chatGroup.deleteMany({ where: { teamId } });
      await prisma.user.deleteMany({ where: { id: { in: users } } });
      await prisma.team.deleteMany({ where: { id: teamId } });
    }
    await prisma.$disconnect();
  });

  it("isolates device ownership and rotates the registration on a legitimate account switch", async () => {
    const device = subscribe(prefix + "_shared");
    expect(await registerDesktop(alice, device)).toBe(true);
    const previous = await prisma.chatPushSubscription.findUniqueOrThrow({ where: { endpoint: device.endpoint } });
    expect(await desktopRegistration(bob, device.endpoint, previous.id)).toBe(false);
    expect(await registerDesktop(bob, { ...device, keys: { ...keys, auth: Buffer.alloc(16, 5).toString("base64url") } })).toBe(false);
    expect(await registerDesktop(bob, device)).toBe(true);
    expect(await desktopRegistration(alice, device.endpoint, previous.id)).toBe(false);
    expect(await desktopRegistration(bob, device.endpoint, previous.id)).toBe(false);
    expect(await desktopRegistration(bob, device.endpoint)).toBe(true);
    await unregisterDesktop(alice, device.endpoint);
    expect(await desktopRegistration(bob, device.endpoint)).toBe(true);
    await unregisterDesktop(bob, device.endpoint);
  });

  it("targets only opted-in recipients, computes unread counts, and sends privacy-safe payloads", async () => {
    for (const id of users) await registerDesktop(id, subscribe(id));
    const direct = (await sendChatMessage(sender, { peerId: alice, body: "Private direct text" }))!;
    const group = (await createChatGroup(sender, { action: "create", name: "Private group", userIds: [alice, bob] }))!;
    const grouped = (await sendGroupChatMessage(sender, { groupId: group.id, body: "Private group text" }))!;
    expect((await pushTargets(direct.id)).map((target) => target.endpoint)).toEqual([fcm(alice)]);
    const targets = await pushTargets(grouped.id);
    expect(targets.map((target) => target.endpoint).sort()).toEqual([fcm(alice), fcm(bob)].sort());
    expect(await countDesktopUnread(alice)).toBe(2);
    expect(await countDesktopUnread(uninvited)).toBe(0);
    expect(await getChatMute(uninvited, { kind:"group", id:group.id })).toBeNull();
    expect(await setChatMute(alice, { kind:"direct", id:sender }, true)).toBe(true);
    expect(await pushTargets(direct.id)).toEqual([]);
    expect(await countDesktopUnread(alice)).toBe(2);
    expect(await setChatMute(alice, { kind:"group", id:group.id }, true)).toBe(true);
    expect((await pushTargets(grouped.id)).map(target => target.endpoint)).toEqual([fcm(bob)]);
    expect(await setChatMute(alice, { kind:"group", id:group.id }, false)).toBe(false);
    await changeChatMessage(alice, { action: "read", peerId: sender, messageId: direct.id });
    await changeGroupChat(alice, { action: "read", groupId: group.id, messageId: grouped.id });
    expect(await countDesktopUnread(alice)).toBe(0);
    vi.stubEnv("MTB25_PUSH_SUBJECT", "mailto:test@example.invalid");
    vi.stubEnv("MTB25_PUSH_PUBLIC_KEY", keys.p256dh);
    vi.stubEnv("MTB25_PUSH_PRIVATE_KEY", Buffer.alloc(32, 3).toString("base64url"));
    sendNotification.mockImplementation(async ({ endpoint }) => {
      if (endpoint === fcm(bob)) throw { statusCode: 410 };
    });
    try {
      await sendChatDesktopPush(grouped.id);
      expect(sendNotification).toHaveBeenCalledTimes(2);
      for (const target of targets) {
        expect(sendNotification).toHaveBeenCalledWith(
          expect.objectContaining({ endpoint: target.endpoint }),
          JSON.stringify({ type: "chat", registrationId: target.id }),
          expect.objectContaining({ TTL: 120, timeout: 3500 }),
        );
      }
      expect(await desktopRegistration(bob, fcm(bob))).toBe(false);
      expect(await desktopRegistration(alice, fcm(alice))).toBe(true);
    } finally { vi.unstubAllEnvs(); }
  });
});
