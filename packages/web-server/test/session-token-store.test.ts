import { describe, expect, it, vi, afterEach, beforeEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { SessionTokenStore } from "../src/session-token-store.js";

describe("SessionTokenStore (in-memory, no filePath)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("issues a real, unique token per call and validates it back to the right user", async () => {
    const store = new SessionTokenStore();
    const aliceToken = await store.issue("alice");
    const bobToken = await store.issue("bob");
    expect(aliceToken).not.toBe(bobToken);
    expect(store.validate(aliceToken)).toBe("alice");
    expect(store.validate(bobToken)).toBe("bob");
  });

  it("returns undefined for a token that was never issued", () => {
    const store = new SessionTokenStore();
    expect(store.validate("not-a-real-token")).toBeUndefined();
  });

  it("revoke makes a previously-valid token invalid", async () => {
    const store = new SessionTokenStore();
    const token = await store.issue("alice");
    expect(store.validate(token)).toBe("alice");
    await store.revoke(token);
    expect(store.validate(token)).toBeUndefined();
  });

  it("a token expires after its real TTL", async () => {
    vi.useFakeTimers();
    const store = new SessionTokenStore();
    const token = await store.issue("alice");
    expect(store.validate(token)).toBe("alice");

    vi.advanceTimersByTime(31 * 24 * 60 * 60 * 1000); // 31 days — past the real 30-day TTL
    expect(store.validate(token)).toBeUndefined();
  });

  it("restore() is a harmless no-op when there's no filePath at all", async () => {
    const store = new SessionTokenStore();
    await expect(store.restore()).resolves.toBeUndefined();
  });

  it("list() returns only the given user's unexpired sessions, without their tokens", async () => {
    const store = new SessionTokenStore();
    await store.issue("alice", "Alice's phone");
    await store.issue("alice");
    await store.issue("bob", "Bob's laptop");

    const aliceDevices = store.list("alice");
    expect(aliceDevices).toHaveLength(2);
    expect(aliceDevices.map((d) => d.label).sort()).toEqual([undefined, "Alice's phone"].sort());
    for (const device of aliceDevices) {
      expect(device).not.toHaveProperty("token");
      expect(typeof device.id).toBe("string");
    }
  });

  it("revokeById removes the matching session and leaves the rest", async () => {
    const store = new SessionTokenStore();
    const token = await store.issue("alice", "Alice's phone");
    const [device] = store.list("alice");

    const revoked = await store.revokeById("alice", device!.id);
    expect(revoked).toBe(true);
    expect(store.validate(token)).toBeUndefined();
  });

  it("revokeById scoped to the wrong user never revokes another user's session", async () => {
    const store = new SessionTokenStore();
    const token = await store.issue("alice", "Alice's phone");
    const [device] = store.list("alice");

    const revoked = await store.revokeById("bob", device!.id);
    expect(revoked).toBe(false);
    expect(store.validate(token)).toBe("alice");
  });

  it("revokeById for an unknown id returns false", async () => {
    const store = new SessionTokenStore();
    expect(await store.revokeById("alice", "not-a-real-id")).toBe(false);
  });
});

describe("SessionTokenStore (persisted to a real file on disk)", () => {
  let dir: string;
  let filePath: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "finanfa-session-store-"));
    filePath = path.join(dir, "web-sessions.json");
  });

  afterEach(async () => {
    vi.useRealTimers();
    await rm(dir, { recursive: true, force: true });
  });

  it("a session issued by one store instance survives a restart (a fresh instance restoring from the same file)", async () => {
    const before = new SessionTokenStore(filePath);
    const token = await before.issue("alice");

    const after = new SessionTokenStore(filePath);
    expect(after.validate(token)).toBeUndefined(); // not restored yet
    await after.restore();
    expect(after.validate(token)).toBe("alice");
  });

  it("revoke persists too — a restarted store doesn't resurrect a revoked token", async () => {
    const before = new SessionTokenStore(filePath);
    const token = await before.issue("alice");
    await before.revoke(token);

    const after = new SessionTokenStore(filePath);
    await after.restore();
    expect(after.validate(token)).toBeUndefined();
  });

  it("restore() skips a session that already expired while the process was down", async () => {
    vi.useFakeTimers();
    const before = new SessionTokenStore(filePath);
    const token = await before.issue("alice");
    vi.advanceTimersByTime(31 * 24 * 60 * 60 * 1000); // 31 days — past the real 30-day TTL

    const after = new SessionTokenStore(filePath);
    await after.restore();
    expect(after.validate(token)).toBeUndefined();
  });

  it("restore() from a file that doesn't exist yet is a harmless no-op", async () => {
    const store = new SessionTokenStore(path.join(dir, "never-written.json"));
    await expect(store.restore()).resolves.toBeUndefined();
  });

  it("restore() backfills an id for a session written before pairing existed", async () => {
    const { writeFile } = await import("node:fs/promises");
    // The pre-pairing on-disk shape: no id, no label.
    await writeFile(filePath, JSON.stringify({ "old-token": { user: "alice", expiresAt: Date.now() + 1_000_000 } }), "utf-8");

    const store = new SessionTokenStore(filePath);
    await store.restore();
    expect(store.validate("old-token")).toBe("alice");
    const [device] = store.list("alice");
    expect(typeof device!.id).toBe("string");
    expect(device!.id.length).toBeGreaterThan(0);
  });
});
