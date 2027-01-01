import { useCallback, useEffect, useRef, useState } from "react";

export type ToolRiskLevel = "safe" | "ask" | "dangerous";

export type TimelineItem =
  | { kind: "user"; id: string; text: string; images?: Attachment[] }
  | { kind: "assistant"; id: string; text: string; streaming: boolean }
  | {
      kind: "thinking";
      id: string;
      text: string;
      streaming: boolean;
    }
  | { kind: "log"; id: string; variant: "system" | "error"; text: string }
  | {
      kind: "tool_call";
      id: string;
      toolCallId: string;
      toolName: string;
      description: string;
      riskLevel: ToolRiskLevel;
      /** Filled in once the matching "tool_result" message arrives (by toolCallId) — undefined while the call is still running. */
      result?: { isError: boolean; content: string };
    }
  | { kind: "media"; id: string; mediaKind: "audio" | "image"; path: string; mimeType: string; webviewUri?: string };

export interface PermissionRequest {
  requestId: number;
  prompt: string;
}

export interface StatusInfo {
  tokens: number;
  costUsd: number;
  model: string;
  planMode?: boolean;
}

/** One row of the "mcp_status" payload (see McpPanel.tsx) — the same shape web-client's useAgentSocket delivers. */
export interface McpServerStatus {
  name: string;
  transport: string;
  connected: boolean;
  disabled: boolean;
  needsAuth: boolean;
  /** Already in this project's .finanfa-code/mcp.json, vs. shown from the built-in catalog and not yet added. */
  inProject: boolean;
}

export type TodoStatus = "pending" | "in_progress" | "completed";

/** One row of the "todos" payload — a live mirror of the agent's own todo_write checklist, same shape web-client's TodoPanel consumes. */
export interface TodoItem {
  content: string;
  status: TodoStatus;
}

/** One row of the "tools_status" payload the panel groups by riskLevel — enabled mirrors the session's disabledTools set on the extension side. */
export interface ToolStatus {
  name: string;
  riskLevel: ToolRiskLevel;
  enabled: boolean;
}

export type MemoryScope = "project" | "global";

/** One row of the "memory_status" payload — the same shape web-client's MemoryPanel consumes. */
export interface MemoryEntry {
  name: string;
  description: string;
  type: string;
  content: string;
  scope: MemoryScope;
}

export interface SkillEntry {
  name: string;
  description: string;
  content: string;
  scope: MemoryScope;
}

export interface MemoryStatus {
  memories: MemoryEntry[];
  skills: SkillEntry[];
}

export interface SessionInfo {
  id: string;
  title?: string;
  model: string;
  providerKind: string;
  toolCount: number;
  effort?: string;
}

export interface EffortNeedsDownload {
  level: string;
  ollamaModel: string;
}

export interface ModelUnavailable {
  model: string;
  family: string;
  message: string;
}

export interface Attachment {
  mimeType: string;
  base64: string;
}

export interface ModelOption {
  id: string;
  family: string;
  configured: boolean;
  baseUrl?: string;
  localModelId?: string;
}

export interface EffortTierInfo {
  id: string;
  label: string;
  description: string;
  model: string;
  ollamaModel?: string;
  installed: boolean;
}

export interface OllamaPullState {
  name: string;
  percent: number | null;
  error: string | null;
}

export interface SessionSummary {
  id: string;
  mtime: string;
  title?: string;
}

export interface ComposerInsertRequest {
  text: string;
  nonce: number;
}

let nextId = 1;
const uid = () => String(nextId++);

// Real, restricted browser context inside a VS Code webview — no fetch to
// same-origin API routes, no WebSocket, just this one channel.
// `acquireVsCodeApi` itself is declared globally by @types/vscode-webview
// (a real npm devDependency, see package.json) rather than hand-rolled.
const vscode = acquireVsCodeApi();

/**
 * Port of packages/web-client/src/hooks/useAgentSocket.ts — same message
 * vocabulary and the same big `switch(msg.type)`, only the transport
 * differs: postMessage/window "message" events instead of a WebSocket. See
 * the plan's §1 for the full protocol and why this is deliberately kept as
 * close to a line-for-line port as possible (review-friendly diff, keeps
 * the door open to a real shared package later).
 *
 * Dropped vs. the web version (see plan's "what to drop" list): plan mode
 * and the sessionId/projectId/reconnect concerns — exactly one persistent
 * connection per webview panel here, no "switch to a different session"
 * (that's the out-of-scope sidebar). The Tools, MCP and Memory panels'
 * plumbing is ported — see ToolsPanel.tsx, McpPanel.tsx and
 * MemoryPanel.tsx.
 */
export function useAgentBridge() {
  const [connected] = useState(true); // The extension host is always "there" once the webview exists — no connect/disconnect lifecycle to track.
  const [timeline, setTimeline] = useState<TimelineItem[]>([]);
  const [busy, setBusy] = useState<{ active: boolean; label?: string }>({ active: false });
  const [permissionRequest, setPermissionRequest] = useState<PermissionRequest | null>(null);
  const [status, setStatus] = useState<StatusInfo | null>(null);
  const [sessionInfo, setSessionInfo] = useState<SessionInfo | null>(null);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [effortTiers, setEffortTiers] = useState<EffortTierInfo[]>([]);
  const [modelUnavailable, setModelUnavailable] = useState<ModelUnavailable | null>(null);
  const [effortNeedsDownload, setEffortNeedsDownload] = useState<EffortNeedsDownload | null>(null);
  const [ollamaPull, setOllamaPull] = useState<OllamaPullState | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [composerInsert, setComposerInsert] = useState<ComposerInsertRequest | null>(null);
  const [mcpServers, setMcpServers] = useState<McpServerStatus[]>([]);
  // Distinguishes "the extension hasn't answered yet" from "the panel is
  // genuinely empty" — same loaded flag web-client's own MCP panel uses.
  const [mcpLoaded, setMcpLoaded] = useState(false);
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [toolsStatus, setToolsStatus] = useState<ToolStatus[]>([]);
  const [memoryStatus, setMemoryStatus] = useState<MemoryStatus>({ memories: [], skills: [] });
  // Same loaded flag as mcpLoaded: "no entry yet" must not render as "the
  // panel is genuinely empty" before the extension has answered at all.
  const [memoryLoaded, setMemoryLoaded] = useState(false);
  const streamingIdRef = useRef<string | null>(null);
  const composerInsertNonceRef = useRef(0);

  useEffect(() => {
    // No origin check: inside a VS Code webview this channel only ever
    // carries messages from the owning extension host (postMessage), not
    // arbitrary web content — there is no other origin able to reach it.
    // At most one reasoning block streams at a time, and its position is
    // derived from the timeline itself rather than tracked in a ref: scan
    // from the end for the open block. Slicing only the touched index keeps
    // React re-rendering just this item.
    function appendThinking(text: string): void {
      setTimeline((t) => {
        for (let i = t.length - 1; i >= 0; i--) {
          const item = t[i];
          if (item.kind === "thinking" && item.streaming) {
            const next = t.slice();
            next[i] = { ...item, text: item.text + text };
            return next;
          }
        }
        return [...t, { kind: "thinking", id: uid(), text, streaming: true }];
      });
    }

    /** A copy of `t` with the open reasoning block closed, if any — thinking always precedes the reply (or an error/turn end), and a block left "streaming" would keep its live indicator on. */
    function closingThinking(t: TimelineItem[]): TimelineItem[] {
      for (let i = t.length - 1; i >= 0; i--) {
        const item = t[i];
        if (item.kind === "thinking" && item.streaming) {
          const next = t.slice();
          next[i] = { ...item, streaming: false };
          return next;
        }
      }
      return t;
    }

    function onMessage(event: MessageEvent): void {
      const msg = event.data;
      switch (msg.type) {
        case "assistant_delta": {
          if (!streamingIdRef.current) {
            const id = uid();
            streamingIdRef.current = id;
            setTimeline((t) => [...closingThinking(t), { kind: "assistant", id, text: msg.text, streaming: true }]);
          } else {
            const id = streamingIdRef.current;
            setTimeline((t) => t.map((item) => (item.kind === "assistant" && item.id === id ? { ...item, text: item.text + msg.text } : item)));
          }
          break;
        }
        case "assistant_end": {
          setTimeline(closingThinking);
          const id = streamingIdRef.current;
          streamingIdRef.current = null;
          if (id) setTimeline((t) => t.map((item) => (item.kind === "assistant" && item.id === id ? { ...item, streaming: false } : item)));
          break;
        }
        case "thinking_delta":
          appendThinking(msg.text);
          break;
        case "system":
          setTimeline((t) => [...t, { kind: "log", id: uid(), variant: "system", text: msg.text }]);
          break;
        case "error":
          setTimeline(closingThinking);
          setTimeline((t) => [...t, { kind: "log", id: uid(), variant: "error", text: msg.text }]);
          break;
        case "tool_call":
          setTimeline((t) => [
            ...t,
            { kind: "tool_call", id: uid(), toolCallId: msg.toolCallId, toolName: msg.toolName, description: msg.description, riskLevel: msg.riskLevel },
          ]);
          break;
        case "tool_result":
          // Finds by toolCallId (the model's own stable tool_use id, sent
          // in the earlier "tool_call" message), not array position — the
          // matching call could in principle have scrolled out of the most
          // recent few items for a long turn with several tool calls.
          setTimeline((t) =>
            t.map((item) => (item.kind === "tool_call" && item.toolCallId === msg.toolCallId ? { ...item, result: { isError: msg.isError, content: msg.content } } : item)),
          );
          break;
        case "media":
          setTimeline((t) => [...t, { kind: "media", id: uid(), mediaKind: msg.kind, path: msg.path, mimeType: msg.mimeType, webviewUri: msg.webviewUri }]);
          break;
        case "busy":
          setBusy({ active: msg.busy, label: msg.label });
          break;
        case "status":
          setStatus(msg.status);
          break;
        case "ask":
          setPermissionRequest({ requestId: msg.requestId, prompt: msg.prompt });
          break;
        case "session_info": {
          setSessionInfo({ id: msg.id, title: msg.title, model: msg.model, providerKind: msg.providerKind, toolCount: msg.toolCount, effort: msg.effort });
          break;
        }
        case "model_list":
          setModels(msg.models);
          break;
        case "effort_tiers":
          setEffortTiers(msg.tiers);
          break;
        case "mcp_status":
          setMcpServers(msg.servers);
          setMcpLoaded(true);
          break;
        case "todos":
          setTodos(msg.todos ?? []);
          break;
        case "tools_status":
          setToolsStatus(msg.tools);
          break;
        case "memory_status":
          setMemoryStatus({ memories: msg.memories ?? [], skills: msg.skills ?? [] });
          setMemoryLoaded(true);
          break;
        case "sessions":
          setSessions(msg.sessions);
          break;
        case "insert_into_composer":
          composerInsertNonceRef.current += 1;
          setComposerInsert({ text: msg.text, nonce: composerInsertNonceRef.current });
          break;
        case "model_unavailable":
          setModelUnavailable({ model: msg.model, family: msg.family, message: msg.message });
          break;
        case "effort_needs_download":
          setEffortNeedsDownload({ level: msg.level, ollamaModel: msg.ollamaModel });
          break;
        case "ollama_pull_progress":
          setOllamaPull((prev) => ({
            name: msg.name ?? prev?.name ?? "",
            percent: typeof msg.total === "number" && msg.total > 0 ? Math.round(((msg.completed ?? 0) / msg.total) * 100) : (prev?.percent ?? null),
            error: null,
          }));
          break;
        case "ollama_pull_done":
          setOllamaPull(null);
          break;
        case "ollama_pull_error":
          setOllamaPull((prev) => (prev ? { ...prev, error: msg.message } : { name: "", percent: null, error: msg.message }));
          break;
        case "history": {
          const items: TimelineItem[] = (msg.messages as { role: "user" | "assistant" | "error"; content: string }[]).map((m) =>
            m.role === "error"
              ? { kind: "log", id: uid(), variant: "error", text: m.content }
              : ({ kind: m.role, id: uid(), text: m.content, ...(m.role === "assistant" ? { streaming: false } : {}) } as TimelineItem),
          );
          setTimeline((t) => (msg.replace ? items : [...items, ...t]));
          break;
        }
        default:
          break;
      }
    }

    window.addEventListener("message", onMessage);
    vscode.postMessage({ type: "webview_ready" });
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const sendMessage = useCallback((text: string, images?: Attachment[]) => {
    setTimeline((t) => [...t, { kind: "user", id: uid(), text, images }]);
    vscode.postMessage({ type: "user_message", text, images });
  }, []);

  const answerPermission = useCallback((requestId: number, answer: string) => {
    vscode.postMessage({ type: "permission_response", requestId, answer });
    setPermissionRequest((current) => (current?.requestId === requestId ? null : current));
  }, []);

  const interrupt = useCallback(() => vscode.postMessage({ type: "interrupt" }), []);
  const newChat = useCallback(() => vscode.postMessage({ type: "new_chat" }), []);
  const compact = useCallback(() => vscode.postMessage({ type: "compact" }), []);
  // Same gate as /plan in the CLI and web-server's set_plan_mode: core's
  // runTurn only allows read-only tools and exit_plan_mode while this is on.
  const setPlanMode = useCallback((enabled: boolean) => vscode.postMessage({ type: "set_plan_mode", enabled }), []);
  const switchModel = useCallback(
    (newModel: string, family: string, baseUrl?: string) => vscode.postMessage({ type: "set_model", model: newModel, family, baseUrl }),
    [],
  );
  const setEffort = useCallback((level: string) => vscode.postMessage({ type: "set_effort", level }), []);
  const pullOllamaModel = useCallback((name: string) => {
    setOllamaPull({ name, percent: 0, error: null });
    vscode.postMessage({ type: "pull_ollama_model", name });
  }, []);
  const dismissModelUnavailable = useCallback(() => setModelUnavailable(null), []);
  const dismissEffortNeedsDownload = useCallback(() => setEffortNeedsDownload(null), []);
  // Intercepted by chat-view-provider.ts directly (a native VS Code
  // notification, not engine wiring) — see its onDidReceiveMessage.
  const requestApiKeyHelp = useCallback((model: string) => vscode.postMessage({ type: "needs_api_key", model }), []);
  const listSessions = useCallback(() => vscode.postMessage({ type: "list_sessions" }), []);
  const switchSession = useCallback((id: string) => vscode.postMessage({ type: "switch_session", id }), []);
  const deleteSession = useCallback((id: string) => vscode.postMessage({ type: "delete_session", id }), []);
  // the web client; every mutation answers with a fresh mcp_status, so all
  // of these land in the case above.
  const requestMcpStatus = useCallback(() => vscode.postMessage({ type: "mcp_status" }), []);
  const mcpConnect = useCallback((name: string) => vscode.postMessage({ type: "mcp_connect", name }), []);
  const mcpToggle = useCallback(
    (name: string, enabled: boolean) => vscode.postMessage({ type: enabled ? "mcp_enable" : "mcp_disable", name }),
    [],
  );
  const mcpReload = useCallback(() => vscode.postMessage({ type: "mcp_reload" }), []);
  // Same "ask on open, the extension answers with the full list" contract as
  // the web client — set_tool_enabled's reply refreshes the panel, so both
  // paths land in the same tools_status case above.
  const requestToolsStatus = useCallback(() => vscode.postMessage({ type: "tools_status" }), []);
  const setToolEnabled = useCallback((name: string, enabled: boolean) => vscode.postMessage({ type: "set_tool_enabled", name, enabled }), []);
  // Same contract as tools/MCP: ask on open, and every mutation answers with
  // a fresh memory_status, so the panel never renders a stale optimistic row.
  const requestMemoryStatus = useCallback(() => vscode.postMessage({ type: "memory_status" }), []);
  // `type` is already the message kind in this protocol, so the note's own
  // type travels as `memoryType` (same reason it can't be spread in).
  const saveMemory = useCallback(
    (entry: MemoryEntry) =>
      vscode.postMessage({
        type: "save_memory",
        name: entry.name,
        description: entry.description,
        memoryType: entry.type,
        content: entry.content,
        scope: entry.scope,
      }),
    [],
  );
  const deleteMemory = useCallback((name: string, scope: MemoryScope) => vscode.postMessage({ type: "delete_memory", name, scope }), []);
  const saveSkill = useCallback(
    (entry: SkillEntry) =>
      vscode.postMessage({ type: "save_skill", name: entry.name, description: entry.description, content: entry.content, scope: entry.scope }),
    [],
  );
  const deleteSkill = useCallback((name: string, scope: MemoryScope) => vscode.postMessage({ type: "delete_skill", name, scope }), []);

  return {
    connected,
    timeline,
    busy,
    permissionRequest,
    status,
    sessionInfo,
    models,
    effortTiers,
    modelUnavailable,
    effortNeedsDownload,
    ollamaPull,
    sendMessage,
    answerPermission,
    interrupt,
    newChat,
    compact,
    setPlanMode,
    switchModel,
    setEffort,
    pullOllamaModel,
    dismissModelUnavailable,
    dismissEffortNeedsDownload,
    requestApiKeyHelp,
    sessions,
    listSessions,
    switchSession,
    deleteSession,
    composerInsert,
    mcpServers,
    mcpLoaded,
    requestMcpStatus,
    mcpConnect,
    mcpToggle,
    mcpReload,
    todos,
    toolsStatus,
    requestToolsStatus,
    setToolEnabled,
    memoryStatus,
    memoryLoaded,
    requestMemoryStatus,
    saveMemory,
    deleteMemory,
    saveSkill,
    deleteSkill,
  };
}
