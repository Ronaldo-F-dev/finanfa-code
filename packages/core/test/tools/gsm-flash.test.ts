import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import {
  createGsmFlashTools,
  createMobileReadImeiTool,
  createMobileFrpStatusTool,
  createMobileMdmStatusTool,
  createMobileSimLockStatusTool,
} from "../../src/tools/builtin/gsm-flash.js";

const ctx = { cwd: "/tmp", sessionId: "s", signal: new AbortController().signal };
const FAKE_ADB = fileURLToPath(new URL("../fixtures/fake-gsm-adb.mjs", import.meta.url));
const FAKE_FASTBOOT = fileURLToPath(new URL("../fixtures/fake-terraform.mjs", import.meta.url));

describe("run_fastboot / run_edl / run_mtk / run_heimdall / run_miunlock", () => {
  it("wrap the real binaries, dangerous, scoped per subcommand", () => {
    const [fastboot, edl, mtk, heimdall, miunlock] = createGsmFlashTools({
      fastbootBinary: FAKE_FASTBOOT,
      edlBinary: FAKE_FASTBOOT,
      mtkBinary: FAKE_FASTBOOT,
      heimdallBinary: FAKE_FASTBOOT,
      miunlockBinary: FAKE_FASTBOOT,
    });
    expect(fastboot!.riskLevel).toBe("dangerous");
    expect(fastboot!.riskKey!({ args: ["flash", "boot", "boot.img"] })).toBe("run_fastboot:flash");
    expect(edl!.riskLevel).toBe("dangerous");
    expect(edl!.riskKey!({ args: ["w", "boot", "boot.img"] })).toBe("run_edl:w");
    expect(mtk!.riskLevel).toBe("dangerous");
    expect(mtk!.riskKey!({ args: ["w", "boot", "boot.img"] })).toBe("run_mtk:w");
    expect(heimdall!.riskLevel).toBe("dangerous");
    expect(heimdall!.riskKey!({ args: ["flash", "--BOOT", "boot.img"] })).toBe("run_heimdall:flash");
    expect(miunlock!.riskLevel).toBe("dangerous");
    expect(miunlock!.riskKey!({ args: ["--request"] })).toBe("run_miunlock:--request");
  });

  it("run a real subcommand and surface its output", async () => {
    const [fastboot] = createGsmFlashTools({ fastbootBinary: FAKE_FASTBOOT });
    const result = await fastboot!.handler({ args: ["init"] }, ctx);
    expect(result.content).toContain('["init"]');
  });
});

describe("mobile_read_imei (real subprocess, fake adb)", () => {
  const tool = createMobileReadImeiTool(FAKE_ADB);

  it("asks, since an IMEI identifies one real device", () => {
    expect(tool.riskLevel).toBe("ask");
    expect(tool.riskKey!({ serial: "has-service" })).toBe("has-service");
  });

  it("decodes the service call reply when it isn't blocked", async () => {
    const result = await tool.handler({ serial: "has-service" }, ctx);
    expect(result.isError).toBe(false);
    expect(result.content).toBe("IMEI: 356938035643809");
  });

  it("falls back to getprop when the service call is blocked", async () => {
    const result = await tool.handler({ serial: "getprop-only" }, ctx);
    expect(result.isError).toBe(false);
    expect(result.content).toBe("IMEI: 999888777666555");
  });

  it("reports clearly when neither path exposes an IMEI", async () => {
    const result = await tool.handler({ serial: "bare" }, ctx);
    expect(result.isError).toBe(true);
    expect(result.content).toContain("Could not read an IMEI");
  });

  it("reports adb's own failure for a device that isn't there", async () => {
    const result = await tool.handler({ serial: "gone" }, ctx);
    expect(result.isError).toBe(true);
    expect(result.content).toContain("Could not read the IMEI");
  });

  it("refuses a serial that couldn't be one", async () => {
    const result = await tool.handler({ serial: "-s rm -rf" }, ctx);
    expect(result.isError).toBe(true);
  });
});

describe("mobile_frp_status (real subprocess, fake adb)", () => {
  const tool = createMobileFrpStatusTool(FAKE_ADB);

  it("is safe and read-only", () => {
    expect(tool.riskLevel).toBe("safe");
  });

  it("reports the FRP-related signals a device exposes", async () => {
    const result = await tool.handler({ serial: "frp-device" }, ctx);
    expect(result.isError).toBe(false);
    expect(result.content).toContain("has an FRP partition");
    expect(result.content).toContain("oem_unlock_allowed=0");
  });

  it("says so when a device exposes none of the fields this checks", async () => {
    const result = await tool.handler({ serial: "bare" }, ctx);
    expect(result.isError).toBe(false);
    expect(result.content).toBe("No FRP-related field is exposed by this device's properties; this bootloader doesn't report it the way this tool checks.");
  });
});

describe("mobile_mdm_status (real subprocess, fake adb)", () => {
  const tool = createMobileMdmStatusTool(FAKE_ADB);

  it("is safe and read-only", () => {
    expect(tool.riskLevel).toBe("safe");
  });

  it("names the Device Owner package when dumpsys reports one", async () => {
    const result = await tool.handler({ serial: "managed-device" }, ctx);
    expect(result.isError).toBe(false);
    expect(result.content).toContain("Managed by: com.example.mdm");
  });

  it("says a device isn't enterprise-managed otherwise", async () => {
    const result = await tool.handler({ serial: "bare" }, ctx);
    expect(result.isError).toBe(false);
    expect(result.content).toBe("No Device Owner or Profile Owner found: this device doesn't appear to be enterprise-managed.");
  });
});

describe("mobile_sim_lock_status (real subprocess, fake adb)", () => {
  const tool = createMobileSimLockStatusTool(FAKE_ADB);

  it("is safe and read-only", () => {
    expect(tool.riskLevel).toBe("safe");
  });

  it("reports the device's own gsm.sim.state", async () => {
    const locked = await tool.handler({ serial: "sim-locked" }, ctx);
    expect(locked.content).toBe("gsm.sim.state: PERSO_LOCKED");
    const ready = await tool.handler({ serial: "managed-device" }, ctx);
    expect(ready.content).toBe("gsm.sim.state: READY");
  });

  it("says so when the property is empty", async () => {
    const result = await tool.handler({ serial: "bare" }, ctx);
    expect(result.content).toBe("This device doesn't expose gsm.sim.state; its SIM lock state can't be read this way.");
  });
});
