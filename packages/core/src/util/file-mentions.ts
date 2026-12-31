import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fg from "fast-glob";

const execFileAsync = promisify(execFile);
const GIT_MAX_OUTPUT = 32 * 1024 * 1024;

async function gitFiles(cwd: string, args: string[]): Promise<string[]> {
  const { stdout } = await execFileAsync("git", ["ls-files", "-z", ...args], { cwd, maxBuffer: GIT_MAX_OUTPUT });
  return stdout.split("\0").filter(Boolean);
}

/**
 * The files an "@" mention can point at, relative to cwd. Git answers when it
 * can, so .gitignore is respected; elsewhere every file but the usual noise.
 */
export async function listProjectFiles(cwd: string): Promise<string[]> {
  try {
    const [present, deleted] = await Promise.all([
      gitFiles(cwd, ["--cached", "--others", "--exclude-standard"]),
      gitFiles(cwd, ["--deleted"]),
    ]);
    const gone = new Set(deleted);
    return [...new Set(present)].filter((file) => !gone.has(file)).sort();
  } catch {
    const files = await fg("**/*", {
      cwd,
      onlyFiles: true,
      suppressErrors: true,
      ignore: ["**/node_modules/**", "**/.git/**"],
    });
    return files.sort();
  }
}
