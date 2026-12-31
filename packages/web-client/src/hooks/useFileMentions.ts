import { useEffect, useState, type KeyboardEvent } from "react";
// A relative import: this module has no Node dependency, so it bundles for the browser.
import { applyMention, findMention } from "../../../core/src/util/mention-text.js";

/** The "@file" suggestions for a composer: what to list, and which keys it takes over. */
export function useFileMentions(input: string, setInput: (value: string) => void, projectId: string | undefined) {
  const mention = findMention(input);
  const query = mention?.query;
  const [files, setFiles] = useState<string[]>([]);
  const [highlighted, setHighlighted] = useState(0);
  // The input the list was closed on with Escape; typing anything reopens it.
  const [dismissed, setDismissed] = useState<string>();

  useEffect(() => {
    setHighlighted(0);
    if (query === undefined) {
      setFiles([]);
      return;
    }
    const controller = new AbortController();
    const params = new URLSearchParams({ q: query });
    if (projectId) params.set("project", projectId);
    fetch(`/api/files?${params}`, { signal: controller.signal })
      .then((res) => res.json() as Promise<{ files?: string[] }>)
      .then((body) => setFiles(body.files ?? []))
      .catch(() => {});
    return () => controller.abort();
  }, [query, projectId]);

  const shown = mention && dismissed !== input ? files : [];
  const selected = Math.min(highlighted, Math.max(0, shown.length - 1));

  function pick(file: string): void {
    if (mention) setInput(applyMention(input, mention, file));
  }

  /** True when the key was used by the list, so the composer must ignore it. */
  function onKeyDown(event: KeyboardEvent): boolean {
    if (shown.length === 0) return false;
    if (event.key === "ArrowDown") setHighlighted(Math.min(shown.length - 1, selected + 1));
    else if (event.key === "ArrowUp") setHighlighted(Math.max(0, selected - 1));
    else if (event.key === "Escape") setDismissed(input);
    else if (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey)) pick(shown[selected]!);
    else return false;
    event.preventDefault();
    return true;
  }

  return { files: shown, selected, pick, onKeyDown };
}
