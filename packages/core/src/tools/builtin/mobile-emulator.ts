import { spawn } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { ToolDefinition, ToolResult } from "../../core/types.js";
import { parseAdbDevices, runAdb } from "./mobile.js";

// Starts an Android Virtual Device and waits until it has booted, so that the
// other mobile tools have something to look at.

const BOOT_TIMEOUT_MS = 180_000;
const POLL_MS = 2_000;

export interface EmulatorOptions {
  emulatorBinary?: string;
  bootTimeoutMs?: number;
  pollMs?: number;
}

/** The SDK's `emulator`: rarely on the PATH, so look where the SDK says it is, then where Android Studio puts it. */
export function findEmulator(env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  const binary = process.platform === "win32" ? "emulator.exe" : "emulator";
  const sdks = [
    env.ANDROID_HOME,
    env.ANDROID_SDK_ROOT,
    path.join(home, "Library", "Android", "sdk"),
    path.join(home, "Android", "Sdk"),
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "Android", "Sdk"),
  ];
  const candidates = sdks.filter(Boolean).map((sdk) => path.join(sdk!, "emulator", binary));
  return candidates.find((candidate) => existsSync(candidate)) ?? binary;
}

/** Virtual device names; newer emulators also print log lines, which have spaces. */
async function listAvds(emulatorBin: string, signal: AbortSignal): Promise<string[] | undefined> {
  const result = await runAdb(emulatorBin, ["-list-avds"], signal);
  if (!result.ok) return undefined;
  return result.stdout.toString().split("\n").map((line) => line.trim()).filter((line) => /^[\w.-]+$/.test(line));
}

/** The serial of the running emulator of this virtual device, if there is one. */
async function findRunning(adbBin: string, avd: string, signal: AbortSignal): Promise<string | undefined> {
  const devices = await runAdb(adbBin, ["devices"], signal);
  for (const device of parseAdbDevices(devices.stdout.toString())) {
    if (!device.emulator) continue;
    const name = await runAdb(adbBin, ["-s", device.serial, "emu", "avd", "name"], signal);
    if (name.stdout.toString().split("\n")[0]!.trim() === avd) return device.serial;
  }
  return undefined;
}

async function hasBooted(adbBin: string, serial: string, signal: AbortSignal): Promise<boolean> {
  const result = await runAdb(adbBin, ["-s", serial, "shell", "getprop", "sys.boot_completed"], signal);
  return result.stdout.toString().trim() === "1";
}

/** Launches the emulator detached: it stays open after the agent is done. Its output goes to a log file. */
function launch(emulatorBin: string, args: string[]) {
  const logPath = path.join(tmpdir(), `finanfa-emulator-${process.pid}-${Date.now()}.log`);
  const log = openSync(logPath, "w");
  const child = spawn(emulatorBin, args, { detached: true, stdio: ["ignore", log, log] });
  closeSync(log);
  const state: { failure?: string } = {};
  const readLog = () => readFileSync(logPath, "utf-8").trim().split("\n").slice(-5).join("\n");
  child.on("error", (error) => (state.failure = error.message));
  child.on("exit", (code) => (state.failure = `the emulator stopped (exit ${code}).\n${readLog()}`));
  child.unref();
  return state;
}

interface StartInput {
  avd?: string;
  headless?: boolean;
}

export function createMobileStartEmulatorTool(adbBin: string, options: EmulatorOptions = {}): ToolDefinition<StartInput> {
  const bootTimeoutMs = options.bootTimeoutMs ?? BOOT_TIMEOUT_MS;
  const pollMs = options.pollMs ?? POLL_MS;

  /** Waits for the device to finish booting; `failure` reports a launch that died meanwhile. */
  async function waitForBoot(avd: string, signal: AbortSignal, failure: () => string | undefined): Promise<ToolResult> {
    const deadline = Date.now() + bootTimeoutMs;
    while (Date.now() < deadline && !signal.aborted) {
      const serial = await findRunning(adbBin, avd, signal);
      if (serial && (await hasBooted(adbBin, serial, signal))) {
        return { content: `${avd} is ready, serial ${serial}. It stays open; run_adb_command with "emu kill" closes it.`, isError: false };
      }
      const failed = failure();
      if (failed) return { content: `Could not start ${avd}: ${failed}`, isError: true };
      await sleep(pollMs);
    }
    return { content: `${avd} hasn't finished booting. It is still starting: check mobile_devices later.`, isError: true };
  }

  return {
    name: "mobile_start_emulator",
    description:
      "Start an Android emulator (virtual device) and wait until it has booted. Without avd, starts the only " +
      "one there is; when there are several, the error lists their names.",
    riskLevel: "ask",
    inputSchema: {
      type: "object",
      properties: {
        avd: { type: "string", description: "Virtual device name" },
        headless: { type: "boolean", description: "Without a window, for a machine with no display" },
      },
    },
    riskKey: (input) => input.avd ?? "default",
    describeCall: (input) => `start the Android emulator ${input.avd ?? ""}`.trim(),
    async handler(input, ctx) {
      const emulatorBin = options.emulatorBinary ?? findEmulator();
      const avds = await listAvds(emulatorBin, ctx.signal);
      if (!avds) return { content: "Android's emulator wasn't found. Install it with the Android SDK, or set ANDROID_HOME.", isError: true };

      // Only a name the emulator itself listed is ever passed back to it.
      const avd = input.avd ?? (avds.length === 1 ? avds[0] : undefined);
      if (!avd || !avds.includes(avd)) {
        return { content: avds.length ? `Give one of these as avd: ${avds.join(", ")}.` : "There is no virtual device. Create one in Android Studio.", isError: true };
      }

      if (await findRunning(adbBin, avd, ctx.signal)) return waitForBoot(avd, ctx.signal, () => undefined);
      const launched = launch(emulatorBin, ["-avd", avd, ...(input.headless ? ["-no-window", "-no-audio"] : [])]);
      return waitForBoot(avd, ctx.signal, () => launched.failure);
    },
  };
}
