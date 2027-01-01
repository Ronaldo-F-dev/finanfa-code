import { spawn } from "node:child_process";
import type { ToolDefinition, ToolResult } from "../../core/types.js";

// Lets the agent see the app it is working on: which Android devices and
// emulators are there, what a screen looks like and what is on it. The raw
// run_adb_command tool (usb-devices.ts) can't do this — its output is text,
// so a screenshot never reaches the model as an image.

const ADB_TIMEOUT_MS = 30_000;

export interface MobileToolsOptions {
  adbBinary?: string;
}

export interface AdbResult {
  stdout: Buffer;
  stderr: string;
  ok: boolean;
}

/** Plain argv spawn (never a shell), keeping stdout as bytes: a screenshot is a PNG. */
export function runAdb(adbBin: string, args: string[], signal?: AbortSignal): Promise<AdbResult> {
  return new Promise((resolve) => {
    const child = spawn(adbBin, args, { signal, timeout: ADB_TIMEOUT_MS, killSignal: "SIGKILL" });
    const chunks: Buffer[] = [];
    let stderr = "";
    child.stdout?.on("data", (d: Buffer) => chunks.push(d));
    child.stderr?.on("data", (d: Buffer) => (stderr += d.toString()));
    child.on("error", (error) => resolve({ stdout: Buffer.concat(chunks), stderr: error.message, ok: false }));
    child.on("close", (code) => resolve({ stdout: Buffer.concat(chunks), stderr, ok: code === 0 }));
  });
}

export interface MobileDevice {
  serial: string;
  /** adb's own state: "device" is ready, "offline"/"unauthorized" are not. */
  state: string;
  model?: string;
  emulator: boolean;
}

export function parseAdbDevices(output: string): MobileDevice[] {
  // The list follows a "List of devices attached" header; daemon start-up notices can come before it.
  const lines = output.split("\n");
  const header = lines.findIndex((line) => line.startsWith("List of devices"));
  return lines.slice(header + 1).flatMap((line) => {
    const [serial, state, ...rest] = line.trim().split(/\s+/);
    if (!serial || !state) return [];
    const model = rest.find((part) => part.startsWith("model:"))?.slice("model:".length).replaceAll("_", " ");
    return [{ serial, state, model, emulator: serial.startsWith("emulator-") }];
  });
}

export function adbFailure(action: string, result: AdbResult): ToolResult {
  const detail = result.stderr.trim() || result.stdout.toString().trim() || "no output";
  return { content: `Could not ${action}: ${detail}`, isError: true };
}

function createMobileDevicesTool(adbBin: string): ToolDefinition<Record<string, never>> {
  return {
    name: "mobile_devices",
    description:
      "List the Android phones and emulators connected through adb, with the serial that mobile_screenshot and " +
      "mobile_ui need. Only devices in the \"device\" state can be used.",
    riskLevel: "safe",
    inputSchema: { type: "object", properties: {} },
    describeCall: () => "list Android devices and emulators",
    async handler(_input, ctx) {
      const result = await runAdb(adbBin, ["devices", "-l"], ctx.signal);
      if (!result.ok) return adbFailure("list devices", result);

      const devices = parseAdbDevices(result.stdout.toString());
      const lines = devices.map(
        (d) => `${d.serial}: ${d.model ?? "unknown model"} (${d.emulator ? "emulator" : "physical device"}, ${d.state})`,
      );
      return {
        content: lines.join("\n") || "No Android device or emulator is connected. Start an emulator or plug in a phone with USB debugging on.",
        isError: false,
        metadata: { devices },
      };
    },
  };
}

export function createMobileTools(options: MobileToolsOptions = {}): ToolDefinition[] {
  const adbBin = options.adbBinary ?? "adb";
  return [createMobileDevicesTool(adbBin)];
}
