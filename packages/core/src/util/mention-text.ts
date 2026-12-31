// No Node imports here: the web UI bundles this file for the browser.

export interface Mention {
  /** Index of the "@" in the input. */
  start: number;
  query: string;
}

/** The mention being typed at the end of the input. An "@" inside a word (an email address) is not one. */
export function findMention(input: string): Mention | undefined {
  const match = /(?<!\S)@([^\s@]*)$/.exec(input);
  return match ? { start: match.index, query: match[1]! } : undefined;
}

/** Replaces the mention with the chosen path, quoted if it holds spaces, ready for the next word. */
export function applyMention(input: string, mention: Mention, file: string): string {
  const reference = /\s/.test(file) ? `@"${file}"` : `@${file}`;
  return `${input.slice(0, mention.start)}${reference} `;
}
