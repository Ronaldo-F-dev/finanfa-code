import { describe, expect, it, beforeAll, afterAll } from "vitest";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtemp, rm, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnWebServer, killWebServer } from "./support/spawn-server.js";

// Real end-to-end test of device pairing (POST /api/pairing/start,
// POST /api/pairing/claim, GET/DELETE /api/devices) — layered on top of
// the real accounts flow (see gateway-accounts.test.ts): a logged-in
// account generates a code, a second "device" redeems it for its own
// session token, without ever seeing the account's password.

describe("Device pairing: start, claim, list, and revoke (real subprocess)", () => {
  let projectDir: string;
  let homeDir: string;
  let child: ChildProcessWithoutNullStreams;
  let port: number;
  let aliceToken: string;

  beforeAll(async () => {
    projectDir = await mkdtemp(path.join(tmpdir(), "finanfa-pairing-project-"));
    homeDir = await mkdtemp(path.join(tmpdir(), "finanfa-pairing-home-"));
    await mkdir(path.join(projectDir, ".finanfa-code"), { recursive: true });
    await writeFile(path.join(projectDir, ".finanfa-code", "config.json"), JSON.stringify({ provider: "anthropic", apiKey: "unused-in-this-test" }));

    process.env.FINANFA_WEB_ACCOUNTS = "1";
    delete process.env.FINANFA_WEB_USERS;
    ({ child, port } = await spawnWebServer(projectDir, homeDir));

    await fetch(`http://127.0.0.1:${port}/api/auth/users`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "alice", password: "alice-password-123" }),
    });
    const login = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "alice", password: "alice-password-123" }),
    });
    ({ token: aliceToken } = (await login.json()) as { token: string });
  }, 30_000);

  afterAll(async () => {
    killWebServer(child);
    await rm(projectDir, { recursive: true, force: true });
    await rm(homeDir, { recursive: true, force: true });
    delete process.env.FINANFA_WEB_ACCOUNTS;
  });

  it("refuses to start a pairing without auth", async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/pairing/start`, { method: "POST" });
    expect(res.status).toBe(401);
  });

  it("starts a pairing, claims it as a new device, and the new device's token works on its own", async () => {
    const start = await fetch(`http://127.0.0.1:${port}/api/pairing/start`, {
      method: "POST",
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    expect(start.status).toBe(200);
    const { code, expiresAt } = (await start.json()) as { code: string; expiresAt: number };
    expect(code).toBeTruthy();
    expect(expiresAt).toBeGreaterThan(Date.now());

    const claim = await fetch(`http://127.0.0.1:${port}/api/pairing/claim`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code, label: "Alice's phone" }),
    });
    expect(claim.status).toBe(200);
    const { token: deviceToken, user } = (await claim.json()) as { token: string; user: string };
    expect(user).toBe("alice");
    expect(deviceToken).toBeTruthy();
    expect(deviceToken).not.toBe(aliceToken);

    const sessionsRes = await fetch(`http://127.0.0.1:${port}/api/sessions`, { headers: { Authorization: `Bearer ${deviceToken}` } });
    expect(sessionsRes.status).toBe(200);
  });

  it("a claimed code can't be claimed again", async () => {
    const start = await fetch(`http://127.0.0.1:${port}/api/pairing/start`, {
      method: "POST",
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    const { code } = (await start.json()) as { code: string };

    const first = await fetch(`http://127.0.0.1:${port}/api/pairing/claim`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    });
    expect(first.status).toBe(200);

    const second = await fetch(`http://127.0.0.1:${port}/api/pairing/claim`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    });
    expect(second.status).toBe(401);
  });

  it("an invalid code is rejected", async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/pairing/claim`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: "NOTAREALCODE" }),
    });
    expect(res.status).toBe(401);
  });

  it("lists paired devices and revokes one, which then stops authenticating", async () => {
    const start = await fetch(`http://127.0.0.1:${port}/api/pairing/start`, {
      method: "POST",
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    const { code } = (await start.json()) as { code: string };
    const claim = await fetch(`http://127.0.0.1:${port}/api/pairing/claim`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code, label: "Alice's tablet" }),
    });
    const { token: deviceToken } = (await claim.json()) as { token: string };

    const list = await fetch(`http://127.0.0.1:${port}/api/devices`, { headers: { Authorization: `Bearer ${aliceToken}` } });
    expect(list.status).toBe(200);
    const { devices } = (await list.json()) as { devices: Array<{ id: string; label?: string }> };
    const paired = devices.find((d) => d.label === "Alice's tablet");
    expect(paired).toBeTruthy();

    const revoke = await fetch(`http://127.0.0.1:${port}/api/devices/${paired!.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    expect(revoke.status).toBe(200);

    const afterRevoke = await fetch(`http://127.0.0.1:${port}/api/sessions`, { headers: { Authorization: `Bearer ${deviceToken}` } });
    expect(afterRevoke.status).toBe(401);
  });

  it("revoking an unknown device id 404s", async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/devices/not-a-real-id`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    expect(res.status).toBe(404);
  });
});
