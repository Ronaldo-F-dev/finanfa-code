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

export interface ReadLogToolInput {
  date?: string;
  raw?: boolean;
}

/**
 * The read_*_log tools' shared handler shape: parse an optional date,
 * read that day's raw JSONL (or report there's none yet), and either
 * return it raw or hand the parsed events to the caller's own summarize
 * function. The only per-log differences are the file path, the
 * no-events-yet message, and how to summarize — everything else here is
 * identical between read_audit_log and read_network_audit_log.
 */
export async function handleReadLogRequest<T>(
  input: ReadLogToolInput,
  filePathFor: (date: Date) => string,
  noEventsYetMessage: string,
  summarize: (events: T[]) => string,
): Promise<{ content: string; isError: boolean }> {
  const date = input.date ? new Date(input.date) : new Date();
  if (Number.isNaN(date.getTime())) return { content: `"${input.date}" is not a valid date (expected YYYY-MM-DD).`, isError: true };

  const raw = await readRawLogFile(filePathFor(date));
  if (raw === undefined) return { content: noEventsYetMessage, isError: false };

  if (input.raw) return { content: raw, isError: false };
  return { content: summarize(parseJsonlLines<T>(raw)), isError: false };
}
