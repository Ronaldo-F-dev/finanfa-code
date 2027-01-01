import { mkdtemp, rm } from "node:fs/promises";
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
