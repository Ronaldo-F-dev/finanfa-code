import { describe, expect, it, beforeEach, afterAll } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createMobileTools } from "../../src/tools/builtin/mobile.js";

const ctx = { cwd: "/tmp", sessionId: "s", signal: new AbortController().signal };
const FAKE_ADB = fileURLToPath(new URL("../fixtures/fake-mobile-adb.mjs", import.meta.url));
const dir = mkdtempSync(path.join(tmpdir(), "finanfa-mobile-"));
const log = path.join(dir, "adb.log");
const serial = "emulator-5554";

function tool(name: string) {
  return createMobileTools({ adbBinary: FAKE_ADB }).find((t) => t.name === name)!;
}

/** The arguments `input` received, one array per call. */
function sent(): string[][] {
  return readFileSync(log, "utf-8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as string[]);
}

beforeEach(() => {
  writeFileSync(log, "");
  process.env.FAKE_ADB_LOG = log;
});
afterAll(() => {
  delete process.env.FAKE_ADB_LOG;
  rmSync(dir, { recursive: true, force: true });
});

describe("mobile_tap and mobile_swipe (real subprocess, fake adb)", () => {
  it("taps, and long-presses with a swipe that doesn't move", async () => {
    expect((await tool("mobile_tap").handler({ serial, x: 10, y: 20 }, ctx)).isError).toBe(false);
    await tool("mobile_tap").handler({ serial, x: 10, y: 20, hold_ms: 800 }, ctx);
    expect(sent()).toEqual([["tap", "10", "20"], ["swipe", "10", "20", "10", "20", "800"]]);
  });

  it("swipes with a default duration", async () => {
    await tool("mobile_swipe").handler({ serial, from_x: 500, from_y: 1800, to_x: 500, to_y: 300 }, ctx);
    expect(sent()).toEqual([["swipe", "500", "1800", "500", "300", "300"]]);
  });

  it.each([{ x: "1; reboot", y: 2 }, { x: -1, y: 2 }, { x: 1.5, y: 2 }, { x: 1, y: 2, hold_ms: 60_000 }])("refuses %o without calling adb", async (point) => {
    const result = await tool("mobile_tap").handler({ serial, ...point }, ctx);
    expect(result.isError).toBe(true);
    expect(sent()).toEqual([]);
  });

  it("reports a failure that input prints while exiting 0", async () => {
    const result = await tool("mobile_tap").handler({ serial, x: 9999, y: 1 }, ctx);
    expect(result.isError).toBe(true);
    expect(result.content).toContain("Invalid arguments");
  });

  it.each(["mobile_tap", "mobile_swipe", "mobile_type", "mobile_key"])("%s asks first, per device", (name) => {
    expect(tool(name).riskLevel).toBe("ask");
    expect(tool(name).riskKey!({ serial })).toBe(serial);
  });
});

describe("mobile_type and mobile_key (real subprocess, fake adb)", () => {
  it("quotes the text for the device's shell", async () => {
    await tool("mobile_type").handler({ serial, text: "a b$(id);c'd" }, ctx);
    expect(sent()).toEqual([["text", `'a b$(id);c'\\''d'`]]);
  });

  it("splits a literal %s, which input would type as a space", async () => {
    await tool("mobile_type").handler({ serial, text: "100%sure" }, ctx);
    expect(sent()).toEqual([["text", "'100%'"], ["text", "'sure'"]]);
  });

  it("types accents with the keyboard's dead keys", async () => {
    await tool("mobile_type").handler({ serial, text: "Ça été" }, ctx);
    const acute = ["keycombination", "KEYCODE_ALT_LEFT", "KEYCODE_E"];
    expect(sent()).toEqual([
      ["keycombination", "KEYCODE_ALT_LEFT", "KEYCODE_SHIFT_LEFT", "KEYCODE_C"],
      ["text", "'a '"],
      acute,
      ["text", "'et'"],
      acute,
      ["text", "'e'"],
    ]);
  });

  it("takes accents written as separate combining marks", async () => {
    await tool("mobile_type").handler({ serial, text: "e\u0302" }, ctx);
    expect(sent()).toEqual([["keycombination", "KEYCODE_ALT_LEFT", "KEYCODE_I"], ["text", "'e'"]]);
  });

  it("names what it can't type, and types nothing", async () => {
    const result = await tool("mobile_type").handler({ serial, text: "un œuf à 2€ 🙂" }, ctx);
    expect(result.isError).toBe(true);
    expect(result.content).toContain('"œ", "€", "🙂"');
    expect(sent()).toEqual([]);
  });

  it.each(["two\nlines", ""])("refuses %o", async (text) => {
    const result = await tool("mobile_type").handler({ serial, text }, ctx);
    expect(result.isError).toBe(true);
    expect(sent()).toEqual([]);
  });

  it("presses a known key, and refuses any other", async () => {
    await tool("mobile_key").handler({ serial, key: "back" }, ctx);
    const unknown = await tool("mobile_key").handler({ serial, key: "toString" }, ctx);
    expect(unknown.isError).toBe(true);
    expect(sent()).toEqual([["keyevent", "KEYCODE_BACK"]]);
  });
});
