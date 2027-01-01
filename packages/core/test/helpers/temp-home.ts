import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach } from "vitest";

/** A fresh directory per test, also used as HOME so no real config or session is touched. */
export function useTempHome(): () => string {
  let dir = "";
  let originalHome: string | undefined;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "finanfa-test-"));
    originalHome = process.env.HOME;
    process.env.HOME = dir;
  });

  afterEach(async () => {
    process.env.HOME = originalHome;
    await rm(dir, { recursive: true, force: true });
  });

  return () => dir;
}
