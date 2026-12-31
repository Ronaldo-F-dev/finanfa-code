import React, { useEffect, useMemo, useState } from "react";
import { Box, Static, Text, useInput } from "ink";
import TextInput from "ink-text-input";
import Spinner from "ink-spinner";
import type { UiStore } from "./store.js";
import { LogLine } from "./components/LogLine.js";
import { RenderedMarkdown } from "./components/RenderedMarkdown.js";
import { StatusBar } from "./components/StatusBar.js";
import { CommandSuggestions } from "./components/CommandSuggestions.js";
import { FileSuggestions } from "./components/FileSuggestions.js";
import { rankFiles } from "@finanfa/core/src/util/file-mentions.js";
import { applyMention, findMention } from "@finanfa/core/src/util/mention-text.js";
import { ConfirmPrompt } from "./components/ConfirmPrompt.js";

export function App({
  store,
  onSubmit,
  listFiles,
}: {
  store: UiStore;
  onSubmit: (value: string) => void;
  /** The files an "@" mention can point at; without it there is no file list. */
  listFiles?: () => Promise<string[]>;
}) {
  const [, forceRender] = useState(0);
  const [input, setInput] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  // ink-text-input keeps its cursor where it was when the value is replaced
  // from outside; remounting it is what puts the cursor at the end.
  const [inputKey, setInputKey] = useState(0);
  const [files, setFiles] = useState<string[]>([]);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const handler = () => forceRender((n) => n + 1);
    store.on("change", handler);
    return () => {
      store.off("change", handler);
    };
  }, [store]);

  // Ticks the elapsed-time display on the busy spinner once a second — the
  // store itself only emits "change" when something actually happens
  // (a delta, a tool call starting), so without this a long silent stretch
  // (a slow local model composing a big response) renders the exact same
  // "thinking..." forever, indistinguishable from a hung process.
  useEffect(() => {
    if (!store.busy) return;
    const interval = setInterval(() => forceRender((n) => n + 1), 1000);
    return () => clearInterval(interval);
  }, [store.busy]);

  const isChatInput = (store.prompt?.kind ?? "input") === "input";
  const suggestions = useMemo(() => {
    if (!isChatInput || !input.startsWith("/")) return [];
    const query = input.slice(1).toLowerCase();
    return store.commands.filter((c) => c.name.toLowerCase().startsWith(query));
  }, [isChatInput, input, store.commands]);

  const mention = isChatInput ? findMention(input) : undefined;
  const mentioning = mention !== undefined;

  // Listed again for each new mention, so a file created meanwhile shows up.
  useEffect(() => {
    if (!mentioning || !listFiles) return;
    let cancelled = false;
    listFiles().then(
      (listed) => !cancelled && setFiles(listed),
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [mentioning, listFiles]);

  const fileSuggestions = useMemo(
    () => (mention && !dismissed ? rankFiles(files, mention.query) : []),
    [mention?.query, mentioning, dismissed, files],
  );

  const count = fileSuggestions.length || suggestions.length;
  const clampedIndex = Math.min(selectedIndex, Math.max(0, count - 1));

  // Ink's raw mode swallows the terminal's own Ctrl+C -> SIGINT handling, so
  // we translate it back into a real signal ourselves — this lets cli.ts's
  // process.on("SIGINT", ...) shutdown handler run the same way it does for
  // the readline UI (persist the session, close MCP connections, exit).
  useInput((keyInput, key) => {
    if (key.ctrl && keyInput === "c") {
      process.kill(process.pid, "SIGINT");
    }
  });

  useInput(
    (_char, key) => {
      if (key.escape) {
        setDismissed(true);
        return;
      }
      if (key.tab) {
        if (mention && fileSuggestions.length > 0) {
          replaceInput(applyMention(input, mention, fileSuggestions[clampedIndex]!));
          return;
        }
        const chosen = suggestions[clampedIndex];
        if (chosen) replaceInput(`/${chosen.name} `);
        return;
      }
      if (key.upArrow) {
        setSelectedIndex((i) => Math.max(0, i - 1));
        return;
      }
      if (key.downArrow) {
        setSelectedIndex((i) => Math.min(count - 1, i + 1));
      }
    },
    { isActive: count > 0 },
  );

  function handleChange(value: string): void {
    setInput(value);
    setSelectedIndex(0);
    setDismissed(false);
  }

  function replaceInput(value: string): void {
    handleChange(value);
    setInputKey((n) => n + 1);
  }

  const showPromptLabel = store.prompt?.kind === "confirm" && store.prompt.text.trim().length > 0;

  return (
    <Box flexDirection="column">
      <Static items={store.log}>
        {(item, i) => <LogLine key={i} item={item} />}
      </Static>

      {store.thinkingStreaming.length > 0 && (
        <Text dimColor italic>
          {store.thinkingStreaming}
        </Text>
      )}

      {store.streaming.length > 0 && <RenderedMarkdown text={store.streaming} />}

      {store.busy && (
        <Text color="cyan" bold>
          <Spinner type="dots" />
          {" "}{store.busyLabel ?? "working"}...
          {store.busySince !== undefined && ` ${Math.floor((Date.now() - store.busySince) / 1000)}s`}
        </Text>
      )}

      <Box marginTop={1} flexDirection="column">
        {showPromptLabel && <ConfirmPrompt text={store.prompt!.text} />}
        <Box>
          <Text color="cyan">{"> "}</Text>
          <TextInput
            key={inputKey}
            value={input}
            onChange={handleChange}
            onSubmit={(value) => {
              // Enter picks the highlighted file; a second Enter sends.
              if (mention && fileSuggestions.length > 0) {
                replaceInput(applyMention(value, mention, fileSuggestions[clampedIndex]!));
                return;
              }
              // Real reported bug: arrowing to a highlighted suggestion and
              // pressing Enter submitted the raw typed text ("/") instead of
              // the highlighted command — only Tab (above) actually applied
              // a suggestion; Enter went straight to ink-text-input's own
              // onSubmit with whatever was literally typed, ignoring
              // selectedIndex entirely. While a suggestion list is showing,
              // Enter now submits the highlighted one, same as Tab already
              // does — this is what a user arrowing through a dropdown
              // expects either key to do.
              const chosen = suggestions.length > 0 ? suggestions[clampedIndex] : undefined;
              setInput("");
              setSelectedIndex(0);
              onSubmit(chosen ? `/${chosen.name}` : value);
            }}
          />
        </Box>
        <FileSuggestions files={fileSuggestions} selectedIndex={clampedIndex} />
        <CommandSuggestions suggestions={suggestions} selectedIndex={clampedIndex} />
      </Box>

      <StatusBar status={store.status} />
    </Box>
  );
}
