import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AgentSession } from "../../src/core/session.js";

describe("session cost", () => {
  let cwd: string;
  let home: string | undefined;

  beforeEach(async () => {
    cwd = await mkdtemp(path.join(tmpdir(), "finanfa-cost-"));
    home = process.env.HOME;
    process.env.HOME = cwd;
  });

  afterEach(async () => {
    process.env.HOME = home;
    await rm(cwd, { recursive: true, force: true });
  });

  it("keeps what earlier calls cost when the model changes", () => {
    const session = new AgentSession({ cwd, model: "claude-sonnet-5", systemPrompt: "sys" });
    session.recordUsage(1_000_000, 0);
    session.model = "a-local-model";
    session.recordUsage(1_000_000, 0);

    expect(session.costUsd).toBe(3);
  });

  it("survives a resume", async () => {
    const session = new AgentSession({ cwd, model: "claude-sonnet-5", systemPrompt: "sys" });
    session.recordUsage(1_000_000, 0);
    session.addCost(0.5);
    await session.persist();

    const resumed = await AgentSession.resume(cwd, session.id, "sys");

    expect(resumed.costUsd).toBe(3.5);
  });
});
