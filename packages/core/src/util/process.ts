import { spawn, type ChildProcess } from "node:child_process";
import { truncateOrSpill, TRUNCATE_LARGE } from "./truncate.js";
import { buildBwrapArgs, shouldSandbox, type SandboxConfig } from "./sandbox.js";

/**
 * Shell to use for spawn's `shell` option. `shell: true` alone uses the OS
 * default — on Linux that's usually `/bin/sh`, which on Debian/Ubuntu is
 * `dash`, not bash: no brace expansion (`{a,b,c}`), no `[[ ]]`, no arrays.
 * A tool literally named "bash" (and a model that reasonably assumes bash
 * syntax works) should actually run bash. `true` still means the platform
 * default on Windows, where `/bin/bash` doesn't exist unless WSL/git-bash is
 * separately set up.
 */
export const SHELL: string | boolean = process.platform === "win32" ? true : "/bin/bash";

/**
 * Kills a child spawned with `detached: true` along with its entire process
 * group — not just the immediate process — so a backgrounded grandchild
 * (e.g. a dev server started with `command &` inside a script, without
 * redirecting its output) doesn't survive and keep an inherited stdio pipe
 * open forever, which would otherwise stop the parent's "close" event (and
 * whatever awaits it) from ever firing. Falls back to killing just the
 * immediate process if group-kill isn't available (e.g. on Windows, where
 * process groups work differently, or the process already exited).
 */
export function killProcessGroup(child: ChildProcess): void {
  if (typeof child.pid !== "number") return;
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    child.kill("SIGKILL");
  }
}

/**
 * As killProcessGroup, but resolves once the process has actually exited
 * (or after a short grace period, if its exit event never arrives) — for a
 * caller that needs whatever the process held, typically a listening port,
 * released before it returns. Real observed race: run_ios_ssh_command's
 * tunnel teardown returned right after sending the kill, and a loaded CI
 * runner still saw the port bound a moment later (an EADDRINUSE racing the
 * teardown test itself).
 */
export function killProcessGroupAndWait(child: ChildProcess, graceMs = 2_000): Promise<void> {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve();
      return;
    }
    const timer = setTimeout(resolve, graceMs);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    killProcessGroup(child);
  });
}

export interface RunSubprocessOptions {
  cwd: string;
  /** Used only to namespace spilled (overflow) output on disk — see truncateOrSpill. */
  sessionId: string;
  timeoutMs: number;
  /** Extra args, spawning as `spawn(command, args, {...})` instead of a raw shell string. */
  args?: string[];
  signal?: AbortSignal;
  /** Decide isError from the exit code (null if killed/never exited). Default: any nonzero code is an error. */
  isError?: (code: number | null) => boolean;
  /**
   * "labeled" (default, bash/run_tests style): always show both `--- stdout
   * ---`/`--- stderr ---` sections, even if empty. "compact" (check_python_types/
   * lint_javascript style): stdout unlabeled, stderr appended only if non-empty.
   */
  format?: "labeled" | "compact";
  /** OS-level sandbox (bubblewrap, Linux only) wrapping the spawned command — see sandbox.ts. Omitted/mode "off"/bwrap unavailable all mean unsandboxed, unchanged from before this option existed. */
  sandbox?: SandboxConfig;
}

export interface RunSubprocessResult {
  content: string;
  isError: boolean;
}

/**
 * Wraps the real spawn in `bwrap` (see sandbox.ts) — read-only bind of the
 * whole filesystem, read-write only for opts.cwd/tmp/curated cache dirs.
 * `detached: true` still applies to the OUTER bwrap process; verified
 * (see sandbox.ts's module comment) that killProcessGroup's host-side
 * process-group SIGKILL still reaches everything bwrap spawned inside the
 * sandbox, including an unredirected backgrounded grandchild — bwrap
 * doesn't put its children in a separate session/process group.
 */
function spawnSandboxed(command: string, opts: RunSubprocessOptions): ChildProcess {
  const bwrapArgs = buildBwrapArgs(opts.cwd, opts.sandbox?.extraWritablePaths, opts.sandbox?.network);
  const shellPath = typeof SHELL === "string" ? SHELL : "/bin/sh";
  const argv = opts.args ? [...bwrapArgs, "--", command, ...opts.args] : [...bwrapArgs, "--", shellPath, "-c", command];
  return spawn("bwrap", argv, { cwd: opts.cwd, detached: true });
}

/**
 * Shared spawn + timeout/kill + stdout/stderr accumulation + exit-code
 * formatting, extracted after the same ~35-40 lines were independently
 * copy-pasted (and drifted slightly) across bash.ts, run-tests.ts,
 * check-python-types.ts, and lint-javascript.ts.
 */
export function runSubprocess(command: string, opts: RunSubprocessOptions): Promise<RunSubprocessResult> {
  return new Promise((resolve) => {
    // detached: true — see killProcessGroup: a command that backgrounds
    // something without redirecting its output would otherwise hold the
    // stdio pipe open forever, past a plain kill of just the immediate
    // process.
    //
    // opts.signal is NOT passed to spawn()'s own `signal` option — Node's
    // built-in handling for that just calls child.kill(), the same
    // single-process kill killProcessGroup exists specifically to avoid (a
    // detached grandchild, e.g. a dev server backgrounded inside the
    // command, would survive). Instead, listen for the abort ourselves and
    // route it through the exact same killProcessGroup call the timeout
    // path already uses below.
    // opts.args means "run this exact argv, no shell involved" (every caller
    // except bash.ts, which passes a raw shell command string with no args)
    // — spawn's shell option concatenates command+args into ONE shell command
    // line with NO escaping (Node's own DEP0190 warning says as much), so an
    // args element containing `; rm -rf /` or `$(...)` would actually run.
    // Confirmed real via a local repro before this fix. spawnSandboxed above
    // already got this distinction right (args → direct exec under bwrap, no
    // "-c"); this mirrors it for the unsandboxed path.
    //
    // CodeQL js/shell-command-injection-from-environment flags this call:
    // opts.cwd traces back to process.cwd(), and the call also sets
    // `shell: SHELL`. That's a false positive — verified directly, not
    // assumed: `cwd` is never part of the string the shell parses. Node
    // chdir()s into it before exec'ing `command`/`args`, the same as
    // passing it to spawn with no shell option at all; a value like
    // `x; rm -rf ~` in it is just a literal (nonexistent) directory name,
    // never a second command. Reproduced locally: creating a directory
    // whose actual name contains `;` and a space, then spawning with `cwd`
    // set to that name and `shell: true`, ran nothing beyond the one
    // command — no injected command executed.
    const child = shouldSandbox(opts.sandbox)
      ? spawnSandboxed(command, opts)
      : opts.args
        ? spawn(command, opts.args, { cwd: opts.cwd, detached: true })
        : spawn(command, { cwd: opts.cwd, shell: SHELL, detached: true });
    // Nothing is ever written to a command's input: close it, so a command that waits for typed input (a credential
    // prompt, `cat` with no file) gets end-of-file at once instead of hanging until the timeout.
    child.stdin?.on("error", () => {});
    child.stdin?.end();
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let aborted = false;

    const timer = setTimeout(() => {
      timedOut = true;
      killProcessGroup(child);
    }, opts.timeoutMs);

    const onAbort = () => {
      aborted = true;
      killProcessGroup(child);
    };
    opts.signal?.addEventListener("abort", onAbort, { once: true });

    child.stdout?.on("data", (d) => (stdout += d));
    child.stderr?.on("data", (d) => (stderr += d));

    child.on("close", (code) => {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      void (async () => {
        const header = aborted ? "(cancelled, user interrupted)\n" : timedOut ? `(timed out after ${opts.timeoutMs}ms)\n` : `(exit code ${code})\n`;
        let content: string;
        if (opts.format === "compact") {
          const stderrBlock = stderr ? `\n--- stderr ---\n${await truncateOrSpill(opts.cwd, opts.sessionId, "stderr", stderr, TRUNCATE_LARGE)}` : "";
          content = `${header}${await truncateOrSpill(opts.cwd, opts.sessionId, "stdout", stdout, TRUNCATE_LARGE)}${stderrBlock}`;
        } else {
          content =
            `${header}--- stdout ---\n${await truncateOrSpill(opts.cwd, opts.sessionId, "stdout", stdout, TRUNCATE_LARGE)}\n` +
            `--- stderr ---\n${await truncateOrSpill(opts.cwd, opts.sessionId, "stderr", stderr, TRUNCATE_LARGE)}`;
        }
        const isError = aborted || timedOut || (opts.isError ? opts.isError(code) : code !== 0);
        resolve({ content, isError });
      })();
    });

    child.on("error", (err: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      // Now that this runs without a shell (see above), a missing binary
      // surfaces as Node's own terse "spawn X ENOENT" instead of the shell's
      // "X: command not found" — spell that out plainly so it's just as
      // clear to whoever (or whatever model) reads it.
      const detail = err.code === "ENOENT" ? `command not found: ${command}` : err.message;
      resolve({ content: `Failed to start "${command}": ${detail}`, isError: true });
    });
  });
}
