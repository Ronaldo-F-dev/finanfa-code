import { describe, expect, it, beforeAll, afterAll } from "vitest";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { rm } from "node:fs/promises";
import { createTempProject, spawnWebServer, killWebServer } from "./support/spawn-server.js";

describe("web-server request rate limit (real subprocess)", () => {
  let projectDir: string;
  let homeDir: string;
  let child: ChildProcessWithoutNullStreams;
  let port: number;

  beforeAll(async () => {
    ({ projectDir, homeDir } = await createTempProject("rate-limit"));
    ({ child, port } = await spawnWebServer(projectDir, homeDir, { FINANFA_RATE_LIMIT_PER_MINUTE: "3" }));
  }, 30_000);

  afterAll(async () => {
    killWebServer(child);
    await rm(projectDir, { recursive: true, force: true });
    await rm(homeDir, { recursive: true, force: true });
  });

  it("answers 429 once the budget is spent, across routes", async () => {
    const get = (route: string) => fetch(`http://127.0.0.1:${port}${route}`);
    for (const route of ["/api/sessions", "/api/projects", "/api/skills"]) expect((await get(route)).status).toBe(200);

    const refused = await get("/api/sessions");
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBeTruthy();
    expect(await refused.json()).toEqual({ error: "Too many requests. Try again in a minute." });
  });
});
