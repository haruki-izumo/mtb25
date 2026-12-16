import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { changeGroupChat, createChatGroup, getGroupChatHistory, getGroupChatInbox, getGroupMembers, searchGroupChat, sendGroupChatMessage } from "./group-chat";
import { getChatHistory, sendChatMessage } from "./member-chat";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasourceUrl: process.env.CHAT_TEST_DATABASE_URL || "postgresql://test:test@127.0.0.1:1/unused" }) };
});

describe.skipIf(!process.env.CHAT_TEST_DATABASE_URL)("private group chat", () => {
  const prefix = "group_test_" + crypto.randomUUID();
  const teamId = prefix + "_team";
  const otherTeam = prefix + "_other";
  const [owner, bob, cara, later, outsider, interviewer] = ["A","B","C","D","E","F"].map(k => prefix + "_" + k);
  const users = [owner, bob, cara, later, outsider, interviewer];
  let groupId: string;
  let allowedMessage: string;

  beforeAll(async () => {
    const url = new URL(process.env.CHAT_TEST_DATABASE_URL!);
    if (!["127.0.0.1", "localhost"].includes(url.hostname) || !url.pathname.endsWith("_chat_test")) {
      throw new Error("Group chat tests require a dedicated loopback database ending in _chat_test.");
    }
    await prisma.team.createMany({ data: [{ id: teamId, name: "Group fixture" }, { id: otherTeam, name: "Other group fixture" }] });
    await prisma.user.createMany({ data: users.map(id => ({
      id, name: id, email: id + "@example.invalid", passwordHash: "fixture-not-a-password",
      teamId: id === outsider ? otherTeam : teamId,
      role: id === interviewer ? "INTERVIEWER" : "MEMBER",
    })) });
  });

  afterAll(async () => {
    const url = new URL(process.env.CHAT_TEST_DATABASE_URL!);
    if (["127.0.0.1", "localhost"].includes(url.hostname) && url.pathname.endsWith("_chat_test")) {
      await prisma.chatGroup.deleteMany({ where: { teamId } });
      await prisma.user.deleteMany({ where: { id: { in: users } } });
      await prisma.team.deleteMany({ where: { id: { in: [teamId, otherTeam] } } });
    }
    await prisma.$disconnect();
  });

  it("only creates private groups with at least two eligible teammates", async () => {
    expect(await createChatGroup(owner, { action: "create", name: "Invalid", userIds: [bob] })).toBeNull();
    expect(await createChatGroup(owner, { action: "create", name: "Invalid", userIds: [bob, outsider] })).toBeNull();
    expect(await createChatGroup(owner, { action: "create", name: "Invalid", userIds: [bob, interviewer] })).toBeNull();
    groupId = (await createChatGroup(owner, { action: "create", name: "Fixture group", userIds: [bob, cara] }))!.id;
    expect((await getGroupMembers(bob, groupId))?.members.map((m) => m.id)).toEqual([owner, bob, cara]);
    expect(await getGroupMembers(later, groupId)).toBeNull();
    expect(await getGroupChatInbox(outsider)).toEqual([]);
  });

  it("delivers messages only to members and keeps direct threads separate", async () => {
    const group = (await sendGroupChatMessage(owner, { groupId, body: "Group only" }))!;
    const direct = (await sendChatMessage(owner, { peerId: bob, body: "Direct only" }))!;
    for (const id of [owner, bob, cara]) expect((await getGroupChatHistory(id, groupId))?.messages.map(m => m.id)).toEqual([group.id]);
    expect((await getChatHistory(bob, owner))?.messages.map(m => m.id)).toEqual([direct.id]);
    expect(await getGroupChatHistory(later, groupId)).toBeNull();
    expect(await sendGroupChatMessage(later, { groupId, body: "No access" })).toBeNull();
    expect(await searchGroupChat(outsider, groupId, "Group")).toBeNull();
    expect(await sendGroupChatMessage(bob, { groupId, body: "Wrong thread", replyToId: direct.id })).toBeNull();
    expect(await getGroupChatHistory(bob, groupId, direct.id)).toBeNull();
    expect((await getGroupChatInbox(bob))[0].unread).toBe(1);
    expect(await changeGroupChat(bob, { groupId, action: "read", messageId: group.id })).not.toBeNull();
    expect((await getGroupChatInbox(bob))[0].unread).toBe(0);
    expect((await getGroupChatInbox(cara))[0].unread).toBe(1);
  });

  it("restricts invites and does not expose older messages or reply quotes to new members", async () => {
    const prior = (await getGroupChatHistory(owner, groupId))!.messages[0];
    expect(await changeGroupChat(bob, { groupId, action: "invite", userIds: [later] })).toBeNull();
    expect(await changeGroupChat(owner, { groupId, action: "invite", userIds: [outsider] })).toBeNull();
    expect(await changeGroupChat(owner, { groupId, action: "invite", userIds: [later] })).not.toBeNull();
    expect((await getGroupChatHistory(later, groupId))?.messages).toEqual([]);
    const msg = (await sendGroupChatMessage(owner, { groupId, body: "New visible message", replyToId: prior.id }))!;
    allowedMessage = msg.id;
    expect((await getGroupChatHistory(later, groupId))?.messages).toMatchObject([{ id: msg.id, replyTo: null }]);
    expect(await searchGroupChat(later, groupId, "Group only")).toEqual([]);
    expect(await getGroupChatHistory(later, groupId, prior.id)).toBeNull();
  });

  it("limits mutation to authorized participants and revokes access after leaving", async () => {
    expect(await changeGroupChat(bob, { groupId, action: "delete", messageId: allowedMessage })).toBeNull();
    expect(await changeGroupChat(bob, { groupId, action: "react", messageId: allowedMessage, emoji: "👍" })).not.toBeNull();
    expect(await changeGroupChat(cara, { groupId, action: "leave" })).not.toBeNull();
    expect(await getGroupChatHistory(cara, groupId)).toBeNull();
    expect(await getGroupChatInbox(cara)).toEqual([]);
    expect(await changeGroupChat(cara, { groupId, action: "react", messageId: allowedMessage, emoji: "👍" })).toBeNull();
    expect(await changeGroupChat(owner, { groupId, action: "leave" })).not.toBeNull();
    expect((await getGroupMembers(bob, groupId))?.canManage).toBe(true);
  });
});
