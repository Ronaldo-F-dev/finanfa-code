import { useCallback, useEffect, useRef, useState } from "react";
import { useFileMentions } from "./hooks/useFileMentions.js";
import { FileMentionMenu } from "./components/FileMentionMenu.js";
import { useAgentSocket, type Attachment } from "./hooks/useAgentSocket";
import { ChatMessageView } from "./components/ChatMessage";
import { ModelPicker, type ModelOption } from "./components/ModelPicker";
import { EffortSelector, getDefaultEffortPreference, isEffortLevel } from "./components/EffortSelector";
import { BusyIndicator } from "./components/BusyIndicator";
import { PermissionModal } from "./components/PermissionModal";
import { Sidebar } from "./components/Sidebar";
import { SettingsModal } from "./components/SettingsModal";
import { McpPanel } from "./components/McpPanel";
import { MemoryPanel } from "./components/MemoryPanel";
import { ModelsPanel } from "./components/ModelsPanel";
import { ToolsPanel } from "./components/ToolsPanel";
import { ApprovalsPanel } from "./components/ApprovalsPanel";
import { TodoPanel } from "./components/TodoPanel";
import { TeamBoardPanel } from "./components/TeamBoardPanel";
import { ChannelsPanel } from "./components/ChannelsPanel";
import { ProjectsListView } from "./components/ProjectsListView";
import { ProjectDetailView, type StartChatOptions } from "./components/ProjectDetailView";
import { useLanguage } from "./i18n/LanguageContext";
import { readViewFromUrl, readActiveProjectIdFromUrl, readActiveSessionIdFromUrl, buildUrlSearch, type View } from "./urlState";
import { Icon } from "./components/Icon";
import { consumeTokenFromUrlHash } from "./auth/token";

// Runs once, at module load, before anything else reads the URL — picks
// up a token an OIDC login or a claimed pairing code may have left in
// the URL fragment (see auth/token.ts) and strips it from the address bar.
consumeTokenFromUrlHash();

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export default function App() {
  const { t } = useLanguage();
  const [view, setView] = useState<View>(() => readViewFromUrl(window.location.search));
  const [models, setModels] = useState<ModelOption[]>([]);
  // connectModel only ever feeds the WebSocket's connection query string —
  // it changes exactly when we WANT a reconnect (initial default arriving,
  // an explicit new chat). model is purely display/selection state, kept in
  // sync from the server's own session_info once connected. The two used to
  // be the same state, so picking a model mid-chat (meant to send a live
  // set_model message) also fed straight back into the connection's own
  // effect dependency and silently reconnected/dropped the session instead
  // — a real bug caught by actually clicking the picker, not just reading
  // the code.
  const [connectModel, setConnectModel] = useState<string>("");
  const [model, setModel] = useState<string>("");
  const [activeSessionId, setActiveSessionId] = useState<string | undefined>(() => readActiveSessionIdFromUrl(window.location.search));
  // undefined = the "default" workspace (the folder the server was started
  // against) — the only workspace that existed before Projects, kept as the
  // implicit default rather than requiring everyone to create one.
  const [activeProjectId, setActiveProjectId] = useState<string | undefined>(() => readActiveProjectIdFromUrl(window.location.search));
  const [projectName, setProjectName] = useState<string | undefined>(undefined);
  const [input, setInput] = useState("");
  const [pendingImages, setPendingImages] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [webSearchEnabled, setWebSearchEnabled] = useState(true);
  const [imageGenEnabled, setImageGenEnabled] = useState(true);
  const [deepResearch, setDeepResearch] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [modelsOpen, setModelsOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [approvalsOpen, setApprovalsOpen] = useState(false);
  const [todosOpen, setTodosOpen] = useState(false);
  const [teamBoardOpen, setTeamBoardOpen] = useState(false);
  const [channelsOpen, setChannelsOpen] = useState(false);
  const [sidebarRefreshToken, setSidebarRefreshToken] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingFirstMessageRef = useRef<string | null>(null);
  const pendingFirstMessageOptionsRef = useRef<StartChatOptions | null>(null);
  // Real, reported annoyance: auto-scroll used to fire on every timeline
  // update unconditionally, so scrolling up to reread something while the
  // agent was still streaming got yanked back to the bottom on the very
  // next delta. Tracked via a ref (not state — updated on every scroll
  // event, doesn't need a re-render) so the auto-scroll effect below can
  // skip itself once the user has deliberately scrolled away from the
  // bottom, and resume once they've scrolled back down themselves.
  const isNearBottomRef = useRef(true);

  useEffect(() => {
    const qs = activeProjectId ? `?project=${encodeURIComponent(activeProjectId)}` : "";
    fetch(`/api/models${qs}`)
      .then((r) => r.json())
      .then((data: { models: ModelOption[]; defaultModel: string }) => {
        setModels(data.models);
        setConnectModel(data.defaultModel);
        setModel(data.defaultModel);
      })
      .catch(() => {
        setModels([]);
        setConnectModel("default");
        setModel("default");
      });
  }, [activeProjectId]);

  useEffect(() => {
    if (!activeProjectId) {
      setProjectName(undefined);
      return;
    }
    fetch("/api/projects")
      .then((r) => r.json())
      .then((data: { projects: { id: string; name: string }[] }) => setProjectName(data.projects.find((p) => p.id === activeProjectId)?.name));
  }, [activeProjectId]);

  const onTitled = useCallback(() => setSidebarRefreshToken((t) => t + 1), []);
  // The note about a restore needs addNote, which the hook below returns — hence the ref.
  const addNoteRef = useRef<((variant: "system" | "error", text: string) => void) | null>(null);
  const onRewound = useCallback(
    (info: { text?: string; revertedFiles: number }) => {
      // Offer the restored message again, so it can be edited and re-sent.
      if (info.text !== undefined) setInput(info.text);
      addNoteRef.current?.("system", t(info.revertedFiles > 0 ? "rewind.done" : "rewind.doneNoFiles", { count: info.revertedFiles }));
    },
    [t],
  );
  const {
    connected,
    timeline,
    busy,
    permissionRequest,
    status,
    sessionInfo,
    mcpServers,
    mcpLoaded,
    toolsStatus,
    todos,
    teamBoard,
    modelUnavailable,
    effortNeedsDownload,
    approvals,
    setAutoApprove,
    restorePoints,
    rewind,
    addNote,
    sendMessage,
    answerPermission,
    interrupt,
    compact,
    reconnect,
    switchModel,
    dismissModelUnavailable,
    dismissEffortNeedsDownload,
    mcpConnect,
    mcpToggle,
    mcpReload,
    setToolEnabled,
    requestToolsStatus,
    setPlanMode,
    setEffort,
    setEffortLevel,
  } = useAgentSocket(connectModel || undefined, activeSessionId, activeProjectId, onTitled, onRewound);
  addNoteRef.current = addNote;

  // The server's session_info is the source of truth for what model the
  // *active connection* is actually using — after a resume, after a live
  // switchModel round-trip, or on first connect. Never write into
  // connectModel here, only the display-facing `model`.
  //
  // Deliberately NOT syncing activeSessionId from sessionInfo.id here (a
  // real, serious bug this used to have): activeSessionId feeds the
  // WebSocket's own ?session= query param, so "the server told us this
  // connection's session id" fed straight back into "reconnect using this
  // session id" — for a brand-new, not-yet-persisted chat, that reconnect's
  // resume() always 404s, falls back to yet another new session, whose
  // session_info again triggered the same sync — an infinite reconnect loop
  // invisible in the UI (it looks merely "connected") but hammering the
  // server with a fresh connectMcpServers() every few hundred ms. Caught by
  // actually watching the raw WebSocket frames, not by reading this code.
  // Sidebar highlighting uses sessionInfo.id directly instead (below).
  // Real, reported preference: every new chat started on this project's
  // configured default provider even for someone who mostly wants a small
  // local model — applying a saved "default effort" preference here means
  // a brand-new chat auto-switches to it right after connecting, instead
  // of requiring the Effort menu click every single time. Only for a
  // genuinely NEW chat (activeSessionId undefined) — a resumed one keeps
  // whatever provider/effort it was last using, same as everything else
  // that reconstructs a resumed session's state. Tracked per session id so
  // it fires exactly once per fresh session, not on every session_info
  // update (e.g. title changes) that connection receives afterward.
  const appliedDefaultEffortForSessionRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!connected || activeSessionId !== undefined || !sessionInfo?.id) return;
    if (appliedDefaultEffortForSessionRef.current.has(sessionInfo.id)) return;
    appliedDefaultEffortForSessionRef.current.add(sessionInfo.id);
    const pref = getDefaultEffortPreference();
    if (isEffortLevel(pref) && sessionInfo.effortLevel !== pref) setEffortLevel(pref);
  }, [connected, activeSessionId, sessionInfo, setEffortLevel]);

  useEffect(() => {
    if (sessionInfo?.model && sessionInfo.model !== model) setModel(sessionInfo.model);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionInfo?.model]);

  // Keeps the URL mirroring the current view/project/session (see
  // readViewFromUrl and friends above) — replaceState, not pushState, so
  // every message exchanged doesn't spam the browser's back/forward history,
  // only the current entry is kept up to date for a refresh or a copied
  // link to land on. sessionInfo?.id (not activeSessionId alone) so a
  // brand-new chat's real id — assigned by the server after its first
  // exchange — gets captured here too, same source Sidebar's own active-
  // session highlighting already uses (see the prop below).
  useEffect(() => {
    const qs = buildUrlSearch(view, activeProjectId, sessionInfo?.id ?? activeSessionId);
    const url = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    if (url !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(null, "", url);
  }, [view, activeProjectId, activeSessionId, sessionInfo?.id]);

  // Fires the message a project's own "start chat" composer queued, once the
  // freshly (re)connected socket is actually ready to receive it. Real,
  // reported gap: that composer used to offer no model/effort/tool choice
  // at all, unlike the main chat composer — the options it captured (no
  // live connection existed yet to apply them to) are applied here, right
  // as the connection opens, before the message itself goes out. Order
  // matters: the model/effort switch must land before the user_message so
  // the very first turn actually uses it, not whatever this session
  // happened to connect with by default.
  useEffect(() => {
    if (connected && pendingFirstMessageRef.current) {
      const opts = pendingFirstMessageOptionsRef.current;
      if (opts) {
        if (opts.effort) setEffort(opts.effort);
        else if (opts.model) switchModel(opts.model, opts.family ?? "openai-compatible", opts.baseUrl);
        if (!opts.webSearchEnabled) setToolEnabled("web_search", false);
        if (!opts.imageGenEnabled) {
          setToolEnabled("generate_2d", false);
          setToolEnabled("generate_3d", false);
        }
        if (opts.effortLevel) setEffortLevel(opts.effortLevel);
        setWebSearchEnabled(opts.webSearchEnabled);
        setImageGenEnabled(opts.imageGenEnabled);
        setDeepResearch(opts.deepResearch);
      }
      sendMessage(pendingFirstMessageRef.current, opts?.images, opts?.deepResearch);
      pendingFirstMessageRef.current = null;
      pendingFirstMessageOptionsRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, sendMessage, setEffort, setEffortLevel, switchModel, setToolEnabled]);

  useEffect(() => {
    if (!isNearBottomRef.current) return;
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [timeline, busy]);

  // Threshold, not an exact-bottom check — smooth scrolling and streaming
  // text both mean the container is essentially never at exactly
  // scrollHeight, so an exact match would basically never re-arm auto-scroll.
  const NEAR_BOTTOM_PX = 80;
  function handleTimelineScroll() {
    const el = scrollRef.current;
    if (!el) return;
    isNearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
  }

  function handleNewChat() {
    setView({ kind: "chat" });
    const wasAlreadyFresh = activeSessionId === undefined;
    setActiveSessionId(undefined);
    // Whatever's currently selected becomes the new chat's starting model.
    setConnectModel(model);
    isNearBottomRef.current = true;
    if (wasAlreadyFresh) reconnect();
  }

  function handleSelectSession(id: string) {
    setView({ kind: "chat" });
    setActiveSessionId(id);
    isNearBottomRef.current = true;
  }

  function handleSelectProject(id: string | undefined) {
    setView({ kind: "chat" });
    setActiveProjectId(id);
    setActiveSessionId(undefined); // a session belongs to exactly one project's cwd
  }

  function handleStartChatFromProject(projectId: string, firstMessage: string, options: StartChatOptions) {
    pendingFirstMessageRef.current = firstMessage;
    pendingFirstMessageOptionsRef.current = options;
    setActiveProjectId(projectId);
    setActiveSessionId(undefined);
    setView({ kind: "chat" });
  }

  const mentions = useFileMentions(input, setInput, activeProjectId);

  function handleSend() {
    const text = input.trim();
    if ((!text && pendingImages.length === 0) || busy.active) return;
    sendMessage(text || "(see attached image)", pendingImages.length > 0 ? pendingImages : undefined, deepResearch);
    setInput("");
    setPendingImages([]);
  }

  function toggleWebSearch() {
    const next = !webSearchEnabled;
    setWebSearchEnabled(next);
    setToolEnabled("web_search", next);
  }

  function toggleImageGen() {
    const next = !imageGenEnabled;
    setImageGenEnabled(next);
    setToolEnabled("generate_2d", next);
    setToolEnabled("generate_3d", next);
  }

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        const base64 = await readFileAsBase64(file);
        if (IMAGE_TYPES.includes(file.type)) {
          setPendingImages((imgs) => [...imgs, { mimeType: file.type, base64 }]);
        } else {
          // Non-image files aren't sent inline — uploaded to the project and
          // referenced by path instead, so the model reaches them through
          // its own read_file/read_document/view_image tools like any other
          // file in the project, rather than a separate ad hoc upload path.
          const res = await fetch("/api/upload", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ filename: file.name, dataBase64: base64, project: activeProjectId }),
          });
          const data = await res.json();
          setInput((prev) => (prev ? `${prev}\n` : "") + `[Attached file: ${data.path}]`);
        }
      }
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  return (
    <div className="app-shell">
      <button className="sidebar-toggle" onClick={() => setSidebarOpen(true)} aria-label={t("app.openMenu")} title={t("app.menu")}>
        ☰
      </button>
      {sidebarOpen && <div className="sidebar-backdrop" onClick={() => setSidebarOpen(false)} />}
      <Sidebar
        mobileOpen={sidebarOpen}
        activeSessionId={sessionInfo?.id ?? activeSessionId}
        projectId={activeProjectId}
        projectName={projectName}
        refreshToken={sidebarRefreshToken}
        onSelect={(id) => {
          handleSelectSession(id);
          setSidebarOpen(false);
        }}
        onNewChat={() => {
          handleNewChat();
          setSidebarOpen(false);
        }}
        onOpenSettings={() => {
          setSettingsOpen(true);
          setSidebarOpen(false);
        }}
        onOpenMcp={() => {
          setMcpOpen(true);
          setSidebarOpen(false);
        }}
        onOpenProjects={() => {
          setView({ kind: "projects" });
          setSidebarOpen(false);
        }}
        onOpenMemory={() => {
          setMemoryOpen(true);
          setSidebarOpen(false);
        }}
        onOpenModels={() => {
          setModelsOpen(true);
          setSidebarOpen(false);
        }}
        onOpenTools={() => {
          setToolsOpen(true);
          setSidebarOpen(false);
        }}
        onOpenApprovals={() => {
          setApprovalsOpen(true);
          setSidebarOpen(false);
        }}
        onOpenTodos={() => {
          setTodosOpen(true);
          setSidebarOpen(false);
        }}
        onOpenTeamBoard={() => {
          setTeamBoardOpen(true);
          setSidebarOpen(false);
        }}
        onOpenChannels={() => {
          setChannelsOpen(true);
          setSidebarOpen(false);
        }}
      />

      {view.kind === "projects" && <ProjectsListView onOpenProject={(id) => setView({ kind: "project", id })} />}

      {view.kind === "project" && (
        <ProjectDetailView
          projectId={view.id}
          onBack={() => setView({ kind: "projects" })}
          onOpenChat={(sessionId) => {
            setActiveProjectId(view.id);
            setActiveSessionId(sessionId);
            setView({ kind: "chat" });
          }}
          onStartChat={(firstMessage, options) => handleStartChatFromProject(view.id, firstMessage, options)}
          onDeleted={() => {
            if (activeProjectId === view.id) handleSelectProject(undefined);
            setView({ kind: "projects" });
          }}
        />
      )}

      {view.kind === "chat" && (
        <div className="app">
          <header className="topbar">
            <div className="brand">{sessionInfo?.title ?? "finanfa AI"}</div>
            <div className="topbar-right">
              <button
                type="button"
                className={`btn btn-ghost btn-plan-mode${status?.planMode ? " btn-plan-mode-active" : ""}`}
                onClick={() => setPlanMode(!status?.planMode)}
                disabled={!connected}
                title={t("app.planModeTitle")}
              >
                {status?.planMode ? t("app.planModeOn") : t("app.planMode")}
              </button>
              {status && (
                <span className="cost-pill">
                  {status.tokens.toLocaleString()} tok · ${status.costUsd.toFixed(4)}
                </span>
              )}
              {timeline.length > 0 && (
                <button
                  className="btn btn-ghost btn-compact"
                  onClick={compact}
                  disabled={!connected || busy.active}
                  title={t("app.compactTitle")}
                >
                  {t("app.compact")}
                </button>
              )}
              <span className={`conn-dot ${connected ? "conn-on" : "conn-off"}`} title={connected ? t("app.connected") : t("app.disconnected")} />
            </div>
          </header>

          {modelUnavailable && (
            <div className="inline-banner">
              <span>{modelUnavailable.message}</span>
              <div className="inline-banner-actions">
                <button className="btn btn-ghost" onClick={() => setSettingsOpen(true)}>
                  {t("app.openSettings")}
                </button>
                <button className="btn btn-ghost" onClick={dismissModelUnavailable}>
                  {t("app.dismiss")}
                </button>
              </div>
            </div>
          )}

          <main className="timeline" ref={scrollRef} onScroll={handleTimelineScroll}>
            {timeline.length === 0 && (
              <div className="empty-state">
                <div className="empty-title">{t("app.emptyTitle")}</div>
                <div className="empty-sub">{t("app.emptySub")}</div>
              </div>
            )}
            {timeline.map((item) => (
              <ChatMessageView
                key={item.id}
                item={item}
                projectId={activeProjectId}
                restorePoint={item.kind === "user" && item.clientId ? restorePoints.get(item.clientId) : undefined}
                canRestore={connected && !busy.active}
                onRestore={rewind}
              />
            ))}
            {busy.active && (
              <BusyIndicator label={busy.label} isLocalModel={models.some((m) => Boolean(m.baseUrl) && m.localModelId === model)} />
            )}
          </main>

          <footer className="composer">
            <div className="composer-box">
              {pendingImages.length > 0 && (
                <div className="attachment-chips">
                  {pendingImages.map((img, i) => (
                    <div className="attachment-chip" key={i}>
                      {/* img.mimeType is constrained to IMAGE_TYPES (a fixed allowlist) in
                          handleFiles before it ever reaches this template, and img.base64
                          comes from a file the user picked locally via their own OS file
                          dialog — never remote or attacker-controlled. Also, src={} here
                          sets the DOM attribute directly (no innerHTML reinterpretation),
                          and a browser never executes a data: URI's content as HTML when
                          it's loaded through <img>, regardless of the claimed MIME type. */}
                      <img src={`data:${img.mimeType};base64,${img.base64}`} alt="attachment" />
                      <button onClick={() => setPendingImages((imgs) => imgs.filter((_, idx) => idx !== i))}>×</button>
                    </div>
                  ))}
                </div>
              )}
              <FileMentionMenu files={mentions.files} selected={mentions.selected} onPick={mentions.pick} />
              <textarea
                className="composer-input"
                placeholder={connected ? t("app.composerPlaceholder") : t("app.connecting")}
                value={input}
                disabled={!connected}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (mentions.onKeyDown(e)) return;
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
              />
              <div className="composer-toolbar">
                <div className="composer-toolbar-left">
                  <input ref={fileInputRef} type="file" multiple hidden onChange={(e) => handleFiles(e.target.files)} />
                  <button className="btn btn-ghost composer-plus-btn" onClick={() => setToolsMenuOpen((v) => !v)} title={t("app.moreOptions")}>
                    +
                  </button>
                  {toolsMenuOpen && <div className="composer-tools-backdrop" onClick={() => setToolsMenuOpen(false)} />}
                  <div className={`composer-tools-group ${toolsMenuOpen ? "composer-tools-open" : ""}`}>
                    <button className="btn btn-ghost attach-btn" onClick={() => fileInputRef.current?.click()} disabled={!connected || uploading} title={t("app.attachTitle")}>
                      <Icon name="attach" size={16} />
                    </button>
                    <button
                      className={`btn btn-toggle ${webSearchEnabled ? "btn-toggle-on" : ""}`}
                      onClick={toggleWebSearch}
                      title={webSearchEnabled ? t("app.webOnTitle") : t("app.webOffTitle")}
                    >
                      <Icon name="web" size={15} />
                      {t("app.web")}
                    </button>
                    <button
                      className={`btn btn-toggle ${imageGenEnabled ? "btn-toggle-on" : ""}`}
                      onClick={toggleImageGen}
                      title={imageGenEnabled ? t("app.imageOnTitle") : t("app.imageOffTitle")}
                    >
                      <Icon name="image" size={15} />
                      {t("app.image")}
                    </button>
                    <button
                      className={`btn btn-toggle ${deepResearch ? "btn-toggle-on" : ""}`}
                      onClick={() => setDeepResearch((v) => !v)}
                      title={t("app.deepResearchTitle")}
                    >
                      <Icon name="research" size={15} />
                      {t("app.deepResearch")}
                    </button>
                    <ModelPicker
                      models={models}
                      model={model}
                      onChange={(m, family, baseUrl) => switchModel(m, family, baseUrl)}
                      onNeedsKey={() => setSettingsOpen(true)}
                      currentEffort={sessionInfo?.effort}
                      onSelectLegal={() => setEffort("legal")}
                    />
                    <EffortSelector
                      currentLevel={sessionInfo?.effortLevel}
                      needsDownload={effortNeedsDownload}
                      onSelect={(level) => setEffortLevel(level)}
                      onSelectPreset={(level) => setEffort(level)}
                      onDismissNeedsDownload={dismissEffortNeedsDownload}
                    />
                  </div>
                </div>
                {busy.active ? (
                  <button className="btn btn-stop" onClick={interrupt}>
                    {t("app.stop")}
                  </button>
                ) : (
                  <button className="btn btn-send" onClick={handleSend} disabled={!connected || (!input.trim() && pendingImages.length === 0)}>
                    {t("app.send")}
                  </button>
                )}
              </div>
            </div>
            <div className="composer-hint">
              {t("app.disclaimer")} · {t("app.keyboardHint")}
            </div>
          </footer>
        </div>
      )}

      {permissionRequest && <PermissionModal request={permissionRequest} onAnswer={(answer) => answerPermission(permissionRequest.requestId, answer)} />}
      {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} />}
      {mcpOpen && (
        <McpPanel servers={mcpServers} loaded={mcpLoaded} onClose={() => setMcpOpen(false)} onConnect={mcpConnect} onToggle={mcpToggle} onReload={mcpReload} />
      )}
      {memoryOpen && <MemoryPanel projectId={activeProjectId} onClose={() => setMemoryOpen(false)} />}
      {modelsOpen && <ModelsPanel onClose={() => setModelsOpen(false)} />}
      {approvalsOpen && <ApprovalsPanel approvals={approvals} connected={connected} onClose={() => setApprovalsOpen(false)} onSet={setAutoApprove} />}
      {toolsOpen && (
        <ToolsPanel tools={toolsStatus} connected={connected} onClose={() => setToolsOpen(false)} onToggle={setToolEnabled} onRefresh={requestToolsStatus} />
      )}
      {todosOpen && <TodoPanel todos={todos} onClose={() => setTodosOpen(false)} />}
      {teamBoardOpen && teamBoard && <TeamBoardPanel board={teamBoard} onClose={() => setTeamBoardOpen(false)} />}
      {channelsOpen && <ChannelsPanel onClose={() => setChannelsOpen(false)} />}
    </div>
  );
}
