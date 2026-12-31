// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useState, type KeyboardEvent } from "react";
import { useFileMentions } from "../src/hooks/useFileMentions.js";

const key = (name: string, shiftKey = false) => ({ key: name, shiftKey, preventDefault: vi.fn() }) as unknown as KeyboardEvent;

function setup(initial: string, projectId?: string) {
  return renderHook(() => {
    const [input, setInput] = useState(initial);
    return { input, setInput, mentions: useFileMentions(input, setInput, projectId) };
  });
}

describe("useFileMentions", () => {
  const fetchMock = vi.fn(async (_url: string) => ({ json: async () => ({ files: ["src/app.ts", "src/loop.ts"] }) }));

  beforeEach(() => vi.stubGlobal("fetch", fetchMock));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    fetchMock.mockClear();
  });

  it("searches the current project for what follows the @", async () => {
    const { result } = setup("explain @src", "p1");

    await waitFor(() => expect(result.current.mentions.files).toHaveLength(2));
    expect(fetchMock.mock.calls[0]![0]).toBe("/api/files?q=src&project=p1");
  });

  it("does not search without a mention, and leaves the keys alone", () => {
    const { result } = setup("hello");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current.mentions.onKeyDown(key("Enter"))).toBe(false);
  });

  it("inserts the highlighted file on Enter", async () => {
    const { result } = setup("explain @src");
    await waitFor(() => expect(result.current.mentions.files).toHaveLength(2));

    act(() => void result.current.mentions.onKeyDown(key("ArrowDown")));
    act(() => void result.current.mentions.onKeyDown(key("Enter")));

    expect(result.current.input).toBe("explain @src/loop.ts ");
    expect(result.current.mentions.files).toEqual([]);
  });

  it("leaves Shift+Enter to the composer", async () => {
    const { result } = setup("@src");
    await waitFor(() => expect(result.current.mentions.files).toHaveLength(2));

    expect(result.current.mentions.onKeyDown(key("Enter", true))).toBe(false);
  });

  it("closes on Escape until the input changes", async () => {
    const { result } = setup("@src");
    await waitFor(() => expect(result.current.mentions.files).toHaveLength(2));

    act(() => void result.current.mentions.onKeyDown(key("Escape")));
    expect(result.current.mentions.files).toEqual([]);

    act(() => result.current.setInput("@src/"));
    await waitFor(() => expect(result.current.mentions.files).toHaveLength(2));
  });
});
