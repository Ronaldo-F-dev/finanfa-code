import { rateLimit } from "express-rate-limit";

/** High enough for a busy web UI or a burst of channel webhooks, low enough to stop a flood. */
const DEFAULT_REQUESTS_PER_MINUTE = 1000;

/**
 * One request budget per client address, shared by every route. Login attempts
 * have their own, much stricter limit (see login-rate-limiter.ts).
 * Behind a tunnel or reverse proxy every client shares one address, and so one
 * budget: FINANFA_RATE_LIMIT_PER_MINUTE raises it.
 */
export function createRequestLimiter(env: NodeJS.ProcessEnv = process.env) {
  const configured = Number(env.FINANFA_RATE_LIMIT_PER_MINUTE);
  return rateLimit({
    windowMs: 60_000,
    limit: Number.isInteger(configured) && configured > 0 ? configured : DEFAULT_REQUESTS_PER_MINUTE,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many requests. Try again in a minute." },
    // A tunnel sends X-Forwarded-For, which this server deliberately doesn't trust.
    validate: { xForwardedForHeader: false },
  });
}
