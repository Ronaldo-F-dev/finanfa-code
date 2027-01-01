import type { NeutralImage } from "@finanfa/core/src/core/types.js";
import type { MemoryType } from "@finanfa/core/src/memory/loader.js";
import type { SessionRunner } from "./session-runner.js";
import { buildHistoryReplay } from "./history.js";
import { runCompactCommand } from "@finanfa/core/src/core/loop.js";

const MEMORY_TYPES = new Set(["user", "feedback", "project", "reference"]);

/** Defensive: the panel only offers the four core types, so anything else (a hand-crafted message) becomes "user" instead of being written into frontmatter as-is. */
function memoryType(value: unknown): MemoryType {
  return typeof value === "string" && MEMORY_TYPES.has(value) ? (value as MemoryType) : "user";
}

/** A missing/unknown scope means the project copy, same as the web API. */
function scopeOf(value: unknown): "project" | "global" {
  return value === "global" ? "global" : "project";
}

export interface WebviewMessage {
  type: string;
  [key: string]: unknown;
}

/**
 * Routes messages arriving from the webview (webview_ready, user_message,
 * interrupt, permission_response, set_model, set_effort) to the real engine
 * — the VS Code-side mirror of packages/web-server/src/index.ts's own
 * ws.on("message") handling, minus the multi-connection concerns (no
 * per-connection message queue needed: a single webview panel talks to a
 * single SessionRunner, never two turns racing each other the way a
 * set_effort/user_message pair from the same browser tab could).
 *
 * Returned as a plain function (not a class bound to vscode.WebviewView) so
 * it's testable with a real SessionRunner and a fake `post` spy, no VS Code
 * process involved — see test/engine/message-handler.test.ts.
 */
export function createChatMessageHandler(
  runner: SessionRunner,
  resolvePending: (requestId: number, answer: string) => void,
  post: (msg: Record<string, unknown>) => void,
): (msg: WebviewMessage) => Promise<void> {
  // A plain mutable holder (not a bare closure variable) so each of the
  // per-case handlers below — split out of what used to be one large
  // switch, for a real reason: that single function's combined branching
  // across 8 message types was flagged as excessive Cognitive Complexity —
  // can read and set the same shared in-flight guard.
  const state = { turnInFlight: false };

  function sendSessionInfo(): void {
    post({
      type: "session_info",
      id: runner.session.id,
      title: runner.session.title,
      model: runner.session.model,
      providerKind: runner.providerKind,
      toolCount: runner.tools.list().length,
      effort: runner.session.effort,
    });
  }

  async function handleWebviewReady(): Promise<void> {
    sendSessionInfo();
    post({ type: "history", messages: buildHistoryReplay(runner.session) });
    // The webview outlives a session switch: without this, the plan mode toggle
    // keeps the previous conversation's state.
    postStatus();
    // Replayed like web-server does on WS connect: session.todos is persisted
    // with the session, so a resumed conversation keeps its board instead of
    // showing an empty one until the next todo_write call.
    post({ type: "todos", todos: runner.session.todos.list() });
    // Replaces web-client's fetch("/api/models")/fetch("/api/effort-tiers")
    // — no HTTP API in the extension, so both are pushed once up front
    // instead (see the plan's §1 on model_list being new vocabulary).
    const [models, tiers] = await Promise.all([runner.listModels(), runner.listEffortTiers()]);
    post({ type: "model_list", models: models.models });
    post({ type: "effort_tiers", tiers });
  }

  async function handleUserMessage(msg: WebviewMessage): Promise<void> {
    if (typeof msg.text !== "string") return;
    if (state.turnInFlight) {
      post({ type: "error", text: "A turn is already in progress, wait for it to finish (or interrupt) before sending another message." });
      return;
    }
    state.turnInFlight = true;
    try {
      await runner.sendMessage(msg.text, msg.images as NeutralImage[] | undefined);
    } catch (err) {
      post({ type: "error", text: `Unexpected error: ${err instanceof Error ? err.message : String(err)}` });
    } finally {
      state.turnInFlight = false;
    }
  }

  async function handleSetModel(msg: WebviewMessage): Promise<void> {
    if (typeof msg.model !== "string" || !msg.model || typeof msg.family !== "string") return;
    // Same guard as user_message, extended to cover set_model/set_effort:
    // both do real awaited work (probing Ollama, rebuilding a provider)
    // before touching session.model/providerKind — a user_message racing in
    // during that window would otherwise capture a stale provider for its
    // turn, the exact bug fixed on the web side (see web-server's own
    // comment on this same race).
    if (state.turnInFlight) {
      post({ type: "error", text: "A turn is already in progress, wait for it to finish before switching models." });
      return;
    }
    state.turnInFlight = true;
    try {
      const result = await runner.switchModel(msg.model as string, msg.family as string, typeof msg.baseUrl === "string" ? msg.baseUrl : undefined);
      if (result.ok) sendSessionInfo();
      else post({ type: "model_unavailable", model: result.model, family: result.family, message: result.message });
    } finally {
      state.turnInFlight = false;
    }
  }

  async function handleSetEffort(msg: WebviewMessage): Promise<void> {
    if (typeof msg.level !== "string") return;
    if (state.turnInFlight) {
      post({ type: "error", text: "A turn is already in progress, wait for it to finish before changing effort." });
      return;
    }
    state.turnInFlight = true;
    try {
      const result = await runner.setEffort(msg.level);
      if (result.ok) sendSessionInfo();
      else if (result.kind === "effort_needs_download") post({ type: "effort_needs_download", level: result.level, ollamaModel: result.ollamaModel });
      else if (result.kind === "model_unavailable") post({ type: "model_unavailable", model: result.model, family: result.family, message: result.message });
      else post({ type: "error", text: result.message });
    } finally {
      state.turnInFlight = false;
    }
  }

  async function handlePullOllamaModel(msg: WebviewMessage): Promise<void> {
    if (typeof msg.name !== "string" || !msg.name) return;
    const name = msg.name;
    try {
      await runner.pullOllamaModel(name, (completed, total) => post({ type: "ollama_pull_progress", name, completed, total }));
      post({ type: "ollama_pull_done", name });
    } catch (err) {
      post({ type: "ollama_pull_error", name, message: err instanceof Error ? err.message : String(err) });
    }
  }

  async function handleCompact(): Promise<void> {
    // Same turnInFlight guard user_message uses (compactSession replaces
    // session.messages wholesale, so a user_message racing in
    // mid-compaction would corrupt it), held for the whole call, not just
    // checked at the start. The actual busy/system-message/compaction
    // sequence itself lives in runCompactCommand (loop.ts), shared with
    // web-server's own "compact" branch — this used to be duplicated
    // near-verbatim between the two.
    if (state.turnInFlight) {
      post({ type: "error", text: "A turn is already in progress, wait for it to finish (or interrupt) before compacting." });
      return;
    }
    state.turnInFlight = true;
    try {
      const result = await runCompactCommand(runner.session, runner.provider, {
        setBusy: (busy, label) => post({ type: "busy", busy, label }),
        writeSystem: (text) => post({ type: "system", text }),
      });
      // The webview's timeline holds the old turns individually — tell it
      // to replace them with just the two-message summary now actually in
      // session.messages, same replace:true path a resumed session's
      // initial "history" reply already uses.
      if (result.replacedMessages) post({ type: "history", replace: true, messages: result.replacedMessages });
    } finally {
      state.turnInFlight = false;
    }
  }

  async function handleMcpStatus(): Promise<void> {
    post({ type: "mcp_status", servers: await runner.listMcpStatus() });
  }

  async function handleMcpConnect(msg: WebviewMessage): Promise<void> {
    if (typeof msg.name !== "string") return;
    await runner.mcpConnect(msg.name);
    // The connect may have just registered new mcp__* tools (or failed) —
    // answer with the fresh status either way, same as the web server.
    await handleMcpStatus();
  }

  async function handleMcpToggle(msg: WebviewMessage, enabled: boolean): Promise<void> {
    if (typeof msg.name !== "string") return;
    runner.mcpToggle(msg.name, enabled);
    await handleMcpStatus();
  }

  async function handleMcpReload(): Promise<void> {
    await runner.reloadMcpTools();
    await handleMcpStatus();
  }

  function handleSetPlanMode(msg: WebviewMessage): void {
    if (typeof msg.enabled !== "boolean") return;
    runner.session.planMode = msg.enabled;
    // Push a status right away instead of waiting for the next turn's own
    // status update: the toggle button should reflect the click immediately,
    // not only once the user sends another message.
    postStatus();
  }

  /** Same shape web-server's handleSetPlanMode sends. */
  function postStatus(): void {
    post({
      type: "status",
      status: {
        tokens: runner.session.usage.inputTokens + runner.session.usage.outputTokens,
        costUsd: runner.session.costUsd,
        model: runner.session.model,
        planMode: runner.session.planMode,
      },
    });
  }

  function handleToolsStatus(): void {
    post({ type: "tools_status", tools: runner.listToolStatus() });
  }

  function handleSetToolEnabled(msg: WebviewMessage): void {
    if (typeof msg.name !== "string" || typeof msg.enabled !== "boolean") return;
    runner.setToolEnabled(msg.name, msg.enabled);
    // Answer with the fresh list, like the web server does — the panel shows
    // the stored state, not just the click.
    post({ type: "tools_status", tools: runner.listToolStatus() });
  }

  async function handleMemoryStatus(): Promise<void> {
    try {
      const status = await runner.listMemoryStatus();
      post({ type: "memory_status", memories: status.memories, skills: status.skills });
    } catch (err) {
      reportMemoryError("load memory", err);
    }
  }

  function reportMemoryError(action: string, err: unknown): void {
    post({ type: "error", text: `Could not ${action}: ${err instanceof Error ? err.message : String(err)}` });
  }

  async function handleSaveMemory(msg: WebviewMessage): Promise<void> {
    if (typeof msg.name !== "string" || typeof msg.content !== "string") return;
    if (!msg.name.trim() || !msg.content.trim()) return;
    try {
      await runner.saveMemory({
        name: msg.name,
        description: typeof msg.description === "string" ? msg.description : "",
        type: memoryType(msg.memoryType),
        content: msg.content,
        scope: scopeOf(msg.scope),
      });
      // Every mutation answers with both refreshed lists, like the MCP and
      // tools handlers: the panel renders what the extension read back, not
      // what it hoped the click wrote.
      await handleMemoryStatus();
    } catch (err) {
      reportMemoryError("save memory", err);
    }
  }

  async function handleDeleteMemory(msg: WebviewMessage): Promise<void> {
    if (typeof msg.name !== "string" || !msg.name.trim()) return;
    try {
      await runner.deleteMemory(msg.name, scopeOf(msg.scope));
      await handleMemoryStatus();
    } catch (err) {
      reportMemoryError("delete memory", err);
    }
  }

  async function handleSaveSkill(msg: WebviewMessage): Promise<void> {
    if (typeof msg.name !== "string" || typeof msg.content !== "string") return;
    if (!msg.name.trim() || !msg.content.trim()) return;
    try {
      await runner.saveSkill({
        name: msg.name,
        description: typeof msg.description === "string" ? msg.description : "",
        content: msg.content,
        scope: scopeOf(msg.scope),
      });
      await handleMemoryStatus();
    } catch (err) {
      reportMemoryError("save skill", err);
    }
  }

  async function handleDeleteSkill(msg: WebviewMessage): Promise<void> {
    if (typeof msg.name !== "string" || !msg.name.trim()) return;
    try {
      await runner.deleteSkill(msg.name, scopeOf(msg.scope));
      await handleMemoryStatus();
    } catch (err) {
      reportMemoryError("delete skill", err);
    }
  }

  function handleInterrupt(): void {
    // Real reported regression this must not repeat (see git log: "Fix
    // Stop/interrupt being queued behind..."): interrupt has to preempt an
    // in-flight turn, never wait for one to finish first. No queue exists
    // yet in this handler (only user_message/interrupt are wired so far,
    // and this branch does nothing async), but chat-view-provider.ts must
    // call each incoming message independently — never `await` them in one
    // strict FIFO chain — once set_model/set_effort are added later and a
    // real ordering concern reappears, so interrupt can't get stuck behind
    // them either.
    for (const controller of runner.session.activeAbortControllers) controller.abort();
  }

  function handlePermissionResponse(msg: WebviewMessage): void {
    if (typeof msg.requestId === "number" && typeof msg.answer === "string") resolvePending(msg.requestId, msg.answer);
  }

  return async function handleWebviewMessage(msg: WebviewMessage): Promise<void> {
    switch (msg.type) {
      case "webview_ready":
        return handleWebviewReady();
      case "user_message":
        return handleUserMessage(msg);
      case "set_model":
        return handleSetModel(msg);
      case "set_effort":
        return handleSetEffort(msg);
      case "pull_ollama_model":
        return handlePullOllamaModel(msg);
      case "compact":
        return handleCompact();
      case "set_plan_mode":
        return handleSetPlanMode(msg);
      case "interrupt":
        return handleInterrupt();
      case "mcp_status":
        return handleMcpStatus();
      case "mcp_connect":
        return handleMcpConnect(msg);
      case "mcp_enable":
        return handleMcpToggle(msg, true);
      case "mcp_disable":
        return handleMcpToggle(msg, false);
      case "mcp_reload":
        return handleMcpReload();
      case "tools_status":
        return handleToolsStatus();
      case "set_tool_enabled":
        return handleSetToolEnabled(msg);
      case "memory_status":
        return handleMemoryStatus();
      case "save_memory":
        return handleSaveMemory(msg);
      case "delete_memory":
        return handleDeleteMemory(msg);
      case "save_skill":
        return handleSaveSkill(msg);
      case "delete_skill":
        return handleDeleteSkill(msg);
      case "permission_response":
        return handlePermissionResponse(msg);
      default:
        return;
    }
  };
}
