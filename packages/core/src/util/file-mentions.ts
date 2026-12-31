import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fg from "fast-glob";

const execFileAsync = promisify(execFile);
const GIT_MAX_OUTPUT = 32 * 1024 * 1024;
const byName = (a: string, b: string): number => a.localeCompare(b);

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
    return [...new Set(present)].filter((file) => !gone.has(file)).sort(byName);
  } catch {
    const files = await fg("**/*", {
      cwd,
      onlyFiles: true,
      suppressErrors: true,
      ignore: ["**/node_modules/**", "**/.git/**"],
    });
    return files.sort(byName);
  }
}

/** Lower is better, undefined is no match. */
function matchTier(file: string, query: string): number | undefined {
  const lower = file.toLowerCase();
  const name = lower.slice(lower.lastIndexOf("/") + 1);
  if (name.startsWith(query)) return 0;
  if (lower.startsWith(query)) return 1;
  if (lower.includes(query)) return 2;
  let found = 0;
  for (const char of lower) {
    if (char === query[found]) found++;
  }
  return found === query.length ? 3 : undefined;
}

const depth = (file: string): number => file.split("/").length;

/** The files matching what was typed after "@", best first; shallow and short paths win ties. */
export function rankFiles(files: string[], query: string, limit = 8): string[] {
  const needle = query.toLowerCase();
  return files
    .flatMap((file) => {
      const tier = matchTier(file, needle);
      return tier === undefined ? [] : [{ file, tier }];
    })
    .sort(
      (a, b) =>
        a.tier - b.tier || depth(a.file) - depth(b.file) || a.file.length - b.file.length || a.file.localeCompare(b.file),
    )
    .slice(0, limit)
    .map((match) => match.file);
}

export interface Mention {
  /** Index of the "@" in the input. */
  start: number;
  query: string;
}

/** The mention being typed at the end of the input. An "@" inside a word (an email address) is not one. */
export function findMention(input: string): Mention | undefined {
  const match = /(?<!\S)@([^\s@]*)$/.exec(input);
  return match ? { start: match.index, query: match[1]! } : undefined;
}

/** Replaces the mention with the chosen path, quoted if it holds spaces, ready for the next word. */
export function applyMention(input: string, mention: Mention, file: string): string {
  const reference = /\s/.test(file) ? `@"${file}"` : `@${file}`;
  return `${input.slice(0, mention.start)}${reference} `;
}
