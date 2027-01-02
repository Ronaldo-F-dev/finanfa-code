import type { ToolDefinition } from "../../core/types.js";
import { networkAuditFilePath, type NetworkEgressEvent } from "../../observability/network-audit.js";
import { handleReadLogRequest, type ReadLogToolInput } from "../../observability/jsonl-log.js";

function summarize(events: NetworkEgressEvent[]): string {
  if (events.length === 0) return "No outbound network requests recorded for that date.";

  const lines: string[] = [`${events.length} outbound request(s) recorded.`];
  const blocked = events.filter((e) => e.outcome === "blocked");
  lines.push(`${blocked.length} blocked.`);
  if (blocked.length > 0) {
    lines.push("", "Blocked:");
    for (const e of blocked) lines.push(`  ${e.ts} ${e.tool}: ${e.url} — ${e.reason ?? "no reason recorded"}`);
  }
  return lines.join("\n");
}

export const readNetworkAuditLogTool: ToolDefinition<ReadLogToolInput> = {
  name: "read_network_audit_log",
  description:
    "Read this agent's own log of outbound network destinations contacted by web_fetch/web_search so far today " +
    "(or a given date) — every URL attempted, whether it was allowed or blocked (and why), independent of the " +
    "permission-decision audit trail (read_audit_log). Use this to review what the agent actually reached out to " +
    "on the network. Pass raw:true to get the unsummarized JSONL instead.",
  riskLevel: "safe",
  inputSchema: {
    type: "object",
    properties: {
      date: { type: "string", description: "Date to read the network audit log for, YYYY-MM-DD (defaults to today)" },
      raw: { type: "boolean", description: "Return the raw JSONL events instead of a summary" },
    },
  },
  describeCall: (input) => `read network audit log${input.date ? ` for ${input.date}` : ""}`,
  handler: (input) =>
    handleReadLogRequest<NetworkEgressEvent>(
      input,
      networkAuditFilePath,
      "No network audit log file for that date, no outbound requests have been recorded yet.",
      summarize,
    ),
};
