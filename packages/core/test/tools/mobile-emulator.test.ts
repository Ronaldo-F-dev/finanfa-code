import { describe, expect, it, beforeEach, afterAll } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createMobileStartEmulatorTool, findEmulator } from "../../src/tools/builtin/mobile-emulator.js";

const ctx = { cwd: "/tmp", sessionId: "s", signal: new AbortController().signal };
const FAKE_ADB = fileURLToPath(new URL("../fixtures/fake-mobile-adb.mjs", import.meta.url));
const FAKE_EMULATOR = fileURLToPath(new URL("../fixtures/fake-emulator.mjs", import.meta.url));
const dir = mkdtempSync(path.join(tmpdir(), "finanfa-emulator-test-"));
const state = path.join(dir, "booted");
const tool = createMobileStartEmulatorTool(FAKE_ADB, { emulatorBinary: FAKE_EMULATOR, pollMs: 20, bootTimeoutMs: 10_000 });

beforeEach(() => {
  rmSync(state, { force: true });
  process.env.FAKE_EMULATOR_STATE = state;
});
afterAll(() => {
  delete process.env.FAKE_EMULATOR_STATE;
  rmSync(dir, { recursive: true, force: true });
});

describe("mobile_start_emulator (real subprocesses, fake emulator and adb)", () => {
  it("starts the virtual device and returns its serial once booted", async () => {
    const result = await tool.handler({ avd: "Pixel_Test", headless: true }, ctx);
    expect(result.isError).toBe(false);
    expect(result.content).toContain("Pixel_Test is ready, serial emulator-5554");
    expect(readFileSync(state, "utf-8")).toBe("Pixel_Test -no-window -no-audio");
  });

  it("doesn't launch a second one when it is already running", async () => {
    writeFileSync(state, "Pixel_Test already");
    const result = await tool.handler({ avd: "Pixel_Test" }, ctx);
    expect(result.content).toContain("is ready");
    expect(readFileSync(state, "utf-8")).toBe("Pixel_Test already");
  });

  it.each([undefined, "-wipe-data"])("lists the names instead of starting %s", async (avd) => {
    const result = await tool.handler({ avd }, ctx);
    expect(result.isError).toBe(true);
    expect(result.content).toBe("Give one of these as avd: Pixel_Test, Broken_AVD.");
    expect(existsSync(state)).toBe(false);
  });

  it("reports why the emulator stopped", async () => {
    const result = await tool.handler({ avd: "Broken_AVD" }, ctx);
    expect(result.isError).toBe(true);
    expect(result.content).toContain("Missing system image");
  });

  it("says so when there is no emulator to run", async () => {
    const missing = createMobileStartEmulatorTool(FAKE_ADB, { emulatorBinary: path.join(dir, "no-such-emulator") });
    expect((await missing.handler({}, ctx)).content).toContain("wasn't found");
  });
});

describe("findEmulator", () => {
  it("prefers the SDK named by ANDROID_HOME, and falls back to the PATH", () => {
    const binary = process.platform === "win32" ? "emulator.exe" : "emulator";
    mkdirSync(path.join(dir, "sdk", "emulator"), { recursive: true });
    writeFileSync(path.join(dir, "sdk", "emulator", binary), "");
    expect(findEmulator({ ANDROID_HOME: path.join(dir, "sdk") }, dir)).toBe(path.join(dir, "sdk", "emulator", binary));
    expect(findEmulator({}, dir)).toBe(binary);
  });
});
