import type { ToolDefinition } from "../../core/types.js";
import { runSubprocess } from "../../util/process.js";

// Unlike everything else in gsm-flash.ts, this is a real bypass, not a
// vendor-sanctioned maintenance mode: Xplo8E/Liter8 (github.com/Xplo8E/
// Liter8, MIT, macOS only) patches Apple's own boot chain (iBoot, the
// kernel, TXM) to disable code-signing enforcement, since Apple — unlike
// Android OEMs with their own bootloader-unlock or EDL/Download-Agent
// modes — provides no sanctioned unlock path for this at all. Added after
// discussing this distinction with the user, who confirmed it anyway for
// their own repair-shop, customer-consented use.
//
// Real, sharp limits worth restating in the tool itself, not just here:
// tethered (the phone only boots with the Mac running this tool present,
// every time — a repaired phone is not standalone), `fw restore-cfw`
// erases the device with no undo, support is iPhone 11 / iOS 27 only
// (a couple of other models experimental), and the whole thing stops
// working the moment Apple stops signing that iOS build, which can
// happen without notice.
//
// No pip/npm package or PATH-installed binary ships from the project
// (its own build output is `.build/release/liter8`) — like run_miunlock,
// the binary name below assumes the user puts their own build (or a
// wrapper script pointing at it) on PATH as `liter8`.
//
// A single riskLevel doesn't fit its `fw <verb>` subcommands any better
// than it fits terraform's or argocd's: `fw prepare`/`fw make-cfw` only
// touch local files, while `fw restore-cfw`/`fw boot`/`fw provision`/
// `fw finalize` touch a real, connected phone and can erase it — so this
// scopes its riskKey on the verb (`fw <verb>`), not just `fw`, the way
// createGenericCliTool's own default (args[0] only) would collapse them
// all into one "fw" key.

const DEFAULT_TIMEOUT_MS = 600_000; // building a CFW and restoring it over USB both take a while

export interface Liter8ToolOptions {
  liter8Binary?: string;
}

interface Liter8Input {
  args: string[];
  cwd?: string;
  timeout_ms?: number;
}

export function createLiter8Tool(options: Liter8ToolOptions = {}): ToolDefinition<Liter8Input> {
  const binary = options.liter8Binary ?? "liter8";

  return {
    name: "run_liter8",
    description:
      "Run Xplo8E/Liter8, a tethered jailbreak for iOS 27 on iPhone 11 (other A13 models experimental): " +
      "`fw prepare`, `fw make-cfw`, `fw restore-cfw`, `fw get-rd`, `fw boot-rd`, `fw bootstrap`, `fw provision`, " +
      "`fw get-boot`, `fw boot`, `fw finalize`, in that order. Pass the two-word subcommand as args[0]/args[1] " +
      "(e.g. ['fw', 'prepare', '--file', 'firmware.ipsw'], ['fw', 'restore-cfw']). " +
      "IMPORTANT: this is a real bypass of Apple's code-signing enforcement, not a vendor-sanctioned unlock " +
      "mode — confirm ownership/consent for this exact phone before running anything. `fw restore-cfw` erases " +
      "the device with no way back. The jailbreak is tethered: the phone only boots while this Mac is present " +
      "and running `fw boot` again, every time. It works only for the narrow device/iOS combination the tool " +
      "supports, and only for as long as Apple keeps signing that exact build — confirm with the user before " +
      "running a state-changing step (anything but `fw prepare`/`fw make-cfw`, which only touch local files) " +
      "unless they've explicitly asked for it.",
    riskLevel: "dangerous",
    inputSchema: {
      type: "object",
      properties: {
        args: { type: "array", items: { type: "string" }, description: "Two-word subcommand and flags, as a plain array (e.g. ['fw', 'restore-cfw'])" },
        cwd: { type: "string", description: "Working directory, relative to the project root (defaults to the project root)" },
        timeout_ms: { type: "number", description: `Timeout in milliseconds (default ${DEFAULT_TIMEOUT_MS})` },
      },
      required: ["args"],
    },
    riskKey: (input) => `run_liter8:${input.args.slice(0, 2).join(" ")}`,
    describeCall: (input) => `liter8 ${input.args.join(" ")}`,
    async handler(input, ctx) {
      const cwd = input.cwd ? `${ctx.cwd}/${input.cwd}` : ctx.cwd;
      return runSubprocess(binary, { cwd, sessionId: ctx.sessionId, timeoutMs: input.timeout_ms ?? DEFAULT_TIMEOUT_MS, signal: ctx.signal, args: input.args });
    },
  };
}
