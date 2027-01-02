import { describe, expect, it } from "vitest";
import { TeamBoard } from "../../src/core/team-board.js";

describe("TeamBoard", () => {
  it("gives a task to one agent only, by id or by the same title", () => {
    const board = new TeamBoard();
    expect(board.claim("a", { title: "Read the parser" }).ok).toBe(true);
    expect(board.claim("b", { title: "  read the PARSER " })).toEqual({ ok: false, message: "a has task 1. Pick another." });
    expect(board.claim("b", { id: 1 }).ok).toBe(false);
    expect(board.done("b", 1, "x").ok).toBe(false);
    expect(board.done("a", 1, "it is recursive").ok).toBe(true);
    expect(board.claim("b", { id: 1 }).message).toContain("already done");
  });

  it("reopens what an agent leaves unfinished", () => {
    const board = new TeamBoard();
    board.add("lead", "Write the tests");
    board.claim("a", { id: 1 });
    board.release("a");
    expect(board.claim("b", { id: 1 }).ok).toBe(true);
  });

  it("shows each agent what others wrote since it last looked, once", () => {
    const board = new TeamBoard();
    board.note("a", "the config is in config.ts");
    board.note("b", "tests are slow");
    expect(board.news("b")).toEqual(["a note: the config is in config.ts"]);
    expect(board.news("b")).toEqual([]);
  });

  it("survives a serialize/restore round trip", () => {
    const board = new TeamBoard();
    board.add("lead", "Write the tests");
    board.claim("a", { id: 1 });
    board.note("a", "found the bug");

    const restored = new TeamBoard();
    restored.restore(board.serialize());

    expect(restored.view("lead")).toBe(board.view("lead"));
  });
});
