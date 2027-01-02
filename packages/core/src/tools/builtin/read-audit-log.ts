import type { ToolDefinition } from "../../core/types.js";
import { auditFilePath, type AuditEvent } from "../../observability/audit-log.js";
import { handleReadLogRequest, type ReadLogToolInput } from "../../observability/jsonl-log.js";

function summarize(events: AuditEvent[]): string {
  if (events.length === 0) return "No permission decisions recorded for that date.";

  const lines: string[] = [`${events.length} permission decision(s) recorded.`];
  const denies = events.filter((e) => e.decision === "deny");
  lines.push(`${denies.length} denied.`);
  if (denies.length > 0) {
    lines.push("", "Denied:");
    for (const e of denies) lines.push(`  ${e.ts} ${e.tool} (${e.riskKey}), source: ${e.source}, session ${e.sessionId}`);
  }
  return lines.join("\n");
}

export const readAuditLogTool: ToolDefinition<ReadLogToolInput> = {
  name: "read_audit_log",
  description:
    "Read this agent's own structured audit trail of permission decisions (every tool call allow/deny, which " +
    "code path decided it, a hook, yolo, an allowlist, a config rule, or a direct user answer) recorded so far " +
    "today (or a given date). Independent of the OpenTelemetry trace file (read_traces): a denied call never " +
    "reaches that one, since the tool is never actually invoked. Use this for a security/compliance review of " +
    "what this agent was allowed or refused to do. Pass raw:true to get the unsummarized JSONL instead.",
  riskLevel: "safe",
  inputSchema: {
    type: "object",
    properties: {
      date: { type: "string", description: "Date to read the audit log for, YYYY-MM-DD (defaults to today)" },
      raw: { type: "boolean", description: "Return the raw JSONL events instead of a summary" },
    },
  },
  describeCall: (input) => `read audit log${input.date ? ` for ${input.date}` : ""}`,
  handler: (input) =>
    handleReadLogRequest<AuditEvent>(
      input,
      auditFilePath,
      "No audit log file for that date, no permission decisions have been recorded yet.",
      summarize,
    ),
};
