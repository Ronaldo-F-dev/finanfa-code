import { describe, expect, it, beforeEach, afterAll } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createMobileTools } from "../../src/tools/builtin/mobile.js";

const FAKE_ADB = fileURLToPath(new URL("../fixtures/fake-mobile-adb.mjs", import.meta.url));
const dir = mkdtempSync(path.join(tmpdir(), "finanfa-mobile-apps-"));
const log = path.join(dir, "adb.log");
const ctx = { cwd: dir, sessionId: "s", signal: new AbortController().signal };
const serial = "emulator-5554";

function tool(name: string) {
  return createMobileTools({ adbBinary: FAKE_ADB }).find((t) => t.name === name)!;
}

/** The arguments adb received after the serial, one array per call. */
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

describe("mobile_install (real subprocess, fake adb)", () => {
  it("installs an APK of the project over the previous version", async () => {
    const result = await tool("mobile_install").handler({ serial, path: "build/app.apk" }, ctx);
    expect(result.isError).toBe(false);
    expect(sent()[0]!.slice(0, 3)).toEqual(["install", "-r", "-t"]);
    expect(sent()[0]![3]!.endsWith(path.join("build", "app.apk"))).toBe(true);
  });

  it("reports the failure adb prints", async () => {
    const result = await tool("mobile_install").handler({ serial, path: "broken.apk" }, ctx);
    expect(result.isError).toBe(true);
    expect(result.content).toContain("INSTALL_FAILED_INVALID_APK");
  });

  it("refuses a file that isn't an APK", async () => {
    const result = await tool("mobile_install").handler({ serial, path: "notes.txt" }, ctx);
    expect(result.isError).toBe(true);
    expect(sent()).toEqual([]);
  });
});
