import path from "node:path";

export class UnsafeIdError extends Error {}

/**
 * `<dir>/<id>.json`, for an id that may come from a request or from the model.
 * Refuses one containing a path separator, which would reach a file outside
 * `dir`. Any other character is allowed: channel sessions use ids such as
 * "whatsapp:+2290000000" or "matrix:!room:server".
 */
export function jsonFileIn(dir: string, id: string): string {
  // The backslash is checked apart: posix basename doesn't treat it as a separator.
  if (path.basename(id) !== id || id.includes("\\")) throw new UnsafeIdError(`Invalid id "${id}".`);
  return path.join(dir, `${id}.json`);
}
