import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { canUseMemberChat, changeChatMessage, changeMessageSchema, getChatHistory, getChatInbox, listChatPeers, searchChat, sendChatMessage, sendMessageSchema } from "./member-chat";
import { prisma } from "@/lib/prisma";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  // Explicit opt-in; never falls back to the app's normal database.
  return { prisma: new PrismaClient({ datasourceUrl: process.env.CHAT_TEST_DATABASE_URL || "postgresql://test:test@127.0.0.1:1/unused" }) };
});

describe("chat validation", () => {
  it("allows internal roles only", () => {
    expect(canUseMemberChat("MEMBER")).toBe(true);
    expect(canUseMemberChat("ADMIN")).toBe(true);
    expect(canUseMemberChat("INTERVIEWER")).toBe(false);
  });

  it("trims text and rejects empty, oversized, malformed and forged sender inputs", () => {
    expect(sendMessageSchema.parse({ peerId: "member_2", body: "  Hello\nteam  " }).body).toBe("Hello\nteam");
    for (const body of ["  ", "x".repeat(4001), "x\0y", null]) {
      expect(sendMessageSchema.safeParse({ peerId: "member_2", body }).success).toBe(false);
    }
    expect(sendMessageSchema.safeParse({ peerId: "../user", body: "hello" }).success).toBe(false);
    expect(sendMessageSchema.safeParse({ peerId: "member_2", body: "hello", senderId: "someone-else" }).success).toBe(false);
  });
});

describe.skipIf(!process.env.CHAT_TEST_DATABASE_URL)("member chat with PostgreSQL", () => {
  const prefix = `chat_${crypto.randomUUID()}`;
  const team = `${prefix}_team`;
  const otherTeam = `${prefix}_other`;
  const [alice, bob, coworker, outsider, interviewer, noTeam] = ["A", "B", "C", "D", "E", "F"].map((letter) => `${prefix}_${letter}`);
  const userIds = [alice, bob, coworker, outsider, interviewer, noTeam];

  beforeAll(async () => {
    const url = new URL(process.env.CHAT_TEST_DATABASE_URL!);
    if (!["127.0.0.1", "localhost"].includes(url.hostname) || !url.pathname.endsWith("_chat_test")) {
      throw new Error("Chat integration tests require a dedicated loopback database ending in _chat_test.");
    }
    await prisma.team.createMany({ data: [{ id: team, name: "Chat test team" }, { id: otherTeam, name: "Other test team" }] });
    await prisma.user.createMany({ data: userIds.map((id) => ({
      id, name: id, email: `${id}@example.invalid`, passwordHash: "fixture-not-a-password",
      role: id === alice ? "ADMIN" : id === interviewer ? "INTERVIEWER" : "MEMBER",
      teamId: id === outsider ? otherTeam : id === noTeam ? null : team,
    })) });
  });

  afterAll(async () => {
    const url = new URL(process.env.CHAT_TEST_DATABASE_URL!);
    if (["127.0.0.1", "localhost"].includes(url.hostname) && url.pathname.endsWith("_chat_test")) {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      await prisma.team.deleteMany({ where: { id: { in: [team, otherTeam] } } });
    }
    await prisma.$disconnect();
  });

  it("lists only eligible teammates, with no email or other account information", async () => {
    expect(await listChatPeers(alice)).toEqual([
      { id: bob, name: bob }, { id: coworker, name: coworker },
    ]);
    expect(await listChatPeers(noTeam)).toEqual([]);
    expect(await listChatPeers(interviewer)).toEqual([]);
  });

  it("delivers in both directions and keeps team peers outside the conversation", async () => {
    const outgoing = await sendChatMessage(alice, { peerId: bob, body: "Hi Bob" });
    const incoming = await sendChatMessage(bob, { peerId: alice, body: "Hi Alice" });
    for (const [viewer, peer] of [[alice, bob], [bob, alice]]) {
      const history = await getChatHistory(viewer, peer);
      expect(history?.messages).toHaveLength(2);
      expect(history?.messages).toEqual(expect.arrayContaining([outgoing, incoming]));
    }
    expect(await getChatHistory(coworker, alice)).toEqual({ olderCursor: null, messages: [], pins: [] });
    expect(await getChatHistory(coworker, alice, outgoing?.id)).toBeNull();
  });

  it("blocks cross-team, interviewer, unassigned, missing and self messaging", async () => {
    for (const to of [outsider, interviewer, noTeam, "nonexistent", alice]) {
      expect(await getChatHistory(alice, to)).toBeNull();
      expect(await sendChatMessage(alice, { peerId: to, body: "blocked" })).toBeNull();
    }
    expect(await sendChatMessage(interviewer, { peerId: bob, body: "blocked" })).toBeNull();
  });

  it("pages messages without overlap, including identical timestamps", async () => {
    const createdAt = new Date("2026-01-01T10:00:00Z");
    await prisma.chatMessage.createMany({
      data: Array.from({ length: 51 }, (_, index) => ({
        id: `${prefix}_msg_${String(index).padStart(2, "0")}`, senderId: coworker, recipientId: alice,
        body: `Message ${index}`, createdAt,
      })),
    });
    const recent = await getChatHistory(alice, coworker);
    expect(recent?.messages).toHaveLength(50);
    expect(recent?.messages[0].body).toBe("Message 1");
    expect(recent?.messages[49].body).toBe("Message 50");
    const previous = await getChatHistory(alice, coworker, recent?.olderCursor ?? undefined);
    expect(previous?.messages.map((message) => message.body)).toEqual(["Message 0"]);
    expect(previous?.olderCursor).toBeNull();
  });

  it("tracks unread per teammate and only lets the recipient mark it read", async () => {
    const sent = (await sendChatMessage(coworker, { peerId: bob, body: "Unread check" }))!;
    const summary = (await getChatInbox(bob)).find((p) => p.id === coworker);
    expect(summary).toMatchObject({ preview: "Unread check", unread: 1, latestFromMe: false });
    expect((await getChatInbox(bob)).map(({ id }) => id)).not.toContain(outsider);
    expect(await changeChatMessage(coworker, { peerId: bob, action: "read", messageId: sent.id })).toBeNull();
    expect(await changeChatMessage(bob, { peerId: coworker, action: "read", messageId: sent.id })).not.toBeNull();
    expect((await getChatInbox(bob)).find((p) => p.id === coworker)?.unread).toBe(0);
    expect((await getChatHistory(coworker, bob))?.messages.find((m) => m.id === sent.id)?.readAt).toBeInstanceOf(Date);
  });

  it("allows replies only inside the same conversation and edits/deletes only by the author", async () => {
    const sent = (await sendChatMessage(alice, { peerId: bob, body: "Unique original text" }))!;
    expect(await sendChatMessage(coworker, { peerId: bob, body: "Wrong conversation", replyToId: sent.id })).toBeNull();
    const reply = (await sendChatMessage(bob, { peerId: alice, body: "Reply test", replyToId: sent.id }))!;
    expect(reply.replyTo?.body).toBe("Unique original text");
    expect(await changeChatMessage(bob, { peerId: alice, action: "edit", messageId: sent.id, body: "Unauthorized" })).toBeNull();
    expect(await changeChatMessage(bob, { peerId: alice, action: "delete", messageId: sent.id })).toBeNull();
    await changeChatMessage(alice, { peerId: bob, action: "edit", messageId: sent.id, body: "Revised text" });
    expect((await getChatHistory(bob, alice))?.messages.find((m) => m.id === reply.id)?.replyTo?.body).toBe("Revised text");
    await changeChatMessage(alice, { peerId: bob, action: "delete", messageId: sent.id });
    expect((await getChatHistory(bob, alice))?.messages.find((m) => m.id === reply.id)?.replyTo).toMatchObject({ body: "", deletedAt: expect.any(Date) });
    expect(await searchChat(bob, alice, "Revised text")).toEqual([]);
  });

  it("isolates search and treats percent and underscore as literal text", async () => {
    const target = await sendChatMessage(alice, { peerId: bob, body: "release 45%_done" });
    await sendChatMessage(alice, { peerId: bob, body: "release 45xyzdone" });
    expect((await searchChat(bob, alice, "%_done"))?.map(({ id }) => id)).toEqual([target?.id]);
    expect(await searchChat(coworker, alice, "%_done")).toEqual([]);
    expect(await searchChat(outsider, alice, "%_done")).toBeNull();
  });

  it("allows one reaction per participant and rejects invalid or foreign reactions", async () => {
    const item = (await sendChatMessage(alice, { peerId: bob, body: "React test" }))!;
    expect(changeMessageSchema.safeParse({ action: "react", peerId: bob, messageId: item.id, emoji: "arbitrary" }).success).toBe(false);
    expect(await changeChatMessage(coworker, { action: "react", peerId: bob, messageId: item.id, emoji: "👍" })).toBeNull();
    await changeChatMessage(bob, { action: "react", peerId: alice, messageId: item.id, emoji: "👍" });
    await changeChatMessage(bob, { action: "react", peerId: alice, messageId: item.id, emoji: "❤️" });
    expect((await getChatHistory(alice, bob))?.messages.find((m) => m.id === item.id)?.reactions).toEqual([{ memberId: bob, emoji: "❤️" }]);
    await changeChatMessage(bob, { action: "react", peerId: alice, messageId: item.id, emoji: null });
    expect((await getChatHistory(alice, bob))?.messages.find((m) => m.id === item.id)?.reactions).toEqual([]);
  });

  it("revokes conversation access after a team change", async () => {
    await prisma.user.update({ where: { id: bob }, data: { teamId: otherTeam } });
    try {
      expect(await getChatHistory(alice, bob)).toBeNull();
      expect(await getChatHistory(bob, alice)).toBeNull();
      expect(await sendChatMessage(alice, { peerId: bob, body: "blocked" })).toBeNull();
    } finally {
      await prisma.user.update({ where: { id: bob }, data: { teamId: team } });
    }
  });
});
