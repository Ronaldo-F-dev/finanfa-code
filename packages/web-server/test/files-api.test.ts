import { describe, expect, it, beforeAll, afterAll } from "vitest";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { createTempProject, killWebServer, spawnWebServer } from "./support/spawn-server.js";

describe("web-server /api/files (real subprocess, real project directory)", () => {
  let projectDir: string;
  let homeDir: string;
  let child: ChildProcessWithoutNullStreams | undefined;
  let port: number;

  beforeAll(async () => {
    ({ projectDir, homeDir } = await createTempProject("files"));
    await mkdir(path.join(projectDir, "src"));
    await writeFile(path.join(projectDir, "src", "app.ts"), "");
    await writeFile(path.join(projectDir, "notes.md"), "");
    ({ child, port } = await spawnWebServer(projectDir, homeDir));
  }, 30_000);

  afterAll(async () => {
    killWebServer(child);
    await rm(projectDir, { recursive: true, force: true });
    await rm(homeDir, { recursive: true, force: true });
  });

  const search = async (query: string) => {
    const res = await fetch(`http://localhost:${port}/api/files?q=${encodeURIComponent(query)}`);
    return ((await res.json()) as { files: string[] }).files;
  };

  it("returns the project files matching the query", async () => {
    expect(await search("app")).toEqual(["src/app.ts"]);
  });

  it("returns nothing for a query no file matches", async () => {
    expect(await search("zzz")).toEqual([]);
  });

  it("refuses an unknown project instead of listing the default workspace", async () => {
    const res = await fetch(`http://localhost:${port}/api/files?q=app&project=${encodeURIComponent("../..")}`);
    expect(res.status).toBe(404);
  });
});
