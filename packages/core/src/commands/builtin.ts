import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { AgentSession } from "../core/session.js";
import { loadMcpServers, type McpServerConfig } from "../mcp/config.js";
import { MCP_TOOL_PREFIX } from "../mcp/client-manager.js";
import { loadConfig, saveGlobalConfig, globalConfigPath, updateGlobalConfig, type FinanfaConfig } from "../core/config.js";
import { APPROVAL_CATEGORIES, type ApprovalCategory } from "../permissions/categories.js";
import { loadMemories } from "../memory/loader.js";
import { compactSession } from "../core/loop.js";
import { revertFileRecord, rewindSession } from "../core/rewind.js";
import { findKnownModelNote } from "../core/known-local-models.js";
import type { CommandContext, CommandOutcome } from "./types.js";
import type { CommandRegistry } from "./registry.js";
import { registerExtraCommands } from "./extra.js";

async function reloadMcpTools(ctx: CommandContext): Promise<void> {
  ctx.tools.unregisterByPrefix(MCP_TOOL_PREFIX);
  const definitions = await ctx.mcp.listAllTools();
  for (const def of definitions) ctx.tools.register(def);
}

/**
 * Lists every registered tool. Genuinely useful once there are 90+ of them
 * spanning file I/O, security scanning, IoT/embedded dev, DevOps wrappers,
 * red-teaming, and more — a user has no other way to discover what's
 * actually available beyond reading source, since the model's own tool
 * list is never shown verbatim in the transcript.
 */
function handleToolsList(ctx: CommandContext): CommandOutcome {
  const tools = [...ctx.tools.list()].sort((a, b) => a.name.localeCompare(b.name));
  if (tools.length === 0) {
    ctx.ui.writeSystem("No tools registered.");
    return "continue";
  }
  const lines = tools.map((t) => {
    const disabled = ctx.session.disabledTools.has(t.name) ? " (disabled)" : "";
    return `${t.name} [${t.riskLevel}]${disabled}`;
  });
  ctx.ui.writeSystem(`${tools.length} tool(s):\n${lines.join("\n")}`);
  return "continue";
}

function handleToolsEnableDisable(ctx: CommandContext, enable: boolean, name: string | undefined): CommandOutcome {
  if (!name) {
    ctx.ui.writeError(`Usage: /tools ${enable ? "enable" : "disable"} <name>`);
    return "continue";
  }
  if (!ctx.tools.get(name)) {
    ctx.ui.writeError(`No registered tool named "${name}". Use /tools to see the full list.`);
    return "continue";
  }
  if (enable) ctx.session.disabledTools.delete(name);
  else ctx.session.disabledTools.add(name);
  ctx.ui.writeSystem(enable ? `"${name}" will be offered to the model again.` : `"${name}" won't be offered to the model until re-enabled.`);
  return "continue";
}

function handleTools(ctx: CommandContext): CommandOutcome {
  const [sub, name] = ctx.args.trim().split(/\s+/);
  if (!sub || sub === "list") return handleToolsList(ctx);
  if (sub === "enable") return handleToolsEnableDisable(ctx, true, name);
  if (sub === "disable") return handleToolsEnableDisable(ctx, false, name);
  ctx.ui.writeError("Usage: /tools [list] | /tools enable <name> | /tools disable <name>");
  return "continue";
}

function handlePlan(ctx: CommandContext): CommandOutcome {
  const arg = ctx.args.trim().toLowerCase();
  if (arg === "on") {
    ctx.session.planMode = true;
    ctx.ui.writeSystem("Plan mode ON, only read-only tools work until the model presents a plan via exit_plan_mode and you approve it.");
    return "continue";
  }
  if (arg === "off") {
    ctx.session.planMode = false;
    ctx.ui.writeSystem("Plan mode OFF.");
    return "continue";
  }
  if (arg === "") {
    ctx.ui.writeSystem(ctx.session.planMode ? "Plan mode is ON." : "Plan mode is OFF.");
    return "continue";
  }
  ctx.ui.writeError("Usage: /plan [on|off]");
  return "continue";
}

/**
 * Toggles the auto-approval classifier mode (see permissions/classifier.ts)
 * at runtime — mirrors /plan's on/off/status shape above. Fully opt-in and
 * off by default: turning it on only affects calls that would otherwise
 * land on "ask" (see PermissionManager.check), never the static
 * defaultForRiskLevel/rules behavior itself.
 */
const CATEGORY_BLURB: Record<ApprovalCategory, string> = {
  edits: "file edits and writes (write_file, edit_file, ...)",
  terminal: "shell commands on this machine (bash, python_repl, background processes, tmux)",
  mcp: "tools provided by MCP servers",
};

/** /permissions auto-approve [<category> on|off [save]] — approve a whole group of tool calls without a prompt each time. */
async function handleAutoApprove(ctx: CommandContext, category: string | undefined, state: string | undefined, save: string | undefined): Promise<CommandOutcome> {
  const usage = `Usage: /permissions auto-approve [${APPROVAL_CATEGORIES.join("|")} on|off [save]] (no args shows the current state)`;
  if (!category) {
    const current = ctx.permissions.getAutoApprove();
    const lines = APPROVAL_CATEGORIES.map((c) => `  ${c}: ${current[c] ? "ON " : "off"}, ${CATEGORY_BLURB[c]}`);
    const note = ctx.permissions.isAutoApproveForbidden() ? "\n(Disabled by this machine's managed settings.)" : "";
    ctx.ui.writeSystem(`Approved without asking:\n${lines.join("\n")}${note}\nAn explicit permission rule for a tool, or a hook that blocks it, still applies.`);
    return "continue";
  }
  if (!(APPROVAL_CATEGORIES as readonly string[]).includes(category) || (state !== "on" && state !== "off") || (save !== undefined && save !== "save")) {
    ctx.ui.writeError(usage);
    return "continue";
  }
  if (!ctx.permissions.setAutoApprove(category as ApprovalCategory, state === "on")) {
    ctx.ui.writeError("Skipping approvals is disabled by this machine's managed settings.");
    return "continue";
  }
  let persisted = "for this session";
  if (save === "save") {
    try {
      await updateGlobalConfig({ autoApprove: ctx.permissions.getAutoApprove() });
      persisted = "and saved to your global config";
    } catch (err) {
      ctx.ui.writeError(`Applied for this session, but could not save it: ${err instanceof Error ? err.message : String(err)}`);
      return "continue";
    }
  }
  ctx.ui.writeSystem(
    `${category}: ${state === "on" ? "approved without asking" : "asking again"} ${persisted}.` +
      (state === "on" && category === "terminal" ? " Shell commands now run without a prompt, review what the agent is doing." : ""),
  );
  return "continue";
}

async function handlePermissions(ctx: CommandContext): Promise<CommandOutcome> {
  const [sub, state, model, fourth] = ctx.args.trim().split(/\s+/);
  // /permissions auto-approve <category> <on|off> [save] — the words land in state / model / fourth.
  if (sub === "auto-approve") return handleAutoApprove(ctx, state, model, fourth);
  if (sub !== "auto-classifier") {
    ctx.ui.writeError("Usage: /permissions auto-classifier [on [model]|off] | /permissions auto-approve [<category> on|off [save]]");
    return "continue";
  }
  if (state === "on") {
    ctx.permissions.setAutoApprovalClassifier({ enabled: true, model });
    ctx.ui.writeSystem(
      `Auto-approval classifier ON${model ? ` (model: ${model})` : ""}, a per-call risk score now decides low/medium-risk calls that would ` +
        `otherwise ask (low: silent, medium: allowed with a notice); high-risk calls still ask, same as today.`,
    );
    return "continue";
  }
  if (state === "off") {
    ctx.permissions.setAutoApprovalClassifier(undefined);
    ctx.ui.writeSystem("Auto-approval classifier OFF.");
    return "continue";
  }
  if (!state) {
    const current = ctx.permissions.getAutoApprovalClassifier();
    ctx.ui.writeSystem(current?.enabled ? `Auto-approval classifier is ON (model: ${current.model ?? "(default)"}).` : "Auto-approval classifier is OFF.");
    return "continue";
  }
  ctx.ui.writeError("Usage: /permissions auto-classifier [on [model]|off]");
  return "continue";
}

function handleMcpEnableDisable(ctx: CommandContext, enable: boolean, name: string | undefined): CommandOutcome {
  if (!name) {
    ctx.ui.writeError(`Usage: /mcp ${enable ? "enable" : "disable"} <name>`);
    return "continue";
  }
  if (!ctx.mcp.connectedServers().includes(name)) {
    ctx.ui.writeError(`No connected MCP server named "${name}".`);
    return "continue";
  }
  if (enable) ctx.session.disabledMcpServers.delete(name);
  else ctx.session.disabledMcpServers.add(name);
  ctx.ui.writeSystem(
    enable
      ? `"${name}" tools will be offered to the model again.`
      : `"${name}" stays connected, but its tools won't be offered to the model until re-enabled.`,
  );
  return "continue";
}

async function handleMcp(ctx: CommandContext): Promise<CommandOutcome> {
  const [sub, ...rest] = ctx.args.trim().split(/\s+/);

  if (sub === "list") {
    const connected = ctx.mcp.connectedServers();
    if (connected.length === 0) {
      ctx.ui.writeSystem("No MCP servers connected.");
      return "continue";
    }
    ctx.ui.writeSystem(
      connected
        .map((name) => `${name}${ctx.session.disabledMcpServers.has(name) ? " (disabled)" : ""}`)
        .join(", "),
    );
    return "continue";
  }

  if (sub === "reload") {
    await reloadMcpTools(ctx);
    ctx.ui.writeSystem("MCP tools reloaded.");
    return "continue";
  }

  if (sub === "add") {
    return addMcpServer(ctx, rest);
  }

  if (sub === "connect") return connectMcpServer(ctx, rest[0]);

  if (sub === "enable") return handleMcpEnableDisable(ctx, true, rest[0]);
  if (sub === "disable") return handleMcpEnableDisable(ctx, false, rest[0]);

  ctx.ui.writeError(
    "Usage: /mcp list | /mcp reload | /mcp add <name> -- <command> [args...] | /mcp add <name> --url <url> " +
      "[--transport sse] | /mcp connect <name> | /mcp enable <name> | /mcp disable <name>",
  );
  return "continue";
}

/** For a server that was skipped at startup (no saved token yet, see connectMcpServers's allowOAuthPrompt: false) — explicit user action gets the full interactive OAuth flow. */
async function connectMcpServer(ctx: CommandContext, name: string | undefined): Promise<CommandOutcome> {
  if (!name) {
    ctx.ui.writeError("Usage: /mcp connect <name>");
    return "continue";
  }
  const servers = await loadMcpServers(ctx.cwd);
  const config = servers.find((s) => s.name === name);
  if (!config) {
    ctx.ui.writeError(`No MCP server named "${name}" in .finanfa-code/mcp.json.`);
    return "continue";
  }
  if (ctx.mcp.connectedServers().includes(name)) {
    ctx.ui.writeSystem(`"${name}" is already connected.`);
    return "continue";
  }

  if (config.transport !== "stdio") {
    ctx.ui.writeSystem(`Connecting to "${name}", if it requires authorization, a browser tab will open...`);
  }
  try {
    await ctx.mcp.connect(config);
  } catch (err) {
    ctx.ui.writeError(`Failed to connect "${name}": ${err instanceof Error ? err.message : err}`);
    return "continue";
  }
  await reloadMcpTools(ctx);
  ctx.ui.writeSystem(`Connected "${name}".`);
  return "continue";
}

async function addMcpServer(ctx: CommandContext, rest: string[]): Promise<CommandOutcome> {
  const joined = rest.join(" ");
  const namePart = rest[0];
  const config = namePart ? parseMcpAddArgs(namePart, joined.slice(namePart.length).trim()) : undefined;

  if (!namePart || !config) {
    ctx.ui.writeError(
      "Usage: /mcp add <name> -- <command> [args...]  |  /mcp add <name> --url <url> [--transport sse]",
    );
    return "continue";
  }

  const file = path.join(ctx.cwd, ".finanfa-code", "mcp.json");
  const existing = await loadMcpServers(ctx.cwd);
  const next: McpServerConfig[] = [...existing.filter((s) => s.name !== namePart), config];
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify({ servers: next }, null, 2), "utf-8");

  if (config.transport !== "stdio") {
    ctx.ui.writeSystem(`Connecting to "${namePart}", if it requires authorization, a browser tab will open...`);
  }
  await ctx.mcp.connect(config);
  await reloadMcpTools(ctx);
  ctx.ui.writeSystem(`Added and connected MCP server "${namePart}".`);
  return "continue";
}

function parseMcpAddArgs(name: string, rest: string): McpServerConfig | undefined {
  const urlMatch = rest.match(/--url\s+(\S+)/);
  if (urlMatch) {
    const transportMatch = rest.match(/--transport\s+(\S+)/);
    const transport = transportMatch?.[1] === "sse" ? "sse" : "http";
    return { name, transport, url: urlMatch[1] };
  }

  // Fall back to the stdio form: /mcp add <name> -- <command> [args...]
  const dashDashIndex = rest.indexOf("--");
  if (dashDashIndex === -1) return undefined;
  const commandPart = rest.slice(dashDashIndex + 2).trim();
  if (!commandPart) return undefined;
  const [command, ...args] = commandPart.split(/\s+/);
  return { name, transport: "stdio", command, args };
}

async function handleUndo(ctx: CommandContext): Promise<CommandOutcome> {
  const record = ctx.session.history.pop();
  if (!record) {
    ctx.ui.writeSystem("Nothing to undo.");
    return "continue";
  }

  await revertFileRecord(record);
  const relative = path.relative(ctx.cwd, record.path);
  ctx.ui.writeSystem(
    record.before === undefined
      ? `Undone: deleted ${relative} (it didn't exist before that change).`
      : `Undone: restored ${relative} to its previous content.`,
  );
  return "continue";
}

/**
 * /rewind: restores the conversation AND every file change made since a
 * given checkpoint (see AgentSession.checkpoints) in one step — /undo only
 * ever reverts one file at a time and never touches the conversation.
 */
async function handleRewind(ctx: CommandContext): Promise<CommandOutcome> {
  const { checkpoints } = ctx.session;
  const arg = ctx.args.trim();

  if (!arg) {
    if (checkpoints.length === 0) {
      ctx.ui.writeSystem("No checkpoints yet, one is recorded each time you send a message.");
      return "continue";
    }
    const lines = checkpoints.map((c, i) => `${i + 1}. ${c.preview}`);
    ctx.ui.writeSystem(`Checkpoints (use /rewind <number> to restore the conversation and files to right before that message):\n${lines.join("\n")}`);
    return "continue";
  }

  const index = Number(arg);
  if (!Number.isInteger(index) || index < 1 || index > checkpoints.length) {
    ctx.ui.writeError(`Usage: /rewind [<number>], /rewind with no args lists checkpoints (currently 1-${checkpoints.length}).`);
    return "continue";
  }

  const result = (await rewindSession(ctx.session, index))!;
  ctx.ui.writeSystem(
    `Rewound to right before "${result.preview}", reverted ${result.revertedFiles} file change(s), conversation now has ${result.remainingMessages} message(s).`,
  );
  return "continue";
}

function handleTodos(ctx: CommandContext): CommandOutcome {
  ctx.ui.writeSystem(ctx.session.todos.format());
  return "continue";
}

async function handleMemory(ctx: CommandContext): Promise<CommandOutcome> {
  const memories = await loadMemories(ctx.cwd);
  if (memories.length === 0) {
    ctx.ui.writeSystem("No memories saved for this project yet.");
    return "continue";
  }
  ctx.ui.writeSystem(memories.map((m) => `${m.name} (${m.type}): ${m.description}`).join("\n"));
  return "continue";
}

async function handleSessions(ctx: CommandContext): Promise<CommandOutcome> {
  const [sub, id] = ctx.args.trim().split(/\s+/);

  if (sub === "delete" && id === "all") {
    const sessions = await AgentSession.list(ctx.cwd);
    const toDelete = sessions.filter((s) => s.id !== ctx.session.id);
    await Promise.all(toDelete.map((s) => AgentSession.delete(ctx.cwd, s.id)));
    ctx.ui.writeSystem(
      toDelete.length > 0
        ? `Deleted ${toDelete.length} session(s) for this directory (kept the current one, it's still active).`
        : "No other saved sessions to delete.",
    );
    return "continue";
  }

  if (sub === "delete" && id) {
    if (id === ctx.session.id) {
      ctx.ui.writeError(
        "Can't delete the current session while it's active, it would just get recreated on the next save. " +
          "/exit first, then delete it from a different session.",
      );
      return "continue";
    }
    await AgentSession.delete(ctx.cwd, id);
    ctx.ui.writeSystem(`Deleted session ${id}.`);
    return "continue";
  }

  if (sub === "delete") {
    ctx.ui.writeError("Usage: /sessions delete <id> | /sessions delete all");
    return "continue";
  }

  // An unrecognized subcommand (typo, e.g. "deletee") must not silently fall
  // through to a plain listing — that reads as "my command did nothing" or,
  // worse, as if it had actually done what was typed.
  if (sub) {
    ctx.ui.writeError(`Unknown "/sessions ${sub}". Usage: /sessions | /sessions delete <id> | /sessions delete all`);
    return "continue";
  }

  const sessions = await AgentSession.list(ctx.cwd);
  if (sessions.length === 0) {
    ctx.ui.writeSystem("No saved sessions for this directory.");
    return "continue";
  }
  ctx.ui.writeSystem(
    sessions
      .map((s) => {
        const label = s.title ? `"${s.title}", ${s.id}` : s.id;
        return `${label}${s.id === ctx.session.id ? " (current)" : ""}, ${s.mtime.toISOString()}`;
      })
      .join("\n"),
  );
  return "continue";
}

/** Switches the REPL's active session to a different saved one, e.g. `/session <id>` from an id shown by /sessions. Persists the outgoing session first, so nothing from it is lost. */
async function handleSession(ctx: CommandContext): Promise<CommandOutcome> {
  const id = ctx.args.trim();
  if (!id) {
    ctx.ui.writeError("Usage: /session <id>, see /sessions for ids. Switches to a different saved session; the current one is saved first.");
    return "continue";
  }
  if (id === ctx.session.id) {
    ctx.ui.writeSystem("Already on this session.");
    return "continue";
  }

  let target: AgentSession;
  try {
    await ctx.session.persist();
    target = await AgentSession.resume(ctx.cwd, id, ctx.session.systemPrompt);
  } catch (err) {
    ctx.ui.writeError(`Could not switch to session "${id}": ${err instanceof Error ? err.message : err}`);
    return "continue";
  }

  ctx.setSession(target);
  const label = target.title ? `"${target.title}"` : target.id;
  ctx.ui.writeSystem(`Switched to session ${label} (${target.messages.length} message(s)).`);
  return "continue";
}

/** Sets/shows/clears a standing objective for the session — kept in the model's context every turn (see systemPromptWithDate in loop.ts) until cleared, so it survives across many turns instead of being a one-off instruction that fades after a few exchanges. */
async function handleGoal(ctx: CommandContext): Promise<CommandOutcome> {
  const args = ctx.args.trim();

  if (args === "") {
    ctx.ui.writeSystem(
      ctx.session.goal
        ? `Current goal: ${ctx.session.goal}`
        : "No goal set for this session. Usage: /goal <text> to set one, /goal clear to remove it.",
    );
    return "continue";
  }

  if (args === "clear") {
    if (!ctx.session.goal) {
      ctx.ui.writeSystem("No goal was set.");
      return "continue";
    }
    ctx.session.goal = undefined;
    await ctx.session.persist();
    ctx.ui.writeSystem("Goal cleared.");
    return "continue";
  }

  ctx.session.goal = args;
  await ctx.session.persist();
  ctx.ui.writeSystem(`Goal set: ${args}`);
  return "continue";
}

export const CONFIG_KEYS = [
  "provider",
  "model",
  "baseUrl",
  "apiKey",
  // Plural, array-valued — a community-shared pool of keys rotated on
  // failure (see OpenAiCompatibleProvider) rather than one single key.
  // Special-cased below (comma/newline-split on set, one masked line each
  // on show) since every other key here is a plain string.
  "apiKeys",
  "anthropicApiKey",
  "deepseekApiKey",
  "xaiApiKey",
  "geminiApiKey",
  "awsRegion",
  "vertexRegion",
  "vertexProjectId",
  "githubCopilotToken",
  "visionProvider",
  "visionModel",
  "visionBaseUrl",
  "visionApiKey",
  "thinkingBudgetTokens",
  "toolSearch",
  "localModelLean",
  "maxSessionCostUsd",
] as const;
export type ConfigKey = (typeof CONFIG_KEYS)[number];
export const SECRET_KEYS: readonly ConfigKey[] = ["apiKey", "anthropicApiKey", "deepseekApiKey", "xaiApiKey", "geminiApiKey", "visionApiKey", "githubCopilotToken"];

function isConfigKey(key: string): key is ConfigKey {
  return (CONFIG_KEYS as readonly string[]).includes(key);
}

export function maskSecret(value: string): string {
  return value.length <= 8 ? "****" : `${value.slice(0, 4)}...${value.slice(-4)}`;
}

function formatConfig(config: FinanfaConfig): string {
  const entries = Object.entries(config).filter(([k]) => k !== "apiKeys") as [ConfigKey, string][];
  const lines = entries.map(([k, v]) => `${k}: ${SECRET_KEYS.includes(k) ? maskSecret(v) : v}`);
  if (config.apiKeys?.length) lines.push(`apiKeys: ${config.apiKeys.length} key(s), ${config.apiKeys.map(maskSecret).join(", ")}`);
  if (lines.length === 0) return `No config set. Use /config set <${CONFIG_KEYS.join("|")}> <value>.`;
  return lines.join("\n");
}

async function handleConfig(ctx: CommandContext): Promise<CommandOutcome> {
  const parts = ctx.args.trim().split(/\s+/).filter(Boolean);
  const [sub] = parts;

  if (!sub || sub === "show") {
    ctx.ui.writeSystem(formatConfig(await loadConfig(ctx.cwd)));
    return "continue";
  }

  if (sub === "set") {
    let key = parts[1];
    let value = parts.slice(2).join(" ");
    // Real reported confusion: right after using shell `export FOO=bar`
    // syntax to configure env vars, a user naturally reached for
    // `/config set provider=openai-compatible` (and even
    // `/config set FINANFA_PROVIDER=openai-compatible`, using the env var's
    // own name) instead of the space-separated form this command actually
    // takes — recognized as a convenience instead of just failing on it.
    if (key?.includes("=") && !value) {
      const eq = key.indexOf("=");
      value = key.slice(eq + 1);
      key = key.slice(0, eq);
    }
    if (!key || !isConfigKey(key) || !value) {
      ctx.ui.writeError(
        `Usage: /config set <${CONFIG_KEYS.join("|")}> <value> (apiKeys: comma-separated). Config keys don't ` +
          "have a FINANFA_ prefix, e.g. /config set provider openai-compatible, not FINANFA_PROVIDER.",
      );
      return "continue";
    }
    if (key === "toolSearch" && value !== "auto" && value !== "true" && value !== "false") {
      ctx.ui.writeError("Usage: /config set toolSearch <auto|true|false>");
      return "continue";
    }
    if (key === "localModelLean" && value !== "auto" && value !== "true" && value !== "false") {
      ctx.ui.writeError("Usage: /config set localModelLean <auto|true|false>");
      return "continue";
    }
    // A typo would otherwise be saved and leave the session without any limit.
    const dollars = Number(value);
    if (key === "maxSessionCostUsd" && (!Number.isFinite(dollars) || dollars <= 0)) {
      ctx.ui.writeError("Usage: /config set maxSessionCostUsd <dollars>, e.g. 5 or 0.50");
      return "continue";
    }
    const current = await loadConfig(ctx.cwd);
    const parsed: unknown = key === "apiKeys" ? value.split(",").map((k) => k.trim()).filter(Boolean) : value;
    await saveGlobalConfig({ ...current, [key]: parsed });
    ctx.ui.writeSystem(`Saved ${key} to ${globalConfigPath()}. Restart finanfa-code for it to take effect.`);
    return "continue";
  }

  if (sub === "clear") {
    await saveGlobalConfig({});
    ctx.ui.writeSystem("Config cleared.");
    return "continue";
  }

  ctx.ui.writeError(`Usage: /config [show] | /config set <${CONFIG_KEYS.join("|")}> <value> | /config clear`);
  return "continue";
}

interface LocalModelCandidate {
  label: string;
  baseUrl: string;
}

// The handful of ports every common local OpenAI-compatible server
// defaults to — real, reported pain point: a user pointed FINANFA_BASE_URL/
// FINANFA_MODEL at the wrong combination four times in a row across
// Ollama, an MLX server on two different ports, before landing on the
// right one, entirely by trial and error.
const LOCAL_MODEL_CANDIDATES: LocalModelCandidate[] = [
  { label: "Ollama", baseUrl: "http://localhost:11434/v1" },
  { label: "LM Studio", baseUrl: "http://localhost:1234/v1" },
  { label: "vLLM / MLX / llama.cpp server (common default)", baseUrl: "http://localhost:8000/v1" },
  { label: "vLLM / MLX / llama.cpp server (alternate default)", baseUrl: "http://localhost:8001/v1" },
  { label: "text-generation-webui (OpenAI-compatible extension)", baseUrl: "http://localhost:5000/v1" },
  { label: "generic OpenAI-compatible server", baseUrl: "http://localhost:8080/v1" },
];

/** Every server on this list happens to speak the OpenAI-compatible GET /models — including Ollama's own, confirmed directly against a real instance. A short timeout keeps a handful of unreachable ports from making the whole scan feel slow. */
async function probeLocalModelServer(baseUrl: string): Promise<{ reachable: boolean; models: string[] }> {
  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/models`, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) return { reachable: false, models: [] };
    const body = (await res.json()) as { data?: { id?: string }[] };
    return { reachable: true, models: (body.data ?? []).map((m) => m.id).filter((id): id is string => typeof id === "string") };
  } catch {
    return { reachable: false, models: [] };
  }
}

async function handleModels(ctx: CommandContext): Promise<CommandOutcome> {
  ctx.ui.setBusy(true, "scanning local ports");
  const results = await Promise.all(
    LOCAL_MODEL_CANDIDATES.map(async (c) => ({ ...c, ...(await probeLocalModelServer(c.baseUrl)) })),
  );
  ctx.ui.setBusy(false);

  const reachable = results.filter((r) => r.reachable);
  if (reachable.length === 0) {
    const ports = LOCAL_MODEL_CANDIDATES.map((c) => new URL(c.baseUrl).port).join(", ");
    ctx.ui.writeSystem(
      `No local OpenAI-compatible server found on the common ports checked (${ports}). If yours runs ` +
        "elsewhere, set it directly: FINANFA_PROVIDER=openai-compatible FINANFA_BASE_URL=<url> FINANFA_MODEL=<name>.",
    );
    return "continue";
  }

  const lines = reachable.flatMap((r) => {
    const header = `${r.label}, ${r.baseUrl}`;
    if (r.models.length === 0) return [header, "  reachable, but reports no models (pull/load one first)"];
    return [
      header,
      ...r.models.flatMap((m) => {
        const line = `  • ${m}\n    FINANFA_PROVIDER=openai-compatible FINANFA_BASE_URL=${r.baseUrl} FINANFA_MODEL=${m}`;
        const note = findKnownModelNote(m);
        return note ? [line, `    ⚠ ${note}`] : [line];
      }),
    ];
  });
  ctx.ui.writeSystem(lines.join("\n"));
  return "continue";
}

export function registerBuiltinCommands(commands: CommandRegistry): void {
  registerExtraCommands(commands);
  commands.register(
    "exit",
    (ctx) => {
      ctx.ui.writeSystem("bye bye");
      return "exit";
    },
    "Quit finanfa-code",
  );

  commands.register(
    "cost",
    (ctx) => {
      const status = ctx.ui.getStatus();
      ctx.ui.writeSystem(
        status
          ? `tokens=${status.tokens} cost=$${status.costUsd.toFixed(4)} model=${status.model}`
          : "No usage recorded yet.",
      );
      return "continue";
    },
    "Show token usage and estimated cost for this session",
  );

  commands.register(
    "clear",
    async (ctx): Promise<CommandOutcome> => {
      ctx.session.messages = [];
      await ctx.session.persist();
      ctx.ui.writeSystem("Conversation history cleared (session id unchanged).");
      return "continue";
    },
    "Clear the conversation history, keeping the same session",
  );

  commands.register(
    "compact",
    async (ctx): Promise<CommandOutcome> => {
      ctx.ui.setBusy(true, "compacting");
      const result = await compactSession(ctx.session, ctx.provider);
      ctx.ui.setBusy(false);
      if (!result) {
        ctx.ui.writeSystem("Nothing to compact, or the summarization call failed, conversation left unchanged.");
      } else {
        ctx.ui.writeSystem(`Compacted ${result.messagesBefore} messages into a summary. Use /clear instead if you don't need any of it kept.`);
      }
      return "continue";
    },
    "Summarize the conversation so far into a condensed note, freeing up context (one-way, /clear instead to discard it entirely)",
  );

  commands.register(
    "help",
    (ctx) => {
      const builtinLines = commands.list().map((c) => `/${c.name}: ${c.description}`);
      // A custom command of the same name as a builtin never gets here —
      // it's shadowed everywhere (autocomplete, dispatch), so listing it
      // too would be misleading about what /<name> actually runs.
      const customLines = [...(ctx.customCommands?.values() ?? [])]
        .filter((c) => !commands.get(c.name))
        .map((c) => `/${c.name}: ${c.description || "(custom command)"}`);
      ctx.ui.writeSystem([...builtinLines, ...customLines].join("\n"));
      return "continue";
    },
    "List available commands",
  );

  commands.register(
    "undo",
    handleUndo,
    "Revert the most recent file write/edit made by the agent",
  );

  commands.register(
    "rewind",
    handleRewind,
    "Restore the conversation and every file change to right before a past message: /rewind [<number>] (no args lists checkpoints)",
  );

  commands.register("todos", handleTodos, "Show the current task checklist");
  commands.register("memory", handleMemory, "List saved project memory notes (name, type, description)");

  commands.register(
    "config",
    handleConfig,
    "Show/set persistent defaults (provider, model, baseUrl, apiKey): /config [show] | /config set <key> <value> | /config clear",
  );

  commands.register(
    "mcp",
    handleMcp,
    "Manage MCP servers: /mcp list | /mcp reload | /mcp add <name> -- <command> [args...] | " +
      "/mcp connect <name> | /mcp enable <name> | /mcp disable <name>",
  );
  commands.register(
    "sessions",
    handleSessions,
    "List saved sessions for this directory, /sessions delete <id>, or /sessions delete all (keeps the current one)",
  );
  commands.register(
    "session",
    handleSession,
    "Switch to a different saved session by id (see /sessions for ids), saves the current one first",
  );
  commands.register(
    "goal",
    handleGoal,
    "Set a standing goal for this session (/goal <text>), show it (/goal), or remove it (/goal clear)",
  );

  commands.register(
    "tools",
    handleTools,
    "List every registered tool with its risk level: /tools [list] | /tools enable <name> | /tools disable <name>",
  );

  commands.register(
    "models",
    handleModels,
    "Scan common local ports (Ollama, LM Studio, vLLM/MLX/llama.cpp, ...) for a running OpenAI-compatible " +
      "server and list its models with the exact env vars to use",
  );

  commands.register(
    "plan",
    handlePlan,
    "Toggle plan mode: /plan [on|off] (no args shows current state), while on, only read-only tools work until a plan is presented via exit_plan_mode and approved",
  );

  commands.register(
    "permissions",
    handlePermissions,
    "Control approvals: /permissions auto-classifier [on [model]|off] scores each call that would otherwise ask (low/medium run, high still asks); " +
      "/permissions auto-approve [edits|terminal|mcp on|off [save]] approves a whole group of tools without asking (no args shows the state)",
  );
}
