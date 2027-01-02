# Security

For the vulnerability-reporting policy, see [SECURITY.md](../SECURITY.md).
This page covers the runtime security features.

## System prompt guardrails

The system prompt permits authorized security testing, defensive
security, CTF, and security education, and declines destructive
techniques, DoS tooling, mass targeting, supply-chain compromise, or
detection evasion — several supported backends (local/free models) have
little built-in safety alignment of their own.

## Permission system

Every tool is gated by a risk level (`safe`/`ask`/`dangerous`) —
`settings.json` rules, `--yolo`, the session allowlist, and a
`PreToolUse` hook all factor into the final decision. See
[configuration.md](configuration.md#permissions-and-hooks-settingsjson).

## Audit trail

Every permission decision (allow/deny, and which of a `PreToolUse`
hook/`--yolo`/the session allowlist/a config rule/a direct user answer
decided it) is appended to a structured audit trail at
`~/.finanfa-code/audit/<date>.jsonl` — one JSON line per decision,
independent of both the OpenTelemetry trace file
(`~/.finanfa-code/traces/`, perf-only, never sees a denied call) and the
session transcript. Read it back with the `read_audit_log` tool, or
directly with `jq`/`grep` for a compliance review.

## Network egress audit trail

A separate structured log, one JSON line per outbound request, at
`~/.finanfa-code/audit/network-<date>.jsonl` — every URL `web_fetch` or
`web_search` has contacted, whether it was allowed or blocked and why
(net-policy.ts's SSRF guard — see below). Independent of the
permission-decision audit trail above: it's about *where the agent's
network-reaching tools went*, not *what was approved*. v1 is audit-only
— it never blocks anything beyond what the SSRF guard already refuses,
and is scoped to `web_fetch`/`web_search` (the two tools that reach the
network with no human in the loop, riskLevel "safe"); `bash`'s own
network access isn't covered yet — see the sandbox section below for
the closest existing control. Read it back with `read_network_audit_log`.

## SSRF guard (`web_fetch`/`web_search`)

`web_fetch`'s URL (arbitrary, model-chosen) is validated before every
request and every redirect hop: http/https only, no embedded credentials,
and every DNS-resolved address checked against the private/reserved
ranges (RFC1918, loopback, link-local/cloud-metadata, ...) — closing the
DNS-rebinding gap a hostname-string check alone would miss. Deliberately
not applied to `http_request` (riskLevel "ask", a human reviews every
call, and its documented job is testing a locally-running API — private
addresses are the point there). `web_search` only ever contacts a fixed,
hardcoded DuckDuckGo endpoint, never user input, so it has nothing to
validate.

## Sandbox (`bash`)

An OS-level sandbox (bubblewrap on Linux — see `packages/core/src/util/sandbox.ts`)
can confine `bash`'s writes to its own cwd plus a curated set of dev-tool
cache directories, leaving the rest of the filesystem read-only. Off by
default; see `sandbox` in `.finanfa-code/settings.json`.

By default the sandboxed command shares the host network (blocking it would
break `npm install`, `git push` and `curl`). Set `"network": "deny"` to run it
in an empty network namespace — only loopback remains — when nothing it does
should reach the network. It is all-or-nothing: there is no per-domain
allow-list.

```json
{ "sandbox": { "mode": "workspace-write", "network": "deny" } }
```

Organization-wide guardrails (managed hooks, refusing `--yolo`, an allow-list
of plugin marketplaces) are set in the managed settings file — see
`docs/configuration.md`.

## Approving a whole category of tool calls

Instead of answering one prompt per call, you can let a *kind* of call through:

| Category | Covers |
|---|---|
| `edits` | `write_file`, `edit_file`, `multi_edit_file`, `edit_notebook`, `write_document`, `edit_document`, `write_spreadsheet`, `edit_spreadsheet` |
| `terminal` | `bash`, `python_repl`, `start_background_process`, `tmux_new_session`, `tmux_send_keys` — commands on this machine |
| `mcp` | every tool provided by an MCP server |

Everything else (git, remote hosts, containers, deployments, messaging, web requests...) keeps its usual
behaviour. Switch them from the web UI / desktop app (**Approvals** in the sidebar), from the terminal with
`/permissions auto-approve [edits|terminal|mcp on|off [save]]`, or in `~/.finanfa-code/config.json`:

```json
{ "autoApprove": { "edits": true } }
```

How it ranks against the other mechanisms, from first to last: a **hook** that blocks wins; then
`--yolo`; then the "always allow" answers given this session; then an **explicit permission rule** for the
tool (allow, ask or deny — a rule for a specific tool is more specific than a category); then the category
switch; then the defaults. Each call approved this way is recorded in the audit log with source
`category_auto_approve`.

The setting is read **only** from your global config, never from a project's `settings.json`: a repository
must not be able to turn prompts off for whoever opens it. `disableYolo` in the managed settings locks every
switch (the UI shows them disabled, `/permissions` refuses). File edits stay undoable through **Restore** in
the web UI; shell commands do not.

## Network exposure of the web server

The web server drives an agent with shell and file tools, so it is built to be
reachable only from the machine it runs on unless told otherwise.

- **Bind address**: `FINANFA_WEB_HOST`, default `127.0.0.1`. The Dockerfile, `fly.toml`,
  `render.yaml` and `docker-compose.yml` set `0.0.0.0` inside the container, which is
  required for them to be reachable at all — put gateway auth in front (see the README).
  Startup prints a warning when the server is bound beyond loopback with no auth.
- **WebSocket origin**: a browser lets any page open a WebSocket to any host, so the
  handshake's `Origin` must be this server's own or listed in `FINANFA_ALLOWED_ORIGINS`
  (comma-separated, e.g. `http://localhost:5173,https://app.example.com`). Clients that send
  no `Origin` (the CLI, scripts) are unaffected. The Vite dev server proxies with its own
  origin, which is the same host as its `Host` header, so `npm run dev:web-client` works as is.
- **DNS rebinding**: while bound to loopback, a request must address the server as
  `localhost`, `127.0.0.1` or `::1` (or a host from `FINANFA_ALLOWED_ORIGINS`, or the active
  tunnel's), else it gets `403`. Behind a reverse proxy on the same machine that forwards
  your public `Host`, add your origin to `FINANFA_ALLOWED_ORIGINS`.
- **Request rate**: every route shares a budget of 1000 requests a minute per client address, then
  answers `429`. Behind a tunnel or reverse proxy all clients share one address:
  `FINANFA_RATE_LIMIT_PER_MINUTE` changes the budget.
- **`/api/workspace-file`** only serves files inside the project directory, with symlinks
  resolved, never `.env*`, `.git`, `.ssh`, `.finanfa-code` and similar credential locations.
- **Project ids** (`?project=`, `/api/projects/:id/...`) are `default` or a UUID; anything
  else is rejected, so an id can't walk out of the projects directory.
- **Channel credentials**: `/api/channels-config*` and `/api/tunnel-url` sit behind gateway
  auth like the rest of `/api`. A channel's inbound webhook keeps its own signature check.

Not covered: cross-site request forgery on the REST API relies on browsers refusing
cross-origin `application/json` requests without a CORS preflight, which this server never answers.

## Folder trust

A project is untrusted the first time it's opened — you're asked once
whether to trust its `.finanfa-code/settings.json` (permission
rules/hooks) and `plugins/` (arbitrary imported JS). Declining ignores
both for that run.
