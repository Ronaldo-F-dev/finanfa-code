import type { ToolDefinition, ToolResult } from "../../core/types.js";
import { resolveAllowedPath } from "./path-guard.js";
import { adbFailure, invalidSerial, runAdb, SERIAL_PROPERTY } from "./mobile.js";

// The build-and-check loop of an Android app: install the APK, launch it, and
// read what it logged, crashes included.

const INSTALL_TIMEOUT_MS = 180_000;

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

export function createMobileAppTools(adbBin: string): ToolDefinition[] {
  return [createMobileInstallTool(adbBin)];
}
