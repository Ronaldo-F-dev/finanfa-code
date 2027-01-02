import { appendLogEvent, dailyLogFilePath } from "./jsonl-log.js";

// A durable, append-only log of every outbound network destination the
// agent's own tools have contacted — separate from audit-log.ts (which
// records permission allow/deny decisions, not network destinations) so
// neither file's shape or read_*_log tool has to account for the other's
// fields. v1 is audit-only: it never blocks anything, including an
// address net-policy.ts's SSRF guard already refuses — the point is to
// give the user visibility into what the agent actually reached out to,
// starting with web_fetch/web_search (the two tools that make outbound
// requests with no human in the loop, riskLevel "safe").
export function networkAuditFilePath(date = new Date()): string {
  return dailyLogFilePath("network", date);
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
  appendLogEvent(networkAuditFilePath(), { ts: new Date().toISOString(), ...event }, (message) =>
    console.error(`Warning: failed to write network audit log event: ${message}`),
  );
}
