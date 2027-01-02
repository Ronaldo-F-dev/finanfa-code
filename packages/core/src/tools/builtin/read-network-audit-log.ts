import { readFile } from "node:fs/promises";
import type { ToolDefinition } from "../../core/types.js";
import { networkAuditFilePath, type NetworkEgressEvent } from "../../observability/network-audit.js";

function parseLines(raw: string): NetworkEgressEvent[] {
  const events: NetworkEgressEvent[] = [];
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line) as NetworkEgressEvent);
    } catch {
      continue;
    }
  }
  return events;
}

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

interface ReadNetworkAuditLogInput {
  date?: string;
  raw?: boolean;
}

export const readNetworkAuditLogTool: ToolDefinition<ReadNetworkAuditLogInput> = {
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
  async handler(input) {
    const date = input.date ? new Date(input.date) : new Date();
    if (Number.isNaN(date.getTime())) return { content: `"${input.date}" is not a valid date (expected YYYY-MM-DD).`, isError: true };

    let raw: string;
    try {
      raw = await readFile(networkAuditFilePath(date), "utf-8");
    } catch {
      return { content: "No network audit log file for that date, no outbound requests have been recorded yet.", isError: false };
    }

    if (input.raw) return { content: raw, isError: false };
    return { content: summarize(parseLines(raw)), isError: false };
  },
};
