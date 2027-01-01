import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { createMobileTools } from "../../src/tools/builtin/mobile.js";

const ctx = { cwd: "/tmp", sessionId: "s", signal: new AbortController().signal };
const FAKE_ADB = fileURLToPath(new URL("../fixtures/fake-mobile-adb.mjs", import.meta.url));
const MISSING_BIN = "/nonexistent/definitely-not-a-real-binary-xyz";

function tool(name: string, adbBinary = FAKE_ADB) {
  return createMobileTools({ adbBinary }).find((t) => t.name === name)!;
}

describe("mobile_devices (real subprocess, fake adb)", () => {
  it("lists each device with its serial, kind and state", async () => {
    const result = await tool("mobile_devices").handler({}, ctx);
    expect(result.isError).toBe(false);
    expect(result.content).toBe(
      "emulator-5554: sdk gphone64 arm64 (emulator, device)\nR58N90ABCDE: unknown model (physical device, unauthorized)",
    );
  });

  it("reports adb failing to start as a tool error", async () => {
    const result = await tool("mobile_devices", MISSING_BIN).handler({}, ctx);
    expect(result.isError).toBe(true);
    expect(result.content).toContain("Could not list devices");
  });
});
