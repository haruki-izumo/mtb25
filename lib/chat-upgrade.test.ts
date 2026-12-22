import { admitChatUpload, fitsChatStorageQuota, releaseChatUpload } from "./chat-upload-limits";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { changeChatMessage, getChatHistory, sendChatMessage } from "./member-chat";
import { changeGroupChat, createChatGroup, getGroupChatHistory, getGroupChatInbox, sendGroupChatMessage } from "./group-chat";
import { changeChatPin, listPinsForConversation, readChatWindow } from "./chat-navigation";
import { cleanChatAttachmentName, detectChatAttachmentType } from "./chat-attachment-policy";
import { getPrivateChatAttachment, storeChatAttachment } from "./chat-attachments";
import { forwardChatMessage } from "./chat-forward";
import { getChatMute, setChatMute } from "./chat-mute";
import { chatTypingSchema, readChatTyping, writeChatTyping } from "./chat-typing";
import { displayGroupMentions, resolveMentionIds } from "./chat-mention-text";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasourceUrl: process.env.CHAT_TEST_DATABASE_URL || "postgresql://test:test@127.0.0.1:1/unused" }) };
});

const png = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aDsQAAAAASUVORK5CYII=", "base64"));
const direct = (id: string) => ({ kind: "direct" as const, id });
const group = (id: string) => ({ kind: "group" as const, id });
const enc = (value: string) => new TextEncoder().encode(value);

describe("chat upgrade validation", () => {
  it("uses validated file bytes and a safe filename", () => {
    expect(detectChatAttachmentType(png)).toBe("image/png");
    expect(detectChatAttachmentType(enc("%PDF-1.7\nSynthetic fixture\n%%EOF\n"))).toBe("application/pdf");
    expect(detectChatAttachmentType(enc("plain text"))).toBeNull();
    expect(detectChatAttachmentType(png.slice(0, 15))).toBeNull();
    expect(cleanChatAttachmentName("folder\\screenshot.old", "image/png")).toBe("screenshot.png");
  });
  it("resolves eligible mentions without guessing between duplicate names or tagging self", () => {
    const members = [{ id: "alice", name: "Alice" }, { id: "bob", name: "Bob Doe" }, { id: "other", name: "Álex" }];
    expect(resolveMentionIds("@[Alice] @[ BOB DOE ] @[Bob Doe] @[A\u0301lex] @[stranger]", "alice", members)).toEqual(["bob","other"]);
    expect(resolveMentionIds("@[Bob Doe]", "alice", [...members, { id: "dup", name: "bob doe" }])).toEqual([]);
    expect(displayGroupMentions("Hi @[Bob Doe]!")).toBe("Hi @Bob Doe!");
    expect(chatTypingSchema.safeParse({ action:"typing", active:true, peerId:"peer", body:"never send draft" }).success).toBe(false);
  });
});

describe.skipIf(!process.env.CHAT_TEST_DATABASE_URL)("chat upgrades with PostgreSQL", () => {
  const prefix = "chat_upgrade_" + crypto.randomUUID();
  const teamId = prefix + "_team", outsideTeam = prefix + "_outside";
  const [a,b,c,later,outside] = ["A","B","C","Later","Outside"].map(k => prefix + "_" + k);
  const users = [a,b,c,later,outside];
  const url = new URL(process.env.CHAT_TEST_DATABASE_URL || "postgresql://test:test@127.0.0.1:1/unused");
  const fixture = ["127.0.0.1","localhost"].includes(url.hostname) && url.pathname.endsWith("_chat_test");
  let g: string;
  beforeAll(async () => {
    if (!fixture) throw new Error("Chat integration tests require a dedicated loopback database ending in _chat_test.");
    await prisma.team.createMany({ data: [{ id: teamId, name:"Upgrade test" }, { id: outsideTeam, name:"Separate team" }] });
    await prisma.user.createMany({ data: users.map((id,index) => ({
      id, teamId: id===outside ? outsideTeam : teamId, name: ["Alice","Bob Smith","Cara","Later","Outside"][index],
      email: id + "@example.invalid", passwordHash: "fixture-not-a-password", role: "MEMBER",
    })) });
    g=(await createChatGroup(a,{action:"create",name:"Upgrade group",userIds:[b,c]}))!.id;
  });
  afterAll(async () => {
    if(fixture){
      await prisma.chatGroup.deleteMany({ where:{teamId} });
      await prisma.user.deleteMany({ where:{id:{in:users}} });
      await prisma.team.deleteMany({ where:{id:{in:[teamId,outsideTeam]}} });
    }
    await prisma.$disconnect();
  });

  it("pins and jumps only inside the authorized conversation", async () => {
    const old=(await sendChatMessage(b,{peerId:a,body:"Shared instructions"}))!;
    await prisma.chatMessage.createMany({data:Array.from({length:55},(_,i)=>({
      senderId:a,recipientId:b,body:"Newer message "+i,createdAt:new Date(Date.now()+i+2000),
    }))});
    expect((await getChatHistory(a,b))?.messages.some(m=>m.id===old.id)).toBe(false);
    expect(await changeChatPin(a,{target:direct(b),messageId:old.id,pinned:true})).toMatchObject({pinnedAt:expect.any(Date)});
    expect(await listPinsForConversation(b,direct(a))).toEqual([{id:old.id,preview:old.body}]);
    expect((await readChatWindow(a,direct(b),old.id))?.messages.map(m=>m.id)).toContain(old.id);
    expect(await readChatWindow(c,direct(a),old.id)).toBeNull();
    expect(await changeChatPin(c,{target:direct(a),messageId:old.id,pinned:false})).toBeNull();
    const groupMsg=(await sendGroupChatMessage(a,{groupId:g,body:"Group instructions"}))!;
    expect(await changeChatPin(b,{target:group(g),messageId:groupMsg.id,pinned:true})).toBeNull();
    expect(await changeChatPin(a,{target:group(g),messageId:groupMsg.id,pinned:true})).not.toBeNull();
    expect(await listPinsForConversation(c,group(g))).toEqual([{id:groupMsg.id,preview:groupMsg.body}]);
    await changeGroupChat(a,{groupId:g,action:"delete",messageId:groupMsg.id});
    expect(await listPinsForConversation(c,group(g))).toEqual([]);
    expect(await readChatWindow(c,group(g),groupMsg.id)).toBeNull();
  });

  it("admits one upload per member and counts attempts before uploads complete", async () => {
    const now = new Date();
    const lease = (await admitChatUpload(a, teamId, now))!;
    expect(lease).toBeTruthy();
    expect(await admitChatUpload(a, teamId, now)).toBeNull();
    await releaseChatUpload(a, "stale");
    expect(await admitChatUpload(a, teamId, now)).toBeNull();
    await releaseChatUpload(a, lease);
    for (let i=0; i<5; i++) {
      const next = (await admitChatUpload(a, teamId, now))!;
      expect(next).toBeTruthy();
      await releaseChatUpload(a, next);
    }
    expect(await admitChatUpload(a, teamId, now)).toBeNull();
    expect(await admitChatUpload(a, teamId, new Date(+now + 60_001))).toBeTruthy();
  });

  it("keeps attachments private, excludes pre-join history, and removes bytes on deletion", async () => {
    const sent=await storeChatAttachment(a,direct(b),"fixture.png","image/png",png);
    if(sent.status!=="sent" || !sent.message.attachment) throw Error("missing fixture");
    const id=sent.message.attachment.id;
    expect(await getPrivateChatAttachment(b,id)).toMatchObject({contents:png});
    expect(await fitsChatStorageQuota(prisma,a,teamId,1,{owner:png.length,team:png.length})).toBe(false);
    expect(await getPrivateChatAttachment(c,id)).toBeNull();
    expect(await getPrivateChatAttachment(outside,id)).toBeNull();
    expect(await storeChatAttachment(a,direct(outside),"fixture.png","image/png",png)).toEqual({status:"unavailable"});
    expect((await readChatWindow(b,direct(a),sent.message.id))?.messages.find(m=>m.id===sent.message.id)?.attachment).not.toHaveProperty("contents");
    expect(await forwardChatMessage(a,{action:"forward",from:direct(b),to:group(g),messageId:sent.message.id,expectedBody:"fixture.png"})).toBeNull();
    await changeChatMessage(a,{peerId:b,messageId:sent.message.id,action:"delete"});
    expect(await getPrivateChatAttachment(b,id)).toBeNull();
    expect(await prisma.chatAttachment.findUnique({where:{id}})).toBeNull();
    expect(await fitsChatStorageQuota(prisma,a,teamId,1,{owner:png.length,team:png.length})).toBe(true);

    const grouped=await storeChatAttachment(a,group(g),"private.png","image/png",png);
    if(grouped.status!=="sent" || !grouped.message.attachment) throw Error("missing group fixture");
    await new Promise(resolve=>setTimeout(resolve,10));
    await changeGroupChat(a,{action:"invite",groupId:g,userIds:[later]});
    expect(await getPrivateChatAttachment(later,grouped.message.attachment.id)).toBeNull();
    expect((await getGroupChatHistory(later,g))?.messages.some(m => m.id === grouped.message.id)).toBe(false);
    expect(await readChatWindow(later,group(g),grouped.message.id)).toBeNull();
    expect(await getPrivateChatAttachment(b,grouped.message.attachment.id)).not.toBeNull();
  });

  it("resolves current team mentions and isolates mute and typing preferences", async () => {
    const mention=await sendGroupChatMessage(a,{groupId:g,body:"@[Bob Smith] please review @[Outside] @[Alice]"});
    expect(mention?.mentionedUserIds).toEqual([b]);
    expect((await getGroupChatInbox(b)).find(chat=>chat.id===g)?.mentionUnread).toBe(1);
    expect((await getGroupChatInbox(c)).find(chat=>chat.id===g)?.mentionUnread).toBe(0);
    await changeGroupChat(b,{action:"read",groupId:g,messageId:mention!.id});
    expect((await getGroupChatInbox(b)).find(chat=>chat.id===g)?.mentionUnread).toBe(0);
    expect(await setChatMute(b,group(g),true)).toBe(true);
    expect(await getChatMute(a,group(g))).toBe(false);
    expect(await setChatMute(outside,group(g),true)).toBeNull();
    expect(await getChatMute(b,group(g))).toBe(true);
    expect(await setChatMute(b,group(g),false)).toBe(false);
    await writeChatTyping(a,{action:"typing",active:true,peerId:b});
    expect(await readChatTyping(b,a,false)).toBeGreaterThan(0);
    expect(await readChatTyping(c,a,false)).toBe(0);
    await writeChatTyping(a,{action:"typing",active:true,groupId:g});
    expect(await readChatTyping(b,a,false)).toBe(0);
    expect(await readChatTyping(b,g,true)).toBeGreaterThan(0);
    expect(await readChatTyping(a,g,true)).toBe(0);
    expect(await readChatTyping(outside,g,true)).toBe(0);
    await writeChatTyping(a,{action:"typing",active:false,groupId:g});
    expect(await readChatTyping(b,g,true)).toBe(0);
  });
});
