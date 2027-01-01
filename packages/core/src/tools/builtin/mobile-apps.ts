import type { ToolDefinition, ToolResult } from "../../core/types.js";
import { resolveAllowedPath } from "./path-guard.js";
import { adbFailure, invalidSerial, runAdb, SERIAL_PROPERTY } from "./mobile.js";

// The build-and-check loop of an Android app: install the APK, launch it, and
// read what it logged, crashes included.

const INSTALL_TIMEOUT_MS = 180_000;

const PACKAGE_PROPERTY = { type: "string", description: "Application id, for instance com.example.app" } as const;

/** Package names go into the device shell's command line: letters, digits, `_` and dots only. */
function invalidPackage(name: string): ToolResult | undefined {
  if (/^[A-Za-z]\w*(\.\w+)+$/.test(name)) return undefined;
  return { content: `"${name}" isn't an application id such as com.example.app.`, isError: true };
}

interface InstallInput {
  serial: string;
  path: string;
}

function createMobileInstallTool(adbBin: string): ToolDefinition<InstallInput> {
  return {
    name: "mobile_install",
    description: "Install an APK of the project on an Android device or emulator, replacing the version already there (data is kept).",
    riskLevel: "ask",
    inputSchema: {
      type: "object",
      properties: { serial: SERIAL_PROPERTY, path: { type: "string", description: "The .apk file, relative to the project root" } },
      required: ["serial", "path"],
    },
    riskKey: (input) => `${input.serial}:${input.path}`,
    describeCall: (input) => `install ${input.path} on ${input.serial}`,
    async handler(input, ctx) {
      const refused = invalidSerial(input.serial);
      if (refused) return refused;
      const apk = resolveAllowedPath(ctx.cwd, input.path);
      if (!apk.toLowerCase().endsWith(".apk")) return { content: `${input.path} isn't an .apk file.`, isError: true };

      // -r replaces an installed app, -t accepts the test-only APKs debug builds can be.
      const result = await runAdb(adbBin, ["-s", input.serial, "install", "-r", "-t", apk], ctx.signal, INSTALL_TIMEOUT_MS);
      if (!result.ok || !result.stdout.toString().includes("Success")) return adbFailure("install the app", result);
      return { content: `Installed ${input.path} on ${input.serial}.`, isError: false };
    },
  };
}

interface LaunchInput {
  serial: string;
  package: string;
  restart?: boolean;
}

function createMobileLaunchTool(adbBin: string): ToolDefinition<LaunchInput> {
  return {
    name: "mobile_launch",
    description: "Open an installed Android app, as from its icon. With restart, stop it first to start from scratch.",
    riskLevel: "ask",
    inputSchema: {
      type: "object",
      properties: { serial: SERIAL_PROPERTY, package: PACKAGE_PROPERTY, restart: { type: "boolean" } },
      required: ["serial", "package"],
    },
    riskKey: (input) => `${input.serial}:${input.package}`,
    describeCall: (input) => `${input.restart ? "restart" : "open"} ${input.package} on ${input.serial}`,
    async handler(input, ctx) {
      const refused = invalidSerial(input.serial) ?? invalidPackage(input.package);
      if (refused) return refused;
      const shell = (...args: string[]) => runAdb(adbBin, ["-s", input.serial, "shell", ...args], ctx.signal);

      const resolved = await shell("cmd", "package", "resolve-activity", "--brief", "-c", "android.intent.category.LAUNCHER", input.package);
      const component = resolved.stdout.toString().trim().split("\n").pop()!.trim();
      if (!resolved.ok || !/^[\w.]+\/[\w.$]+$/.test(component)) {
        return { content: `${input.package} isn't installed on ${input.serial}, or has no screen to open.`, isError: true };
      }
      if (input.restart) await shell("am", "force-stop", input.package);
      // Quoted: an inner class's activity name holds a "$".
      const started = await shell("am", "start", "-n", `'${component}'`);
      if (!started.ok || /^Error/m.test(`${started.stdout.toString()}\n${started.stderr}`)) return adbFailure("open the app", started);
      return { content: `Opened ${input.package}. Check it with mobile_ui, and mobile_logs for errors.`, isError: false };
    },
  };
}

export function createMobileAppTools(adbBin: string): ToolDefinition[] {
  return [createMobileInstallTool(adbBin), createMobileLaunchTool(adbBin)];
}
