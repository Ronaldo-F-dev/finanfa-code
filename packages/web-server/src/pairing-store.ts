import { randomInt } from "node:crypto";

// Short-lived, single-use codes that let a new device claim a real
// session token without typing a password — the user generates one from
// an already-logged-in browser (POST /api/pairing/start), shows it (as a
// QR code, in a later PR) to the new device, which redeems it (POST
// /api/pairing/claim). The code itself is the only secret in play: the
// act of generating and displaying it on the already-authenticated
// device IS the approval, so there's no separate admin-approval step.
// In-memory only, like LoginRateLimiter — a restart invalidating any
// code mid-flight (a 2-minute window) is an acceptable tradeoff for a
// single-process deployment.
const PAIRING_CODE_TTL_MS = 2 * 60 * 1000;
const CODE_LENGTH = 8;
// Excludes visually ambiguous characters (0/O, 1/I) since a user might
// need to type this by hand as a fallback to scanning a QR.
const CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

interface PairingEntry {
  user: string;
  expiresAt: number;
}

function generateCode(): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

export class PairingStore {
  private readonly codes = new Map<string, PairingEntry>();

  start(user: string, ttlMs = PAIRING_CODE_TTL_MS): { code: string; expiresAt: number } {
    this.pruneExpired();
    const code = generateCode();
    const expiresAt = Date.now() + ttlMs;
    this.codes.set(code, { user, expiresAt });
    return { code, expiresAt };
  }

  /** Consumes the code if it's valid and unexpired — single-use, so a claimed or expired code never works a second time. Returns the user it was issued for, or undefined. */
  claim(code: string): string | undefined {
    this.pruneExpired();
    const normalized = code.trim().toUpperCase();
    const entry = this.codes.get(normalized);
    if (!entry) return undefined;
    this.codes.delete(normalized);
    return entry.user;
  }

  private pruneExpired(now = Date.now()): void {
    for (const [code, entry] of this.codes) {
      if (entry.expiresAt <= now) this.codes.delete(code);
    }
  }
}
