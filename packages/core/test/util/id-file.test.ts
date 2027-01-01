import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AgentSession, sessionDir } from "../../src/core/session.js";
import { loadWorkflowState } from "../../src/core/workflow.js";
import { jsonFileIn, UnsafeIdError } from "../../src/util/id-file.js";

describe("jsonFileIn", () => {
  it.each(["6f1c2d9e-aaaa", "whatsapp:+2290000000", "matrix:!room:server.org", "telegram:-100:main"])("accepts %s", (id) => {
    expect(jsonFileIn("/sessions", id)).toBe(path.join("/sessions", `${id}.json`));
  });

  it.each(["../config", "../../config", "a/b", "..\\config", "/etc/passwd"])("refuses %s", (id) => {
    expect(() => jsonFileIn("/sessions", id)).toThrow(UnsafeIdError);
  });
});

describe("ids that try to leave the sessions directory", () => {
  let cwd: string;
  let home: string | undefined;
  let victim: string;
  let traversal: string;

  beforeEach(async () => {
    cwd = await mkdtemp(path.join(tmpdir(), "finanfa-id-file-"));
    home = process.env.HOME;
    process.env.HOME = cwd;
    victim = path.join(cwd, "victim.json");
    await writeFile(victim, JSON.stringify({ id: "victim", cwd, model: "m", messages: [], usage: { inputTokens: 0, outputTokens: 0 }, ownerUser: "someone" }));
    await mkdir(sessionDir(cwd), { recursive: true });
    traversal = path.relative(sessionDir(cwd), victim).replace(/\.json$/, "");
  });

  afterEach(async () => {
    process.env.HOME = home;
    await rm(cwd, { recursive: true, force: true });
  });

  it("can't delete, resume or inspect a file outside it", async () => {
    await expect(AgentSession.delete(cwd, traversal)).rejects.toThrow(UnsafeIdError);
    await expect(AgentSession.resume(cwd, traversal, "sys")).rejects.toThrow(UnsafeIdError);
    expect(await AgentSession.ownerOf(cwd, traversal)).toBeUndefined();
    expect((await stat(victim)).isFile()).toBe(true);
  });

  it("can't load a workflow from outside it", async () => {
    expect(await loadWorkflowState(cwd, path.join("..", traversal))).toBeUndefined();
  });
});
