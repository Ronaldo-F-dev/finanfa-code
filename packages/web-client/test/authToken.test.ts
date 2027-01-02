// @vitest-environment jsdom
import { describe, expect, it, afterEach, beforeEach } from "vitest";
import { getAuthToken, setAuthToken, authFetch, consumeTokenFromUrlHash } from "../src/auth/token";

describe("auth/token", () => {
  afterEach(() => {
    setAuthToken(null);
    window.history.replaceState(null, "", "/");
  });

  it("round-trips a token through localStorage", () => {
    expect(getAuthToken()).toBeNull();
    setAuthToken("abc123");
    expect(getAuthToken()).toBe("abc123");
    setAuthToken(null);
    expect(getAuthToken()).toBeNull();
  });

  describe("authFetch", () => {
    let calls: Array<{ input: RequestInfo | URL; init?: RequestInit }>;
    let originalFetch: typeof fetch;

    beforeEach(() => {
      calls = [];
      originalFetch = window.fetch;
      window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ input, init });
        return new Response("{}", { status: 200 });
      }) as typeof fetch;
    });

    afterEach(() => {
      window.fetch = originalFetch;
    });

    it("attaches no Authorization header when no token is stored", async () => {
      await authFetch("/api/devices");
      const headers = new Headers(calls[0]!.init?.headers);
      expect(headers.has("Authorization")).toBe(false);
    });

    it("attaches Authorization: Bearer <token> when one is stored", async () => {
      setAuthToken("my-token");
      await authFetch("/api/devices");
      const headers = new Headers(calls[0]!.init?.headers);
      expect(headers.get("Authorization")).toBe("Bearer my-token");
    });

    it("preserves other init options (method, existing headers) while adding Authorization", async () => {
      setAuthToken("my-token");
      await authFetch("/api/devices/123", { method: "DELETE", headers: { "X-Custom": "1" } });
      const { init } = calls[0]!;
      expect(init?.method).toBe("DELETE");
      const headers = new Headers(init?.headers);
      expect(headers.get("X-Custom")).toBe("1");
      expect(headers.get("Authorization")).toBe("Bearer my-token");
    });
  });

  describe("consumeTokenFromUrlHash", () => {
    it("stores the token from #token=... and strips the hash", () => {
      window.history.replaceState(null, "", "/#token=abc123&user=alice");
      consumeTokenFromUrlHash();
      expect(getAuthToken()).toBe("abc123");
      expect(window.location.hash).toBe("");
    });

    it("does nothing when there's no #token= in the URL", () => {
      window.history.replaceState(null, "", "/?foo=bar");
      consumeTokenFromUrlHash();
      expect(getAuthToken()).toBeNull();
      expect(window.location.search).toBe("?foo=bar");
    });
  });
});
