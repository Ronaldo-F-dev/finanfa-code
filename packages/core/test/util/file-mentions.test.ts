import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { applyMention, findMention, listProjectFiles, rankFiles } from "../../src/util/file-mentions.js";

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

describe("rankFiles", () => {
  const files = ["docs/approval.md", "src/app.ts", "app.json", "src/a/p/p.ts", "src/loop.ts"];

  it("puts file name prefixes first, then path matches, then scattered letters", () => {
    expect(rankFiles(files, "APP")).toEqual(["app.json", "src/app.ts", "docs/approval.md", "src/a/p/p.ts"]);
  });

  it("lists the shallowest files for an empty query, up to the limit", () => {
    expect(rankFiles(files, "", 2)).toEqual(["app.json", "src/app.ts"]);
  });

  it("returns nothing when no file matches", () => {
    expect(rankFiles(files, "zzz")).toEqual([]);
  });
});

describe("findMention / applyMention", () => {
  it("finds the mention being typed", () => {
    expect(findMention("@")).toEqual({ start: 0, query: "" });
    expect(findMention("explain @src/ap")).toEqual({ start: 8, query: "src/ap" });
  });

  it("ignores email addresses and finished mentions", () => {
    expect(findMention("write to me@example.com")).toBeUndefined();
    expect(findMention("explain @src/app.ts ")).toBeUndefined();
  });

  it("replaces the mention with the path, quoting one with spaces", () => {
    const mention = findMention("read @no")!;
    expect(applyMention("read @no", mention, "notes.md")).toBe("read @notes.md ");
    expect(applyMention("read @no", mention, "my notes.md")).toBe('read @"my notes.md" ');
  });
});
