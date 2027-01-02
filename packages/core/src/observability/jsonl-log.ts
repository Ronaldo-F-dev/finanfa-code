import { appendFileSync, mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";

// Shared plumbing for this agent's append-only, one-JSON-line-per-event
// log files under ~/.finanfa-code/audit/ — used by both audit-log.ts
// (permission decisions) and network-audit.ts (outbound network
// destinations). Each log keeps its own event shape and its own file
// name, but the directory, date-bucketing, sync-append-with-swallowed-
// error, and read-and-parse-lines logic is identical, so it lives here
// once instead of twice.

export function auditLogDir(): string {
  return path.join(os.homedir(), ".finanfa-code", "audit");
}

export function dailyLogFilePath(prefix: string, date = new Date()): string {
  const iso = date.toISOString().slice(0, 10);
  return path.join(auditLogDir(), prefix ? `${prefix}-${iso}.jsonl` : `${iso}.jsonl`);
}

/**
 * Appends one JSON-serialized event as a line to filePath, creating the
 * audit directory if needed. Sync I/O: these logs are written at most
 * once per tool call (gated by a human prompt or a network request, not
 * a hot path), and must be durable before the caller's own operation
 * returns, not raced against whatever happens right after. A write
 * failure must never block or fail the real operation it's recording,
 * so it's only logged via onWriteError, never thrown.
 */
export function appendLogEvent(filePath: string, event: object, onWriteError: (message: string) => void): void {
  try {
    mkdirSync(auditLogDir(), { recursive: true });
    appendFileSync(filePath, JSON.stringify(event) + "\n", "utf-8");
  } catch (err) {
    onWriteError(err instanceof Error ? err.message : String(err));
  }
}

export function parseJsonlLines<T>(raw: string): T[] {
  const events: T[] = [];
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line) as T);
    } catch {
      continue;
    }
  }
  return events;
}

/** Reads a daily log file's raw JSONL text, or undefined if it doesn't exist yet (nothing logged for that date). */
export async function readRawLogFile(filePath: string): Promise<string | undefined> {
  try {
    return await readFile(filePath, "utf-8");
  } catch {
    return undefined;
  }
}
