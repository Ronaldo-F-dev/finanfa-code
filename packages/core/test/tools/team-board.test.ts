import { describe, expect, it } from "vitest";
import { TeamBoard } from "../../src/core/team-board.js";
import { createTeamBoardTool } from "../../src/tools/builtin/team-board.js";

const ctx = { cwd: "/tmp", sessionId: "parent", signal: new AbortController().signal };

describe("team_board tool", () => {
  it("is safe, and refuses an incomplete call", async () => {
    const tool = createTeamBoardTool(() => new TeamBoard(), "lead");
    expect(tool.riskLevel).toBe("safe");
    expect((await tool.handler({ action: "done" }, ctx)).isError).toBe(true);
  });
});
