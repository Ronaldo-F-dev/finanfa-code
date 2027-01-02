import { appendLogEvent, dailyLogFilePath } from "./jsonl-log.js";

// A durable, append-only, security-focused audit trail of permission
// decisions — closing a real gap relative to a comparable project we
// audited against, which keeps a structured audit log of every
// allow/deny decision. The existing `~/.finanfa-code/traces/*.jsonl`
// (see jsonl-exporter.ts) is a perf/observability trace of tool-call
// durations — it has no permission semantics, and a DENIED call never
// even reaches it (loop.ts returns before the span starts). This is a
// separate, independent log, one JSON line per decision, so a compliance
// review or `jq`/`grep` query doesn't need to reconstruct decisions from
// tool-call spans or dig through a session transcript's tool_result
// blocks.
export function auditFilePath(date = new Date()): string {
  return dailyLogFilePath("", date);
}

/** Which code path in PermissionManager.check() produced the decision — lets a reviewer tell "the user typed 'n'" apart from "a PreToolUse hook blocked it" or "config already allows this by default". */
export type AuditDecisionSource =
  | "pre_tool_use_hook"
  | "yolo"
  | "session_allowlist"
  | "rule"
  | "default_for_risk_level"
  | "non_interactive"
  | "prepare_error"
  | "user_prompt"
  | "auto_approval_classifier"
  | "category_auto_approve";

export interface AuditEvent {
  ts: string;
  sessionId: string;
  cwd: string;
  tool: string;
  riskLevel: string;
  riskKey: string;
  decision: "allow" | "deny";
  source: AuditDecisionSource;
}

export function appendAuditEvent(event: Omit<AuditEvent, "ts">): void {
  appendLogEvent(auditFilePath(), { ts: new Date().toISOString(), ...event }, (message) =>
    console.error(`Warning: failed to write audit log event: ${message}`),
  );
}
