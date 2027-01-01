import { vi } from "vitest";
import type { UIAdapter } from "../../src/ui/adapter.js";

const METHODS = ["writeAssistantDelta", "endAssistantMessage", "writeBanner", "writeSystem", "writeError", "setStatus", "getStatus", "setCommands", "setBusy", "askUser", "close"] as const;

/** A UI that records every call and shows nothing. */
export function makeStubUi(): UIAdapter {
  return Object.fromEntries(METHODS.map((name) => [name, vi.fn()])) as unknown as UIAdapter;
}
