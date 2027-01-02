import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { appendNetworkEgressEvent, networkAuditFilePath } from "../../src/observability/network-audit.js";
import { readNetworkAuditLogTool } from "../../src/tools/builtin/read-network-audit-log.js";
import { useTempHome } from "../helpers/temp-home.js";

const ctx = { cwd: "/tmp", sessionId: "s", signal: new AbortController().signal };

describe("network audit log (real JSONL file on disk)", () => {
  useTempHome();

  it("appendNetworkEgressEvent records one JSON line per event, with a timestamp added", async () => {
    appendNetworkEgressEvent({ sessionId: "s1", tool: "web_fetch", url: "https://example.com", outcome: "allowed" });

    const raw = await readFile(networkAuditFilePath(), "utf-8");
    const events = raw.trim().split("\n").map((l) => JSON.parse(l));
    expect(events).toHaveLength(1);
    expect(events[0].tool).toBe("web_fetch");
    expect(events[0].outcome).toBe("allowed");
    expect(typeof events[0].ts).toBe("string");
  });

  it("records a blocked attempt with its reason", async () => {
    appendNetworkEgressEvent({ sessionId: "s1", tool: "web_fetch", url: "http://169.254.169.254/", outcome: "blocked", reason: "private/internal address, blocked to prevent SSRF" });

    const raw = await readFile(networkAuditFilePath(), "utf-8");
    const events = raw.trim().split("\n").map((l) => JSON.parse(l));
    expect(events[0].outcome).toBe("blocked");
    expect(events[0].reason).toContain("SSRF");
  });

  it("read_network_audit_log tool summarizes recorded requests, listing blocked ones with their reason", async () => {
    appendNetworkEgressEvent({ sessionId: "s1", tool: "web_fetch", url: "https://example.com", outcome: "allowed" });
    appendNetworkEgressEvent({ sessionId: "s1", tool: "web_fetch", url: "http://169.254.169.254/", outcome: "blocked", reason: "private/internal address, blocked to prevent SSRF" });

    const result = await readNetworkAuditLogTool.handler({}, ctx);
    expect(result.isError).toBe(false);
    expect(result.content).toContain("2 outbound request(s) recorded");
    expect(result.content).toContain("1 blocked");
    expect(result.content).toContain("http://169.254.169.254/");
    expect(result.content).toContain("SSRF");
  });

  it("read_network_audit_log reports no file for a date nothing was recorded on", async () => {
    const result = await readNetworkAuditLogTool.handler({ date: "2001-01-01" }, ctx);
    expect(result.content).toContain("No network audit log file for that date");
  });

  it("read_network_audit_log with raw:true returns the unsummarized JSONL", async () => {
    appendNetworkEgressEvent({ sessionId: "s1", tool: "web_search", url: "https://html.duckduckgo.com/html/?q=x", outcome: "allowed" });
    const result = await readNetworkAuditLogTool.handler({ raw: true }, ctx);
    const lines = result.content.trim().split("\n");
    expect(() => JSON.parse(lines[0]!)).not.toThrow();
  });

  it("read_network_audit_log rejects an invalid date", async () => {
    const result = await readNetworkAuditLogTool.handler({ date: "not-a-date" }, ctx);
    expect(result.isError).toBe(true);
  });

  it("has 'safe' risk level (read-only)", () => {
    expect(readNetworkAuditLogTool.riskLevel).toBe("safe");
  });
});
