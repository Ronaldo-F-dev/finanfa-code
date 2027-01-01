import { useEffect, useRef, useState } from "react";
import { useAgentBridge, type Attachment } from "./hooks/useAgentBridge";
import { ChatMessageView } from "./components/ChatMessage";
import { BusyIndicator } from "./components/BusyIndicator";
import { PermissionModal } from "./components/PermissionModal";
import { Composer } from "./components/Composer";
import { SessionHistory } from "./components/SessionHistory";
import { McpPanel } from "./components/McpPanel";
import { MemoryPanel } from "./components/MemoryPanel";
import { ToolsPanel } from "./components/ToolsPanel";
import { TodoBoard } from "./components/TodoBoard";

/**
 * Root component — the webview equivalent of web-client's App.tsx, minus
 * everything the plan marks out of scope for Phase 1 (sidebar, Models/
 * Settings panels, plan mode, /rewind, multi-root). One session per
 * workspace, no session switcher.
 */
export function App() {
  const {
    connected,
    timeline,
    busy,
    permissionRequest,
    status,
    sessionInfo,
    models,
    effortTiers,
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
  } = useAgentBridge();

  const [input, setInput] = useState("");
  const [pendingImages, setPendingImages] = useState<Attachment[]>([]);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [todosOpen, setTodosOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const wasNeedingDownloadRef = useRef(false);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [timeline, busy.active]);

  // Mirrors web-client's inline EventSource "done" handler: once the
  // requested Ollama model finishes downloading, automatically apply the
  // effort tier that was waiting on it instead of leaving the user to
  // reopen the selector and pick it again.
  useEffect(() => {
    if (effortNeedsDownload) wasNeedingDownloadRef.current = true;
    else if (wasNeedingDownloadRef.current && !ollamaPull) {
      wasNeedingDownloadRef.current = false;
    }
  }, [effortNeedsDownload, ollamaPull]);

  // "Add Selection to Chat" (see selection-commands.ts) lands here as an
  // insert_into_composer message — appended to whatever the user was
  // already typing, not sent automatically, so they can add context or
  // edit before pressing Enter.
  useEffect(() => {
    if (!composerInsert) return;
    setInput((prev) => (prev.trim() ? `${prev}\n\n${composerInsert.text}` : composerInsert.text));
  }, [composerInsert]);

  function handleSend() {
    const text = input.trim();
    if ((!text && pendingImages.length === 0) || busy.active) return;
    sendMessage(text || "(voir la pièce jointe)", pendingImages.length > 0 ? pendingImages : undefined);
    setInput("");
    setPendingImages([]);
  }

  function handleNewChat() {
    newChat();
    setInput("");
    setPendingImages([]);
  }

  const isLocalModel = models.some((m) => Boolean(m.baseUrl) && m.localModelId === sessionInfo?.model);

  return (
    // ".app" (not ".app-shell", which is a flex ROW meant to sit a sidebar
    // next to it in web-client) is the flex-COLUMN, height:100vh container
    // that stacks topbar/timeline/composer vertically — there is no
    // sidebar in this webview, so app-shell's row layout would otherwise
    // lay these three out side by side instead of stacked.
    <div className="app">
      <header className="topbar">
        <div className="brand">{sessionInfo?.title ?? "finanfa-code"}</div>
        <div className="topbar-right">
          <SessionHistory sessions={sessions} activeId={sessionInfo?.id} onRefresh={listSessions} onSwitch={switchSession} onDelete={deleteSession} />
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              // Ask first, open second, same as the other two panels: the
              // extension answers with both lists and every mutation
              // refreshes them.
              requestMemoryStatus();
              setMemoryOpen(true);
            }}
            disabled={!connected}
            title="Voir et modifier les notes de mémoire et les compétences de l'agent"
          >
            Mémoire
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              // Ask first, open second: every mutation answers with a fresh
              // mcp_status, so stale rows never survive a reconnect.
              requestMcpStatus();
              setMcpOpen(true);
            }}
            disabled={!connected}
            title="Connecter des serveurs MCP et choisir lesquels cet agent peut appeler"
          >
            Connecteurs
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              // Ask first, open second: the panel renders whatever
              // tools_status last delivered, so the click both refreshes and
              // opens — no stale list from a previous model switch.
              requestToolsStatus();
              setToolsOpen(true);
            }}
            disabled={!connected}
            title="Activer ou désactiver les outils envoyés au modèle à chaque tour"
          >
            Outils
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setTodosOpen(true)}
            disabled={!connected}
            title="Voir la liste des tâches que l'agent suit pour ce tour"
          >
            Tâches{todos.length > 0 ? ` · ${todos.length}` : ""}
          </button>
          {timeline.length > 0 && (
            <button
              type="button"
              className="btn btn-ghost btn-compact"
              onClick={compact}
              disabled={!connected || busy.active}
              title="Résumer la conversation pour réduire l'usage de contexte (opération irréversible)"
            >
              Compacter
            </button>
          )}
          <button
            type="button"
            className={`btn btn-ghost btn-plan-mode${status?.planMode ? " btn-plan-mode-active" : ""}`}
            onClick={() => setPlanMode(!status?.planMode)}
            disabled={!connected}
            title="Mode plan : tant qu'actif, seuls les outils en lecture seule fonctionnent jusqu'à ce que l'agent présente un plan à valider"
          >
            {status?.planMode ? "◆ Mode plan" : "Mode plan"}
          </button>
          <button type="button" className="btn btn-ghost" onClick={handleNewChat} disabled={!connected} title="Démarrer une nouvelle conversation">
            + Nouvelle conversation
          </button>
          <span className={`conn-dot ${connected ? "conn-on" : "conn-off"}`} title={connected ? "Connecté" : "Déconnecté"} />
        </div>
      </header>

      <main className="timeline" ref={scrollRef}>
        {timeline.length === 0 && (
          <div className="empty-state">
            <div className="empty-title">Comment puis-je vous aider ?</div>
            <div className="empty-sub">Posez une question, ou demandez une modification dans ce projet.</div>
          </div>
        )}
        {timeline.map((item) => (
          <ChatMessageView key={item.id} item={item} />
        ))}
        {busy.active && <BusyIndicator label={busy.label} isLocalModel={isLocalModel} />}
      </main>

      <Composer
        input={input}
        setInput={setInput}
        onSend={handleSend}
        onInterrupt={interrupt}
        busy={busy.active}
        connected={connected}
        pendingImages={pendingImages}
        setPendingImages={setPendingImages}
        models={models}
        model={sessionInfo?.model ?? ""}
        onSwitchModel={switchModel}
        effortTiers={effortTiers}
        currentEffort={sessionInfo?.effort}
        effortNeedsDownload={effortNeedsDownload}
        ollamaPull={ollamaPull}
        onSetEffort={setEffort}
        onPullOllamaModel={pullOllamaModel}
        onDismissEffortNeedsDownload={dismissEffortNeedsDownload}
        onNeedsApiKey={requestApiKeyHelp}
      />

      {permissionRequest && <PermissionModal request={permissionRequest} onAnswer={(answer) => answerPermission(permissionRequest.requestId, answer)} />}
      {todosOpen && <TodoBoard todos={todos} onClose={() => setTodosOpen(false)} />}
      {mcpOpen && (
        <McpPanel
          servers={mcpServers}
          loaded={mcpLoaded}
          onClose={() => setMcpOpen(false)}
          onConnect={mcpConnect}
          onToggle={mcpToggle}
          onReload={mcpReload}
        />
      )}
      {toolsOpen && <ToolsPanel tools={toolsStatus} onClose={() => setToolsOpen(false)} onToggle={setToolEnabled} />}
      {memoryOpen && (
        <MemoryPanel
          status={memoryStatus}
          loaded={memoryLoaded}
          onClose={() => setMemoryOpen(false)}
          onSaveMemory={saveMemory}
          onDeleteMemory={deleteMemory}
          onSaveSkill={saveSkill}
          onDeleteSkill={deleteSkill}
        />
      )}
    </div>
  );
}
