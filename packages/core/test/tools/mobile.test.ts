import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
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

describe("mobile_screenshot (real subprocess, fake adb)", () => {
  it("returns the screen as an image, scaled down, and says by how much", async () => {
    const result = await tool("mobile_screenshot").handler({ serial: "emulator-5554" }, ctx);
    expect(result.isError).toBe(false);
    expect(result.content).toBe("Screenshot of emulator-5554: screen is 1080x2400 pixels, shown at 720x1600.");
    const image = await sharp(Buffer.from(result.images![0]!.base64, "base64")).metadata();
    expect([image.format, image.width, image.height]).toEqual(["png", 720, 1600]);
  });

  it("asks before each new device", () => {
    const screenshot = tool("mobile_screenshot");
    expect(screenshot.riskLevel).toBe("ask");
    expect(screenshot.riskKey!({ serial: "emulator-5554" })).toBe("emulator-5554");
  });

  it("reports adb's error for a device that isn't there", async () => {
    const result = await tool("mobile_screenshot").handler({ serial: "gone" }, ctx);
    expect(result.isError).toBe(true);
    expect(result.content).toBe("Could not take a screenshot: error: device 'gone' not found");
  });

  it("refuses a serial that would be read as an adb option", async () => {
    const result = await tool("mobile_screenshot").handler({ serial: "-e" }, ctx);
    expect(result.isError).toBe(true);
    expect(result.content).toContain("isn't a device serial");
  });
});
