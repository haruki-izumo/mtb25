import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { claimResumeForProfile, readApplicationStoredFile, readAuthorizedStoredFile, saveStoredFile, validNewResumeUrl } from "./file-storage";
import { safeLoginCallback } from "./login-callback";
import { consumeLoginAttempt, trustedLoginIp } from "./login-throttle";
import { requireExtensionUser, revokePresentedExtensionToken, signExtensionToken } from "./rb5/auth-jwt";
import { getTeamAdminScope, requireTeamAdminScope } from "./team-admin-scope";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasourceUrl: process.env.CHAT_TEST_DATABASE_URL || "postgresql://test:test@127.0.0.1:1/unused" }) };
});

describe("security input policy", () => {
  it("only accepts intended login destinations and resume sources", () => {
    expect(safeLoginCallback("/availability?week=next#top")).toBe("/availability?week=next#top");
    expect(safeLoginCallback("https://example.test/guide")).toBe("/");
    expect(validNewResumeUrl("https://example.test/resume.pdf")).toBe(true);
    expect(validNewResumeUrl("/files/doc_1/resume.pdf")).toBe(true);
    expect(validNewResumeUrl("/uploads/resumes/old.pdf")).toBe(false);
  });

  it("does not trust unsolicited proxy headers", () => {
    const headers = new Headers({ "x-example-client-ip": "203.0.113.8", "x-forwarded-for": "203.0.113.9" });
    expect(trustedLoginIp(headers, "")).toBeNull();
    expect(trustedLoginIp(headers, "x-example-client-ip")).toBe("203.0.113.8");
  });
});

describe.skipIf(!process.env.CHAT_TEST_DATABASE_URL)("file and authentication integration", () => {
  const prefix = "hardening_" + crypto.randomUUID();
  const id = (v: string) => prefix + "_" + v;
  const [a,b,c,interviewer] = ["a","b","c","i"].map(id);
  const aUser = { id: a, role: "MEMBER" as const };
  const bUser = { id: b, role: "MEMBER" as const };
  const iUser = { id: interviewer, role: "INTERVIEWER" as const };
  const teamId = id("team"), otherTeamId = id("team2");
  const profile = id("profile");
  const outsideProfile = id("other");
  const application = id("app");
  const fileId = (url: string) => url.split("/")[2];
  const fixture = new URL(process.env.CHAT_TEST_DATABASE_URL || "postgresql://test:test@127.0.0.1:1/unused");
  const isFixture = ["127.0.0.1", "localhost"].includes(fixture.hostname) && fixture.pathname.endsWith("_chat_test");
  const bytes = Buffer.from("%PDF-1.6 synthetic test fixture");

  beforeAll(async () => {
    if (!isFixture) throw new Error("Security integration tests require a dedicated loopback database ending in _chat_test.");
    await prisma.team.createMany({ data: [{ id: teamId, name: "Fixture Team" }, { id: otherTeamId, name: "Separate Org" }] });
    await prisma.user.createMany({ data: [a,b,c,interviewer].map((uid) => ({
      id: uid, name: uid, email: uid + "@example.test", role: uid === interviewer ? "INTERVIEWER" : uid === c ? "ADMIN" : "MEMBER",
      teamId: uid === c ? otherTeamId : teamId, passwordHash: "fixture-not-a-password",
    })) });
    const data = (uid: string) => ({ id: uid, code: uid, displayName: "Candidate", fullName: "Synthetic Candidate",
      email: uid + "@example.test", country: "US", timezone: "UTC" });
    await prisma.profile.create({ data: { ...data(profile), interviewerId: interviewer, assignedMembers: { connect: [{ id: a }, { id: b }] } } });
    await prisma.profile.create({ data: data(outsideProfile) });
    await prisma.application.create({ data: { id: application, ownerId: a, profileId: profile, company: "Synthetic", jobTitle: "Fixture" } });
    vi.stubEnv("EXTENSION_JWT_SECRET", "fixture-only-session-configuration-not-production");
  });

  afterAll(async () => {
    if (isFixture) {
      await prisma.storedFile.deleteMany({ where: { OR: [{ uploaderId: a }, { scopeId: application }] } });
      await prisma.profile.deleteMany({ where: { id: { in: [profile, outsideProfile] } } });
      await prisma.user.deleteMany({ where: { id: { in: [a,b,c,interviewer] } } });
      await prisma.team.deleteMany({ where: { id: { in: [teamId,otherTeamId] } } });
    }
    await prisma.$disconnect();
    vi.unstubAllEnvs();
  });

  it("authorizes uploads by owner, then linked records, and hides detached PDFs", async () => {
    const url = await saveStoredFile({ fileName:"fixture.pdf", data: bytes, scope: { kind:"pending", uploaderId:a } });
    expect(await readAuthorizedStoredFile(fileId(url), aUser)).not.toBeNull();
    expect(await readAuthorizedStoredFile(fileId(url), bUser)).toBeNull();
    expect(await claimResumeForProfile(prisma,url,b,profile)).toBe(false);
    await prisma.$transaction(async tx => {
      expect(await claimResumeForProfile(tx,url,a,profile)).toBe(true);
      await tx.profile.update({ where:{id:profile},data:{resumeFileUrl:url} });
    });
    expect(await readAuthorizedStoredFile(fileId(url), bUser)).not.toBeNull();
    expect(await readAuthorizedStoredFile(fileId(url), iUser)).not.toBeNull();
    expect(await claimResumeForProfile(prisma,url,a,outsideProfile)).toBe(false);
    await prisma.profile.update({ where:{id:profile},data:{resumeFileUrl:null} });
    expect(await readAuthorizedStoredFile(fileId(url), aUser)).toBeNull();
  });

  it("scopes extension PDFs by both profile and owner permissions", async () => {
    const url = await saveStoredFile({ fileName:"fixture.pdf", data: bytes, scope: { kind:"application", uploaderId:a, id:application } });
    await prisma.application.update({ where:{id:application},data:{resumePdfUrl:url} });
    expect(await readApplicationStoredFile(url,application,aUser)).not.toBeNull();
    expect(await readApplicationStoredFile(url,application,bUser)).toBeNull();
    expect(await readApplicationStoredFile(url,application,iUser)).toBeNull();
    expect(await readApplicationStoredFile(url,"unavailable",aUser)).toBeNull();
  });

  it("shares the sign-in quota across normalized account inputs", async () => {
    const mail = id("login") + "@example.test";
    const headers = new Headers();
    const now = new Date();
    for(let n=0;n<10;n++) expect(await consumeLoginAttempt(n % 2 ? mail.toUpperCase() : mail,headers,now)).toBe(true);
    expect(await consumeLoginAttempt(mail,headers,now)).toBe(false);
    expect(await consumeLoginAttempt(mail,headers,new Date(+now + 600_001))).toBe(true);
  });

  it("enforces current roles and version, and revokes only the presented extension session on logout", async () => {
    const user = {uid:b,email:b+"@example.test",name:"B",role:"MEMBER" as const,sessionVersion:0};
    const requestFor = (token: string) => new Request("https://example.test", {headers: {Authorization: "Bearer " + token}});
    const old = requestFor(signExtensionToken(user));
    await expect(requireExtensionUser(old)).resolves.toMatchObject({uid:b});
    await prisma.user.update({where:{id:b},data:{role:"INTERVIEWER"}});
    await expect(requireExtensionUser(old)).rejects.toMatchObject({status:403});
    await prisma.user.update({where:{id:b},data:{role:"MEMBER",sessionVersion:{increment:1}}});
    await expect(requireExtensionUser(old)).rejects.toMatchObject({status:401});
    const first = requestFor(signExtensionToken({...user,sessionVersion:1}));
    const second = requestFor(signExtensionToken({...user,sessionVersion:1}));
    await revokePresentedExtensionToken(first);
    await expect(requireExtensionUser(first)).rejects.toMatchObject({status:401});
    await expect(requireExtensionUser(second)).resolves.toMatchObject({uid:b});
  });

  it("scopes team admins to their own team and prohibits tenantless profile assignments when teams share an installation", async () => {
    expect(await getTeamAdminScope(prisma,c)).toMatchObject({teamId:otherTeamId,role:"ADMIN",canAssignProfiles:false});
    await expect(requireTeamAdminScope(prisma,a)).rejects.toThrow("You do not manage this team");
  });
});
