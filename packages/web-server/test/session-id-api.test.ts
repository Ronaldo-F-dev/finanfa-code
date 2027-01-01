import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTempProject, killWebServer, spawnWebServer } from "./support/spawn-server.js";

describe("web-server DELETE /api/sessions/:id (real subprocess)", () => {
  let projectDir: string;
  let homeDir: string;
  let child: ChildProcessWithoutNullStreams | undefined;
  let port: number;

  beforeAll(async () => {
    ({ projectDir, homeDir } = await createTempProject("session-id"));
    await mkdir(path.join(homeDir, ".finanfa-code"), { recursive: true });
    ({ child, port } = await spawnWebServer(projectDir, homeDir));
  }, 30_000);

  afterAll(async () => {
    killWebServer(child);
    await rm(projectDir, { recursive: true, force: true });
    await rm(homeDir, { recursive: true, force: true });
  });

  it("refuses an id that climbs out of the sessions directory", async () => {
    const victim = path.join(homeDir, ".finanfa-code", "victim.json");
    await writeFile(victim, "{}");

    // From ~/.finanfa-code/sessions/<project>/, two levels up is ~/.finanfa-code/.
    const res = await fetch(`http://localhost:${port}/api/sessions/${encodeURIComponent("../../victim")}`, { method: "DELETE" });

    expect(res.status).toBe(400);
    expect((await stat(victim)).isFile()).toBe(true);
  });
});
