import { beforeEach, describe, expect, it } from "vitest";
import { AgentSession } from "../../src/core/session.js";
import { useTempHome } from "../helpers/temp-home.js";

describe("session cost", () => {
  const tempHome = useTempHome();
  let cwd: string;

  beforeEach(() => {
    cwd = tempHome();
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
