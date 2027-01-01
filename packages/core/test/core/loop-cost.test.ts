import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runTurn } from "../../src/core/loop.js";
import { AgentSession } from "../../src/core/session.js";
import type { LlmProvider, StreamTurnResult } from "../../src/core/types.js";
import { DEFAULT_PERMISSION_CONFIG } from "../../src/permissions/config.js";
import { PermissionManager } from "../../src/permissions/manager.js";
import { ToolRegistry } from "../../src/tools/registry.js";
import type { UIAdapter } from "../../src/ui/adapter.js";

function makeStubUi(): UIAdapter {
  return {
    writeAssistantDelta: vi.fn(),
    endAssistantMessage: vi.fn(),
    writeBanner: vi.fn(),
    writeSystem: vi.fn(),
    writeError: vi.fn(),
    setStatus: vi.fn(),
    getStatus: vi.fn().mockReturnValue(undefined),
    setCommands: vi.fn(),
    setBusy: vi.fn(),
    askUser: vi.fn().mockResolvedValue(""),
    close: vi.fn(),
  };
}

/** Every call costs $3 on claude-sonnet-5. */
function reply(content: string, toolName?: string): StreamTurnResult {
  return {
    assistantMessage: { role: "assistant", content, toolCalls: toolName ? [{ id: toolName, name: toolName, input: {} }] : undefined },
    usage: { inputTokens: 1_000_000, outputTokens: 0 },
    stopReason: toolName ? "tool_use" : "end_turn",
  };
}

function scripted(...replies: StreamTurnResult[]): LlmProvider & { calls: number } {
  return {
    calls: 0,
    async streamTurn() {
      return replies[this.calls++] ?? reply("done");
    },
  };
}

describe("runTurn: cost", () => {
  let cwd: string;
  let home: string | undefined;
  const ui = makeStubUi();
  const permissions = new PermissionManager({ config: DEFAULT_PERMISSION_CONFIG, ui, yolo: true });
  const newSession = () => new AgentSession({ cwd, model: "claude-sonnet-5", systemPrompt: "sys" });

  beforeEach(async () => {
    cwd = await mkdtemp(path.join(tmpdir(), "finanfa-loop-cost-"));
    home = process.env.HOME;
    process.env.HOME = cwd;
    vi.mocked(ui.writeSystem).mockClear();
  });

  afterEach(async () => {
    process.env.HOME = home;
    await rm(cwd, { recursive: true, force: true });
  });

  const setCap = async (dir: string, maxSessionCostUsd: number | string) => {
    await mkdir(path.join(dir, ".finanfa-code"), { recursive: true });
    await writeFile(path.join(dir, ".finanfa-code", "config.json"), JSON.stringify({ maxSessionCostUsd }));
  };

  /** A tool the model can call for ever: only the limit ends the turn. */
  function loopingTools() {
    const tools = new ToolRegistry();
    tools.register({ name: "again", description: "no-op", riskLevel: "safe", inputSchema: { type: "object" }, handler: async () => ({ content: "ok", isError: false }) });
    return tools;
  }

  it("warns near the limit, then stops before the next call", async () => {
    await setCap(cwd, "7");
    const session = newSession();
    // Different arguments each time, or the repetition guard would stop first.
    const again = (n: number) => {
      const result = reply("", "again");
      result.assistantMessage.toolCalls![0]!.input = { n };
      return result;
    };
    const provider = scripted(again(1), again(2), again(3), again(4));

    await runTurn(session, provider, ui, loopingTools(), permissions, "go");

    expect(provider.calls).toBe(3);
    expect(ui.writeSystem).toHaveBeenCalledWith(expect.stringContaining("spent $6.00 of its $7.00 limit"));
    expect(session.messages.at(-1)).toMatchObject({ role: "assistant", content: expect.stringContaining("(stopped: this session has spent $9.00") });
  });

  it("makes no call at all once the limit is reached", async () => {
    await setCap(cwd, 1);
    const session = newSession();
    session.addCost(2);
    const provider = scripted();

    await runTurn(session, provider, ui, new ToolRegistry(), permissions, "go");

    expect(provider.calls).toBe(0);
  });

  it("doesn't let a project raise the user's own limit", async () => {
    const userHome = path.join(cwd, "home");
    process.env.HOME = userHome;
    await setCap(userHome, 1);
    await setCap(cwd, 100);
    const session = newSession();
    session.addCost(2);
    const provider = scripted();

    await runTurn(session, provider, ui, new ToolRegistry(), permissions, "go");

    expect(provider.calls).toBe(0);
  });

  it("says once that a model without a known price isn't covered", async () => {
    await setCap(cwd, 1);
    const session = newSession();
    session.model = "a-local-model";

    await runTurn(session, scripted(), ui, new ToolRegistry(), permissions, "one");
    await runTurn(session, scripted(), ui, new ToolRegistry(), permissions, "two");

    expect(vi.mocked(ui.writeSystem).mock.calls.filter(([text]) => text.includes("price is unknown"))).toHaveLength(1);
  });

  it("adds what a sub-agent spends to the session that started it", async () => {
    const session = newSession();
    const tools = new ToolRegistry();
    tools.register({
      name: "delegate",
      description: "runs a sub-agent",
      riskLevel: "safe",
      inputSchema: { type: "object" },
      async handler() {
        await runTurn(newSession(), scripted(reply("sub")), ui, new ToolRegistry(), permissions, "help");
        return { content: "ok", isError: false };
      },
    });

    await runTurn(session, scripted(reply("", "delegate"), reply("done")), ui, tools, permissions, "go");

    expect(session.costUsd).toBe(9);
  });
});
