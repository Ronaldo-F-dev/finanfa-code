# Changelog

All notable changes to this project are documented here. Format based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); this project
doesn't yet follow Semantic Versioning releases (still pre-1.0, no
tagged releases) — entries accumulate under **Unreleased** until the
first tagged release.

## Unreleased

### Changed

- `mobile_type` types accented letters (French included) instead of refusing them.
- `mobile_ui` no longer loses texts that contain double quotes.
- The web server answers `429` past 1000 requests a minute from one address
  (`FINANFA_RATE_LIMIT_PER_MINUTE` changes it).
- Microsoft Teams: an inbound message whose `serviceUrl` differs from the one in its token is refused, and
  `send_teams_message` only sends to Bot Framework hosts (`MICROSOFT_SERVICE_URL_HOSTS` adds others).
- The "install scripts not yet covered by allowScripts" warning npm 11.19 prints on every `npm install` is
  gone: `package.json` now records `allowScripts` — all six packages that have install scripts are denied,
  since the build, tests, desktop app, serial ports and local embeddings all work without running them.
- `team_board`'s tasks and log now survive a session resume (crash, restart, page reload) instead of
  starting empty again — persisted the same way as `todo_write`'s checklist.
- Web client: a Team board panel (Sidebar, next to Tasks) shows `team_board`'s tasks and log live, the
  same way the Tasks panel already mirrors `todo_write`.
- `team_board` news (someone else claimed, finished or noted something) now surfaces on an agent's very
  next tool call, whatever that tool is, instead of only when it calls `team_board` itself to check.

### Added

- Device pairing (`POST /api/pairing/start`/`claim`, `GET`/`DELETE /api/devices`): an already-logged-in
  Gateway session can vouch for a new device with a short-lived, single-use code, instead of sharing a
  password.
- Web client: a Settings → Devices panel for the above — paste a session token once, then generate a
  pairing code shown as a QR.
- Flutter app (`apps/`): a camera-based scanner for the Settings → Devices pairing QR (Connect screen →
  "Scan a pairing QR code") — reads the server origin and code straight from the QR, no manual entry needed.
- `read_network_audit_log`: a structured log of every URL `web_fetch`/`web_search` has contacted (allowed or
  blocked, and why) at `~/.finanfa-code/audit/network-<date>.jsonl` — audit-only in this first version, it
  doesn't block anything the existing SSRF guard doesn't already refuse.
- `run_liter8`: a real, tethered iOS 27 jailbreak for iPhone 11, wrapping Xplo8E/Liter8. Unlike the GSM repair
  tools above, this is a genuine bypass of Apple's code-signing enforcement, not a vendor-sanctioned mode —
  discussed with the user, who confirmed it for their repair-shop, customer-consented use.
- GSM repair tools for Android: `run_fastboot` and `run_edl` (reflash a phone's own firmware), `mobile_read_imei`
  (read-only) and `mobile_frp_status` (read-only). Bypassing Factory Reset Protection and writing an IMEI are
  deliberately not offered.
- Flashing for MediaTek (`run_mtk`), Samsung (`run_heimdall`) and Xiaomi/Redmi/POCO (`run_miunlock`, which times
  the official unlock-quota request rather than bypassing the account or the wait); read-only `mobile_mdm_status`
  and `mobile_sim_lock_status`. Bypassing Mobile Device Management or a SIM lock is deliberately not offered, for
  the same reason as the Factory Reset Protection and IMEI tools above.
- `team_board`: sub-agents now share a board while they run, to claim tasks (no two on the same one) and pass on
  findings without waiting for their final report.
- `/reflect [focus]` saves the lessons of the current conversation to memory, each note approved first.
- The agent can check an Android app end to end: `mobile_install`, `mobile_launch` and `mobile_logs` (crashes
  included), each approved first.
- The agent can use an Android app: `mobile_start_emulator`, `mobile_tap`, `mobile_swipe`, `mobile_type` and
  `mobile_key`, each approved first.
- Android devices and emulators: `mobile_devices` lists them, `mobile_screenshot` shows the screen to the model and
  `mobile_ui` reads the visible elements with their coordinates. The last two ask first, per device.
- A spending limit per session: `/config set maxSessionCostUsd 5` warns at 80 % and stops the agent once the
  session has spent that much, sub-agents included. It only covers models with a known price. Cost is now added up
  call by call and saved with the session, so switching model no longer re-prices earlier turns.
- VS Code: the webview has the **Memory & skills** panel the web UI and the app already had — list,
  create, edit and delete project/global memory notes and skills, written through the same core
  functions the agent's own memory tools use.
- `@file` mentions in the terminal and web UIs: type `@` and a few letters, pick a file with the arrows, and Tab or
  Enter inserts its path (Escape closes the list). Files ignored by git are left out. Only the path is sent; the
  agent reads the file when it needs to.
- Desktop installers: the **Desktop installers** workflow builds a `.dmg` and `.zip` (macOS, Apple silicon and
  Intel), an installer for Windows, and an `.AppImage` and `.deb` for Linux, each with the server bundled inside;
  a `v*` tag also publishes them as a GitHub release. They are not signed yet. See `docs/desktop.md`.
- VS Code: the webview shows the agent's **todo_write checklist** as a three-column **Tâches** board
  (pending, in progress, completed), replayed on session resume. The agent stays its only writer, same as
  the web and app panels.
- Desktop app: it is named **Finanfa** with the brand icon in the Dock, menu bar and Cmd-Tab (on macOS the dev
  run uses a generated, renamed copy of Electron), opens straight into `~/Finanfa` instead of asking for a folder
  at launch, shows that folder in the window title, and has **File → Show workspace in Finder**.
- VS Code: a **Plan mode** toggle in the webview limits the agent to read-only tools until it presents a plan for approval, the same gate as the CLI's `/plan` and the web UI.
- Hooks: new `Stop` (can keep the turn going with feedback), `SessionStart`
  (stdout becomes context for the first prompt) and `PreCompact` events;
  `SubagentStop`, `SessionEnd` and `Notification` are accepted in the config
  but not fired yet. See `docs/configuration.md`.
- Hooks: `SubagentStop` (a delegated sub-agent finishing), `SessionEnd`
  (terminal REPL exit) and `Notification` (waiting on a tool approval) now
  fire. Sub-agents no longer fire `Stop`/`SessionStart` — those belong to
  the user's own session.
- Directory plugins (commands, agents, skills, hooks) and marketplaces,
  managed with `/plugin` (`marketplace add`, `search`, `install`, `remove`,
  `enable`/`disable`, `test`). See `docs/plugins.md`.
- New slash commands: `/hooks`, `/status`, `/diff [full]`, `/init`,
  `/review`, `/agents`, `/bug`, `/commit`, `/commit-push-pr`,
  `/feature-dev`, `/ralph-loop` and `/output-style` (`explanatory`,
  `learning`). A custom command named like one of these is now shadowed by
  the built-in.
- A desktop app (`packages/desktop`, `npm run dev:desktop`): an Electron window around the web UI that
  runs the server in the background on a free loopback port behind a per-launch token, stops it on quit
  (and the server exits by itself if the app dies), and locks the window to one origin. Runs from a
  checkout; installers are not built yet. See `docs/desktop.md`.
- Approving a file edit or write in the web UI now shows a real diff (line numbers, added/removed
  lines in colour, unchanged stretches collapsed, a "new file" badge) instead of the tool's raw
  text patch. The server sends the file's before/after with the approval request (omitted above
  400 KB, where the text preview remains). The approval headline now says "finanfa AI" rather than
  "finanfa-code", as the rest of the UI does.
- **Approve a category of tool calls without asking**: file edits, terminal commands and MCP tools can each
  be switched on from **Approvals** in the web UI / desktop app, with `/permissions auto-approve` in the
  terminal, or `autoApprove` in the global config (`save` makes the terminal change permanent). An explicit
  rule for a tool and a blocking hook still win; the setting is read only from the user's global config, and
  `disableYolo` in the managed settings locks it. Calls approved this way are audited as `category_auto_approve`.
- **Restore to before a message** in the web UI and desktop app: each message you send in the current
  conversation gets a "Restore" button (with a confirmation). It cuts the conversation back to just before
  that message, undoes the file edits and writes the agent made since, and puts the message back in the
  composer so you can edit and re-send it. Only changes made through the edit/write tools are undone — not
  what a shell command did — and restore points last for the open conversation, not across a reload. The
  same operation backs `/rewind` in the terminal, and is refused while the agent is working.
- `Authorization: Bearer` is accepted for the WebSocket handshake, as well as `?token=`.
- Hooks of type `prompt` (one model call) and `agent` (a read-only
  `hook-verifier` sub-agent) next to `command`: they answer `{"ok": …}`, can
  only block (never approve), and never re-enter hooks. See
  `docs/configuration.md`.
- Managed (organization) settings read from `/etc/finanfa-code/managed-settings.json`
  (or `$FINANFA_MANAGED_SETTINGS`): always-run hooks, `allowManagedHooksOnly`,
  `disableYolo` and `strictKnownMarketplaces`; an unreadable file fails closed.
- `sandbox.network: "deny"` runs `bash` in an empty network namespace (Linux
  with bubblewrap).
- `AGENTS.md` is used as project instructions when `finanfa.md` is absent or
  empty.
- `git_worktree` tool (list, add, remove) and a `/tasks` command for
  background processes.
- `/plugin reload`, and install/remove/enable/disable now apply hooks and
  slash commands immediately; the startup warning lists custom commands that
  a built-in of the same name hides.
- `SessionEnd` also fires for `--prompt` runs, web socket disconnects and
  the VS Code session dispose.
- A CodeQL workflow.
- Built-in read-only subagent types for the `task` tool: `code-explorer`,
  `code-architect`, `code-reviewer`, `silent-failure-hunter`,
  `test-analyzer`.

- The terminal UI now shows the model's reasoning as it streams, dimmed
  and italic, above the reply — the Ink UI renders it live and commits it
  as its own log entry; the readline/`--prompt` path buffers it like the
  assistant text and prints it when the turn's output is flushed.
  `UIAdapter.writeThinkingDelta` existed and `loop.ts` already called it,
  but no CLI adapter implemented the method, so terminal users never saw
  a single reasoning chunk (the web UI got the same treatment earlier).
- Web UI now shows the model's own reasoning as it streams: a collapsed
  "Reasoning" block above the reply (same expandable-block shape as tool
  calls) fills in live via a new `thinking_delta` WS event from
  `writeThinkingDelta`. Anthropic extended thinking already reached the
  core (`UIAdapter.writeThinkingDelta` + `loop.ts`), but no WebSocket
  adapter implemented the method, so the browser never saw a single
  reasoning chunk. The block deliberately reuses the tool-call block's
  existing classes instead of shipping a second copy of the same visual
  language.
- Web UI tool calls now show their real result instead of only a one-line
  description: each call is an expandable IN/OUT block (collapsed by
  default) with the tool's actual output behind a click, errors in red.
  The VS Code extension already had this (`writeToolResult` in its UI
  adapter); the web server's own adapter never implemented the method, so
  the browser UI received no tool result at all. New `tool_result` WS
  event, correlated to its call by `toolCallId` exactly like the VS Code
  webview already does.
- The local text model server now actually restarts with the right model
  when you switch to a different locally-served one mid-session (the
  model picker, or an effort tier) — before this, only the very first
  process-startup check ever ensured the right model was loaded, so
  picking a different local model (e.g. a different Bonsai size, all
  served one at a time by the same `llama-server` process) left the old
  one running and silently talking to the wrong model. `textModelHfRepo`/
  `textModelHfFile` config fields also turn a missing-model-file error
  into a real, runnable `hf download <repo> <file> --local-dir <dir>`
  command instead of a dead end.
- Auto-starts the local text model instead of requiring `llama-server` to
  already be running by hand: `TEXT_MODEL_PATH` (+ optional
  `TEXT_MODEL_BINARY`/`textModelContextSize`) points at a `.gguf` file, and
  `ensureConfiguredLocalTextModel` (called once at CLI/web-server startup)
  checks what's actually being served at `TEXT_MODEL_BASE_URL`: starts
  `llama-server` with that file if nothing's there yet, leaves it alone
  and reports the mismatch if a *different* model is already serving that
  port (never kills a server it didn't start itself), and does nothing if
  the right model is already up. Real, reported friction: getting
  llama.cpp itself running was the hard part, not configuring
  finanfa-code to talk to it once it was up.
- `TEXT_MODEL_PROVIDER`/`TEXT_MODEL_BASE_URL`/`TEXT_MODEL_NAME` and
  `VISION_MODEL_PROVIDER`/`VISION_MODEL_BASE_URL`/`VISION_MODEL_NAME`
  environment variables — friendlier, local-first-first naming for
  `selectProvider`/`selectVisionProvider`'s existing `FINANFA_*`/
  `FINANFA_VISION_*` variables (which still work, at lower priority).
  `*_PROVIDER` also accepts `llama_cpp`, `mlx`, `ollama`, `vllm`,
  `lmstudio`, and `openrouter` as aliases for `openai-compatible` (see
  `resolveProviderKindAlias` in the new `core/model-capabilities.ts`) —
  every one of those backends speaks the same OpenAI chat-completions
  wire format `OpenAiCompatibleProvider` already implements, so this is
  purely a naming convenience, not a new provider class. First step of a
  larger local-first multi-model architecture (text/vision/image-
  generation/embedding as distinct model "capabilities" — this phase only
  covers text and vision, both of which already had a provider slot to
  extend rather than build from scratch).

- Web UI **Channels** panel (sidebar → 📡 Channels): configure every chat
  channel's credentials (Slack, Telegram, Discord, Matrix, LINE, Feishu,
  Teams, WhatsApp, Twilio SMS & Voice) directly from a form instead of
  exporting environment variables by hand. Saves to the server's global
  config (`~/.finanfa-code/config.json`, same `channels` field as
  provider/model) and applies into the running server's `process.env`
  immediately — no restart required — unless a real environment variable
  for that exact field is already set, which still always wins (same
  precedence as every other config value in this project). Each channel
  shows its ready-to-copy webhook/endpoint URL, and Discord gets an extra
  one-click "Register /ask command" button instead of requiring a manual
  curl call.
- Web UI visual refresh: warmer light-theme palette and a soft gradient
  background behind list-style pages (Projects, the new Channels panel),
  rounded cards with a subtle shadow instead of a flat bordered box —
  inspired by a cleaner reference agent UI design shared for the project.
- `FINANFA_TUNNEL=1`: opens a real `cloudflared` "quick tunnel" on server
  startup and uses its public HTTPS URL for every webhook URL the
  Channels panel shows, instead of requiring `cloudflared` to be started
  by hand in a separate terminal every time (exactly what this session did
  manually to test the Telegram/Discord channels). Opt-in only, and
  requires `cloudflared` to already be on PATH — a missing binary logs a
  clear install instruction instead of this project trying to fetch or
  run a third-party binary on its own. The tunnel process is stopped on
  SIGINT/SIGTERM so it doesn't linger as an orphan after the server exits.
- VS Code: the **Tools** panel, opened from a new *Outils* button in the
  toolbar — the web UI's grouped-by-risk list with search, per-tool and
  per-group switches, and the same `tools_status`/`set_tool_enabled`
  contract as the web server, backed by the session's own `disabledTools`
  set so the choice survives a resume. Same real use case as the web
  panel: the system prompt plus the full tool list runs to tens of
  thousands of tokens before the first user message, which a small-context
  local model can't fit — `useAgentBridge.ts` used to list this panel as
  deliberately dropped, it is now a real port.
- VS Code: the **Connecteurs** panel — the web UI's MCP list, ported: each
  server's transport and state (connected, disabled, authorization pending,
  not yet added), "+ Ajouter" connects a catalog connector (writing it to
  `.finanfa-code/mcp.json` first), enable/disable for connected ones, and a
  "Recharger les outils" action. The connect/toggle/reload bodies now live
  once in `@finanfa/core/src/mcp/connect.ts`, shared by the web server's own
  handlers instead of duplicated; the connector catalog moved to core with
  them.

### Security

- A permission decision other than `allow`, `ask` or `deny` in a settings file now asks for approval, with a
  warning, instead of letting the call through.
- `terraform_init` and `terraform_plan` now ask for approval: they download and run the providers a directory
  names, and `plan` can run any program an `external` data source names.
- The permissions example in `docs/configuration.md` used `"prompt"`, which is not a decision. If you
  copied it, replace it with `"ask"`.
- The MCP OAuth callback page and the WhatsApp webhook check answered with request values as HTML; both are
  plain text now.
- A session id containing `../` reached any `.json` file the server could access: `DELETE /api/sessions/:id`
  deleted it, and resuming read it. Ids with a path separator are now refused, for sessions and workflows.
- `/api/workspace-file` served any file under the server's home directory (Express's dotfile rule
  only incidentally protected `~/.ssh` and `~/.finanfa-code`); it is now confined to the project,
  with symlinks resolved and credential locations refused.
- A project id such as `../..` (via `?project=` or `/api/projects/:id`) walked out of the projects
  directory, allowing a zip of, and writes into, arbitrary directories; ids must be `default` or a UUID.
- The WebSocket accepted any `Origin` and the server listened on every interface, so any web page
  could drive the agent. The server now binds `127.0.0.1` by default (`FINANFA_WEB_HOST`), checks the
  WebSocket origin (`FINANFA_ALLOWED_ORIGINS`) and the `Host` header (DNS rebinding). **Docker, Fly and
  Render deployments already set `FINANFA_WEB_HOST=0.0.0.0`; a custom deployment must set it too.**
- The channels config routes were registered before the gateway auth gate, so unauthenticated callers
  could overwrite channel tokens; they are now behind it.

### Fixed

- VS Code: in a narrow panel the toolbar now wraps instead of pushing its buttons off screen, and the history
  menu stays visible.
- After `/compact`, `/rewind <n>` could undo file changes but leave the conversation untouched: checkpoints
  kept indices into the message array compaction had just replaced. Compaction now clears them.
- A configured local model runtime that isn't installed (e.g. `mlx_lm.server`) crashed the whole web
  server at startup (an unhandled `spawn` error); it is now a `start-failed` status with a message.
- A hook that exceeded its timeout left its child processes running and kept
  the call waiting; the whole process group is now killed.
- `security_scan_tls` failed on any IP-address target (an IP literal was sent
  as the TLS servername).
- **Real, reproduced bug**: a message sent the instant the web UI opened
  could vanish with no error and no reply. The server only attaches its
  WebSocket message handler after `buildTurnContext` finishes (seconds of
  config, tool registration and MCP setup), and the browser enabled its
  composer on socket open rather than on the server's own ready signal —
  anything sent in between was silently dropped (same hole for a scripted
  or Flutter client sending immediately on connect). The server now queues
  messages that arrive before the handler exists and replays them in
  arrival order; the composer waits for `session_info` before enabling.
- The web UI's per-code-block "Copy" button called
  `navigator.clipboard.writeText(...)` directly and assumed it worked:
  it silently did nothing (plus an unhandled rejection in the console)
  when the Clipboard API is undefined — a non-secure context like plain
  http on a LAN address, or an embedded webview — and when `writeText`
  itself rejects (document not focused, permission denied).
  `copyTextToClipboard` now reports whether the write actually landed, and
  the button only shows its confirmation when it did. This is also the
  line SonarCloud's Reliability rating kept flagging as new-code debt
  every time this file was touched.
- **Real, reported bug**: a browser tab authorizing an MCP connector (e.g.
  Vercel) could pop open completely unprompted — no button clicked —
  sometimes hours into an unrelated conversation. The MCP SDK calls
  `redirectToAuthorization()` on *any* 401 it sees, not only during an
  explicit connect: once a saved token expires (Vercel issues no
  `refresh_token`, so this happens within the hour), the very next tool
  call through that connector hit this path from deep inside the SDK,
  bypassing `allowOAuthPrompt` entirely (it only ever guarded the initial
  "no token yet" case). `FileOAuthClientProvider` now carries its own
  `silent` flag that `redirectToAuthorization` itself checks, and
  `McpClientManager.connect()` silences a provider for good the moment its
  client connects successfully — a browser only opens again after a fresh,
  explicit reconnect.
- **Real, reported bug**: every MCP connector's OAuth flow shares one fixed
  local callback port (baked into each server's cached client registration,
  so it can't vary per-server without breaking already-authorized
  connectors). Starting a second connector's authorization (e.g. Vercel)
  while a first one's (e.g. Supabase) 5-minute callback window was still
  open opened a second browser tab that could never be answered — its local
  callback server failed to bind the already-in-use port, silently, with no
  error surfaced anywhere — so the redirect back landed on "This site can't
  be reached" with no explanation. `redirectToAuthorization` now refuses to
  open a second tab while one is already in progress, with a clear message
  instead, and `waitForCallback`'s local server now rejects instead of
  hanging on any other bind failure.
- **Real, reported bug**: the GitHub connector in the built-in MCP catalog
  was tried two ways in this project's history, both of which fail for
  every user: `ghcr.io/github/github-mcp-server` via `docker run` needs a
  local Docker daemon and a manually-issued `GITHUB_PERSONAL_ACCESS_TOKEN`
  nothing in this project lets a user configure ("MCP error -32000:
  connection closed" whenever Docker Desktop wasn't already running); its
  replacement, `api.githubcopilot.com/mcp/`'s OAuth, fails with
  "Incompatible auth server: does not support dynamic client
  registration" — the same RFC7591 gap already documented here for
  gmail/drive. Removed from the one-click catalog until one of those two
  gaps is actually closed, rather than leave a guaranteed failure in place.
- **Real, reported bug**: a fenced ` ```tool_code ` block (some local models,
  e.g. gemma4-fast-sonnet, emit tool calls this way instead of the
  documented JSON shape) wasn't recognized as a fake tool call, so it was
  sent to the user as plain text instead of being caught and corrected —
  `looksLikeFakeToolCallText` only matched JSON-shaped fakes.
- **Real, reported bug**: `McpClientManager.connect()`'s retry logic
  reused the same `Client`/transport pair across attempts. The MCP SDK
  marks a transport as attached as soon as `connect()` starts (before the
  handshake finishes), so if attempt 1 failed after that point, attempt 2
  no longer saw the original error — it hit the SDK's own "Already
  connected to a transport" guard instead (reported as a real failure
  connecting the `gamma` MCP server). Each retry now builds a fresh client
  and transport.
- **Real, reported bug**: the web UI's Tools panel only ever requested
  `tools_status` once, right when it mounted — if the WebSocket wasn't
  fully `OPEN` at that exact instant (useAgentSocket's `send()` silently
  no-ops on a non-open socket), that request just vanished with nothing
  left to retry it, leaving the panel stuck on "Loading…" forever until
  closed and reopened. The server now pushes `tools_status` proactively
  right on every connection (same as it already did for `mcp_status`), and
  the panel also re-requests if it's open while the socket reconnects.
- **Real, reported bug**: disabling every tool from the Tools panel — to
  use a model with no tool-calling support at all, e.g. `medgemma:4b` —
  still sent a non-empty `tools` request field whenever Tool Search was
  active (the default for local providers), since the 3 Tool Search
  meta-tools were unconditionally attached regardless of how many real
  tools were actually left. A provider that flatly rejects the `tools`
  field on an incompatible model still failed outright, "no tool enabled"
  in the UI notwithstanding. Now falls through to a genuinely empty tools
  list once nothing real is left to search for.
- **Critical, real reported bug**: every channel (Telegram, Slack, Discord,
  WhatsApp, ...) silently dropped a failed turn's error message instead of
  relaying it — `runTurn` catches its own provider errors internally and
  calls `ui.writeSystem`/`writeError` with a real, actionable message
  rather than throwing, but the headless channel adapter's `writeSystem`/
  `writeError` were no-ops, so `replyText` came back empty and the
  channel handler's own `if (!replyText.trim()) return;` silently posted
  nothing at all. A user messaging a misconfigured bot got total silence,
  indistinguishable from the bot being down — reproduced for real via a
  Telegram bot pointed at a resumed session whose saved model didn't
  match the current provider's endpoint. Now appended into the same
  reply buffer as real assistant text, so a channel user always sees
  something.
- **Critical, real reported bug**: after the first exchange of a session,
  every interactive surface (CLI repl, custom commands, ACP, the VS Code
  extension) silently blocked on a second, *invisible* provider call
  (auto-generating the session title) before accepting the next prompt —
  with no busy indicator of any kind, since `maybeGenerateTitle` never
  touches the UI's busy state. Against a slow local model, this made typing
  a second message look like finanfa had frozen (or was ignoring input
  entirely) for as long as that hidden call took — worse than before, since
  this session's own timeout fixes let it legitimately run for minutes
  instead of failing fast. Fixed by no longer awaiting it in every
  interactive context (one-shot/script modes like `-p` and channel
  messages still await it, since the process exits soon after anyway) —
  title generation is best-effort and persists itself on success.
- **Critical**: Node's global `fetch()` is backed by undici, whose default
  Agent applies its own hidden 300s `bodyTimeout`/`headersTimeout` to every
  request — completely independent of, and invisible to, this project's own
  timeout logic. A local model that went silent for over 5 minutes while
  composing a large tool call (an entire HTML/CSS file as a `write_file`
  argument) got killed by undici itself (`UND_ERR_BODY_TIMEOUT`) no matter
  how high `FINANFA_STREAM_IDLE_TIMEOUT_MS` was set — that knob was
  silently powerless against this second, hidden timeout. Confirmed via a
  raw `fetch()` repro against a real local server that bypassed this
  project's provider code entirely. Fixed by passing a dedicated undici
  `Agent` with both timeouts disabled, so this project's own timers (which
  actually reset on activity, instead of capping total duration) are the
  sole authority. Verified against the real failing case: a run with a
  5-minute-49-second silent gap completed successfully.
- The OpenAI-compatible provider's time-to-first-byte timeout
  (`AbortSignal.timeout(300_000)` passed straight into `fetch()`) kept
  governing the connection for the entire streamed response, not just the
  wait for headers — a real reported case: a small local model streaming a
  large HTML/CSS file plus its own explanatory text legitimately took
  longer than 300s end to end and had its connection killed mid-stream,
  discarding everything already generated. Now a dedicated timer is
  cleared the moment headers arrive, so only the (now-configurable)
  stream-idle timeout governs the body read afterward.

### Added

- Real remote permission confirmation for a chat channel (Telegram
  first): a tool call needing "ask" confirmation now sends the question
  back through the same chat — with real tappable Yes/No/Always buttons,
  not just typed y/n/a/t — and waits for the user's reply there before
  running it, instead of being auto-denied outright the way every
  channel-driven turn previously was. Real motivation: OpenClaw (a
  comparable reference agent) already does this, more richly (configurable
  approvers, multiple channels) — this is finanfa-code's own version for
  Telegram, with the same underlying pending-confirmation mechanism
  (`pending-confirmations.ts`) reusable by any future channel that wants
  it. A channel that hasn't wired up a `sendMessage` callback keeps the
  previous, safer default unchanged: every "ask"-risk tool call is still
  auto-denied. Verified end-to-end against a real Telegram bot: a real
  `bash: ls -la` confirmation prompt, a real button tap, a real command
  run, and the real result posted back.
- Extended real remote permission confirmation to the Discord channel:
  a tool call needing "ask" confirmation is posted back into the same
  channel as a real followup message with tappable Yes/No/Always buttons
  (Discord's own Components API), reusing the same `pending-confirmations.ts`
  mechanism built for Telegram — a tapped button is a real
  `message_component` interaction, acked in-place (Discord's ack IS the
  interaction response, no separate call like Telegram's
  `answerCallbackQuery`). Verified end-to-end against a real fake Discord
  API server: a real `write_file` confirmation prompt with real buttons, a
  real button-tap interaction, and the real file written.
- Flags a real, distinct failure mode found testing several small local
  models: instead of a real structured tool call, the model writes its
  intended call as plain assistant text (e.g. `{"name": "bash",
  "arguments": {...}}` or a made-up `{action: "create_file", ...}` shape)
  — so nothing actually runs, while the model's own following sentences
  confidently claim success for something that never happened (verified
  directly, more than once: "J'ai créé les fichiers via write_file..."
  with zero files on disk). Rather than silently stripping this text
  (what a comparable reference agent, OpenClaw, does — risking a false
  sense that the turn completed normally), finanfa-code now surfaces a
  clear warning telling the user to verify any claimed result themselves.
- `localModelLean` config (`auto`/`true`/`false`, same shape/precedence as
  `toolSearch`): trims a curated set of high-latency/credential-gated
  tools (browser automation, scheduling/workflows, image/video/audio
  generation, PDF conversion, messaging channels) from what a local model
  can even discover, on top of Tool Search reducing the per-turn schema
  count. Real motivation: a code investigation of OpenClaw (a comparable
  reference agent) found it does the same trimming for local models —
  Tool Search alone still lets a local model discover and attempt any of
  these slow/credential-gated tools via search_tools.
- Extended the system prompt's existing test/fix-loop guidance to also
  cover a brand-new project with no test suite yet, not just changes to
  existing code — explicitly build/run what you just wrote (`cargo build`,
  `go build ./...`, `node <file>`, `python <file>`, ...) before declaring
  it done. Real-tested against the exact failure it targets (see the
  `known-local-models.ts` note below): it did not fix the underlying
  problem for a 4.6B model, which now fabricates a full fake terminal
  transcript instead of ever running anything — recorded honestly rather
  than claimed as a fix, since a stronger model is far more likely to
  actually benefit from this than a weak one is to reliably follow it. A
  further real test (Flutter+SQLite, asked to scaffold and launch on an
  already-booted iOS simulator) added to the same note: the model never
  ran `flutter create` at all, gave the project an invalid hyphenated
  package name, and for the explicit "launch it" instruction just told
  the user to run `flutter run` themselves instead of using its own tools.
- `/models` now surfaces real, tested compatibility notes next to a
  detected model when one exists (starting with `lfm2.5-thinking`,
  `laguna-xs`, `ducquoc/gemma4-fast-sonnet`, `parable/fable`,
  `qwen2.5-coder`, and `qwen3.5:4b`) — every note comes from an
  actual reproduced session against that model through finanfa-code's own
  tool pipeline, not a spec sheet or the model's own (sometimes inaccurate)
  self-description. The `gemma4-fast-sonnet` note now also covers two more
  real findings: a JavaScript test that crashed from stray backslashes the
  model inserted before template-literal backticks/`${}` it didn't need to
  escape, and a more serious one — a 3-file Go task where it silently
  skipped writing one file while still telling the user all three were
  created, showing the never-written content as if it had been. A
  same-scope Rust task, by contrast, compiled and ran correctly first try.
- `/config set` now also accepts shell-style `key=value` syntax (e.g.
  `/config set provider=openai-compatible`), not just space-separated —
  a real reported confusion right after using `export FOO=bar` to set env
  vars. The usage error also now clarifies that config keys don't have a
  `FINANFA_` prefix, since `FINANFA_PROVIDER=...` (the env var's own name)
  is a natural next guess and still isn't a valid key.
- `/models`: scans the common local ports (Ollama, LM Studio, vLLM/MLX/
  llama.cpp, text-generation-webui) for a running OpenAI-compatible server
  and lists its models with the exact `FINANFA_PROVIDER`/`FINANFA_BASE_URL`/
  `FINANFA_MODEL` to use — a real reported pain point: getting a local
  model's env vars right took 4 wrong guesses across several running
  servers in one real session before landing on the correct combination.
- The OpenAI-compatible provider's stream-idle timeout (previously a fixed
  120s) is now 300s by default and overridable via
  `FINANFA_STREAM_IDLE_TIMEOUT_MS` — a real reported case: a small local
  model composing a large tool call (an entire HTML/CSS file as a
  `write_file` argument) sent no bytes at all for over two minutes while
  still genuinely working, tripping the old timeout and losing the whole
  turn.
- The Ink UI's busy spinner ("thinking...", "running bash...") now shows
  elapsed seconds — a real reported confusion: a slow local model produced
  no visible output for several minutes, indistinguishable from a hung
  process. The readline UI (used by `--ui readline` and `-p`) got the same
  treatment for consistency.
- A model-not-found (404) error against a local OpenAI-compatible server
  (Ollama, LM Studio, MLX, vLLM, ...) now fetches that same server's own
  `/models` and suggests the real model names it reports, instead of a
  bare 404 — a real reported pain point setting up a local model for the
  first time (wrong port, wrong model name, several local servers running
  at once).
- `/exit` now says "bye bye" before quitting.
- CI (GitHub Actions): typecheck, lint, and the full real end-to-end
  test suite on every push/PR.
- `oxlint` for fast linting (`npm run lint`).
- Dependabot config for routine npm/Actions dependency updates.
- `Dockerfile` and `docker-compose.yml` to run the web server in a
  container, documented in the README.
- [`docs/plugins.md`](docs/plugins.md): the plugin SDK contract
  (`registerTools`/`registerCommands`, risk levels, trust gate, current
  limitations).
- `CONTRIBUTING.md`, `SECURITY.md`, `LICENSE` (MIT).
- The web server now loads a project's `.finanfa-code/plugins/`, same as
  the CLI already did.
- Two new LLM providers, both reusing the Claude Messages API request/
  response handling: `amazon-bedrock` (AWS SigV4 auth via the standard
  AWS credential chain) and `google-vertex` (Google Application Default
  Credentials). See the README's Setup section.
- An inbound Slack channel: `POST /api/channels/slack/events` on the web
  server, signature-verified, one persistent session per thread. See the
  README's new Channels section.
- An inbound Telegram channel: `POST /api/channels/telegram/webhook`,
  secret-token-verified, one persistent session per chat (or per forum
  topic). Also adds a `send_telegram_message` builtin tool.
- An inbound Discord channel: `POST /api/channels/discord/interactions`,
  Ed25519-signature-verified, a single `/ask` slash command per channel
  session, deferred-then-PATCHed since a turn outlasts Discord's 3-second
  reply window. Also adds a `send_discord_message` builtin tool.
- `transcribe_audio` builtin tool: speech-to-text via OpenAI's Whisper
  API, the counterpart to the existing `text_to_speech` tool.
- A semantic ("vector") mode for `recall_past_sessions`, alongside the
  existing full-text search — finds a conceptually related past session
  with no shared keywords. Content-hash-keyed embeddings cache in the
  same SQLite database as the FTS5 index; needs `OPENAI_API_KEY`.
- `finanfa --acp`: a real [Agent Client Protocol](https://agentclientprotocol.com/)
  agent over stdio, so an ACP-aware editor (Zed) can drive this project's
  agent loop directly — same tools/permissions/hooks/trust gate as every
  other entry point. Verified against the official ACP SDK's own client.
  `ToolCallAnnouncement` gained a `toolCallId` field and `UIAdapter` a new
  optional `writeToolResult` hook to support it.
- `read_1password_secret`/`read_vault_secret` builtin tools, wrapping the
  user's own already-authenticated `op`/`vault` CLIs (only registered
  when installed).

### Changed

- Session transcripts are now scrubbed of secret-shaped/denylisted values
  (this project's own configured provider API keys, channel signing
  secrets/bot tokens, and generic secret patterns like AWS/Stripe/GitHub
  keys) before `persist()` writes them to disk — a tool's raw output (a
  1Password/Vault secret read, an error message echoing a bad token) no
  longer lands verbatim in a session file, its resume path, or the FTS5/
  embeddings search index (both re-read the same persisted file).
- Outbound Slack/Telegram/Discord message sends now retry on a network
  failure, a 429 (honoring the platform's own rate-limit wait), or a
  5xx, instead of failing permanently on the first transient error —
  a confirmed gap relative to every channel plugin in a comparable
  project we audited against.
- README rewritten as a lean, tutorial-first quickstart (clone → install
  → configure a model, local or remote, or Docker → run); the detailed
  per-topic content it used to carry inline now lives in dedicated docs
  under `docs/` (providers, Tool Search, the full tool catalog, channels,
  MCP, project configuration, deployment, editor integration, security).

- `finanfa --acp`'s permission requests now carry the real tool_use id
  (the same one the `tool_call` notification for that call uses), instead
  of a synthetic `permission-<timestamp>` id unrelated to it — an ACP
  client can now actually correlate a `session/request_permission` with
  the `tool_call`/`tool_call_update` pair it's about.

- `recall_past_sessions` now wraps its results the same way `web_fetch`/
  `web_search` already do — a recalled excerpt is a past session's own
  user-typed text (a pasted web page, an email, arbitrary file contents),
  so it carries the same prompt-injection risk as any other external
  content re-entering the model's context, doubly so across projects
  (`scope: "all"`).

- The Telegram inbound channel now dedups on Telegram's own `update_id`
  (bounded in-memory tracker) — a webhook redelivery (a slow turn missing
  Telegram's own delivery timeout, a restart replaying queued updates) no
  longer runs a second full agent turn or posts a duplicate reply.

- The Telegram inbound channel now handles voice notes: downloads the real
  audio via the Bot API, transcribes it (the same OpenAI Whisper backend
  as the `transcribe_audio` tool, needing its own `OPENAI_API_KEY`), and
  runs the turn on the transcript exactly as if it had been typed —
  previously a voice note had no `text` field and was silently ignored.

- `write_memory` now warns (without blocking the save) when a new note's
  description looks like a near-duplicate of an existing one in the same
  scope saved under a different name — the memory instructions already
  said to check for this first; this catches it when that step is missed.

- The Slack inbound channel now handles image attachments (a `file_share`
  message): downloads the real bytes with the bot token and forwards them
  as an image to the model, through the same configured vision-route
  fallback every other front-end already uses — previously a `file_share`
  subtype was unconditionally ignored, silently dropping the whole
  message, image and caption both.

- The Discord inbound channel (`/ask`) now accepts an optional `image`
  attachment option, downloaded from Discord's CDN (public, no bot token
  needed) and forwarded to the model through the same configured
  vision-route fallback as the Slack/CLI/web/VS Code image paths — see
  the README's updated command-registration curl for the new option.

- Anthropic extended thinking (direct API, Bedrock, and Vertex — all
  three funnel through `streamAnthropicTurn`): opt-in via
  `/config set thinkingBudgetTokens <n>`. Thinking/redacted_thinking
  blocks round-trip through session history exactly as Anthropic requires
  (ahead of any text/tool_use, unmodified) so a tool-calling turn that
  used thinking doesn't break on its very next request. Streamed thinking
  text is available to a UI adapter via the new optional
  `writeThinkingDelta` hook. Undefined/unset budget is unchanged behavior
  — every existing session is unaffected until explicitly configured.

- A new `cohere` LLM provider — Cohere's Chat API v2, real streaming
  (text and tool-call deltas), system prompt, and tool definitions, via
  the official `cohere-ai` SDK. See the README's Setup section.
- `list_available_models` builtin tool: lists the real models an
  `amazon-bedrock` account can call (`ListFoundationModels` +
  `ListInferenceProfiles`), so picking a model id doesn't require
  digging through the AWS console first. Every other provider here
  (Anthropic, Cohere, Gemini, Azure OpenAI, an OpenAI-compatible
  endpoint, and Google Vertex AI — confirmed against `@google-cloud/
  aiplatform`'s own `ModelGardenServiceClient`, which has no listing
  method for a publisher's models) has no equivalent live discovery API
  to query, and the tool says so plainly rather than guessing.

- A new `github-copilot` LLM provider — GitHub's OAuth device-authorization
  flow (see the README's new setup section) obtains a GitHub token, which
  is exchanged (and cached/refreshed automatically) for a short-lived
  Copilot API token on every turn; the actual chat completions call reuses
  OpenAiCompatibleProvider's own request/SSE-streaming primitives, since
  Copilot's endpoint speaks the same OpenAI-compatible wire format.

- A tool call's name is now surfaced (`StreamTurnParams.onToolCallStart`,
  `UIAdapter.writeToolCallStarting`) the moment it's known mid-stream —
  Anthropic (direct/Bedrock/Vertex, via `content_block_start`), OpenAI-
  compatible, GitHub Copilot, and Cohere all fire it — instead of only
  after the whole turn finishes and `assistantMessage.toolCalls` becomes
  available. The CLI's spinner now updates to "calling &lt;tool&gt;..."
  live, rather than sitting behind a generic "thinking..." for a long
  tool-calling turn's entire duration.

- `tmux_list_sessions`/`tmux_new_session`/`tmux_send_keys`/`tmux_capture_pane`/
  `tmux_kill_session` builtin tools (only registered when `tmux` is
  installed): lets the agent drive an already-running interactive program
  (a REPL, an install wizard, a long-lived dev server) the way a human at
  a terminal would, instead of only ever running a command to completion.

- `debug_python_traceback`/`debug_node_traceback` builtin tools: run a
  real script and, on an uncaught exception, capture more than a plain
  `python3 script.py`/`node script.js` run would show on its own — Python
  gets the failing frame's actual local variable values (post-mortem
  inspection), Node gets `.cause` chains, `AggregateError.errors`, and any
  custom error properties. For genuinely interactive step-through
  debugging, run `python3 -m pdb`/`node inspect` inside a tmux session
  instead (see the new tmux tools above).

- `web_fetch` (riskLevel "safe" — no human confirmation) now runs every
  URL, and every redirect hop it follows, through a real SSRF guard: only
  http/https, no embedded credentials, and the actual resolved IP (not
  just the hostname string, which DNS rebinding could otherwise get
  around) must be a public address — blocks cloud metadata endpoints
  (169.254.169.254) and other internal/private targets a page's own
  content or a search result could otherwise steer the agent into
  fetching. Deliberately not applied to `http_request` (riskLevel "ask",
  and its own documented job is testing a locally-running API).

- OpenAI-compatible and Cohere providers now repair a tool call's
  arguments JSON when a stream disconnected before it closed (unclosed
  braces/brackets/quotes, a trailing comma the closing exposed) instead of
  asking the model to redo the whole call — the single most common real
  cause of a "malformed tool-call arguments" failure. Deliberately skipped
  when the disconnect was the model hitting its own max-output-token
  limit: there the argument's own *content* (not just its JSON envelope)
  is genuinely incomplete, and the existing truncation marker still
  applies so the model knows to actually recover instead of silently
  running with cut-off data.

- `ask_user` builtin tool: lets the model pause mid-turn and ask a direct
  question when it genuinely needs information only the user can provide
  (a real choice, a value it can't infer), then keep working with the
  answer in the same tool-calling loop — previously the only option was
  ending the whole turn on a text question and waiting for the next
  message.

- A new inbound WhatsApp channel (WhatsApp Cloud API):
  `GET`/`POST /api/channels/whatsapp/webhook` — Meta's own verification
  handshake, X-Hub-Signature-256 HMAC verification on every event,
  dedup on WhatsApp's own message id, one persistent session per sender.
  Also adds a `send_whatsapp_message` builtin tool. See the README's new
  WhatsApp setup section.

- A new inbound SMS channel (Twilio Programmable Messaging):
  `POST /api/channels/sms/webhook` — Twilio's own URL+params HMAC-SHA1
  request-validation scheme (verified against Twilio's own published test
  vector), dedup on Twilio's own MessageSid, one persistent session per
  sender. Also adds a `send_sms_message` builtin tool. See the README's
  new SMS setup section.

- Path-scoped project instructions: `.finanfa-code/instructions/*.md`,
  with frontmatter `applyTo` (a glob or list of globs) — for conventions
  that only apply to one part of a monorepo instead of competing for
  attention in one whole-project `finanfa.md`. Folded into the system
  prompt at every entry point, each labeled with its own globs.

- `fly.toml` and `render.yaml` — ready-to-use Fly.io/Render.com deployment
  configs for the web server, both building the existing Dockerfile with
  no changes needed to it. See the README's new Fly.io/Render.com section.

- `delegate_to_claude_code`/`delegate_to_codex` builtin tools (only
  registered when the `claude`/`codex` CLI is installed): hand a real
  coding task to a completely separate coding-agent CLI running in a
  given directory, with its own model/tools/context — not a sub-agent of
  this session's own `task` tool. A generic argv-passthrough wrapper (same
  shape as `run_mydevops`) rather than a fixed "prompt only" abstraction,
  since either CLI's exact current flags are best discovered via its own
  `--help` rather than hardcoded here.

- A structured, security-focused audit trail: every permission decision
  (allow/deny, and which code path decided it — a PreToolUse hook,
  `--yolo`, the session allowlist, a config rule, the risk-level default,
  or a direct user answer) is appended to `~/.finanfa-code/audit/
  <date>.jsonl`, one JSON line per decision. Independent of the existing
  OpenTelemetry trace file (perf-only, and a denied call never reaches
  it) and the session transcript (no explicit decision/reason recorded).
  New `read_audit_log` builtin tool to query it. See the README's
  updated Security section.

- `read_notion_page`/`write_notion_page` builtin tools: a real Notion API
  connector (needs `NOTION_API_KEY`, an internal integration token shared
  with the target page) — reads a page's direct content as plain text, or
  appends plain-text paragraph blocks to it. One of the productivity
  integrations (Notion/Trello/Spotify/...) flagged as a gap relative to a
  comparable project we audited against.

- `create_trello_card` builtin tool: a real Trello REST API connector
  (needs `TRELLO_API_KEY`/`TRELLO_API_TOKEN`) — creates a card on a given
  list. Another of the same productivity-integration gaps.

- `get_spotify_now_playing`/`control_spotify_playback` builtin tools: a
  real Spotify Web API connector (needs `SPOTIFY_CLIENT_ID`/
  `SPOTIFY_CLIENT_SECRET`/`SPOTIFY_REFRESH_TOKEN` — a one-time OAuth
  authorization, unlike Notion's/Trello's static tokens, since Spotify
  access tokens expire hourly) — reports the currently playing track, or
  controls play/pause/skip on the active device. The last of the
  productivity integrations (Notion/Trello/Spotify) named as a gap
  relative to a comparable project we audited against.

- `delete_memory` builtin tool (a memory note could previously only be
  written/overwritten by the agent, never removed by it — only a human
  via the web UI's Memory panel had a delete path) and
  `find_duplicate_memories`: scans every saved note for likely
  near-duplicates (the same pairwise check `write_memory` already ran
  against a single new note, extended over the whole store) so they can
  be reviewed and merged. A pragmatic, tool-driven stand-in for a
  persistent background "dreaming"/consolidation process — this project
  has no long-running service to run one in, so consolidation here is
  explicitly triggered and acted on by the agent, not automatic.

- `analyze_video` builtin tool: real native video+audio understanding
  via Gemini's multimodal API (`GEMINI_API_KEY`, independent of whatever
  the primary chat provider is), sent inline (a real ~19MB ceiling —
  larger videos are reported as out of scope, not routed through
  Gemini's separate Files API/resumable-upload protocol, a genuinely
  bigger integration to get right without a real account to verify it
  against). Closes the "deeper multimodal understanding beyond Whisper"
  gap for real — unlike `view_video_frames`'s still-frame sampling, this
  actually sees the video's real motion and audio together.

- `generate_2d` now really generates an image, via OpenAI's Images API
  (`gpt-image-1`, `OPENAI_API_KEY` — the same key `transcribe_audio`/
  `recall_past_sessions`' semantic mode already use), instead of always
  reporting unavailable. `riskLevel` moved from "safe" to "ask" — a real,
  metered API call, and an optional file write. Still reports unavailable
  when `OPENAI_API_KEY` isn't set. `generate_3d` remains an honest stub
  (still no viable image-to-3D provider).

- "Fleet": `create_fleet_cell`/`list_fleet_cells`/`stop_fleet_cell`/
  `remove_fleet_cell` builtin tools (only registered when `docker` is
  installed) — provisions and manages isolated per-tenant containers
  ("cells") on the Docker daemon this process can already reach, wrapping
  the real `docker` CLI the same way `run_docker`/`run_mydevops` already
  do. Every cell is named with a fixed prefix so these tools can only
  ever affect a container they created themselves. Closes the multi-
  tenant sandboxed hosting gap relative to a comparable project's own
  Fleet — deliberately scoped to managing cells on one existing Docker
  daemon, not a multi-node/multi-host scheduler placing cells across a
  real fleet of machines.

- `generate_video`/`generate_music` builtin tools: real, billed video and
  music generation via any Replicate model (`REPLICATE_API_TOKEN`) —
  passes the model's own real input fields straight through rather than
  a fixed schema (every Replicate model's input is genuinely different),
  polls the real prediction until it finishes, downloads the real output,
  and saves it. Closes the video/music generation gap: neither OpenAI
  nor Gemini has a broadly-available, non-invite-only API for this today,
  but Replicate hosts real open models for both behind one ordinary API
  token, no special access needed.

- Gateway gains real OIDC-based SSO (`FINANFA_WEB_OIDC_ISSUER`/
  `FINANFA_WEB_OIDC_CLIENT_ID`/`FINANFA_WEB_OIDC_CLIENT_SECRET`/
  `FINANFA_WEB_OIDC_REDIRECT_URI`) — a real Authorization Code + PKCE
  flow (`GET /api/auth/oidc/login` redirects to the provider,
  `GET /api/auth/oidc/callback` completes it and issues a real session
  token identical to a password login's), independent of and combinable
  with static tokens/password accounts. Trusts the provider's userinfo
  endpoint for identity instead of verifying the ID token's JWT signature
  locally — a real, documented simplification many minimal OIDC clients
  make, not a silent gap. Closes the OAuth/SSO half of the Gateway gap.

- `analyze_video` now supports videos up to 200MB (previously ~19MB),
  via Gemini's real File API — Google's own documented resumable-upload
  protocol (announce the upload, get a one-time upload URL back via a
  response header, upload+finalize the bytes, poll until the file's
  real server-side processing reports it ready, reference it by
  `file_uri` in `generateContent`, then delete it) — reproduced
  faithfully from Google's published example, not guessed at, though
  still unverified against a real live account (none available to test
  against). A video under ~19MB still goes the simpler inline route.
  Closes the practical size ceiling half of the earlier multimodal gap.

- node-host gains a real known-hosts registry: `register_remote_host`/
  `list_remote_hosts`/`remove_remote_host`/`check_remote_host_health`
  (`~/.finanfa-code/remote-hosts.json`) — a persistent, named list of
  remote machines with a real, live health probe (uptime + disk usage
  over SSH, reusing `run_remote_command`'s own argv-building/subprocess
  runner so it's exactly the same real SSH invocation shape, not a
  second implementation). Still not a deployed agent process on each
  remote node — health means "can I reach it and run a command right
  now," checked live each time, not a persistent heartbeat this project
  receives.

- Claws bundles are now cryptographically signed (Ed25519, a stable
  per-machine identity auto-generated at `~/.finanfa-code/claws-
  identity.json`) — `install_bundle` verifies the signature (catches
  tampering/corruption in transit) and reports whether this machine has
  seen that publisher's key before (`~/.finanfa-code/claws-trusted-
  publishers.json`), plus a real semver-ish comparison against whatever
  version of that bundle name was last installed into this project
  (`.finanfa-code/.claws/installed.json`) — new/upgrade/downgrade/
  reinstall. Closes the "provenance is just an unverified string" half
  of the Claws gap. Also fixes a real snapshot-id collision: two installs
  landing in the same millisecond used to silently overwrite each
  other's rollback snapshot.

- Fleet now supports real Docker resource limits (`memory_limit`/`cpus`),
  a restart policy, a real HEALTHCHECK (reported back as healthy/
  unhealthy in `list_fleet_cells`, no extra polling needed — Docker's own
  `docker ps` status string already carries it), a shared network
  (`create_fleet_network`/`remove_fleet_network`, same fixed-prefix
  isolation as cells) so cells can reach each other by name, and a real
  remote host per cell/network/list/stop/remove call (a real
  `DOCKER_HOST` value, e.g. `ssh://user@remote-machine`, over the user's
  own already-configured SSH — the actual, standard way the `docker` CLI
  itself supports a remote daemon, no bespoke protocol or agent to
  deploy). Still doesn't do cross-host scheduling/placement on its own —
  the caller picks the host explicitly.

- Gateway now supports real per-login accounts (`FINANFA_WEB_ACCOUNTS=1`),
  not just a static shared-secret token map: hashed passwords (scrypt,
  random salt per password) persisted to `~/.finanfa-code/web-users.json`,
  `POST /api/auth/users` (bootstraps with no auth for the very first
  account, requires an existing valid token for every one after) and
  `POST /api/auth/login` issuing a real, opaque, in-memory session token
  (30-day expiry) — authenticates identically to a static
  `FINANFA_WEB_USERS` token everywhere else (REST, WebSocket, session
  ownership). The two mechanisms are independent and can be combined.
  Closes the "real user accounts, not a shared secret" half of the
  Gateway gap.

- Fleet gains a real multi-host scheduler: `register_fleet_host`/
  `list_fleet_hosts`/`remove_fleet_host` maintain a persistent pool of
  Docker hosts (`~/.finanfa-code/fleet-hosts.json`, local or remote via
  a real `DOCKER_HOST` value); `create_fleet_cell` now auto-schedules
  onto whichever registered, reachable host currently has the fewest
  running cells (a real, live `docker ps`/`docker version` check per
  host at schedule time) when no explicit `host` is given, falling back
  to the local daemon exactly as before when no hosts are registered at
  all. Closes the cross-host scheduling/placement half of the Fleet
  gap — still live-load placement only, not bin-packing by actual
  CPU/memory telemetry, live migration of an already-running cell, or a
  persistent scheduling daemon.

- Claws gains a real hosted registry: `publish_bundle_to_registry`/
  `list_registry_bundles`/`list_registry_bundle_versions`/
  `install_bundle_from_registry` publish to and install from any GitHub
  repository the user (or their org) already controls, via GitHub's own
  real Contents API (`bundles/<name>/<version>.json`, committed like
  any other file) rather than a bespoke multi-tenant discovery service
  this project would have to operate itself. Published versions are
  immutable, same convention as a real package registry. Closes the
  "publish/discover bundles from others" half of the Claws gap —
  sharing a bundle's JSON directly (a gist, a file attachment) still
  works exactly as before.

- Gateway session tokens (from a password login or OIDC SSO) are now
  persisted to `~/.finanfa-code/web-sessions.json` instead of living
  only in the server process's memory — a restart (redeploy, crash) no
  longer forces every logged-in user to log in again. Validating a
  token stays synchronous/memory-only (no disk I/O added to the
  authenticated-request hot path); only issuing/revoking a session
  persists.

- `run_remote_command` gains an opt-in `retries` (default 0, unchanged
  behavior) that retries a transient SSH CONNECTION failure with
  backoff — a network blip, a briefly-unreachable host — but never once
  the remote command itself actually ran and returned its own exit code
  (ssh's own documented exit 255 is the real signal used to tell those
  apart, the same one real remote-automation tools like Ansible rely
  on), so retrying never risks silently re-running a command that
  already executed. `check_remote_host_health`'s own probe (read-only,
  idempotent) now always retries a couple of times on a transient
  connection failure before actually reporting a host unhealthy.

- `analyze_video`'s File API path (see above) is now confirmed end to
  end against a real, live Gemini account — a real ~21MB generated
  video, forcing the exact path a smaller test file can't reach. That
  real run surfaced two genuine bugs, both now fixed: `DEFAULT_MODEL`
  had drifted to a since-deprecated model name (Gemini's own API told
  new callers to migrate off it — updated to Google's own currently-
  recommended one), and `startResumableUpload`/`finalizeResumableUpload`
  had no retry at all unlike `generateContentWithPart`'s own
  `fetchWithRetry` — a transient network blip partway through a real
  multi-minute upload reliably reproduced the whole flow failing
  outright. Both upload steps now share the same retry as the rest of
  this file; the file-status poll no longer aborts the whole wait on a
  single transient network error either, just tries again next interval.

- "Gateway": opt-in multi-user authentication for the web server
  (`FINANFA_WEB_USERS="alice:token1,bob:token2"`) — a Bearer token on
  every `/api/*` request (channel webhooks keep their own signature
  verification instead) and a `?token=` query param on the WebSocket
  upgrade, plus per-user session isolation (`AgentSession.ownerUser`,
  persisted): a user can only list/resume/delete their own sessions, not
  another user's. Off by default — every existing single-user deployment
  is unaffected. Closes the multi-user/multi-client control-plane gap
  relative to a comparable project's own Gateway, scoped to
  authentication + per-user session isolation within this one process,
  not a separate service coordinating multiple downstream agent
  instances.

- "Claws": `export_bundle`/`install_bundle`/`list_bundle_snapshots`/
  `rollback_bundle` builtin tools — package a project's whole
  finanfa-code configuration (permission rules/hooks, MCP servers,
  memory, skills, commands, agent types, instructions, finanfa.md/
  finanfa-design.md) into one shareable, versioned JSON bundle, with
  provenance and rollback (every file an install touches is snapshotted
  first). Closes the versioned-bundle gap relative to a comparable
  project — deliberately scoped to the bundle format and local install/
  rollback mechanism, not a hosted registry to discover bundles others
  published (that's a separate, much larger gap — running a real
  multi-tenant discovery service — genuinely out of scope here).

- `run_remote_command` builtin tool (only registered when `ssh` is
  installed): runs a command on a separate machine over the user's own
  already-configured SSH (host aliases/keys/agent from their real
  `~/.ssh/config` — no credentials of its own), non-interactively
  (BatchMode). Closes the "node-host" distributed remote-execution gap
  relative to a comparable project. Deliberately doesn't shell-
  retokenize the remote command locally (unlike `runSubprocess`'s usual
  shell:true+args behavior) — a command containing `$(...)`/backticks/
  quotes is meant for the *remote* shell to interpret, not the local one.

- `get_smart_home_state`/`control_smart_home_device` builtin tools: a
  real Home Assistant REST API connector (needs `HOME_ASSISTANT_BASE_URL`/
  `HOME_ASSISTANT_TOKEN`, a long-lived access token from Home Assistant's
  own Profile page) — reads an entity's state/attributes, or turns a
  device on/off/toggles it. Closes the smart-home integration gap
  relative to a comparable project we audited against; wrapping Home
  Assistant's own REST API covers thousands of real device integrations
  behind one interface, rather than integrating any single vendor
  directly.

- A new inbound Voice channel (Twilio Programmable Voice):
  `POST /api/channels/voice/webhook` (a new call) and
  `POST /api/channels/voice/gather` (the caller's spoken reply), both
  signature-verified. Closes the real-time voice/telephony gap relative
  to a comparable project we audited against — with an honest limit
  Twilio's own synchronous webhook forces: a turn is raced against an 8s
  deadline, and past it the caller is told plainly instead of left on
  hold, with a best-effort SMS follow-up once the turn actually finishes
  (when SMS is also configured for the same number). Each call gets its
  own session (keyed by CallSid), not a persistent per-sender thread like
  SMS/WhatsApp.

- The web UI now renders the current `todo_write` checklist as a real
  visual task board (a "Tasks" panel in the sidebar, three columns: to
  do/in progress/done) instead of only ever a plain-text log line —
  closes the "Boards/Canvas/Workboard" gap relative to a comparable
  project's own task-tracking UI. A new optional `UIAdapter.writeTodos`
  hook carries the structured checklist over the existing WebSocket
  protocol (a `"todos"` event); the terminal/ACP adapters are unaffected,
  still relying on the existing plain-text echo. The checklist is now
  also persisted on the session file (previously runtime-only) so a
  resumed session's board isn't empty until the next `todo_write` call.

- `view_video_frames` builtin tool (only registered when `ffmpeg`/
  `ffprobe` are installed): samples a handful of evenly-spaced still
  frames from a video file (mp4/mov/webm/...) and hands them to the model
  the same way `view_image` does — real video-native understanding
  (motion, timing, audio) is explicitly out of scope; `transcribe_audio`
  already covers the audio track. Closes part of the "deeper multimodal
  understanding beyond Whisper" gap relative to a comparable project.

- `run_applescript` builtin tool (macOS only, only registered when
  `process.platform === "darwin"`): runs a real AppleScript via
  `osascript`, the standard mechanism for driving other macOS
  applications (Finder, Mail, Music, System Events for cross-app UI
  scripting) — closing the macOS UI automation gap relative to a
  comparable project's native macOS app.

- Finer-grained permission rules: a `settings.json` rule can now add
  `cwdPrefix`, scoping it to part of a monorepo (e.g. auto-allow `bash`
  inside one already-reviewed directory without loosening the default
  everywhere else) — previously a rule's only granularity was the tool
  name and its own `riskKey`-derived `keyPrefix`, with no way to scope by
  where the call actually runs.

- Memory notes now carry real provenance (`createdAt`, `updatedAt`,
  `sourceSessionId` — which session actually originated the note,
  preserved across a later edit from a different one) and can be found
  by `search_memories` instead of only by exact name — keyword mode by
  default, or an optional semantic mode over OpenAI embeddings (cached
  by content hash in `~/.finanfa-code/memory-embeddings.sqlite`, same
  pattern as `recall_past_sessions`'s own session-embeddings cache).
  Narrows the memory-subsystem gap relative to a comparable project's
  own vector-search + provenance-tracked memory layer.

- A new inbound/outbound channel: Matrix, as a real
  [Application Service](https://spec.matrix.org/latest/application-service-api/)
  (`PUT /api/channels/matrix/transactions/:txnId`, `send_matrix_message`
  tool) — works against any homeserver (Synapse, Dendrite, Conduit),
  federated and self-hostable rather than tied to one vendor's API,
  unlike every other channel here so far. Same real-token-verified,
  404-until-configured, per-room-session shape as Telegram/Slack.
  Widens the channel-platform gap relative to a comparable project's own
  much larger set of chat integrations.

- Another new channel: LINE (`POST /api/channels/line/webhook`,
  `send_line_message` tool), via the real Messaging API. Real HMAC-SHA256
  signature verification (`X-Line-Signature`); outbound replies go
  through the push endpoint rather than a reply token, since a reply
  token is one-time-use and expires quickly — too short-lived for a real
  agent turn that can take a while to produce an answer.

- Another new channel: Feishu/Lark (`POST /api/channels/feishu/webhook`,
  `send_feishu_message` tool), via the real Open Platform IM API,
  including the one-time `url_verification` handshake required before
  Feishu will save the webhook URL. Outbound calls authenticate with a
  real `tenant_access_token` (fetched via `FEISHU_APP_ID`/
  `FEISHU_APP_SECRET`, cached until shortly before its real ~2-hour
  expiry) rather than a static bot token. Verification-Token auth only —
  Feishu's optional AES "Encrypt Key" payload-encryption mode is a real,
  disclosed scope boundary, not implemented here.

- A fifth new channel: Microsoft Teams (`POST /api/channels/teams/webhook`,
  `send_teams_message` tool), via the real Bot Framework Connector API.
  Unlike every other channel added this round, Teams has no static bot-
  token or shared-secret auth — inbound requests carry a real JWT signed
  by Microsoft, verified with a genuine RS256 signature check against
  Microsoft's own published, rotating keys (real OpenID Connect
  discovery + JWKS fetch, cached, force-refreshed once on an unrecognized
  key id to handle real key rotation) plus issuer/audience/expiry checks
  — more machinery than this project's own OIDC login flow uses, since a
  webhook push has no "ask the platform itself" shortcut the way a
  login's userinfo endpoint gives one. Outbound replies authenticate
  with a real OAuth2 `client_credentials` token (cached) and post to
  whichever `serviceUrl`/conversation id the inbound activity itself
  specified, both of which differ per region/tenant unlike a fixed API
  host.

- The web UI's one-click MCP connector catalog gains Hostinger's own
  `hostinger-api-mcp` package as five separate stdio servers — hosting,
  domains, DNS, billing, reach — each confirmed connecting end to end via
  a real npx invocation (real MCP initialize handshake, real tool list:
  73/41/8/9/52 tools respectively).

- Tool Search: instead of every registered tool's full schema on every
  turn, a session can send just 3 small meta-tools — `search_tools` (real
  BM25 ranking over each tool's name+description), `describe_tool` (a
  match's full schema), `call_tool` (actually run it) — deferring
  everything else until the model asks for it. Closes a real, measured
  problem: the per-turn request otherwise scales with the TOTAL number of
  registered tools regardless of task relevance — confirmed directly at
  277s just to start answering with this project's full ~180-tool list
  on a small local model, vs 3-5s with a handful. `call_tool` is
  intercepted before the missing-fields check, permission check, and
  handler dispatch, and remapped onto the real target tool — every one of
  those applies exactly the same way a direct call to it would have
  triggered, and it can only reach a tool this session hasn't explicitly
  disabled. Auto-enabled when the resolved provider looks local
  (localhost/127.0.0.1 — see `isLocalProviderConfig`); `/config set
  toolSearch true|false` forces it on/off regardless of provider.

### Fixed

- Terminal UI: typing `/`, arrowing to a highlighted command suggestion,
  and pressing Enter submitted the literal typed text (e.g. plain `/`,
  reported as "Unknown command \"/\"") instead of the highlighted
  command — only Tab actually applied a suggestion; Enter went straight
  to the raw typed text, ignoring which one was highlighted entirely.
  Enter now submits the highlighted suggestion too, matching Tab.

- The built `finanfa` CLI binary (`packages/cli/dist/finanfa.js`) crashed
  on every single invocation outside this repo's own dev workflow —
  `npm run dev` (via tsx, real source) never exercises the bundled
  output, so this shipped silently. `tsup.config.ts`'s own `external`
  list had drifted out of sync with `packages/core`'s real dependencies
  (missing every `@opentelemetry/*` package, among others); once
  `@opentelemetry/sdk-trace-node` got bundled instead of staying
  external, its own internal `require("async_hooks")` broke under
  esbuild's ESM output ("Dynamic require of 'async_hooks' is not
  supported"). Found by actually running the globally-linked `finanfa`
  command from an unrelated directory. Same fix applied to the VS Code
  extension's own esbuild config, which mirrors the same list.

- Flaky web-server e2e tests: `spawnWebServer` (shared by ~15 test files)
  now spawns the real server with `PORT=0` and reads back the actual
  OS-assigned port from its startup log, instead of guessing one in a
  caller-supplied range — several ranges overlapped, and running test
  files in parallel could collide on the same port, failing with a
  "bad port"/connection-refused error unrelated to the code under test.

- `mask()` (secret redaction, see `redact.ts`): threw `RangeError: Invalid
  count value` for a 9-character value instead of masking it — its
  first-6/last-4 scheme needs more than 10 characters to have any real
  middle left to mask. Found while adding a new `redactSecrets` caller
  (todo persistence): a test elsewhere restoring `process.env.X =
  originalValue` where `originalValue` was `undefined` had been silently
  setting `X` to the literal string `"undefined"` (Node doesn't unset an
  env var that way) — 9 characters — which then flowed into every later
  test's redaction denylist in the same file.

- A critical arbitrary-file-read advisory in `vitest` (<3.2.6, dev-only)
  by upgrading to v5.
- A moderate prototype-pollution/DoS advisory in `qs` (via
  `express`/`body-parser`, a real running dependency of `web-server`).
- Plugin loading (`.finanfa-code/plugins/`) previously ran unconditionally,
  before the folder-trust prompt — now gated on the same trust decision
  as `.finanfa-code/settings.json` hooks, since a plugin is arbitrary
  imported JS, not inert config.

## 0.1.0

Initial development version — a from-scratch AI coding agent (terminal
UI via Ink, browser UI via a WebSocket server + React client, VS Code
extension), with a pluggable LLM backend (Anthropic or any
OpenAI-compatible endpoint), 90+ builtin tools, MCP support, permissions,
hooks, skills, memory, and a plugin system. See the
[README](README.md) for the full feature set.
