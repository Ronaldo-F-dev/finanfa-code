import { describe, expect, it } from "vitest";
import { TeamBoard } from "../../src/core/team-board.js";
import { createTeamBoardTool, withBoardNews } from "../../src/tools/builtin/team-board.js";
import { createTaskTool } from "../../src/tools/builtin/task.js";
import { ToolRegistry } from "../../src/tools/registry.js";
import { PermissionManager } from "../../src/permissions/manager.js";
import { DEFAULT_PERMISSION_CONFIG } from "../../src/permissions/config.js";
import type { LlmProvider, StreamTurnParams, StreamTurnResult, ToolDefinition } from "../../src/core/types.js";
import { makeStubUi } from "../helpers/stub-ui.js";

const ctx = { cwd: "/tmp", sessionId: "parent", signal: new AbortController().signal };

describe("team_board tool", () => {
  it("is safe, and refuses an incomplete call", async () => {
    const tool = createTeamBoardTool(new TeamBoard(), "lead");
    expect(tool.riskLevel).toBe("safe");
    expect((await tool.handler({ action: "done" }, ctx)).isError).toBe(true);
  });
});

describe("withBoardNews", () => {
  const stubTool: ToolDefinition = {
    name: "stub",
    description: "stub",
    riskLevel: "safe",
    inputSchema: { type: "object", properties: {} },
    async handler() {
      return { content: "stub ran", isError: false };
    },
  };

  it("appends news since the agent's last look to an unrelated tool's own result", async () => {
    const board = new TeamBoard();
    board.note("other", "found the bug");
    const wrapped = withBoardNews(stubTool, board, "me");

    expect((await wrapped.handler({}, ctx)).content).toBe("stub ran\n\nNew on the board:\nother note: found the bug");
    // Already shown once: a second call without anything new in between carries none.
    expect((await wrapped.handler({}, ctx)).content).toBe("stub ran");
  });

  it("leaves the result untouched when there's nothing new", async () => {
    const wrapped = withBoardNews(stubTool, new TeamBoard(), "me");
    expect((await wrapped.handler({}, ctx)).content).toBe("stub ran");
  });
});

/** Each sub-agent claims the same task, then answers with what the board told it. */
class ClaimingProvider implements LlmProvider {
  prompts: string[] = [];

  async streamTurn(params: StreamTurnParams): Promise<StreamTurnResult> {
    const usage = { inputTokens: 1, outputTokens: 1 };
    const last = params.messages.at(-1)!;
    if (last.role !== "tool") {
      this.prompts.push(last.content ?? "");
      const toolCalls = [{ id: "b1", name: "team_board", input: { action: "claim", text: "parser" } }];
      return { assistantMessage: { role: "assistant", content: "", toolCalls }, usage, stopReason: "tool_use" };
    }
    return { assistantMessage: { role: "assistant", content: last.results[0]!.content }, usage, stopReason: "end_turn" };
  }
}

describe("sub-agents and the board", () => {
  it("signs each sub-agent's claim, frees it when it ends, and briefs the next one", async () => {
    const board = new TeamBoard();
    const tools = new ToolRegistry();
    const ui = makeStubUi();
    const provider = new ClaimingProvider();
    const permissions = new PermissionManager({ config: DEFAULT_PERMISSION_CONFIG, ui, yolo: true });
    const task = createTaskTool({ provider, tools, permissions, ui, model: "m", cwd: "/tmp", board });
    tools.register(createTeamBoardTool(board, "lead"));

    expect((await task.handler({ prompt: "go", description: "first" }, ctx)).content).toContain("Task 1 is yours.");
    // The first one never marked it done, so the second can take it.
    expect((await task.handler({ prompt: "go", description: "second" }, ctx)).content).toContain("Task 1 is yours.");

    expect(provider.prompts[0]).toBe("go");
    expect(provider.prompts[1]).toContain("first#1 stopped without finishing task 1");
  });
});
