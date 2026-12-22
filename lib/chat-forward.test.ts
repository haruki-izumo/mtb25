import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { forwardChatMessage, forwardMessageSchema } from "./chat-forward";
import { changeChatMessage, getChatHistory, sendChatMessage } from "./member-chat";
import { changeGroupChat, createChatGroup, getGroupChatHistory, sendGroupChatMessage } from "./group-chat";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasourceUrl: process.env.CHAT_TEST_DATABASE_URL || "postgresql://test:test@127.0.0.1:1/unused" }) };
});

const direct = (id: string) => ({ kind: "direct" as const, id });
const group = (id: string) => ({ kind: "group" as const, id });
const forward = (from: ReturnType<typeof direct> | ReturnType<typeof group>,
  to: ReturnType<typeof direct> | ReturnType<typeof group>, messageId: string, expectedBody: string) =>
  ({ action: "forward" as const, from, to, messageId, expectedBody });

describe("forwarding syntax", () => {
  it("requires a different typed conversation and rejects forged body and metadata fields", () => {
    const valid = forward(direct("source"), group("destination"), "message", "The visible text");
    expect(forwardMessageSchema.safeParse(valid).success).toBe(true);
    for (const extra of [{ to: valid.from }, { to: { kind: "direct", id: "../user" } },
      { expectedBody: "too long".repeat(900) }, { body: "replacement" }, { senderId: "forged" }]) {
      expect(forwardMessageSchema.safeParse({ ...valid, ...extra }).success).toBe(false);
    }
  });
});

describe.skipIf(!process.env.CHAT_TEST_DATABASE_URL)("message forwarding with PostgreSQL", () => {
  const prefix = "forward_test_" + crypto.randomUUID();
  const teamId = prefix + "_team";
  const otherTeam = prefix + "_other";
  const [alice, bob, cara, later, outsider] = ["A","B","C","D","E"].map(k => prefix + "_" + k);
  const users = [alice, bob, cara, later, outsider];
  const url = new URL(process.env.CHAT_TEST_DATABASE_URL || "postgresql://test:test@127.0.0.1:1/unused");
  const isFixture = ["127.0.0.1", "localhost"].includes(url.hostname) && url.pathname.endsWith("_chat_test");
  let sourceGroup: string;
  let privateGroup: string;

  beforeAll(async () => {
    if (!isFixture) throw new Error("Forwarding tests require a dedicated loopback database ending in _chat_test.");
    await prisma.team.createMany({ data: [{ id: teamId, name: "Forward fixture" }, { id: otherTeam, name: "Other fixture" }] });
    await prisma.user.createMany({ data: users.map(id => ({
      id, name: id, email: `${id}@example.invalid`, passwordHash: "fixture-not-a-password",
      role: "MEMBER", teamId: id === outsider ? otherTeam : teamId,
    })) });
    sourceGroup = (await createChatGroup(alice, { action: "create", name: "Source group", userIds: [bob, cara] }))!.id;
    privateGroup = (await createChatGroup(bob, { action: "create", name: "Other group", userIds: [cara, later] }))!.id;
  });

  afterAll(async () => {
    if (isFixture) {
      await prisma.chatGroup.deleteMany({ where: { teamId } });
      await prisma.user.deleteMany({ where: { id: { in: users } } });
      await prisma.team.deleteMany({ where: { id: { in: [teamId, otherTeam] } } });
    }
    await prisma.$disconnect();
  });

  it("copies only the reviewed text across direct and group conversations", async () => {
    const quoted = (await sendChatMessage(alice, { peerId: bob, body: "Only between Alice and Bob" }))!;
    const original = (await sendChatMessage(bob, { peerId: alice, body: "Share this text", replyToId: quoted.id }))!;
    await changeChatMessage(alice, { peerId: bob, action: "react", messageId: original.id, emoji: "👍" });
    const copied = (await forwardChatMessage(alice, forward(direct(bob), group(sourceGroup), original.id, original.body)))!;
    expect(copied).toMatchObject({ senderId: alice, body: original.body, replyTo: null, reactions: [], forwarded: true });
    expect(copied.id).not.toBe(original.id);
    expect((await getGroupChatHistory(cara, sourceGroup))?.messages).toContainEqual(copied);
    expect(await changeGroupChat(alice, { action: "edit", groupId: sourceGroup, messageId: copied.id, body: "Tampered" })).toBeNull();
    const dm = await forwardChatMessage(cara, forward(group(sourceGroup), direct(later), copied.id, copied.body));
    expect((await getChatHistory(later, cara))?.messages).toContainEqual(dm);
    expect(await changeChatMessage(cara, { action: "edit", peerId: later, messageId: dm!.id, body: "Tampered" })).toBeNull();
    await changeChatMessage(bob, { peerId: alice, action: "delete", messageId: original.id });
    expect((await getGroupChatHistory(cara, sourceGroup))?.messages.find(m => m.id === copied.id)?.body).toBe("Share this text");
  });

  it("rejects unauthorized sources and destinations, edited text, deletions, and pre-join history", async () => {
    const dm = (await sendChatMessage(bob, { peerId: alice, body: "Original text" }))!;
    expect(await forwardChatMessage(cara, forward(direct(bob), direct(later), dm.id, dm.body))).toBeNull();
    expect(await forwardChatMessage(alice, forward(direct(cara), group(sourceGroup), dm.id, dm.body))).toBeNull();
    expect(await forwardChatMessage(alice, forward(direct(bob), direct(outsider), dm.id, dm.body))).toBeNull();
    expect(await forwardChatMessage(alice, forward(direct(bob), group(privateGroup), dm.id, dm.body))).toBeNull();
    await changeChatMessage(bob, { peerId: alice, action: "edit", messageId: dm.id, body: "Changed after preview" });
    expect(await forwardChatMessage(alice, forward(direct(bob), direct(cara), dm.id, dm.body))).toBeNull();
    await changeChatMessage(bob, { peerId: alice, action: "delete", messageId: dm.id });
    expect(await forwardChatMessage(alice, forward(direct(bob), direct(cara), dm.id, "Changed after preview"))).toBeNull();
    const prior = (await sendGroupChatMessage(alice, { groupId: sourceGroup, body: "Before join" }))!;
    await prisma.chatMessage.update({ where: { id: prior.id }, data: { createdAt: new Date("2025-01-01") } });
    await changeGroupChat(alice, { groupId: sourceGroup, action: "invite", userIds: [later] });
    expect(await forwardChatMessage(later, forward(group(sourceGroup), direct(bob), prior.id, prior.body))).toBeNull();
    expect((await getChatHistory(bob, later))?.messages).toEqual([]);
  });
});
