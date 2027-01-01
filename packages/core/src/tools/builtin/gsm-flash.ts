import type { ToolDefinition, ToolResult } from "../../core/types.js";
import { createGenericCliTool } from "./generic-cli-wrapper.js";
import { runAdb, invalidSerial, adbFailure, SERIAL_PROPERTY, type AdbResult } from "./mobile.js";

// Repair-shop-grade Android flashing/diagnostics, for reflashing a phone's
// own firmware and reading its own identifiers — never a lock-bypass tool.
// Two things are deliberately NOT here, after discussing this with the
// user: bypassing Factory Reset Protection and writing a new IMEI. Both
// target a device that may not be the caller's: in the real world they are
// the standard way a stolen phone is made resellable, far more than they
// are a documented-ownership repair step, and this project ships to
// whoever installs it, not just this one shop. mobile_frp_status below
// only reads that state; mobile_read_imei only reads the existing IMEI.
//
// run_fastboot wraps Android's own official bootloader tool (part of the
// same platform-tools package as adb, already wrapped in mobile.ts) —
// same "wrap, don't reimplement" call as every other CLI-wrapper tool in
// this project. run_edl wraps bkerler/edl (github.com/bkerler/edl, EUPL),
// the standard open-source tool for Qualcomm EDL/Firehose mode, used to
// back up and reflash a bricked phone's own partitions — not a jailbreak
// or unlock exploit, a maintenance interface Qualcomm chips expose.

export interface GsmFlashToolOptions {
  fastbootBinary?: string;
  edlBinary?: string;
  adbBinary?: string;
}

export function createGsmFlashTools(options: GsmFlashToolOptions = {}): ToolDefinition[] {
  const fastboot = createGenericCliTool(
    "run_fastboot",
    "fastboot",
    "Run fastboot (Android's official bootloader tool, same platform-tools package as adb), flash a partition " +
      "(flash), read device info (getvar, devices — read-only), reboot in and out of the bootloader, and more. " +
      "Pass the subcommand as args[0] (e.g. ['devices'], ['getvar', 'all'], ['flash', 'boot', 'boot.img'], " +
      "['reboot']). " +
      "IMPORTANT: flash/erase/oem/flashing modify real firmware and can brick the device if the wrong image or " +
      "partition is used, confirm with the user before running one of those unless they've explicitly asked " +
      "for it.",
    { binaryOverride: options.fastbootBinary, defaultTimeoutMs: 120_000 },
  );

  const edl = createGenericCliTool(
    "run_edl",
    "edl",
    "Run bkerler/edl (the standard open-source tool for Qualcomm EDL/Firehose mode), back up a bricked phone's " +
      "partitions (r, rl), reflash them (w), or read device info (printgpt — read-only). Pass the subcommand as " +
      "args[0] (e.g. ['printgpt'], ['r', 'boot', 'boot.img'], ['w', 'boot', 'boot.img']). " +
      "IMPORTANT: writing a partition (w) modifies real firmware and can brick the device with a wrong image, " +
      "confirm with the user before running it unless they've explicitly asked for it.",
    { binaryOverride: options.edlBinary, defaultTimeoutMs: 300_000 },
  );

  return [fastboot, edl];
}

interface DeviceInput {
  serial: string;
}

/** adb's getprop separates each property as `[key]: [value]`. */
function parseGetpropValue(stdout: string, key: string): string | undefined {
  const line = stdout.split("\n").find((l) => l.startsWith(`[${key}]`));
  return line?.split(":").slice(1).join(":").trim().replace(/^\[|\]$/g, "");
}

export function createMobileReadImeiTool(adbBin: string): ToolDefinition<DeviceInput> {
  return {
    name: "mobile_read_imei",
    description:
      "Read a connected Android device's existing IMEI (`adb shell service call iphonesubinfo 1`, falling back " +
      "to getprop on devices where that call is restricted). Read-only, never writes an IMEI: this project does " +
      "not change a device's identity.",
    // An IMEI identifies one real, physical device for its lifetime (carrier blacklists, insurance, law
    // enforcement all key off it) — more sensitive than the adb serial mobile_devices already shows.
    riskLevel: "ask",
    inputSchema: { type: "object", properties: { serial: SERIAL_PROPERTY }, required: ["serial"] },
    riskKey: (input) => input.serial,
    describeCall: (input) => `read the IMEI of ${input.serial}`,
    async handler(input, ctx) {
      const invalid = invalidSerial(input.serial);
      if (invalid) return invalid;

      const call: AdbResult = await runAdb(adbBin, ["-s", input.serial, "shell", "service", "call", "iphonesubinfo", "1"], ctx.signal);
      const fromService = call.ok ? decodeServiceCallString(call.stdout.toString()) : undefined;
      if (fromService) return { content: `IMEI: ${fromService}`, isError: false };

      const prop: AdbResult = await runAdb(adbBin, ["-s", input.serial, "shell", "getprop"], ctx.signal);
      if (!prop.ok) return adbFailure("read the IMEI", call.ok ? prop : call);
      const imei = parseGetpropValue(prop.stdout.toString(), "persist.radio.gsm.imei") ?? parseGetpropValue(prop.stdout.toString(), "ril.GSM.imei");
      if (!imei) return { content: "Could not read an IMEI off this device: the service call is blocked and no relevant property is exposed (common on a non-rooted device running a recent Android).", isError: true };
      return { content: `IMEI: ${imei}`, isError: false };
    },
  };
}

/** `service call` replies as hex-dumped UTF-16 words; the digits are the only printable characters in it. */
function decodeServiceCallString(stdout: string): string | undefined {
  const chars = [...stdout.matchAll(/'([0-9.]{16})'/g)].flatMap((m) => m[1]!.match(/.{2}/g) ?? []).map((pair) => pair[0]);
  const digits = chars.join("").match(/\d{14,16}/)?.[0];
  return digits;
}

export function createMobileFrpStatusTool(adbBin: string): ToolDefinition<DeviceInput> {
  return {
    name: "mobile_frp_status",
    description:
      "Report whether a connected Android device's Factory Reset Protection currently appears locked, by " +
      "reading getvar/getprop fields some bootloaders expose (no single one is standard across OEMs, so this " +
      "is best-effort and says so when a device exposes none of them). Read-only: never attempts to bypass or " +
      "clear the lock.",
    riskLevel: "safe",
    inputSchema: { type: "object", properties: { serial: SERIAL_PROPERTY }, required: ["serial"] },
    riskKey: (input) => input.serial,
    describeCall: (input) => `check FRP status of ${input.serial}`,
    async handler(input, ctx): Promise<ToolResult> {
      const invalid = invalidSerial(input.serial);
      if (invalid) return invalid;

      const prop: AdbResult = await runAdb(adbBin, ["-s", input.serial, "shell", "getprop"], ctx.signal);
      if (!prop.ok) return adbFailure("check FRP status", prop);
      const text = prop.stdout.toString();
      const setupComplete = parseGetpropValue(text, "sys.oem_unlock_allowed");
      const frpState = parseGetpropValue(text, "ro.frp.pst") !== undefined;
      const secureFrp = parseGetpropValue(text, "persist.sys.frp.pnv") ?? parseGetpropValue(text, "sys.settings_provisioning_mobile_data_enabled");

      if (!frpState && setupComplete === undefined && secureFrp === undefined) {
        return { content: "No FRP-related field is exposed by this device's properties; this bootloader doesn't report it the way this tool checks.", isError: false };
      }
      const signals = [frpState ? "has an FRP partition (ro.frp.pst set)" : undefined, setupComplete !== undefined ? `oem_unlock_allowed=${setupComplete}` : undefined]
        .filter((s): s is string => s !== undefined)
        .join(", ");
      return { content: `FRP-related signals found: ${signals}. This is not a definitive lock state, only what the device happens to expose.`, isError: false };
    },
  };
}
