import { describe, expect, it } from "vitest";
import { applyMention, findMention } from "../../src/util/mention-text.js";

describe("findMention / applyMention", () => {
  it("finds the mention being typed", () => {
    expect(findMention("@")).toEqual({ start: 0, query: "" });
    expect(findMention("explain @src/ap")).toEqual({ start: 8, query: "src/ap" });
  });

  it("ignores email addresses and finished mentions", () => {
    expect(findMention("write to me@example.com")).toBeUndefined();
    expect(findMention("explain @src/app.ts ")).toBeUndefined();
  });

  it("replaces the mention with the path, quoting one with spaces", () => {
    const mention = findMention("read @no")!;
    expect(applyMention("read @no", mention, "notes.md")).toBe("read @notes.md ");
    expect(applyMention("read @no", mention, "my notes.md")).toBe('read @"my notes.md" ');
  });
});
