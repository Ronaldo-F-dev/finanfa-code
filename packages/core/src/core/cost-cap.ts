import { hasKnownPrice } from "./pricing.js";
import type { AgentSession } from "./session.js";

const WARNING_RATIO = 0.8;

/**
 * Checked before each model call. Returns the message to stop on once the
 * session has spent its limit; otherwise warns, once per session, when the
 * limit is close or can't be applied. The call that crosses the limit has
 * already been paid for, so the total can end slightly above it.
 */
export function checkCostCap(session: AgentSession, model: string, cap: number | undefined, warn: (message: string) => void): string | undefined {
  if (cap === undefined) return undefined;
  if (session.costUsd >= cap) {
    return (
      `(stopped: this session has spent $${session.costUsd.toFixed(2)}, its limit is $${cap.toFixed(2)}. ` +
      "Raise maxSessionCostUsd in the config, or start a new session)"
    );
  }
  if (!hasKnownPrice(model) && !session.costWarnings.has("unpriced")) {
    session.costWarnings.add("unpriced");
    warn(`(the spending limit doesn't cover ${model}: its price is unknown, so its calls count as $0)`);
  }
  if (session.costUsd >= cap * WARNING_RATIO && !session.costWarnings.has("close")) {
    session.costWarnings.add("close");
    warn(`(this session has spent $${session.costUsd.toFixed(2)} of its $${cap.toFixed(2)} limit)`);
  }
  return undefined;
}
