import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import os from "node:os";

// A durable, append-only log of every outbound network destination the
// agent's own tools have contacted — separate from audit-log.ts (which
// records permission allow/deny decisions, not network destinations) so
// neither file's shape or read_*_log tool has to account for the other's
// fields. v1 is audit-only: it never blocks anything, including an
// address net-policy.ts's SSRF guard already refuses — the point is to
// give the user visibility into what the agent actually reached out to,
// starting with web_fetch/web_search (the two tools that make outbound
// requests with no human in the loop, riskLevel "safe").
function networkAuditDir(): string {
  return path.join(os.homedir(), ".finanfa-code", "audit");
}

export function networkAuditFilePath(date = new Date()): string {
  const iso = date.toISOString().slice(0, 10);
  return path.join(networkAuditDir(), `network-${iso}.jsonl`);
}

export interface NetworkEgressEvent {
  ts: string;
  sessionId: string;
  /** Which tool made this outbound request, e.g. "web_fetch" or "web_search". */
  tool: string;
  /** The exact URL attempted — for a redirect chain, one event per hop. */
  url: string;
  outcome: "allowed" | "blocked";
  /** Present only when outcome is "blocked" — net-policy.ts's reason, e.g. why an address was refused. */
  reason?: string;
}

export function appendNetworkEgressEvent(event: Omit<NetworkEgressEvent, "ts">): void {
  try {
    mkdirSync(networkAuditDir(), { recursive: true });
    // Sync I/O, same reasoning as audit-log.ts's appendAuditEvent: infrequent
    // relative to the request itself, and must be durable before the
    // caller's fetch resolves, not raced against whatever happens right after.
    appendFileSync(networkAuditFilePath(), JSON.stringify({ ts: new Date().toISOString(), ...event }) + "\n", "utf-8");
  } catch (err) {
    // A log write failure must never block or fail the actual network
    // request it's recording — same defensive convention as
    // audit-log.ts's appendAuditEvent.
    console.error(`Warning: failed to write network audit log event: ${err instanceof Error ? err.message : String(err)}`);
  }
}
