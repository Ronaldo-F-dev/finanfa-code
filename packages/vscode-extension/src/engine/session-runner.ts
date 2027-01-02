import { AgentSession } from "@finanfa/core/src/core/session.js";
import { runTurn, maybeGenerateTitle, type VisionRoute } from "@finanfa/core/src/core/loop.js";
import type { UIAdapter } from "@finanfa/core/src/ui/adapter.js";
import { ToolRegistry } from "@finanfa/core/src/tools/registry.js";
import { registerBuiltins, registerStatefulBuiltins } from "@finanfa/core/src/tools/builtin/index.js";
import { PermissionManager } from "@finanfa/core/src/permissions/manager.js";
import { loadPermissionConfig } from "@finanfa/core/src/permissions/config.js";
import { loadHooksConfig } from "@finanfa/core/src/hooks/config.js";
import { resolveTrust } from "@finanfa/core/src/core/trust-gate.js";
import { CommandRegistry } from "@finanfa/core/src/commands/registry.js";
import { registerBuiltinCommands } from "@finanfa/core/src/commands/builtin.js";
import { McpClientManager } from "@finanfa/core/src/mcp/client-manager.js";
import { loadMcpServers } from "@finanfa/core/src/mcp/config.js";
import { MCP_CATALOG } from "@finanfa/core/src/mcp/catalog.js";
import { connectMcpServer, reloadMcpTools as reloadMcpToolsCore } from "@finanfa/core/src/mcp/connect.js";
import { loadPlugins } from "@finanfa/core/src/plugins/loader.js";
import { formatSkillIndex, loadSkills, writeSkill, deleteSkill as deleteSkillCore, type Skill, type SkillScope, type WriteSkillInput } from "@finanfa/core/src/skills/loader.js";
import {
  formatMemoryIndex,
  loadMemories,
  writeMemory,
  deleteMemory as deleteMemoryCore,
  type Memory,
  type MemoryScope,
  type WriteMemoryInput,
} from "@finanfa/core/src/memory/loader.js";
import { formatProjectInstructions } from "@finanfa/core/src/core/project-instructions.js";
import { formatScopedInstructions } from "@finanfa/core/src/core/scoped-instructions.js";
import { BrowserManager } from "@finanfa/core/src/browser/manager.js";
import type { FinanfaConfig } from "@finanfa/core/src/core/config.js";
import type { LlmProvider, NeutralImage, ToolRiskLevel } from "@finanfa/core/src/core/types.js";
import { loadConfig, thinkingBudgetTokensFromConfig, resolveToolSearchEnabled, resolveLocalModelLeanEnabled } from "@finanfa/core/src/core/config.js";
import { BASE_SYSTEM_PROMPT, selectProvider, selectVisionProvider, connectMcpServers, isLocalProviderConfig, loadStartupContext, registerSkillAndMemoryTools } from "@finanfa/core/src/app.js";
import { detectLocalProviders } from "@finanfa/core/src/core/local-providers.js";
import { isOllamaAvailable, listOllamaModels, pullOllamaModel as pullOllamaModelCore, type OllamaPullProgress } from "@finanfa/core/src/core/ollama-models.js";
import { EFFORT_TIERS, getEffortTier, isDefaultProviderTier, MINIMAL_TOOL_SET } from "@finanfa/core/src/core/effort-tiers.js";
import { AnthropicProvider } from "@finanfa/core/src/providers/anthropic-provider.js";
import { OpenAiCompatibleProvider } from "@finanfa/core/src/providers/openai-compatible-provider.js";
import { PRICING } from "@finanfa/core/src/core/pricing.js";

export type ProviderFamily = "anthropic" | "openai-compatible";

export interface ModelInfo {
  id: string;
  family: ProviderFamily;
  configured: boolean;
  /** Set for a detected local runtime (Ollama/...) — talk to this exact endpoint instead of whatever's saved in config. */
  baseUrl?: string;
  /** The real model string the provider expects — only differs from `id` for a local model, where `id` is a display label. */
  localModelId?: string;
}

export interface ModelListing {
  activeProviderKind: string;
  defaultModel?: string;
  models: ModelInfo[];
}

export interface EffortTierInfo {
  id: string;
  label: string;
  description: string;
  model: string;
  ollamaModel?: string;
  installed: boolean;
}

export type SetModelResult = { ok: true } | { ok: false; kind: "model_unavailable"; model: string; family: string; message: string };

export type SetEffortResult =
  | { ok: true }
  | { ok: false; kind: "effort_needs_download"; level: string; ollamaModel: string }
  | { ok: false; kind: "model_unavailable"; model: string; family: string; message: string }
  | { ok: false; kind: "error"; message: string };

/**
 * True for a baseUrl pointed at this machine itself (localhost/127.0.0.1/::1)
 * — a locally-run model, as opposed to a remote hosted API. Mirrors
 * packages/web-server/src/index.ts's own private helper of the same name —
 * not exported from @finanfa/core, so duplicated here rather than growing
 * web-server's public surface just for this.
 */
function isLocalBaseUrl(baseUrl: string): boolean {
  try {
    const hostname = new URL(baseUrl).hostname;
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
  } catch {
    return false;
  }
}

/** Real capability lookup against Ollama's own /api/tags — mirrors web-server's lookupOllamaToolSupport. */
async function lookupOllamaToolSupport(modelName: string): Promise<boolean | undefined> {
  try {
    const models = await listOllamaModels();
    return models.find((m) => m.name === modelName)?.supportsTools;
  } catch {
    return undefined;
  }
}

/** Mirrors web-server's familyAvailability — whether enough config/env is present to actually construct each provider family. */
async function familyAvailability(config: FinanfaConfig): Promise<Record<ProviderFamily, boolean>> {
  const savedFamily: ProviderFamily = config.provider === "openai-compatible" ? "openai-compatible" : "anthropic";
  return {
    anthropic: Boolean(process.env.ANTHROPIC_API_KEY) || Boolean(config.anthropicApiKey) || (savedFamily === "anthropic" && Boolean(config.apiKey)),
    "openai-compatible": Boolean(process.env.FINANFA_BASE_URL) || (savedFamily === "openai-compatible" && Boolean(config.baseUrl)),
  };
}

/** Mirrors web-server's buildProvider. */
function buildProvider(family: ProviderFamily, config: FinanfaConfig): LlmProvider {
  const savedFamily: ProviderFamily = config.provider === "openai-compatible" ? "openai-compatible" : "anthropic";
  if (family === "anthropic") {
    const apiKey = process.env.ANTHROPIC_API_KEY ?? config.anthropicApiKey ?? (savedFamily === "anthropic" ? config.apiKey : undefined);
    const workspaceId = process.env.ANTHROPIC_WORKSPACE_ID ?? config.anthropicWorkspaceId;
    return new AnthropicProvider(apiKey, workspaceId);
  }
  const baseUrl = process.env.FINANFA_BASE_URL ?? (savedFamily === "openai-compatible" ? config.baseUrl : undefined);
  if (!baseUrl) throw new Error("openai-compatible requires a base URL, checked by the caller via familyAvailability first.");
  const apiKey = process.env.FINANFA_API_KEY ?? (savedFamily === "openai-compatible" ? config.apiKey : undefined);
  return new OpenAiCompatibleProvider({ baseUrl, apiKey });
}

/**
 * The engine wiring for the VS Code extension — same shape as
 * packages/cli/src/cli.ts's main() (loadConfig → ... → registerStatefulBuiltins),
 * reduced to the "interactive session with a UI" path (no --prompt/one-shot
 * mode, no commander/argv parsing — those are CLI-specific). See the plan's
 * §2 for the exact step-by-step correspondence.
 *
 * Deliberately yolo/non-interactive: false — a real UIAdapter.askUser is
 * always available here (the webview), so permission prompts and the trust
 * gate work exactly like the CLI's interactive REPL, never auto-approved.
 */
export interface McpServerStatus {
  name: string;
  transport: string;
  connected: boolean;
  disabled: boolean;
  needsAuth: boolean;
  /** Already in this project's .finanfa-code/mcp.json, vs. shown from the built-in catalog and not yet added. */
  inProject: boolean;
}

export interface MemoryStatus {
  memories: Memory[];
  skills: Skill[];
}

export interface SessionRunner {
  session: AgentSession;
  provider: LlmProvider;
  visionRoute?: VisionRoute;
  tools: ToolRegistry;
  permissions: PermissionManager;
  mcp: McpClientManager;
  browser: BrowserManager;
  commands: CommandRegistry;
  /** Current provider family kind ("anthropic"/"openai-compatible") — mutable across the runner's lifetime via switchModel/setEffort, unlike the other fields above. */
  readonly providerKind: string;
  sendMessage(text: string, images?: NeutralImage[]): Promise<void>;
  /** Mirrors web-server's GET /api/models — same zero-config local-runtime detection, reused directly rather than re-implemented. */
  listModels(): Promise<ModelListing>;
  /** Mirrors web-server's GET /api/effort-tiers — static catalog plus each local tier's real installed/missing state. */
  listEffortTiers(): Promise<EffortTierInfo[]>;
  /** Mirrors web-server's "set_model" ws handler — switches provider/model for the next turn, persisting the choice on the session so a resume reconstructs the same endpoint. */
  switchModel(model: string, family: string, baseUrl?: string): Promise<SetModelResult>;
  /** Mirrors web-server's "set_effort" ws handler — applies a curated model/maxTokens/tool-budget tier in one call, offering to pull a missing local model instead of failing outright. */
  setEffort(level: string): Promise<SetEffortResult>;
  /** Mirrors web-server's "mcp_status" message — configured servers plus catalog entries not yet added, with this session's connect/disable state. */
  listMcpStatus(): Promise<McpServerStatus[]>;
  /** Mirrors web-server's "mcp_connect" handler (the real body is shared, see core's connect.ts) — writes its own system/error notes through the UI adapter. */
  mcpConnect(name: string): Promise<void>;
  /** Mirrors web-server's "mcp_enable"/"mcp_disable" handlers — session.disabledMcpServers is what persist() already stores. */
  mcpToggle(name: string, enabled: boolean): void;
  /** Mirrors web-server's "mcp_reload": re-registers the mcp__* tools from every connected server. */
  reloadMcpTools(): Promise<void>;
  /** Mirrors web-server's "tools_status" message — every registered tool with this session's own enablement (session.disabledTools). */
  listToolStatus(): { name: string; riskLevel: ToolRiskLevel; enabled: boolean }[];
  /** Mirrors web-server's "set_tool_enabled" handler — session.disabledTools is what persist() already stores, so the choice survives a resume. */
  setToolEnabled(name: string, enabled: boolean): void;
  /** Mirrors web-server's GET /api/memory and /api/skills — the same core loaders the system prompt is built from, so the panel shows exactly what the agent sees. */
  listMemoryStatus(): Promise<MemoryStatus>;
  /** Writes through the same core function the agent's write_memory tool uses, so both stay byte-identical on disk. */
  saveMemory(input: WriteMemoryInput): Promise<void>;
  /** Deletes from the entry's own scope, since a project note can shadow a global one of the same name. */
  deleteMemory(name: string, scope: MemoryScope): Promise<void>;
  /** Mirrors web-server's POST /api/skills — the same write path as a hand-authored .finanfa-code/skills file. */
  saveSkill(input: WriteSkillInput): Promise<void>;
  deleteSkill(name: string, scope: SkillScope): Promise<void>;
  /** Mirrors web-server's GET /api/ollama-models/pull SSE endpoint, minus the transport (no HTTP server here) — progress is reported via the callback instead of writing SSE frames. */
  pullOllamaModel(name: string, onProgress: (completed: number | undefined, total: number | undefined) => void): Promise<void>;
  /** Persists the session and closes MCP/browser connections — call once, on extension deactivate or webview panel disposal, never awaited from a path that itself must stay responsive to shutdown. */
  dispose(): Promise<void>;
}

export interface CreateSessionRunnerOptions {
  /** Resume this specific session id instead of starting a new one. */
  resumeSessionId?: string;
  /** Explicit model override — defaults to the configured provider's own default model. */
  model?: string;
}

export async function createSessionRunner(cwd: string, ui: UIAdapter, opts: CreateSessionRunnerOptions = {}): Promise<SessionRunner> {
  const config = await loadConfig(cwd);
  const initial = selectProvider(config);
  const defaultModel = initial.defaultModel;
  // Mutable — switchModel/setEffort below can swap both to a different
  // provider family or local endpoint, same as web-server's own `provider`/
  // `providerKind` locals in handleConnection.
  let provider: LlmProvider = initial.provider;
  let providerKind: string = initial.kind;
  const model = opts.model ?? defaultModel;
  const visionRoute = selectVisionProvider(config);

  const tools = new ToolRegistry();
  registerBuiltins(tools, { sandbox: config.sandbox, config });

  const { skills, memories, agentTypes, projectInstructions, scopedInstructions, designContract } = await loadStartupContext(cwd);

  registerSkillAndMemoryTools(tools, skills, memories, cwd);

  const systemPrompt =
    BASE_SYSTEM_PROMPT +
    formatSkillIndex(skills) +
    formatMemoryIndex(memories) +
    formatProjectInstructions(projectInstructions) +
    formatScopedInstructions(scopedInstructions);

  let session: AgentSession;
  if (opts.resumeSessionId) {
    try {
      session = await AgentSession.resume(cwd, opts.resumeSessionId, systemPrompt);
    } catch (err) {
      // Same "warn and fall back to a fresh session" policy as the CLI's
      // resolveSession — a stale/corrupted session id must not prevent the
      // panel from opening at all. ENOENT specifically means the id
      // chat-view-provider.ts remembered was never actually persisted (the
      // previous panel was closed before its first message ran a single
      // runTurn — session.persist() only happens during a turn) — an
      // expected, harmless condition on a fresh workspace, not a real
      // failure, so it stays a quiet system note rather than a red error.
      const message = err instanceof Error ? err.message : String(err);
      const isMissingFile = err instanceof Error && "code" in err && (err as NodeJS.ErrnoException).code === "ENOENT";
      const note = `Session "${opts.resumeSessionId}" is not available (${message}). Starting a new session instead.`;
      if (isMissingFile) ui.writeSystem(note);
      else ui.writeError(note);
      session = new AgentSession({ cwd, model, systemPrompt });
    }
  } else {
    session = new AgentSession({ cwd, model, systemPrompt });
  }
  if (session.thinkingBudgetTokens === undefined) session.thinkingBudgetTokens = thinkingBudgetTokensFromConfig(config);
  session.toolSearchEnabled = resolveToolSearchEnabled(config);
  session.localModelLeanEnabled = resolveLocalModelLeanEnabled(config, isLocalProviderConfig(config));

  // Real reported bug: reconstructs the provider/endpoint this session
  // actually last talked to, if it ever switched away from the
  // config-derived default (see switchModel/setEffort below — the only
  // things that ever set these two fields) — mirrors web-server's own
  // handleConnection comment. Without this, resuming a session that had
  // switched to e.g. Claude kept the model NAME ("claude-opus-5") but
  // silently reverted the provider back to whatever the default is
  // (Poolside), sending a model name that provider had never heard of —
  // exactly the 404 reported against inference.poolside.ai.
  if (session.providerBaseUrl) {
    provider = new OpenAiCompatibleProvider({ baseUrl: session.providerBaseUrl, apiKey: undefined });
    providerKind = "openai-compatible";
  } else if (session.providerKind && session.providerKind !== providerKind) {
    const family: ProviderFamily = session.providerKind === "openai-compatible" ? "openai-compatible" : "anthropic";
    const availability = await familyAvailability(config);
    if (availability[family]) {
      provider = buildProvider(family, config);
      providerKind = family;
    } else {
      ui.writeError(
        `This session was last using a ${family} model, but ${family} isn't configured, falling back to the default (${providerKind}). Switch models to restore it.`,
      );
    }
  }

  const trusted = await resolveTrust(cwd, ui, false);
  const permissionConfig = await loadPermissionConfig(cwd, trusted);
  const hooksConfig = await loadHooksConfig(cwd, trusted);

  const permissions = new PermissionManager({ config: permissionConfig, ui, yolo: false, nonInteractive: false, hooksConfig, provider });

  const mcp = new McpClientManager();
  const browser = new BrowserManager();

  const commands = new CommandRegistry();
  registerBuiltinCommands(commands);
  await loadPlugins(cwd, tools, commands);

  await connectMcpServers(cwd, mcp, ui);
  // needsAuth comes back from that same startup pass; the panel shows these
  // servers as "autorisation requise" until a fresh mcpConnect succeeds
  // (mirrors web-server's own needsAuthSet, cleared the same way).
  const needsAuthSet = new Set((await connectMcpServers(cwd, mcp, ui)).needsAuth);
  for (const def of await mcp.listAllTools()) tools.register(def);

  registerStatefulBuiltins(tools, { provider, permissions, ui, model, cwd, browser, designContract: designContract.content, systemPrompt, agentTypes, teamBoard: session.teamBoard });

  // Warn once per runner (not once per switch) about a local model's full
  // system-prompt-plus-tool-list overhead — same real, reported crash
  // pattern web-server's own warnedAboutLocalModelThisConnection guards
  // against (see its own comment on set_model).
  let warnedAboutLocalModel = false;

  return {
    session,
    get provider() {
      return provider;
    },
    visionRoute,
    tools,
    permissions,
    mcp,
    browser,
    commands,
    get providerKind() {
      return providerKind;
    },
    async sendMessage(text, images) {
      await runTurn(session, provider, ui, tools, permissions, text, visionRoute, images);
      // Not awaited — same real reported bug as the CLI's repl(): this is
      // a second, separate provider call the chat panel has no visibility
      // into, and awaiting it here kept the panel's own "still working"
      // state (spinner, disabled input) hostage to however long that
      // invisible extra call took against a slow model. Best-effort and
      // self-persisting on success — see its own docstring.
      void maybeGenerateTitle(session, provider);
    },
    async listModels(): Promise<ModelListing> {
      const availability = await familyAvailability(config);
      const localModels = await detectLocalProviders();
      const models: ModelInfo[] = [
        ...Object.keys(PRICING).map((id) => ({ id, family: "anthropic" as const, configured: availability.anthropic })),
        ...(availability["openai-compatible"] && defaultModel && initial.kind === "openai-compatible"
          ? [{ id: defaultModel, family: "openai-compatible" as const, configured: true }]
          : []),
        ...localModels.map((m) => ({
          id: `${m.source}: ${m.id}`,
          family: "openai-compatible" as const,
          configured: true,
          baseUrl: m.baseUrl,
          localModelId: m.id,
        })),
      ];
      return { activeProviderKind: initial.kind, defaultModel, models };
    },
    async listMcpStatus(): Promise<McpServerStatus[]> {
      const configured = await loadMcpServers(cwd);
      const configuredNames = new Set(configured.map((s) => s.name));
      // Catalog entries fill in connectors this project hasn't added yet —
      // the same "known integrations with a Connect button" list web-server's
      // panel shows, not just what's already wired up.
      const all = [...configured, ...MCP_CATALOG.filter((c) => !configuredNames.has(c.name))];
      const connected = new Set(mcp.connectedServers());
      return all.map((s) => ({
        name: s.name,
        transport: s.transport,
        connected: connected.has(s.name),
        disabled: session.disabledMcpServers.has(s.name),
        needsAuth: needsAuthSet.has(s.name),
        inProject: configuredNames.has(s.name),
      }));
    },
    async mcpConnect(name) {
      if (await connectMcpServer(cwd, mcp, tools, name, ui)) needsAuthSet.delete(name);
    },
    mcpToggle(name, enabled) {
      if (!mcp.connectedServers().includes(name)) ui.writeError(`No connected MCP server named "${name}".`);
      else if (enabled) session.disabledMcpServers.delete(name);
      else session.disabledMcpServers.add(name);
    },
    async reloadMcpTools() {
      await reloadMcpToolsCore(tools, mcp);
      ui.writeSystem("MCP tools reloaded.");
    },
    listToolStatus() {
      return tools.list().map((t) => ({ name: t.name, riskLevel: t.riskLevel, enabled: !session.disabledTools.has(t.name) }));
    },
    setToolEnabled(name, enabled) {
      if (enabled) session.disabledTools.delete(name);
      else session.disabledTools.add(name);
    },
    async listMemoryStatus() {
      const [memories, skills] = await Promise.all([loadMemories(cwd), loadSkills(cwd)]);
      return { memories, skills };
    },
    async saveMemory(input) {
      await writeMemory(cwd, input);
    },
    async deleteMemory(name, scope) {
      await deleteMemoryCore(cwd, name, scope);
    },
    async saveSkill(input) {
      await writeSkill(cwd, input);
    },
    async deleteSkill(name, scope) {
      await deleteSkillCore(cwd, name, scope);
    },
    async listEffortTiers(): Promise<EffortTierInfo[]> {
      const ollamaModels = (await isOllamaAvailable().catch(() => false)) ? await listOllamaModels().catch(() => []) : [];
      const installedNames = new Set(ollamaModels.map((m) => m.name));
      return EFFORT_TIERS.map((t) => ({
        id: t.id,
        label: t.label,
        description: t.description,
        model: isDefaultProviderTier(t) ? (defaultModel ?? t.model) : t.model,
        ollamaModel: t.ollamaModel,
        installed: t.ollamaModel ? installedNames.has(t.ollamaModel) : true,
      }));
    },
    async switchModel(newModel, family, baseUrl): Promise<SetModelResult> {
      const requestedFamily: ProviderFamily = family === "openai-compatible" ? "openai-compatible" : "anthropic";
      // Same "switching away from a baseUrl override always forces a
      // rebuild, even within the same family" fix as web-server's set_model
      // — see its own comment for the real bug this closes.
      const hadBaseUrlOverride = Boolean(session.providerBaseUrl);
      if (baseUrl) {
        provider = new OpenAiCompatibleProvider({ baseUrl, apiKey: undefined });
        providerKind = "openai-compatible";
      } else if (requestedFamily !== providerKind || hadBaseUrlOverride) {
        const availability = await familyAvailability(config);
        if (!availability[requestedFamily]) {
          return {
            ok: false,
            kind: "model_unavailable",
            model: newModel,
            family: requestedFamily,
            message:
              requestedFamily === "anthropic"
                ? "Aucune clé API Anthropic configurée. Ajoutez-en une pour utiliser les modèles Claude."
                : "Aucune URL de base configurée pour un fournisseur compatible OpenAI.",
          };
        }
        provider = buildProvider(requestedFamily, config);
        providerKind = requestedFamily;
      }

      session.providerKind = providerKind;
      session.providerBaseUrl = baseUrl || undefined;
      session.model = newModel;
      // Keeps the auto-approval classifier (if enabled) classifying
      // against the model this session actually just switched to, same as
      // web-server's own set_model handler.
      permissions.setProvider(provider);
      const hadEffort = Boolean(session.effort);
      session.effort = undefined;

      if (baseUrl && isLocalBaseUrl(baseUrl)) {
        const supportsTools = await lookupOllamaToolSupport(newModel);
        session.disabledTools.clear();
        if (supportsTools === false) {
          for (const t of tools.list()) session.disabledTools.add(t.name);
        } else if (supportsTools === true) {
          for (const t of tools.list()) if (!MINIMAL_TOOL_SET.includes(t.name)) session.disabledTools.add(t.name);
        }
      } else if (hadEffort) {
        session.disabledTools.clear();
      }

      if (!warnedAboutLocalModel && session.providerBaseUrl && isLocalBaseUrl(session.providerBaseUrl)) {
        warnedAboutLocalModel = true;
        const enabledToolCount = tools.list().filter((t) => !session.disabledTools.has(t.name)).length;
        ui.writeSystem(
          `⚠ ${newModel} est un modèle local, chaque message envoyé ici inclut l'intégralité du prompt système et de la liste ` +
            `d'outils de cet agent (actuellement ${enabledToolCount} outils, des dizaines de milliers de tokens à eux seuls, avant ` +
            "même la conversation). Sur une machine à mémoire limitée ou sans GPU, un runtime local qui tente d'allouer assez de " +
            "contexte pour cela peut saturer la mémoire au point de figer ou planter tout le système, pas seulement échouer " +
            "proprement. Si cela arrive, désactivez la plupart des outils avant de réessayer un modèle local.",
        );
      }

      return { ok: true };
    },
    async setEffort(level): Promise<SetEffortResult> {
      const tier = getEffortTier(level);
      if (!tier) return { ok: false, kind: "error", message: `Niveau d'effort inconnu : ${level}` };

      if (tier.ollamaModel) {
        const available = await isOllamaAvailable().catch(() => false);
        const installed = available && (await listOllamaModels().catch(() => [])).some((m) => m.name === tier.ollamaModel);
        if (!installed) return { ok: false, kind: "effort_needs_download", level: tier.id, ollamaModel: tier.ollamaModel };
      }

      let resolvedModel = tier.model;
      let resolvedFamily = tier.family;
      if (isDefaultProviderTier(tier)) {
        try {
          const selected = selectProvider(config);
          resolvedModel = selected.defaultModel;
          resolvedFamily = selected.kind === "openai-compatible" ? "openai-compatible" : "anthropic";
        } catch {
          return {
            ok: false,
            kind: "model_unavailable",
            model: tier.model,
            family: "anthropic",
            message: "Aucun fournisseur par défaut configuré pour ce projet.",
          };
        }
      }

      if (tier.baseUrl) {
        provider = new OpenAiCompatibleProvider({ baseUrl: tier.baseUrl, apiKey: undefined });
        providerKind = "openai-compatible";
      } else if (resolvedFamily) {
        const availability = await familyAvailability(config);
        if (!availability[resolvedFamily]) {
          return {
            ok: false,
            kind: "model_unavailable",
            model: resolvedModel,
            family: resolvedFamily,
            message:
              resolvedFamily === "anthropic" ? "Aucune clé API Anthropic configurée." : "Aucune URL de base configurée pour ce fournisseur.",
          };
        }
        provider = buildProvider(resolvedFamily, config);
        providerKind = resolvedFamily;
      }

      session.providerKind = providerKind;
      session.providerBaseUrl = tier.baseUrl;
      session.model = resolvedModel;
      // Same as switchModel above — keep the classifier on the provider
      // this effort tier actually switched to.
      permissions.setProvider(provider);
      session.maxTokens = tier.maxTokens;
      session.effort = tier.id;
      if (tier.toolBudget === "none") {
        for (const t of tools.list()) session.disabledTools.add(t.name);
      } else if (tier.toolBudget === "minimal") {
        for (const t of tools.list()) {
          if (MINIMAL_TOOL_SET.includes(t.name)) session.disabledTools.delete(t.name);
          else session.disabledTools.add(t.name);
        }
      } else {
        session.disabledTools.clear();
      }

      return { ok: true };
    },
    async pullOllamaModel(name, onProgress): Promise<void> {
      await pullOllamaModelCore(name, (p: OllamaPullProgress) => onProgress(p.completed, p.total));
    },
    async dispose() {
      for (const controller of session.activeAbortControllers) controller.abort();
      await session.persist().catch(() => {});
      if (session.messages.length > 0) await permissions.runLifecycleHook("SessionEnd", session.cwd, session.id, { source: "dispose" });
      await mcp.disconnectAll().catch(() => {});
      await browser.close().catch(() => {});
    },
  };
}
