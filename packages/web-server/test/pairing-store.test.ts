import { describe, expect, it, vi, afterEach } from "vitest";
import { PairingStore } from "../src/pairing-store.js";

describe("PairingStore", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("a code claimed right after start() resolves to the user it was issued for", () => {
    const store = new PairingStore();
    const { code } = store.start("alice");
    expect(store.claim(code)).toBe("alice");
  });

  it("a code is single-use: claiming it twice only succeeds once", () => {
    const store = new PairingStore();
    const { code } = store.start("alice");
    expect(store.claim(code)).toBe("alice");
    expect(store.claim(code)).toBeUndefined();
  });

  it("claim is case-insensitive and trims whitespace, like a human retyping it", () => {
    const store = new PairingStore();
    const { code } = store.start("alice");
    expect(store.claim(` ${code.toLowerCase()} `)).toBe("alice");
  });

  it("an unknown code never claims anything", () => {
    const store = new PairingStore();
    expect(store.claim("NOTAREALCODE")).toBeUndefined();
  });

  it("a code expires after its TTL", () => {
    vi.useFakeTimers();
    const store = new PairingStore();
    const { code, expiresAt } = store.start("alice");
    expect(expiresAt).toBeGreaterThan(Date.now());

    vi.advanceTimersByTime(3 * 60 * 1000); // past the default 2-minute TTL
    expect(store.claim(code)).toBeUndefined();
  });

  it("different start() calls issue different codes", () => {
    const store = new PairingStore();
    const codes = new Set(Array.from({ length: 20 }, () => store.start("alice").code));
    expect(codes.size).toBe(20);
  });
});
