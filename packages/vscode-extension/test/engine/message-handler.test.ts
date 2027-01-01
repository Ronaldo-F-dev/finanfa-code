import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { AgentSession } from "@finanfa/core/src/core/session.js";
import { ToolRegistry } from "@finanfa/core/src/tools/registry.js";
import { createChatMessageHandler } from "../../src/engine/message-handler.js";
import type { SessionRunner } from "../../src/engine/session-runner.js";
import type { LlmProvider, StreamTurnResult } from "@finanfa/core/src/core/types.js";

// Routing logic only — a real AgentSession (cheap, no network) stands in for
// a full SessionRunner via a stub sendMessage, so these tests focus purely
// on "does each incoming message type get routed correctly" without needing
// a real provider/fake HTTP server (that end-to-end path is already covered
// by session-runner.test.ts).
async function makeFakeRunner(
  sendMessage = vi.fn(),
  overrides: Partial<SessionRunner> = {},
): Promise<{ runner: SessionRunner; dir: string }> {
  const dir = await mkdtemp(path.join(tmpdir(), "finanfa-message-handler-"));
  const session = new AgentSession({ cwd: dir, model: "m", systemPrompt: "s" });
  const runner: SessionRunner = {
    session,
    provider: undefined as never,
    tools: new ToolRegistry(),
    permissions: undefined as never,
    mcp: undefined as never,
    browser: undefined as never,
    commands: undefined as never,
    providerKind: "openai-compatible",
    sendMessage,
    listModels: vi.fn().mockResolvedValue({ activeProviderKind: "openai-compatible", defaultModel: "m", models: [] }),
    listEffortTiers: vi.fn().mockResolvedValue([]),
    switchModel: vi.fn().mockResolvedValue({ ok: true }),
    setEffort: vi.fn().mockResolvedValue({ ok: true }),
    listMcpStatus: vi.fn().mockResolvedValue([]),
    mcpConnect: vi.fn().mockResolvedValue(undefined),
    mcpToggle: vi.fn(),
    reloadMcpTools: vi.fn().mockResolvedValue(undefined),
    listToolStatus: vi.fn().mockReturnValue([]),
    setToolEnabled: vi.fn(),
    listMemoryStatus: vi.fn().mockResolvedValue({ memories: [], skills: [] }),
    saveMemory: vi.fn().mockResolvedValue(undefined),
    deleteMemory: vi.fn().mockResolvedValue(undefined),
    saveSkill: vi.fn().mockResolvedValue(undefined),
    deleteSkill: vi.fn().mockResolvedValue(undefined),
    pullOllamaModel: vi.fn().mockResolvedValue(undefined),
    dispose: vi.fn(),
    ...overrides,
  };
  return { runner, dir };
}

describe("createChatMessageHandler", () => {
  it("webview_ready posts session_info, the replayed history and todo list, then model_list/effort_tiers", async () => {
    const { runner, dir } = await makeFakeRunner();
    try {
      runner.session.messages = [{ role: "user", content: "earlier" }, { role: "assistant", content: "reply" }];
      runner.session.todos.set([{ content: "ship the todo board", status: "in_progress" }]);
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await handle({ type: "webview_ready" });

      expect(post).toHaveBeenCalledWith(
        expect.objectContaining({ type: "session_info", id: runner.session.id, model: "m", providerKind: "openai-compatible" }),
      );
      expect(post).toHaveBeenCalledWith({
        type: "history",
        messages: [
          { role: "user", content: "earlier" },
          { role: "assistant", content: "reply" },
        ],
      });
      expect(post).toHaveBeenCalledWith({ type: "todos", todos: [{ content: "ship the todo board", status: "in_progress" }] });
      expect(runner.listModels).toHaveBeenCalled();
      expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "model_list", models: [] }));
      expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "effort_tiers", tiers: [] }));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("user_message calls sendMessage with the text and images", async () => {
    const sendMessage = vi.fn().mockResolvedValue(undefined);
    const { runner, dir } = await makeFakeRunner(sendMessage);
    try {
      const handle = createChatMessageHandler(runner, vi.fn(), vi.fn());
      const images = [{ mimeType: "image/png", base64: "abc" }];

      await handle({ type: "user_message", text: "hello", images });

      expect(sendMessage).toHaveBeenCalledWith("hello", images);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("rejects a second user_message while one is still in flight", async () => {
    let resolveFirst!: () => void;
    const sendMessage = vi.fn().mockImplementation(() => new Promise<void>((resolve) => (resolveFirst = resolve)));
    const { runner, dir } = await makeFakeRunner(sendMessage);
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      const firstCall = handle({ type: "user_message", text: "one" });
      await handle({ type: "user_message", text: "two" });

      expect(sendMessage).toHaveBeenCalledTimes(1);
      expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "error", text: expect.stringContaining("already in progress") }));

      resolveFirst();
      await firstCall;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("a sendMessage that throws is reported as an error, not left to reject the handler", async () => {
    const sendMessage = vi.fn().mockRejectedValue(new Error("boom"));
    const { runner, dir } = await makeFakeRunner(sendMessage);
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await expect(handle({ type: "user_message", text: "x" })).resolves.toBeUndefined();
      expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "error", text: expect.stringContaining("boom") }));

      // The in-flight guard must clear even after a failure — otherwise
      // every later message would wrongly be told a turn is still running.
      await handle({ type: "user_message", text: "y" });
      expect(sendMessage).toHaveBeenCalledTimes(2);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("compact summarizes the conversation via runner.provider and tells the webview to replace its history", async () => {
    const fakeProvider: LlmProvider = {
      async streamTurn(): Promise<StreamTurnResult> {
        return { assistantMessage: { role: "assistant", content: "Summary of the earlier conversation." }, usage: { inputTokens: 1, outputTokens: 1 }, stopReason: "end_turn" };
      },
    };
    const { runner, dir } = await makeFakeRunner(vi.fn(), { provider: fakeProvider });
    try {
      runner.session.messages = [
        { role: "user", content: "hello" },
        { role: "assistant", content: "hi there" },
      ];
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await handle({ type: "compact" });

      expect(post).toHaveBeenCalledWith({ type: "busy", busy: true, label: "compacting" });
      expect(post).toHaveBeenCalledWith({ type: "busy", busy: false });
      expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "system", text: expect.stringContaining("Compacted 2 messages") }));
      expect(post).toHaveBeenCalledWith({
        type: "history",
        replace: true,
        messages: [
          { role: "user", content: "[Earlier conversation compacted to save context, see the summary below]" },
          { role: "assistant", content: "Summary of the earlier conversation." },
        ],
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("compact leaves the conversation unchanged and reports so when there's nothing to compact", async () => {
    const { runner, dir } = await makeFakeRunner();
    try {
      // A fresh session's messages array is empty — compactSession's own
      // early-return case, not a provider failure.
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await handle({ type: "compact" });

      expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "system", text: expect.stringContaining("Nothing to compact") }));
      expect(post).not.toHaveBeenCalledWith(expect.objectContaining({ type: "history" }));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("compact is rejected with an error while a turn is in flight, same as user_message", async () => {
    let resolveFirst!: () => void;
    const sendMessage = vi.fn().mockImplementation(() => new Promise<void>((resolve) => (resolveFirst = resolve)));
    const { runner, dir } = await makeFakeRunner(sendMessage);
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      const firstCall = handle({ type: "user_message", text: "one" });
      await handle({ type: "compact" });

      expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "error", text: expect.stringContaining("in progress") }));

      resolveFirst();
      await firstCall;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  describe("plan mode", () => {
    let dir: string;
    let session: Awaited<ReturnType<typeof makeFakeRunner>>["runner"]["session"];
    let handle: ReturnType<typeof createChatMessageHandler>;
    const post = vi.fn();
    const status = (planMode: boolean) => ({ type: "status", status: expect.objectContaining({ model: "m", planMode }) });

    beforeEach(async () => {
      const fake = await makeFakeRunner();
      dir = fake.dir;
      session = fake.runner.session;
      post.mockClear();
      handle = createChatMessageHandler(fake.runner, vi.fn(), post);
    });

    afterEach(async () => {
      await rm(dir, { recursive: true, force: true });
    });

    it("is posted on webview_ready, so a new conversation resets the toggle", async () => {
      await handle({ type: "webview_ready" });

      expect(post).toHaveBeenCalledWith(status(false));
    });

    it("is enabled and posted right away, without waiting for a turn", async () => {
      await handle({ type: "set_plan_mode", enabled: true });

      expect(session.planMode).toBe(true);
      expect(post).toHaveBeenCalledWith(status(true));
    });

    it("is turned back off", async () => {
      await handle({ type: "set_plan_mode", enabled: true });
      await handle({ type: "set_plan_mode", enabled: false });

      expect(session.planMode).toBe(false);
      expect(post).toHaveBeenLastCalledWith(status(false));
    });

    it("ignores a non-boolean value without posting a status", async () => {
      await handle({ type: "set_plan_mode", enabled: "yes" });
      await handle({ type: "set_plan_mode" });

      expect(session.planMode).toBe(false);
      expect(post).not.toHaveBeenCalledWith(expect.objectContaining({ type: "status" }));
    });
  });

  it("interrupt aborts every active controller on the session", async () => {
    const { runner, dir } = await makeFakeRunner();
    try {
      const controller = new AbortController();
      runner.session.activeAbortControllers.add(controller);
      const handle = createChatMessageHandler(runner, vi.fn(), vi.fn());

      await handle({ type: "interrupt" });

      expect(controller.signal.aborted).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("permission_response forwards requestId/answer to resolvePending", async () => {
    const { runner, dir } = await makeFakeRunner();
    try {
      const resolvePending = vi.fn();
      const handle = createChatMessageHandler(runner, resolvePending, vi.fn());

      await handle({ type: "permission_response", requestId: 3, answer: "y" });

      expect(resolvePending).toHaveBeenCalledWith(3, "y");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("set_model calls switchModel and posts session_info on success", async () => {
    const { runner, dir } = await makeFakeRunner();
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await handle({ type: "set_model", model: "claude-sonnet-5", family: "anthropic" });

      expect(runner.switchModel).toHaveBeenCalledWith("claude-sonnet-5", "anthropic", undefined);
      expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "session_info" }));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("set_model posts model_unavailable instead of session_info when switchModel refuses", async () => {
    const { runner, dir } = await makeFakeRunner(vi.fn(), {
      switchModel: vi.fn().mockResolvedValue({ ok: false, kind: "model_unavailable", model: "claude-opus-5", family: "anthropic", message: "no key" }),
    });
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await handle({ type: "set_model", model: "claude-opus-5", family: "anthropic" });

      expect(post).toHaveBeenCalledWith({ type: "model_unavailable", model: "claude-opus-5", family: "anthropic", message: "no key" });
      expect(post).not.toHaveBeenCalledWith(expect.objectContaining({ type: "session_info" }));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("set_model is rejected with an error while a turn is in flight, same as user_message", async () => {
    let resolveFirst!: () => void;
    const sendMessage = vi.fn().mockImplementation(() => new Promise<void>((resolve) => (resolveFirst = resolve)));
    const { runner, dir } = await makeFakeRunner(sendMessage);
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      const firstCall = handle({ type: "user_message", text: "one" });
      await handle({ type: "set_model", model: "claude-sonnet-5", family: "anthropic" });

      expect(runner.switchModel).not.toHaveBeenCalled();
      expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "error", text: expect.stringContaining("in progress") }));

      resolveFirst();
      await firstCall;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("set_effort calls setEffort and posts session_info on success", async () => {
    const { runner, dir } = await makeFakeRunner();
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await handle({ type: "set_effort", level: "medium" });

      expect(runner.setEffort).toHaveBeenCalledWith("medium");
      expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "session_info" }));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("set_effort posts effort_needs_download when the tier's model isn't installed", async () => {
    const { runner, dir } = await makeFakeRunner(vi.fn(), {
      setEffort: vi.fn().mockResolvedValue({ ok: false, kind: "effort_needs_download", level: "medium", ollamaModel: "qwen3:4b-instruct" }),
    });
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await handle({ type: "set_effort", level: "medium" });

      expect(post).toHaveBeenCalledWith({ type: "effort_needs_download", level: "medium", ollamaModel: "qwen3:4b-instruct" });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("pull_ollama_model streams progress then done", async () => {
    const pullOllamaModel = vi.fn().mockImplementation(async (_name: string, onProgress: (c?: number, t?: number) => void) => {
      onProgress(50, 100);
    });
    const { runner, dir } = await makeFakeRunner(vi.fn(), { pullOllamaModel });
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await handle({ type: "pull_ollama_model", name: "qwen3:4b-instruct" });

      expect(post).toHaveBeenCalledWith({ type: "ollama_pull_progress", name: "qwen3:4b-instruct", completed: 50, total: 100 });
      expect(post).toHaveBeenCalledWith({ type: "ollama_pull_done", name: "qwen3:4b-instruct" });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("pull_ollama_model posts ollama_pull_error when the pull rejects", async () => {
    const { runner, dir } = await makeFakeRunner(vi.fn(), { pullOllamaModel: vi.fn().mockRejectedValue(new Error("network down")) });
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await handle({ type: "pull_ollama_model", name: "qwen3:4b-instruct" });

      expect(post).toHaveBeenCalledWith({ type: "ollama_pull_error", name: "qwen3:4b-instruct", message: "network down" });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("mcp_status replies with the runner's own server list", async () => {
    const servers = [{ name: "notion", transport: "http", connected: true, disabled: false, needsAuth: false, inProject: true }];
    const { runner, dir } = await makeFakeRunner(vi.fn(), { listMcpStatus: vi.fn().mockResolvedValue(servers) });
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await handle({ type: "mcp_status" });

      expect(post).toHaveBeenCalledWith({ type: "mcp_status", servers });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("mcp_connect connects on the runner and answers with the refreshed status", async () => {
    const servers = [{ name: "notion", transport: "http", connected: true, disabled: false, needsAuth: false, inProject: true }];
    const { runner, dir } = await makeFakeRunner(vi.fn(), { listMcpStatus: vi.fn().mockResolvedValue(servers) });
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await handle({ type: "mcp_connect", name: "notion" });

      expect(runner.mcpConnect).toHaveBeenCalledWith("notion");
      expect(post).toHaveBeenCalledWith({ type: "mcp_status", servers });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("mcp_disable/mcp_enable route to the runner's own enable flag and refresh the list", async () => {
    const { runner, dir } = await makeFakeRunner();
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await handle({ type: "mcp_disable", name: "notion" });
      expect(runner.mcpToggle).toHaveBeenCalledWith("notion", false);

      await handle({ type: "mcp_enable", name: "notion" });
      expect(runner.mcpToggle).toHaveBeenLastCalledWith("notion", true);
      // Every mutation is answered with a fresh list, same as the web server.
      expect(post).toHaveBeenCalledWith({ type: "mcp_status", servers: [] });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("mcp_reload reloads tools and answers with the refreshed status", async () => {
    const { runner, dir } = await makeFakeRunner();
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await handle({ type: "mcp_reload" });

      expect(runner.reloadMcpTools).toHaveBeenCalled();
      expect(post).toHaveBeenCalledWith({ type: "mcp_status", servers: [] });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("mcp_connect/mcp_enable ignore a malformed payload without touching the runner", async () => {
    const { runner, dir } = await makeFakeRunner();
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await handle({ type: "mcp_connect" });
      await handle({ type: "mcp_enable", name: 7 });

      expect(runner.mcpConnect).not.toHaveBeenCalled();
      expect(runner.mcpToggle).not.toHaveBeenCalled();
      expect(post).not.toHaveBeenCalled();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("tools_status replies with the runner's own tool list", async () => {
    const tools = [
      { name: "read_file", riskLevel: "safe" as const, enabled: true },
      { name: "bash", riskLevel: "ask" as const, enabled: false },
    ];
    const { runner, dir } = await makeFakeRunner(vi.fn(), { listToolStatus: vi.fn().mockReturnValue(tools) });
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await handle({ type: "tools_status" });

      expect(post).toHaveBeenCalledWith({ type: "tools_status", tools });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("set_tool_enabled applies the toggle on the runner and answers with the refreshed list", async () => {
    const refreshed = [{ name: "bash", riskLevel: "ask" as const, enabled: false }];
    const { runner, dir } = await makeFakeRunner(vi.fn(), { listToolStatus: vi.fn().mockReturnValue(refreshed) });
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await handle({ type: "set_tool_enabled", name: "bash", enabled: false });

      expect(runner.setToolEnabled).toHaveBeenCalledWith("bash", false);
      // The panel renders only what tools_status delivered, so this reply is
      // what actually flips the row — not the click itself.
      expect(post).toHaveBeenCalledWith({ type: "tools_status", tools: refreshed });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("set_tool_enabled ignores a malformed payload without touching the runner", async () => {
    const { runner, dir } = await makeFakeRunner();
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await handle({ type: "set_tool_enabled", name: "bash" });
      await handle({ type: "set_tool_enabled", name: 7, enabled: true });

      expect(runner.setToolEnabled).not.toHaveBeenCalled();
      expect(post).not.toHaveBeenCalledWith(expect.objectContaining({ type: "tools_status" }));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("memory_status replies with both the memory and skill lists", async () => {
    const memories = [{ name: "deploy", description: "How we ship", type: "project", content: "Run the workflow.", scope: "project" as const }];
    const skills = [{ name: "release", description: "Steps", content: "Tag first.", scope: "global" as const }];
    const { runner, dir } = await makeFakeRunner(vi.fn(), { listMemoryStatus: vi.fn().mockResolvedValue({ memories, skills }) });
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await handle({ type: "memory_status" });

      expect(post).toHaveBeenCalledWith({ type: "memory_status", memories, skills });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("memory_status reports a loader failure instead of rejecting the handler", async () => {
    const { runner, dir } = await makeFakeRunner(vi.fn(), {
      listMemoryStatus: vi.fn().mockRejectedValue(new Error("permission denied")),
    });
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await expect(handle({ type: "memory_status" })).resolves.toBeUndefined();

      expect(post).toHaveBeenCalledWith({ type: "error", text: expect.stringContaining("permission denied") });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("save_memory forwards the entry and answers with the refreshed lists", async () => {
    const refreshed = {
      memories: [{ name: "deploy-notes", description: "How we ship", type: "feedback", content: "Use the workflow.", scope: "global" as const }],
      skills: [],
    };
    const { runner, dir } = await makeFakeRunner(vi.fn(), { listMemoryStatus: vi.fn().mockResolvedValue(refreshed) });
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await handle({
        type: "save_memory",
        name: "Deploy notes",
        description: "How we ship",
        memoryType: "feedback",
        content: "Use the workflow.",
        scope: "global",
      });

      expect(runner.saveMemory).toHaveBeenCalledWith({
        name: "Deploy notes",
        description: "How we ship",
        type: "feedback",
        content: "Use the workflow.",
        scope: "global",
      });
      expect(post).toHaveBeenCalledWith({ type: "memory_status", memories: refreshed.memories, skills: [] });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("save_memory defaults a missing type/description/scope and ignores an empty payload", async () => {
    const { runner, dir } = await makeFakeRunner();
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await handle({ type: "save_memory", name: "deploy", content: "Run it." });

      expect(runner.saveMemory).toHaveBeenCalledWith({
        name: "deploy",
        description: "",
        type: "user",
        content: "Run it.",
        scope: "project",
      });

      await handle({ type: "save_memory", name: "no-content" });
      expect(runner.saveMemory).toHaveBeenCalledTimes(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("save_memory reports a loader failure as an error instead of rejecting the handler", async () => {
    const { runner, dir } = await makeFakeRunner(vi.fn(), { saveMemory: vi.fn().mockRejectedValue(new Error("bad name")) });
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await expect(handle({ type: "save_memory", name: "!!!", content: "x" })).resolves.toBeUndefined();

      expect(post).toHaveBeenCalledWith({ type: "error", text: expect.stringContaining("bad name") });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("delete_memory deletes from the entry's own scope and refreshes the lists", async () => {
    const { runner, dir } = await makeFakeRunner();
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await handle({ type: "delete_memory", name: "deploy-notes", scope: "global" });

      expect(runner.deleteMemory).toHaveBeenCalledWith("deploy-notes", "global");
      expect(post).toHaveBeenCalledWith({ type: "memory_status", memories: [], skills: [] });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("save_skill/delete_skill forward the entry and refresh the lists", async () => {
    const { runner, dir } = await makeFakeRunner();
    try {
      const post = vi.fn();
      const handle = createChatMessageHandler(runner, vi.fn(), post);

      await handle({ type: "save_skill", name: "Release", description: "Steps", content: "Tag first.", scope: "global" });
      expect(runner.saveSkill).toHaveBeenCalledWith({ name: "Release", description: "Steps", content: "Tag first.", scope: "global" });

      await handle({ type: "delete_skill", name: "release", scope: "project" });
      expect(runner.deleteSkill).toHaveBeenCalledWith("release", "project");

      // Neither malformed payload reached the runner.
      await handle({ type: "save_skill", name: "no-content" });
      await handle({ type: "delete_skill" });
      expect(runner.saveSkill).toHaveBeenCalledTimes(1);
      expect(runner.deleteSkill).toHaveBeenCalledTimes(1);

      expect(post).toHaveBeenCalledWith({ type: "memory_status", memories: [], skills: [] });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("an unknown message type is ignored, not thrown", async () => {
    const { runner, dir } = await makeFakeRunner();
    try {
      const handle = createChatMessageHandler(runner, vi.fn(), vi.fn());
      await expect(handle({ type: "something_unexpected" })).resolves.toBeUndefined();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
