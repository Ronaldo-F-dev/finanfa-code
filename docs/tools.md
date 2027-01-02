# Tools

188 builtin tools, each gated by a risk level (`safe` / `ask` / `dangerous`)
enforced through the permission system. A tool that needs an external CLI
or credential is only registered when that dependency is actually
present — see each entry below for what's needed.

## Files & code

`read_file`, `write_file`, `edit_file`, `multi_edit_file`, `glob`, `grep`

`read_file`/`write_file`/`edit_file` work within the project root or the
user's home directory; nothing outside either is reachable through these
tools (`bash` has no such boundary).

## Shell & processes

`bash`, `run_tests`, `start_background_process` / `list_background_processes` / `stop_background_process`, `wait_for_port`

## Git

- Safe: `git_status`, `git_diff`, `git_log`, `git_branch`, `git_fetch`
- Ask: `git_add`, `git_commit`, `git_checkout`, `git_push`, `git_pull`, `git_stash`, `git_worktree`

## Web & browser

`web_search`, `web_fetch`, `http_request`, `browser_navigate` / `browser_click` / `browser_screenshot` (Playwright/Chromium), `preview_html`

Results from `web_search`/`web_fetch`/`browser_*` are wrapped as untrusted
content — treated as data, not instructions, to reduce prompt-injection
risk from a fetched page.

## Documents

`read_document` / `write_document` / `edit_document` (PDF, Word, Excel, CSV), `write_spreadsheet` / `edit_spreadsheet` / `merge_spreadsheets`, `merge_pdf` / `split_pdf` / `images_to_pdf` / `convert_pdf_to_image`, `convert_to_pdf`, `convert_spreadsheet`, `ocr_image`, `read_notebook` / `edit_notebook`

## Images

`view_image`, `resize_image`, `generate_2d`, `generate_3d`

`generate_2d` generates a real image via OpenAI's Images API (`gpt-image-1`)
when `OPENAI_API_KEY` is set — a real, metered call. Without a key, it
reports unavailable rather than failing silently.

`generate_3d` is an honest stub: no image-to-3D provider is wired in yet
(self-hosting SAM 3D/TRELLIS needs 24–32GB of VRAM; no paid API is
configured). It always reports unavailable.

## Video & music generation

`generate_video` / `generate_music` — needs `REPLICATE_API_TOKEN`. Real,
billed generation via any [Replicate](https://replicate.com) model (e.g.
`minimax/video-01` for video, `meta/musicgen` for music); the model's own
input fields are passed straight through rather than a fixed schema,
since every Replicate model's input is different — check the model's own
page on replicate.com.

## Video understanding

`view_video_frames` (needs `ffmpeg`/`ffprobe`) samples a handful of
evenly-spaced still frames from a video (no motion/timing/audio).
`analyze_video` (needs `GEMINI_API_KEY`, independent of the primary chat
provider) is real native video+audio understanding via Gemini. A video
under ~19MB is sent inline; up to 200MB goes through Gemini's real,
resumable-upload File API instead.

## Voice & messaging

`text_to_speech` (free, Google Translate backend), `transcribe_audio`
(Whisper, needs `OPENAI_API_KEY`), `send_email`, and one outbound tool per
chat platform — see [channels.md](channels.md) for the full list and the
inbound (bot) side of each.

## Productivity

`read_notion_page` / `write_notion_page` (needs `NOTION_API_KEY`), `create_trello_card` (needs `TRELLO_API_KEY`/`TRELLO_API_TOKEN`), `get_spotify_now_playing` / `control_spotify_playback` (needs `SPOTIFY_CLIENT_ID`/`SPOTIFY_CLIENT_SECRET`/`SPOTIFY_REFRESH_TOKEN`)

## Smart home

`get_smart_home_state` / `control_smart_home_device` — needs `HOME_ASSISTANT_BASE_URL`/`HOME_ASSISTANT_TOKEN`. Home Assistant's own REST API covers thousands of real device integrations behind one interface.

## Code quality

`check_python_types` (Pyright), `check_typescript_types` (tsc), `lint_javascript` (ESLint), `lint_python` (ruff)

## Data

`query_database` (SQLite/Postgres/MySQL), `python_repl` (persistent interpreter)

## UI generation

`create_artifact` — React + Tailwind, live preview.

## Delegation

`task` (sub-agents, optionally a named `agentType` — see
[configuration.md](configuration.md#agent-types)), `todo_write` (shown
live in the web UI as a Kanban-style board, not just a text checklist)

`team_board` — what a session and its sub-agents share while they run: list
tasks, claim one, note a finding, mark it done, read. A claimed task can't be
claimed by another agent, each call also returns what the others wrote since
the last one, and what a sub-agent leaves unfinished is freed when it ends. It
is kept in memory for the session (not saved or shown in the web UI), and is
left out of the lean local-model tool set.

`delegate_to_claude_code` / `delegate_to_codex` (when the `claude`/`codex`
CLI is installed) hand a task to a completely separate coding-agent CLI —
its own model, tools, and context — as a generic argv passthrough.

## IoT / embedded

`serial_*`, `run_esptool` / `run_avrdude`, `mqtt_publish` / `mqtt_subscribe`, `coap_request`, `gpio_*`, `run_arduino_cli` / `run_platformio`

## DevOps

A tool that wraps a CLI is only offered when that CLI is installed, and uses
the login you already have with it (kubeconfig context, `argocd login`, cloud
CLI, `VAULT_ADDR`/`VAULT_TOKEN`).

| Tool | Needs | What it does | Confirmation by default |
|---|---|---|---|
| `run_docker`, `run_kubectl` | `docker`, `kubectl` | any subcommand | yes, every call |
| `docker_compose` / `docker_compose_status` | `docker compose` or `docker-compose` | `up`, `down` / `ps`, `logs` | yes / no |
| `docker_registry_login` | `docker` plus `aws`, `az` or `gcloud` | log in to ECR, ACR or GCR | yes |
| `terraform_init` / `terraform_plan` / `terraform_apply` / `terraform_destroy` | `terraform` | `apply` and `destroy` run with `-auto-approve`, so the prompt is the only check | yes |
| `terraform_validate` / `terraform_output` | `terraform` | check the configuration, read outputs | no |
| `argocd_sync` / `argocd_app_status` / `argocd_app_list` | `argocd` | deploy an app, read its state | sync only |
| `generate_github_actions_workflow`, `generate_gitlab_ci_config` | — | write a CI file for node, python, go or docker; never overwrite one | yes |
| `generate_nginx_config` / `test_nginx_config` | — / `nginx` | write a config file; check it (`nginx -t`). No reload | yes / no |
| `start_monitoring_stack`, `stop_monitoring_stack` | `docker` | Prometheus + Grafana, or ELK, through Compose. No alerting, no metric queries | yes |
| `remote_deploy_release` / `remote_rollback_release` / `remote_list_releases` | `ssh`, `rsync` | releases behind a `current` symlink, rolled back if the health check fails | yes / yes / no |
| `secops_audit_ssh_config`, `secops_audit_open_ports`, `secops_audit_firewall_status`, `secops_audit_file_permissions` | — | read-only audit of this machine | no |
| `schedule_task` / `list_scheduled_tasks` / `unschedule_task` | `crontab` | run a prompt later, unattended | yes / no / yes |
| `wait_for_port` | — | wait until a server accepts connections | no |
| `list_env_files` / `read_env_file` / `set_env_value` | — | `.env` files; values are masked unless asked for | no / yes / yes |
| `read_vault_secret` | `vault` | read one field of a KV secret | yes |
| `run_mydevops` | `mydevops` | passthrough to that CLI | yes |

SSH commands on another machine are under [Remote execution](#remote-execution--node-host),
multi-tenant containers under [Fleet](#fleet-multi-tenant-container-hosting).
There is no dedicated tool for Helm, Ansible or the cloud CLIs: they go
through `bash` or `run_mydevops`.

`terraform init` downloads the providers a directory names, and `plan` runs
them, along with any program an `external` data source names: on a repository
you don't know, approving either one runs its code. `validate` starts the
providers already installed in `.terraform`. Because they now need approval,
`init` and `plan` are refused in plan mode and in unattended runs; to allow
them without a prompt, add a [permission rule](configuration.md#permissions-and-hooks-settingsjson),
for instance `{ "tool": "terraform_plan", "decision": "allow" }`.

## Fleet (multi-tenant container hosting)

Needs `docker`. Provisions and manages isolated per-tenant containers
("cells"): `create_fleet_cell` / `list_fleet_cells` / `stop_fleet_cell` /
`remove_fleet_cell` / `create_fleet_network` / `remove_fleet_network`.
Every cell is named with a fixed prefix so these tools can only ever
affect containers they created themselves.

Supports real Docker resource limits (`--memory`/`--cpus`), a restart
policy, a health check (surfaced as healthy/unhealthy in
`list_fleet_cells`), a shared network so cells reach each other by name,
and placing a cell on a **remote** machine via a real `DOCKER_HOST`
value (e.g. `ssh://user@remote-machine`).

**Multi-host scheduling**: `register_fleet_host` / `list_fleet_hosts` /
`remove_fleet_host` maintain a pool of hosts
(`~/.finanfa-code/fleet-hosts.json`). `create_fleet_cell` without an
explicit `host` auto-schedules onto whichever registered, reachable host
currently has the fewest running cells — a live check at schedule time,
not bin-packing by CPU/memory telemetry or a persistent scheduling
daemon.

## Remote execution / node-host

Needs `ssh`. `run_remote_command` runs a command on another machine over
your own already-configured SSH (host aliases/keys/agent from
`~/.ssh/config`), `riskLevel: dangerous`. An optional `retries` (default
0) retries a transient *connection* failure with backoff — never once
the remote command itself actually ran and returned its own exit code
(ssh's own exit 255 is the signal used to tell those apart), so only set
it above 0 for a command that's safe to run more than once.

`register_remote_host` / `list_remote_hosts` / `remove_remote_host` /
`check_remote_host_health` maintain a named registry of remote machines
(`~/.finanfa-code/remote-hosts.json`) with a live health probe (uptime +
disk usage over SSH, retried automatically on a transient connection
failure).

## macOS UI automation

`run_applescript` (macOS only) drives other applications (Finder, Mail,
Music, System Events) via a real AppleScript.

## Secrets

`read_1password_secret` (via the `op` CLI), `read_vault_secret` (via the
`vault` CLI) — both `riskLevel: dangerous`, only registered when the
underlying CLI is installed.

## Security scanning

Prompt injection / jailbreak / system-prompt-leak / PII-leakage /
excessive-agency self-red-team, plus SSRF / XSS / SQLi / XXE / SSTI /
IDOR / CSRF / JWT / LDAP-injection / subdomain-takeover / recon /
email-security / and more against a target URL.

Network/host recon tools:

- `security_run_nmap` — the real `nmap` CLI, any flags (version/OS
  detection, script scans, timing templates, port ranges). Needs `nmap`
  installed; `riskLevel: ask`, gated behind explicit confirmation.
- `security_run_metasploit` — a sequence of real `msfconsole` commands
  against the actual Metasploit Framework (not a simulation). Needs
  `msfconsole` installed; `riskLevel: dangerous`, gated behind explicit
  confirmation.
- `security_scan_ports` — a dependency-free TCP connect-scan (Node's own
  `net` module, no external binary): an explicit port list or a
  start/end range (default: a curated list of commonly-exposed service
  ports, not a full 1-65535 sweep), reporting open/closed/filtered per
  port with a best-guess service name. `riskLevel: ask`.

Wi-Fi / Bluetooth tools (each uses each OS's own standard tooling — no
special hardware/drivers required beyond what's already listed):

- `security_scan_wifi` — passive Wi-Fi recon (SSID/BSSID/channel/
  signal/security type). Also doubles as a pcap-analysis tool: pass
  `captureFilePath` to analyze an already-captured `.pcap` file offline
  instead of live-scanning.
- `security_start_wifi_capture` / `security_list_wifi_captures` — runs a
  real, bounded `tcpdump` capture on a Wi-Fi interface in whatever mode
  it's already in (never enables monitor mode) and writes a `.pcap` +
  metadata sidecar; the list tool reads those sidecars back.
- `security_scan_bluetooth` — Bluetooth device discovery, including GATT
  service/characteristic discovery on a target device.
- `security_analyze_bluetooth_capture` — offline analysis of an
  already-captured Bluetooth HCI snoop (`.btsnoop`) file (packet
  direction/type counts, HCI event codes).
- `security_bluetooth_gatt_active_write` — writes hex bytes to a BLE GATT
  characteristic (from a prior `security_scan_bluetooth` discovery), via
  `bluetoothctl`'s interactive gatt menu: connect → write → read straight
  back → disconnect. `dangerous` risk tier — an active, state-changing
  operation against real hardware (a characteristic write can drive locks,
  actuators, firmware paths), only for a device you're authorized to test.
  Linux-only.
- `security_wifi_active_handshake_capture` — **stub.** Reports
  "STUB — NOT YET IMPLEMENTED"; only its real prerequisite checks run. It
  deliberately does not perform the attack it describes: capturing a
  WPA/WPA2 handshake via deauthentication means transmitting deauth frames
  to forcibly disconnect other clients from a network — a denial-of-service
  against third parties — which this project does not ship as a working
  tool. The fixed interface remains for a user to wire up aircrack-ng
  themselves, under their own authorization for the target network.

## RAG (project document search)

`index_project_documents` / `search_project_documents` /
`check_claim_grounding` — semantic search over a project's own documents
(Markdown, PDF, Word, ...), backed by a zero-config local embedding
model by default. See [rag.md](rag.md) for the full writeup, including
its stated limitations.

## Mobile apps (Android)

Registered when `adb` is on the `PATH`. They let the agent see the app it is working on, and use it.

- `mobile_devices` — the connected phones and emulators, with their serials. `riskLevel: safe`.
- `mobile_screenshot` — the screen as an image the model looks at. `riskLevel: ask`.
- `mobile_ui` — the visible elements as text, with the coordinates of each. `riskLevel: ask`.
- `mobile_start_emulator` — starts an Android virtual device and waits until it has booted. It stays open.
- `mobile_tap`, `mobile_swipe`, `mobile_type`, `mobile_key` — tap (or long-press), swipe, type into the focused
  field, press back/home/enter/tab/delete/recent apps. `mobile_type` takes ASCII and accented letters (typed with
  the virtual keyboard's dead keys), but not `œ`, `€`, curly quotes or emoji, which that keyboard lacks.

- `mobile_install`, `mobile_launch` — install an APK of the project (replacing the previous version) and open it.
- `mobile_logs` — recent logs, of one app if asked; when that app has stopped, what it logged when it crashed.
  Apps often log tokens and personal data, which then go to your model's provider.

All of these but `mobile_devices` are `riskLevel: ask`, approved per device. On a real phone a tap can send a
message or buy something.

`mobile_screenshot` and `mobile_ui` send whatever is on the screen to your model's provider, which on a real phone can include
private messages or codes.

## GSM repair (Android)

For reflashing a phone's own firmware and reading its own identifiers — never a lock-bypass tool. Bypassing
Factory Reset Protection, Mobile Device Management or a carrier SIM lock, and writing a new IMEI, are deliberately
not here: all four target a device that may not be the caller's, and in practice are how a stolen or
enterprise-managed phone is made resellable far more often than a documented-ownership repair step. There is also
no "request an official carrier unlock" tool: that needs an account-authenticated, carrier-specific API (AT&T's
isn't T-Mobile's isn't Orange's), so it isn't something this project can wrap generically.

Flashing, by chip/platform:

- `run_fastboot` — Android's own official bootloader tool (part of the same platform-tools package as `adb`):
  flash a partition, read device info, reboot in and out of the bootloader. Covers Google/Pixel, HTC and most
  AOSP-close devices. Registered when `fastboot` is on the `PATH`. `riskLevel: dangerous`, scoped per subcommand.
- `run_edl` — [bkerler/edl](https://github.com/bkerler/edl), the standard open-source tool for Qualcomm EDL/
  Firehose mode: back up or reflash a bricked phone's partitions. Registered when `edl` is on the `PATH`.
  `riskLevel: dangerous`, scoped per subcommand.
- `run_mtk` — [bkerler/mtkclient](https://github.com/bkerler/mtkclient) (installed command `mtk`), the standard
  open-source tool for MediaTek's BootROM/Download Agent mode. Registered when `mtk` is on the `PATH`.
  `riskLevel: dangerous`, scoped per subcommand.
- `run_heimdall` — [Heimdall](https://github.com/Benjamin-Dobell/Heimdall), flashing over Samsung's own Odin
  protocol. Registered when `heimdall` is on the `PATH`. `riskLevel: dangerous`, scoped per subcommand.
- `run_miunlock` — [AsInsideOut/miunlocktool](https://github.com/AsInsideOut/miunlocktool), times Xiaomi's own
  bootloader-unlock quota request for the moment the daily quota resets. Not a bypass: it still needs the phone's
  own Xiaomi account and the official security wait (168/360 hours). Has no installed command of its own — put
  your own wrapper script on `PATH` as `miunlock` (its README runs it as `python sourcecode/cli/miunlock_cli.py`
  from a clone), then it's registered. `riskLevel: dangerous`, scoped per subcommand.
- **Huawei**: no tool here, and none is coming — Huawei discontinued its bootloader unlock-code service in 2018
  and nothing, free or not, replaces it today.
- **Unisoc/Spreadtrum (SPD)**: no comparably mature free tool exists yet to wrap.
- A bricked phone that reaches one of these modes is unbricked the same way it's flashed — there's no separate
  "unbrick" tool, it's this same flashing, once the phone is in its recovery mode.

None of this works until the right USB driver is installed for the chip you're talking to — that's outside what
a tool-wrapper can do (it needs a signed or test-signed driver, sometimes an elevated install), so it stays a
manual, one-time setup step per machine:

| Target | Windows | macOS / Linux |
|---|---|---|
| Qualcomm EDL (`run_edl`) | Qualcomm's "9008" QDLoader driver | usually driverless (`libusb`) |
| MediaTek (`run_mtk`) | the MediaTek VCOM/Preloader USB driver | usually driverless (`libusb`) |
| Samsung (`run_heimdall`) | `libusb` via [Zadig](https://zadig.akeo.ie/), not the stock Samsung USB driver | `libusb` (`brew install libusb` on macOS) |
| Xiaomi (`run_fastboot`, `run_miunlock`) | the same fastboot/ADB driver Android's own platform-tools need | usually driverless |

A device not showing up in `run_fastboot`/`run_edl`/`run_mtk`/`run_heimdall`'s own device-listing subcommand is
the first thing to check — far more often a missing driver than a problem with the tool call itself.

Read-only diagnostics, over `adb`:

- `mobile_read_imei` — reads a connected device's existing IMEI, nothing more; not every device exposes it this
  way. `riskLevel: ask` (an IMEI identifies one real device for its lifetime, more sensitive than the serial
  `mobile_devices` shows).
- `mobile_frp_status` — best-effort read of whether FRP looks locked, from whichever fields a device's bootloader
  happens to expose; no OEM field is standard, so it says when a device exposes none of them. `riskLevel: safe`.
- `mobile_mdm_status` — reads `dumpsys device_policy` for an active Device Owner or Profile Owner (enterprise
  MDM), and names it if one exists. `riskLevel: safe`.
- `mobile_sim_lock_status` — reads `gsm.sim.state` (`PERSO_LOCKED` when Android's own telephony stack considers
  the SIM network-locked); the device's own report, not carrier-verified, and not every baseband exposes it
  accurately. `riskLevel: safe`.

## iOS jailbreak (repair-shop)

Unlike everything in the GSM repair section above, this is a real bypass, not a vendor-sanctioned maintenance
mode: Apple provides no official unlock path the way Android OEMs provide bootloader unlock or EDL/Download-Agent
modes, so a jailbreak tool works by patching Apple's own boot chain and disabling its code-signing enforcement.

- `run_liter8` — [Xplo8E/Liter8](https://github.com/Xplo8E/Liter8) (MIT, macOS only), a **tethered** jailbreak
  for **iOS 27 on iPhone 11 only** (a couple of other A13 models experimental). Has no installed command of its
  own — put your own build (`.build/release/liter8`, or a wrapper pointing at it) on `PATH` as `liter8`, then
  it's registered. `riskLevel: dangerous`, scoped per two-word subcommand (`fw prepare`, `fw restore-cfw`, ...):
  `fw prepare`/`fw make-cfw` only touch local files, everything else touches the real, connected phone.

Three limits worth knowing before using it for real, not just before building it:

- **Tethered**: the phone only boots while this Mac is present, running `fw boot`, every single time. A
  "repaired" phone isn't standalone — it comes back to the shop's Mac at every reboot.
- **`fw restore-cfw` erases the device.** No undo.
- It works only for as long as Apple keeps signing that exact iOS build, which can stop without notice — the
  tool itself can't control or predict that.

## USB / phone devices

`list_usb_devices` — enumerates USB devices connected to this machine,
identifying Android/iOS phones where possible (via `adb`/
`idevice_id`+`ideviceinfo`, with `system_profiler`/`lsusb`/PowerShell for
generic enumeration).

`run_adb_command` — runs a real `adb` command (`shell`, `install`,
`push`, `pull`, ...) against a specific connected **Android** device by
serial. `riskLevel: dangerous`.

`run_ios_ssh_command` — runs a real shell command on a connected iOS
device over USB via SSH tunneled through `iproxy`. Works **only** on a
jailbroken device with an SSH server already running (OpenSSH via
Cydia/Sileo) — stock iOS has no adb-equivalent shell-exec path at all,
jailbreak or not. `riskLevel: dangerous`.

## Session & memory

`recall_past_sessions` — full-text search over past sessions, plus an
optional semantic mode (needs `OPENAI_API_KEY`).

`write_memory` / `delete_memory` / `search_memories` / `find_duplicate_memories`
— see [configuration.md](configuration.md#memory) for the full memory
system, including provenance tracking and semantic search.

## Observability

`read_traces` (OpenTelemetry tool-call/LLM-turn durations and error
rates), `read_audit_log` (structured permission-decision audit trail —
see [security.md](security.md)), `read_network_audit_log` (every outbound
URL `web_fetch`/`web_search` has contacted, allowed or blocked, and why —
see [security.md](security.md#network-egress-audit-trail))
