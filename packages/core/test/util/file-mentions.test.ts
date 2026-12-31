import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { listProjectFiles } from "../../src/util/file-mentions.js";

describe("listProjectFiles (real temp directory)", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "finanfa-mentions-"));
    await mkdir(path.join(dir, "src"));
    await mkdir(path.join(dir, "node_modules"));
    await writeFile(path.join(dir, "src", "app.ts"), "");
    await writeFile(path.join(dir, "node_modules", "dep.js"), "");
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("lists files outside git, without node_modules", async () => {
    expect(await listProjectFiles(dir)).toEqual(["src/app.ts"]);
  });

  it("respects .gitignore and drops deleted files in a git repository", async () => {
    await writeFile(path.join(dir, ".gitignore"), "node_modules/\nsecret.txt\n");
    await writeFile(path.join(dir, "secret.txt"), "");
    await writeFile(path.join(dir, "old.ts"), "");
    execFileSync("git", ["init", "-q"], { cwd: dir });
    execFileSync("git", ["add", "old.ts"], { cwd: dir });
    await rm(path.join(dir, "old.ts"));

    expect(await listProjectFiles(dir)).toEqual([".gitignore", "src/app.ts"]);
  });
});
