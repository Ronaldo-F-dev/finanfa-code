import type { ToolDefinition, ToolResult } from "../../core/types.js";
import { createGenericCliTool } from "./generic-cli-wrapper.js";
import { runAdb, invalidSerial, adbFailure, SERIAL_PROPERTY, type AdbResult } from "./mobile.js";

// Repair-shop-grade Android flashing/diagnostics, for reflashing a phone's
// own firmware and reading its own identifiers — never a lock-bypass tool.
// Several things are deliberately NOT here, after discussing this with the
// user: bypassing Factory Reset Protection, Mobile Device Management, or a
// carrier SIM lock, and writing a new IMEI. All of these target a device
// that may not be the caller's: in the real world they are the standard
// way a stolen or "enterprise-managed" phone is made resellable, far more
// than they are a documented-ownership repair step, and this project
// ships to whoever installs it, not just this one shop.
// mobile_frp_status/mobile_mdm_status/mobile_sim_lock_status only read
// that state; mobile_read_imei only reads the existing IMEI. There is no
// "request an official carrier unlock" tool either: that needs an
// account-authenticated, carrier-specific API (AT&T's isn't T-Mobile's
// isn't Orange's), so it can't be wrapped generically the way vault.ts
// wraps one already-authenticated CLI — it would have to be built per
// carrier, and isn't, here.
//
// run_fastboot wraps Android's own official bootloader tool (part of the
// same platform-tools package as adb, already wrapped in mobile.ts) —
// same "wrap, don't reimplement" call as every other CLI-wrapper tool in
// this project. run_edl wraps bkerler/edl (github.com/bkerler/edl, EUPL),
// the standard open-source tool for Qualcomm EDL/Firehose mode, used to
// back up and reflash a bricked phone's own partitions — not a jailbreak
// or unlock exploit, a maintenance interface Qualcomm chips expose.
// run_miunlock wraps AsInsideOut/miunlocktool (github.com/AsInsideOut/miunlocktool,
// GPL-3.0-only), which does NOT bypass Xiaomi's own bootloader-unlock
// process: it still needs the phone's own Xiaomi account (30+ days old,
// bound on the phone itself over the owner's own SIM data) and the
// official security wait (168/360 hours). All it automates is the part
// that needs split-second timing: Xiaomi caps daily unlock-quota requests
// and resets the quota at midnight Beijing time, so it syncs NTP and
// submits the official request at the right instant. Has no installed
// command of its own (no pip console-script, its README has you run
// `python sourcecode/cli/miunlock_cli.py` from a clone) — the binary name
// below assumes the user puts their own wrapper script on PATH as
// `miunlock`, the same way every other CLI-wrapper tool here assumes an
// already-installed, already-configured real binary.
// run_mtk wraps bkerler/mtkclient (github.com/bkerler/mtkclient, GPL-3.0,
// installed command `mtk`, verified against its pyproject.toml — its own
// README's examples show the from-source `python mtk.py` invocation, not
// the installed one), the equivalent for MediaTek's BootROM/Download
// Agent mode. run_heimdall wraps Benjamin-Dobell/Heimdall (BSD-3-Clause,
// command `heimdall`), flashing over Samsung's own Odin protocol.
// Huawei has no equivalent here: Huawei discontinued its bootloader
// unlock-code service in 2018, and no tool, free or not, replaces it
// today — not a gap this project can close. Unisoc/Spreadtrum chips have
// no comparably mature free tool either, so there's none to wrap yet.

export interface GsmFlashToolOptions {
  fastbootBinary?: string;
  edlBinary?: string;
  mtkBinary?: string;
  heimdallBinary?: string;
  miunlockBinary?: string;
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

  const mtk = createGenericCliTool(
    "run_mtk",
    "mtk",
    "Run mtkclient (the standard open-source tool for MediaTek's BootROM/Download Agent mode), back up a " +
      "bricked phone's partitions (r, rl), reflash them (w), or read device info (printgpt, da, devices — " +
      "read-only). Pass the subcommand as args[0] (e.g. ['printgpt'], ['r', 'boot', 'boot.img'], " +
      "['w', 'boot', 'boot.img']). " +
      "IMPORTANT: writing a partition (w) modifies real firmware and can brick the device with a wrong image, " +
      "confirm with the user before running it unless they've explicitly asked for it.",
    { binaryOverride: options.mtkBinary, defaultTimeoutMs: 300_000 },
  );

  const heimdall = createGenericCliTool(
    "run_heimdall",
    "heimdall",
    "Run Heimdall (the standard open-source tool for Samsung's Odin flashing protocol), flash a partition " +
      "(flash), read the partition table (print-pit — read-only), list connected devices (detect — read-only). " +
      "Pass the subcommand as args[0] (e.g. ['detect'], ['print-pit', '--no-reboot'], ['flash', '--BOOT', " +
      "'boot.img']). " +
      "IMPORTANT: flash modifies real firmware and can brick the device with a wrong image or partition, " +
      "confirm with the user before running it unless they've explicitly asked for it.",
    { binaryOverride: options.heimdallBinary, defaultTimeoutMs: 300_000 },
  );

  const miunlock = createGenericCliTool(
    "run_miunlock",
    "miunlock",
    "Run AsInsideOut/miunlocktool's CLI, which times the official Xiaomi/Redmi/POCO bootloader-unlock quota " +
      "request for the exact moment the daily quota resets (midnight Beijing time), rather than bypassing the " +
      "phone's own account or its mandatory security wait. Needs the phone's Xiaomi account already logged in " +
      "(30+ days old), bound on the phone itself over the owner's own SIM data beforehand. Pass the real CLI's " +
      "own flags as args (see the tool's own --help; this project only passes argv through). " +
      "IMPORTANT: submits a real request under the phone's own Xiaomi account, confirm with the user before " +
      "running it unless they've explicitly asked for it.",
    { binaryOverride: options.miunlockBinary, defaultTimeoutMs: 300_000 },
  );

  return [fastboot, edl, mtk, heimdall, miunlock];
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

/** The package named by a `dumpsys device_policy` owner section's own "package=", falling back to its "admin=" component if that's all it gives. */
function ownerPackage(text: string, header: string): string | undefined {
  const block = new RegExp(`${header}[^\n]*:?\n((?:[^\n]*\n)*?)(?:\n|$)`).exec(text)?.[1];
  if (!block) return undefined;
  const pkg = /package=(\S+)/.exec(block)?.[1];
  if (pkg) return pkg;
  return /admin=ComponentInfo\{(\S+?)\//.exec(block)?.[1] ?? /admin=(\S+)/.exec(block)?.[1];
}

export function createMobileMdmStatusTool(adbBin: string): ToolDefinition<DeviceInput> {
  return {
    name: "mobile_mdm_status",
    description:
      "Report whether a connected Android device has an active Device Owner or Profile Owner (enterprise " +
      "Mobile Device Management), by reading `adb shell dumpsys device_policy`. Read-only: never removes an " +
      "owner or admin, this project does not bypass device management.",
    riskLevel: "safe",
    inputSchema: { type: "object", properties: { serial: SERIAL_PROPERTY }, required: ["serial"] },
    riskKey: (input) => input.serial,
    describeCall: (input) => `check MDM status of ${input.serial}`,
    async handler(input, ctx): Promise<ToolResult> {
      const invalid = invalidSerial(input.serial);
      if (invalid) return invalid;

      const dump: AdbResult = await runAdb(adbBin, ["-s", input.serial, "shell", "dumpsys", "device_policy"], ctx.signal);
      if (!dump.ok) return adbFailure("check MDM status", dump);
      const text = dump.stdout.toString();
      const owner = ownerPackage(text, "Device Owner") ?? ownerPackage(text, "Profile Owner");
      if (!owner) return { content: "No Device Owner or Profile Owner found: this device doesn't appear to be enterprise-managed.", isError: false };
      return { content: `Managed by: ${owner}. This is dumpsys's own report, not independently verified.`, isError: false };
    },
  };
}

export function createMobileSimLockStatusTool(adbBin: string): ToolDefinition<DeviceInput> {
  return {
    name: "mobile_sim_lock_status",
    description:
      "Report a connected Android device's own view of its SIM lock (`adb shell getprop gsm.sim.state`, which " +
      "Android sets to PERSO_LOCKED when its telephony stack considers the SIM network-locked, PIN_REQUIRED/" +
      "PUK_REQUIRED for a SIM PIN, or READY/ABSENT otherwise). This is the device's own, not always reliable, " +
      "report, not a carrier-verified unlock status — some basebands don't expose it accurately. Read-only: " +
      "never attempts to unlock a SIM. There is no tool here to request an official carrier unlock either: " +
      "that needs an account-authenticated, carrier-specific API this project doesn't integrate.",
    riskLevel: "safe",
    inputSchema: { type: "object", properties: { serial: SERIAL_PROPERTY }, required: ["serial"] },
    riskKey: (input) => input.serial,
    describeCall: (input) => `check SIM lock status of ${input.serial}`,
    async handler(input, ctx): Promise<ToolResult> {
      const invalid = invalidSerial(input.serial);
      if (invalid) return invalid;

      const prop: AdbResult = await runAdb(adbBin, ["-s", input.serial, "shell", "getprop", "gsm.sim.state"], ctx.signal);
      if (!prop.ok) return adbFailure("check SIM lock status", prop);
      const state = prop.stdout.toString().trim();
      if (!state) return { content: "This device doesn't expose gsm.sim.state; its SIM lock state can't be read this way.", isError: false };
      return { content: `gsm.sim.state: ${state}`, isError: false };
    },
  };
}
