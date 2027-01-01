import { beforeEach, afterAll } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ToolContext } from "../../src/core/types.js";
import { createMobileTools } from "../../src/tools/builtin/mobile.js";

export const FAKE_ADB = fileURLToPath(new URL("../fixtures/fake-mobile-adb.mjs", import.meta.url));

export function mobileTool(name: string, adbBinary = FAKE_ADB) {
  return createMobileTools({ adbBinary }).find((t) => t.name === name)!;
}

/** For a suite that checks what reached adb: a fresh log and project folder, removed afterwards. */
export function useFakeAdbLog(): { ctx: ToolContext; sent: () => string[][] } {
  const dir = mkdtempSync(path.join(tmpdir(), "finanfa-mobile-"));
  const log = path.join(dir, "adb.log");

  beforeEach(() => {
    writeFileSync(log, "");
    process.env.FAKE_ADB_LOG = log;
  });
  afterAll(() => {
    delete process.env.FAKE_ADB_LOG;
    rmSync(dir, { recursive: true, force: true });
  });

  return {
    ctx: { cwd: dir, sessionId: "s", signal: new AbortController().signal },
    /** The logged arguments, one array per call. */
    sent: (): string[][] => readFileSync(log, "utf-8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as string[]),
  };
}
