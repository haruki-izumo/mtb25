import { describe, expect, it } from "vitest";
import { assertSafeDemoSeed } from "./demo-seed-safety";

const local = "postgresql://dev@localhost:5432/interview_manager?schema=public";
const optedIn = { DATABASE_URL: local, ALLOW_DEMO_SEED: "1" };

describe("demo seed safety", () => {
  it("allows explicit opt-in for the local demo database", () => {
    expect(() => assertSafeDemoSeed(optedIn)).not.toThrow();
  });

  it.each([
    {},
    { DATABASE_URL: local },
    { ...optedIn, NODE_ENV: "production" },
    { ...optedIn, RENDER: "true" },
    { ...optedIn, RENDER_SERVICE_ID: "srv-demo" },
    { ...optedIn, DATABASE_URL: local.replace("localhost", "db.example.com") },
    { ...optedIn, DATABASE_URL: local.replace("interview_manager", "production") },
    { ...optedIn, DATABASE_URL: local + "&host=db.example.com" },
    { ...optedIn, DATABASE_URL: local + "&schema=other" },
    { ...optedIn, DATABASE_URL: "invalid" },
  ])("rejects unsafe configuration %#", (env) => {
    expect(() => assertSafeDemoSeed(env)).toThrow();
  });

  it("does not include database credentials in errors", () => {
    expect(() =>
      assertSafeDemoSeed({ ...optedIn, DATABASE_URL: "postgresql://dev:secret@remote/interview_manager" }),
    ).toThrow(/^Demo seed requires a loopback/);
  });
});
