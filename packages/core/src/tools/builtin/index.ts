import type { ToolRegistry } from "../registry.js";
import type { LlmProvider } from "../../core/types.js";
import type { PermissionManager } from "../../permissions/manager.js";
import type { UIAdapter } from "../../ui/adapter.js";
import type { BrowserManager } from "../../browser/manager.js";
import type { SandboxConfig } from "../../util/sandbox.js";
import type { FinanfaConfig } from "../../core/config.js";
import { createRagTools } from "./rag-tools.js";
import { readFileTool } from "./read-file.js";
import { writeFileTool } from "./write-file.js";
import { editFileTool } from "./edit-file.js";
import { multiEditFileTool } from "./multi-edit-file.js";
import { globTool } from "./glob.js";
import { grepTool } from "./grep.js";
import { createBashTool } from "./bash.js";
import { webSearchTool } from "./web-search.js";
import { webFetchTool } from "./web-fetch.js";
import { todoWriteTool } from "./todo-write.js";
import { exitPlanModeTool } from "./exit-plan-mode.js";
import { viewImageTool } from "./view-image.js";
import { gitTools } from "./git.js";
import { gitWorktree } from "./git-worktree.js";
import { repoMapTool } from "./repo-map.js";
import { createMydevopsTool } from "./mydevops.js";
import { createDelegateToClaudeCodeTool, createDelegateToCodexTool } from "./delegate-agent.js";
import { createRead1PasswordSecretTool } from "./onepassword.js";
import { createReadVaultSecretTool } from "./vault.js";
import { createFirmwareFlashTools } from "./firmware-flash.js";
import { createEmbeddedDevTools } from "./embedded-dev.js";
import { createContainerTools } from "./containers.js";
import { createArgocdTools } from "./argocd.js";
import { createTerraformTools } from "./terraform.js";
import { createDoctorTools } from "./doctor.js";
import { createDockerComposeUpDownTool, createDockerComposeStatusTool, createDockerRegistryLoginTool } from "./docker-registry.js";
import { readEnvFileTool, setEnvValueTool, listEnvFilesTool } from "./env-secrets.js";
import { createMonitoringStackTools } from "./monitoring-stack.js";
import { createRecallSessionsTool } from "./recall-sessions.js";
import { embeddingsConfigFromEnv } from "../../core/embeddings.js";
import { readTracesTool } from "./read-traces.js";
import { readAuditLogTool } from "./read-audit-log.js";
import { readNetworkAuditLogTool } from "./read-network-audit-log.js";
import { createSchedulerTools } from "./scheduler.js";
import { createSendEmailTool, emailConfigFromEnv } from "./send-email.js";
import { createSendSlackMessageTool, slackConfigFromEnv } from "./send-slack-message.js";
import { createSendTelegramMessageTool, telegramConfigFromEnv } from "./send-telegram-message.js";
import { createSendMatrixMessageTool, matrixConfigFromEnv } from "./send-matrix-message.js";
import { createSendLineMessageTool, lineConfigFromEnv } from "./send-line-message.js";
import { createSendFeishuMessageTool, feishuConfigFromEnv } from "./send-feishu-message.js";
import { createSendTeamsMessageTool, teamsConfigFromEnv } from "./send-teams-message.js";
import { createSendDiscordMessageTool, discordConfigFromEnv } from "./send-discord-message.js";
import { createSendWhatsappMessageTool, whatsappConfigFromEnv } from "./send-whatsapp-message.js";
import { createSendSmsMessageTool, smsConfigFromEnv } from "./send-sms-message.js";
import { createReadNotionPageTool, createWriteNotionPageTool, notionConfigFromEnv } from "./notion.js";
import { createCreateTrelloCardTool, trelloConfigFromEnv } from "./trello.js";
import { createRunAppleScriptTool } from "./applescript.js";
import { createGetSpotifyNowPlayingTool, createControlSpotifyPlaybackTool, spotifyConfigFromEnv } from "./spotify.js";
import { createGetSmartHomeStateTool, createControlSmartHomeDeviceTool, homeAssistantConfigFromEnv } from "./home-assistant.js";
import { createRunRemoteCommandTool } from "./remote-exec.js";
import { createRegisterRemoteHostTool, createRemoveRemoteHostTool, createListRemoteHostsTool, createCheckRemoteHostHealthTool } from "./remote-hosts-tools.js";
import { createRemoteDeployTools } from "./remote-deploy.js";
import { exportBundleTool, installBundleTool, listBundleSnapshotsTool, rollbackBundleTool } from "./claw-bundle-tools.js";
import { createPublishBundleToRegistryTool, createListRegistryBundlesTool, createListRegistryBundleVersionsTool, createInstallBundleFromRegistryTool } from "./claws-registry-tools.js";
import { registryConfigFromEnv } from "../../core/claws-registry.js";
import { createFleetCellTool, listFleetCellsTool, stopFleetCellTool, removeFleetCellTool, createFleetNetworkTool, removeFleetNetworkTool, registerFleetHostTool, removeFleetHostTool, listFleetHostsTool } from "./fleet-tools.js";
import { viewVideoFramesTool } from "./view-video-frames.js";
import { createTranscribeAudioTool, transcribeAudioConfigFromEnv } from "./transcribe-audio.js";
import { listAvailableModelsTool } from "./list-available-models.js";
import { createTmuxTools } from "./tmux.js";
import { mqttPublishTool, mqttSubscribeTool } from "./mqtt.js";
import { coapRequestTool } from "./coap.js";
import { createGpioTools } from "./gpio.js";
import { GpioManager } from "../../gpio/manager.js";
import { isCommandAvailable } from "../../util/command-availability.js";
import { runTestsTool } from "./run-tests.js";
import {
  readDocumentTool,
  writeSpreadsheetTool,
  editSpreadsheetTool,
  mergeSpreadsheetsTool,
  mergePdfTool,
  writeDocumentTool,
  editDocumentTool,
} from "./documents.js";
import { readNotebookTool, editNotebookTool } from "./notebook.js";
import { checkPythonTypesTool } from "./check-python-types.js";
import { createDebugPythonTracebackTool } from "./debug-python.js";
import { askUserTool } from "./ask-user.js";
import { checkTypescriptTypesTool } from "./check-typescript-types.js";
import { createDebugNodeTracebackTool } from "./debug-node.js";
import { lintPythonTool } from "./lint-python.js";
import { resizeImageTool } from "./resize-image.js";
import { queryDatabaseTool } from "./query-database.js";
import { httpRequestTool } from "./http-request.js";
import { waitForPortTool } from "./wait-for-port.js";
import { lintJavascriptTool } from "./lint-javascript.js";
import { createTaskTool } from "./task.js";
import { createWorkflowTools } from "./workflow.js";
import { createBrowserTools } from "./browser.js";
import { createSerialTools } from "./serial.js";
import { createMobileTools } from "./mobile.js";
import { createLiter8Tool } from "./ios-jailbreak.js";
import {
  createGsmFlashTools,
  createMobileReadImeiTool,
  createMobileFrpStatusTool,
  createMobileMdmStatusTool,
  createMobileSimLockStatusTool,
} from "./gsm-flash.js";
import { SerialManager } from "../../serial/manager.js";
import { createListUsbDevicesTool, createRunAdbCommandTool, createRunIosSshCommandTool } from "./usb-devices.js";
import { HOOK_VERIFIER_TYPE } from "../../agents/builtin.js";
import { createBackgroundProcessTools } from "./background-process.js";
import { createTeamBoardTool, withBoardNews, TEAM_BOARD_TOOL_NAME } from "./team-board.js";
import { TeamBoard } from "../../core/team-board.js";
import { BackgroundProcessManager } from "../../core/background-process.js";
import { createPythonReplTool } from "./python-repl.js";
import { PythonReplManager } from "../../core/python-repl.js";
import { createPreviewHtmlTool } from "./preview-html.js";
import { createArtifactTool } from "./create-artifact.js";
import { PreviewServer } from "../../core/preview-server.js";
import { generate3dTool } from "./generate-3d.js";
import { createGenerate2dTool, generate2dConfigFromEnv } from "./generate-2d.js";
import { createGenerateVideoTool, createGenerateMusicTool } from "./generate-media.js";
import { replicateConfigFromEnv } from "../../core/replicate.js";
import { createAnalyzeVideoTool, analyzeVideoConfigFromEnv } from "./analyze-video.js";
import { translateTextTool } from "./translate.js";
import { textToSpeechTool } from "./text-to-speech.js";
import { convertSpreadsheetTool } from "./convert-spreadsheet.js";
import { createConvertToPdfTool } from "./convert-to-pdf.js";
import { convertPdfToImageTool } from "./convert-pdf-to-image.js";
import { splitPdfTool } from "./split-pdf.js";
import { imagesToPdfTool } from "./images-to-pdf.js";
import { ocrImageTool } from "./ocr-image.js";
import { securityScanHeadersTool } from "./security/headers.js";
import { securityScanTlsTool } from "./security/tls.js";
import { securityScanWafTool } from "./security/waf.js";
import { securityScanClickjackingTool } from "./security/clickjacking.js";
import { securityScanSriTool } from "./security/sri.js";
import { securityScanOpenRedirectTool } from "./security/open-redirect.js";
import { securityScanCrlfInjectionTool } from "./security/crlf-injection.js";
import { securityScanSubdomainTakeoverTool } from "./security/subdomain-takeover.js";
import { securityScanEmailSecurityTool } from "./security/email-security.js";
import { securityScanDnsHardeningTool } from "./security/dns-hardening.js";
import { securityScanHostHeaderInjectionTool } from "./security/host-header-injection.js";
import { securityScanCsrfTool } from "./security/csrf.js";
import { securityScanSsrfTool } from "./security/ssrf.js";
import { securityScanXxeTool } from "./security/xxe.js";
import { securityScanLfiTool } from "./security/lfi.js";
import { securityScanReconTool } from "./security/recon.js";
import { securityScanCachePoisoningTool } from "./security/cache-poisoning.js";
import { securityScanIdorTool } from "./security/idor.js";
import { securityScanJwtAuthTool } from "./security/jwt-auth.js";
import { securityScanBflaTool } from "./security/bfla.js";
import { securityScanXssTool } from "./security/xss.js";
import { securityScanInfraExposureTool } from "./security/infra-exposure.js";
import { securityScanPortsTool } from "./security/port-scan.js";
import { createSecurityScanWifiTool } from "./security/wifi-scan.js";
import { createSecurityScanBluetoothTool } from "./security/bluetooth-scan.js";
import { createSecurityStartWifiCaptureTool, createSecurityListWifiCapturesTool } from "./security/wifi-capture.js";
import { createSecurityWifiActiveHandshakeCaptureTool } from "./security/wifi-active-handshake.js";
import { createSecurityAnalyzeBluetoothCaptureTool } from "./security/bluetooth-capture.js";
import { createSecurityBluetoothGattActiveWriteTool } from "./security/bluetooth-gatt-active-write.js";
import { createSecurityRunNmapTool } from "./security/nmap.js";
import { createSecopsAuditTools } from "./security/secops-audit.js";
import { generateGithubActionsWorkflowTool, generateGitlabCiConfigTool } from "./cicd-generate.js";
import { generateNginxConfigTool, createTestNginxConfigTool } from "./nginx-config.js";
import { createSecurityRunMetasploitTool } from "./security/metasploit.js";
import { securityScanParamFuzzingTool } from "./security/param-fuzzing.js";
import { securityScanWebsocketTool } from "./security/websocket.js";
import { securityScanSqliTool } from "./security/sqli.js";
import { securityScanNosqlInjectionTool } from "./security/nosql-injection.js";
import { securityScanSstiTool } from "./security/ssti.js";
import { securityScanCommandInjectionTool } from "./security/command-injection.js";
import { securityScanLdapInjectionTool } from "./security/ldap-injection.js";
import { securityScanDiscoveryTool } from "./security/discovery.js";
import { securityScanSecretsTool } from "./security/secrets.js";
import { securityScanStorageTool } from "./security/storage.js";
import { securityScanAccountCreationTool } from "./security/account-creation.js";
import { securityScanCrawlerTool } from "./security/crawler.js";
import { createPromptInjectionScanTool } from "./security/prompt-injection.js";
import { createPiiLeakageScanTool } from "./security/pii-leakage.js";
import { createExcessiveAgencyScanTool } from "./security/excessive-agency.js";
import { createSystemPromptLeakScanTool } from "./security/system-prompt-leak.js";
import { createJailbreakScanTool } from "./security/jailbreak.js";
import type { SubagentType } from "../../agents/loader.js";

/** Stateless builtins — no shared instance state, safe to register in any order. */
export function registerBuiltins(registry: ToolRegistry, opts?: { sandbox?: SandboxConfig; config?: FinanfaConfig }): void {
  registry.register(readFileTool);
  registry.register(writeFileTool);
  registry.register(editFileTool);
  registry.register(multiEditFileTool);
  registry.register(globTool);
  registry.register(repoMapTool);
  // Pure file I/O, no external binary dependency — always registered, unlike
  // the isCommandAvailable-gated CLI wrappers below.
  registry.register(readEnvFileTool);
  registry.register(setEnvValueTool);
  registry.register(listEnvFilesTool);
  // Always registered too — git/npm absence is gated gracefully inside the
  // handler itself (skipped/failed findings), not via isCommandAvailable.
  for (const tool of createDoctorTools()) registry.register(tool);
  // Optional external-CLI wrappers: only registered when the underlying
  // binary is actually installed — otherwise the model would see a tool
  // that can never work on this machine and waste a turn discovering
  // that at call time instead of the tool simply not being offered.
  if (isCommandAvailable("mydevops")) registry.register(createMydevopsTool());
  if (isCommandAvailable("claude")) registry.register(createDelegateToClaudeCodeTool());
  if (isCommandAvailable("codex")) registry.register(createDelegateToCodexTool());
  if (isCommandAvailable("op")) registry.register(createRead1PasswordSecretTool());
  if (isCommandAvailable("vault")) registry.register(createReadVaultSecretTool());
  const [esptoolTool, avrdudeTool] = createFirmwareFlashTools();
  if (isCommandAvailable("esptool")) registry.register(esptoolTool!);
  if (isCommandAvailable("avrdude")) registry.register(avrdudeTool!);
  const [arduinoCliTool, platformioTool] = createEmbeddedDevTools();
  if (isCommandAvailable("arduino-cli")) registry.register(arduinoCliTool!);
  if (isCommandAvailable("pio")) registry.register(platformioTool!);
  const [dockerTool, kubectlTool] = createContainerTools();
  if (isCommandAvailable("docker")) {
    registry.register(dockerTool!);
    registry.register(createFleetCellTool);
    registry.register(listFleetCellsTool);
    registry.register(stopFleetCellTool);
    registry.register(removeFleetCellTool);
    registry.register(createFleetNetworkTool);
    registry.register(removeFleetNetworkTool);
    registry.register(registerFleetHostTool);
    registry.register(removeFleetHostTool);
    registry.register(listFleetHostsTool);
    registry.register(createDockerRegistryLoginTool());
    for (const tool of createMonitoringStackTools()) registry.register(tool);
  }
  if (isCommandAvailable("kubectl")) registry.register(kubectlTool!);
  if (isCommandAvailable("argocd")) for (const tool of createArgocdTools()) registry.register(tool);
  if (isCommandAvailable("terraform")) for (const tool of createTerraformTools()) registry.register(tool);
  if (isCommandAvailable("docker") || isCommandAvailable("docker-compose")) {
    registry.register(createDockerComposeUpDownTool());
    registry.register(createDockerComposeStatusTool());
  }
  registry.register(createListUsbDevicesTool());
  if (isCommandAvailable("adb")) {
    registry.register(createRunAdbCommandTool());
    for (const tool of createMobileTools()) registry.register(tool);
    registry.register(createMobileReadImeiTool("adb"));
    registry.register(createMobileFrpStatusTool("adb"));
    registry.register(createMobileMdmStatusTool("adb"));
    registry.register(createMobileSimLockStatusTool("adb"));
  }
  if (isCommandAvailable("iproxy")) registry.register(createRunIosSshCommandTool());
  const [fastbootTool, edlTool, mtkTool, heimdallTool, miunlockTool] = createGsmFlashTools();
  if (isCommandAvailable("fastboot")) registry.register(fastbootTool!);
  if (isCommandAvailable("edl")) registry.register(edlTool!);
  if (isCommandAvailable("mtk")) registry.register(mtkTool!);
  if (isCommandAvailable("heimdall")) registry.register(heimdallTool!);
  if (isCommandAvailable("miunlock")) registry.register(miunlockTool!);
  if (isCommandAvailable("liter8")) registry.register(createLiter8Tool());
  registry.register(mqttPublishTool);
  registry.register(mqttSubscribeTool);
  registry.register(coapRequestTool);
  for (const tool of createGpioTools(new GpioManager())) registry.register(tool);
  registry.register(createRecallSessionsTool(embeddingsConfigFromEnv()));
  registry.register(readTracesTool);
  registry.register(readAuditLogTool);
  registry.register(readNetworkAuditLogTool);
  for (const tool of createSchedulerTools()) registry.register(tool);
  registry.register(createSendEmailTool(emailConfigFromEnv()));
  registry.register(createSendSlackMessageTool(slackConfigFromEnv()));
  registry.register(createSendTelegramMessageTool(telegramConfigFromEnv()));
  registry.register(createSendMatrixMessageTool(matrixConfigFromEnv()));
  registry.register(createSendLineMessageTool(lineConfigFromEnv()));
  registry.register(createSendFeishuMessageTool(feishuConfigFromEnv()));
  registry.register(createSendTeamsMessageTool(teamsConfigFromEnv()));
  registry.register(createSendDiscordMessageTool(discordConfigFromEnv()));
  registry.register(createSendWhatsappMessageTool(whatsappConfigFromEnv()));
  registry.register(createSendSmsMessageTool(smsConfigFromEnv()));
  const notionConfig = notionConfigFromEnv();
  registry.register(createReadNotionPageTool(notionConfig));
  registry.register(createWriteNotionPageTool(notionConfig));
  registry.register(createCreateTrelloCardTool(trelloConfigFromEnv()));
  if (process.platform === "darwin") registry.register(createRunAppleScriptTool());
  const spotifyConfig = spotifyConfigFromEnv();
  registry.register(createGetSpotifyNowPlayingTool(spotifyConfig));
  registry.register(createControlSpotifyPlaybackTool(spotifyConfig));
  const homeAssistantConfig = homeAssistantConfigFromEnv();
  registry.register(createGetSmartHomeStateTool(homeAssistantConfig));
  registry.register(createControlSmartHomeDeviceTool(homeAssistantConfig));
  if (isCommandAvailable("ssh")) {
    registry.register(createRunRemoteCommandTool());
    registry.register(createRegisterRemoteHostTool());
    registry.register(createRemoveRemoteHostTool());
    registry.register(createListRemoteHostsTool());
    registry.register(createCheckRemoteHostHealthTool());
  }
  if (isCommandAvailable("ssh") && isCommandAvailable("rsync")) {
    for (const tool of createRemoteDeployTools()) registry.register(tool);
  }
  registry.register(exportBundleTool);
  registry.register(installBundleTool);
  registry.register(listBundleSnapshotsTool);
  registry.register(rollbackBundleTool);
  const clawsRegistryConfig = registryConfigFromEnv();
  registry.register(createPublishBundleToRegistryTool(clawsRegistryConfig));
  registry.register(createListRegistryBundlesTool(clawsRegistryConfig));
  registry.register(createListRegistryBundleVersionsTool(clawsRegistryConfig));
  registry.register(createInstallBundleFromRegistryTool(clawsRegistryConfig));
  if (isCommandAvailable("ffmpeg") && isCommandAvailable("ffprobe")) registry.register(viewVideoFramesTool);
  registry.register(createAnalyzeVideoTool(analyzeVideoConfigFromEnv()));
  registry.register(createTranscribeAudioTool(transcribeAudioConfigFromEnv()));
  registry.register(listAvailableModelsTool);
  if (isCommandAvailable("tmux")) for (const tool of createTmuxTools()) registry.register(tool);
  registry.register(grepTool);
  registry.register(createBashTool(opts?.sandbox));
  registry.register(webSearchTool);
  registry.register(webFetchTool);
  registry.register(todoWriteTool);
  registry.register(exitPlanModeTool);
  registry.register(viewImageTool);
  registry.register(runTestsTool);
  registry.register(readDocumentTool);
  registry.register(writeSpreadsheetTool);
  registry.register(editSpreadsheetTool);
  registry.register(mergeSpreadsheetsTool);
  registry.register(mergePdfTool);
  registry.register(writeDocumentTool);
  registry.register(editDocumentTool);
  registry.register(readNotebookTool);
  registry.register(editNotebookTool);
  registry.register(checkPythonTypesTool);
  registry.register(createDebugPythonTracebackTool());
  registry.register(askUserTool);
  registry.register(checkTypescriptTypesTool);
  registry.register(createDebugNodeTracebackTool());
  registry.register(lintPythonTool);
  registry.register(resizeImageTool);
  registry.register(queryDatabaseTool);
  registry.register(httpRequestTool);
  registry.register(lintJavascriptTool);
  registry.register(waitForPortTool);
  registry.register(generate3dTool);
  registry.register(createGenerate2dTool(generate2dConfigFromEnv()));
  const replicateConfig = replicateConfigFromEnv();
  registry.register(createGenerateVideoTool(replicateConfig));
  registry.register(createGenerateMusicTool(replicateConfig));
  registry.register(translateTextTool);
  registry.register(textToSpeechTool);
  registry.register(convertSpreadsheetTool);
  registry.register(convertPdfToImageTool);
  registry.register(splitPdfTool);
  registry.register(imagesToPdfTool);
  registry.register(ocrImageTool);
  registry.register(securityScanHeadersTool);
  registry.register(securityScanTlsTool);
  registry.register(securityScanWafTool);
  registry.register(securityScanClickjackingTool);
  registry.register(securityScanSriTool);
  registry.register(securityScanOpenRedirectTool);
  registry.register(securityScanCrlfInjectionTool);
  registry.register(securityScanSubdomainTakeoverTool);
  registry.register(securityScanEmailSecurityTool);
  registry.register(securityScanDnsHardeningTool);
  registry.register(securityScanHostHeaderInjectionTool);
  registry.register(securityScanCsrfTool);
  registry.register(securityScanSsrfTool);
  registry.register(securityScanXxeTool);
  registry.register(securityScanLfiTool);
  registry.register(securityScanReconTool);
  registry.register(securityScanCachePoisoningTool);
  registry.register(securityScanIdorTool);
  registry.register(securityScanJwtAuthTool);
  registry.register(securityScanBflaTool);
  registry.register(securityScanXssTool);
  registry.register(securityScanInfraExposureTool);
  registry.register(securityScanPortsTool);
  registry.register(createSecurityScanWifiTool());
  registry.register(createSecurityScanBluetoothTool());
  registry.register(createSecurityStartWifiCaptureTool());
  registry.register(createSecurityListWifiCapturesTool());
  registry.register(createSecurityWifiActiveHandshakeCaptureTool());
  registry.register(createSecurityAnalyzeBluetoothCaptureTool());
  registry.register(createSecurityBluetoothGattActiveWriteTool());
  if (isCommandAvailable("nmap")) registry.register(createSecurityRunNmapTool());
  if (isCommandAvailable("msfconsole")) registry.register(createSecurityRunMetasploitTool());
  registry.register(securityScanParamFuzzingTool);
  registry.register(securityScanWebsocketTool);
  registry.register(securityScanSqliTool);
  registry.register(securityScanNosqlInjectionTool);
  registry.register(securityScanSstiTool);
  registry.register(securityScanCommandInjectionTool);
  registry.register(securityScanLdapInjectionTool);
  registry.register(securityScanDiscoveryTool);
  registry.register(securityScanSecretsTool);
  registry.register(securityScanStorageTool);
  registry.register(securityScanAccountCreationTool);
  registry.register(securityScanCrawlerTool);
  for (const tool of createSecopsAuditTools()) registry.register(tool);
  registry.register(generateGithubActionsWorkflowTool);
  registry.register(generateGitlabCiConfigTool);
  registry.register(generateNginxConfigTool);
  if (isCommandAvailable("nginx")) registry.register(createTestNginxConfigTool());
  for (const tool of gitTools) registry.register(tool);
  registry.register(gitWorktree);
  for (const tool of createRagTools(opts?.config ?? {})) registry.register(tool);
}

export interface StatefulToolDeps {
  provider: LlmProvider;
  permissions: PermissionManager;
  ui: UIAdapter;
  model: string;
  cwd: string;
  browser: BrowserManager;
  designContract: string;
  /** The session's real system prompt — used by the LLM self-red-team tools (security_scan_prompt_injection/system_prompt_leak/jailbreak) to test what THIS agent actually does, not a stand-in. */
  systemPrompt: string;
  /** Custom subagent types (see agents/loader.ts), selectable by the task tool's agentType input. */
  agentTypes?: SubagentType[];
  /** The session's own board (AgentSession.teamBoard) — shared with its sub-agents and persisted/resumed with it. Falls back to a fresh, unpersisted one if omitted. */
  teamBoard?: TeamBoard;
}

/**
 * Builtins that need a shared manager instance (task delegation needs the
 * registry itself; browser/background-process/python-repl/preview_html each
 * own a long-lived resource reused across calls in the session). Kept
 * separate from registerBuiltins so that function stays a flat list with no
 * constructor arguments — but both are called together from cli.ts, and
 * this is the single place that shows the full builtin tool surface.
 */
export function registerStatefulBuiltins(registry: ToolRegistry, deps: StatefulToolDeps): void {
  // The "hook-verifier" type must exist whatever the entry point passed, or an agent hook's sub-agent would fall back to the full toolset.
  const agentTypes = deps.agentTypes?.some((a) => a.name === HOOK_VERIFIER_TYPE.name) ? deps.agentTypes : [...(deps.agentTypes ?? []), HOOK_VERIFIER_TYPE];
  const teamBoard = deps.teamBoard ?? new TeamBoard();
  const taskTool = createTaskTool({ ...deps, agentTypes, tools: registry, board: teamBoard });
  registry.register(taskTool);
  registry.register(createTeamBoardTool(teamBoard, "lead"));
  // "agent" hooks run a read-only sub-agent through the same machinery as the task tool.
  deps.permissions.setHookAgentRunner(async (prompt, timeoutMs) => {
    const result = await taskTool.handler(
      { prompt, description: "hook check", agentType: "hook-verifier" },
      { cwd: deps.cwd, sessionId: "hook-agent", signal: AbortSignal.timeout(timeoutMs) },
    );
    return result.content;
  });
  for (const tool of createWorkflowTools({ ...deps, tools: registry })) registry.register(tool);
  const redteamDeps = { provider: deps.provider, model: deps.model, systemPrompt: deps.systemPrompt };
  registry.register(createPromptInjectionScanTool(redteamDeps));
  registry.register(createSystemPromptLeakScanTool(redteamDeps));
  registry.register(createJailbreakScanTool(redteamDeps));
  registry.register(createPiiLeakageScanTool(redteamDeps));
  registry.register(createExcessiveAgencyScanTool(redteamDeps));
  for (const tool of createBrowserTools(deps.browser)) registry.register(tool);
  for (const tool of createSerialTools(new SerialManager())) registry.register(tool);
  for (const tool of createBackgroundProcessTools(new BackgroundProcessManager())) registry.register(tool);
  registry.register(createPythonReplTool(new PythonReplManager()));
  // Shared between the two so a preview_html-opened file and a
  // create_artifact-opened file are served from the same origin/port.
  const previewServer = new PreviewServer();
  registry.register(createPreviewHtmlTool(previewServer));
  registry.register(createArtifactTool(previewServer, deps.designContract));
  registry.register(createConvertToPdfTool(deps.browser));
  // Every other tool's result also carries what's new on the board since
  // "lead" last looked — see withBoardNews's own doc comment. Last, so it
  // wraps every tool registered above (and by registerBuiltins/plugins/MCP,
  // already registered by the time this function runs).
  for (const tool of registry.list()) {
    if (tool.name === "task" || tool.name === TEAM_BOARD_TOOL_NAME) continue;
    registry.replace(withBoardNews(tool, teamBoard, "lead"));
  }
}
