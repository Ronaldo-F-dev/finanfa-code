import type { ToolDefinition, ToolResult } from "../../core/types.js";
import { adbFailure, invalidSerial, runAdb, SERIAL_PROPERTY } from "./mobile.js";

// Acting on an Android device: tap, swipe, type and press keys. All of it
// goes through `adb shell input`, and asks first: on a real phone a tap can
// send a message or buy something.

const DEFAULT_SWIPE_MS = 300;
const MAX_GESTURE_MS = 10_000;
const MAX_TYPED_CHARS = 2_000;

/** The keys worth pressing in an app. A closed list: `input keyevent` silently ignores a name it doesn't know. */
const KEYS: Record<string, string> = {
  back: "KEYCODE_BACK",
  home: "KEYCODE_HOME",
  recent_apps: "KEYCODE_APP_SWITCH",
  enter: "KEYCODE_ENTER",
  tab: "KEYCODE_TAB",
  delete: "KEYCODE_DEL",
};

const POINT = { type: "integer", description: "Pixels, as reported by mobile_ui" } as const;

function isPixel(value: unknown): boolean {
  return Number.isInteger(value) && (value as number) >= 0;
}

/** Runs `input …` on the device. `input` prints its failures, and doesn't always exit with an error. */
export async function sendInput(adbBin: string, serial: string, args: string[], signal: AbortSignal): Promise<ToolResult | undefined> {
  const result = await runAdb(adbBin, ["-s", serial, "shell", "input", ...args], signal);
  const printed = `${result.stdout.toString()}${result.stderr}`.trim();
  return result.ok && !printed ? undefined : adbFailure("act on the device", result);
}

interface TapInput {
  serial: string;
  x: number;
  y: number;
  hold_ms?: number;
}

function createMobileTapTool(adbBin: string): ToolDefinition<TapInput> {
  return {
    name: "mobile_tap",
    description:
      "Tap a point of an Android screen, or long-press it with hold_ms. Take the coordinates from mobile_ui; " +
      "those read off a scaled screenshot must be scaled back to the screen's size first.",
    riskLevel: "ask",
    inputSchema: {
      type: "object",
      properties: { serial: SERIAL_PROPERTY, x: POINT, y: POINT, hold_ms: { type: "integer", description: "Long-press for this long" } },
      required: ["serial", "x", "y"],
    },
    riskKey: (input) => input.serial,
    describeCall: (input) => `${input.hold_ms ? "long-press" : "tap"} (${input.x},${input.y}) on ${input.serial}`,
    async handler(input, ctx) {
      const refused = invalidSerial(input.serial);
      if (refused) return refused;
      const hold = input.hold_ms ?? 0;
      if (![input.x, input.y, hold].every(isPixel) || hold > MAX_GESTURE_MS) {
        return { content: `x, y and hold_ms must be whole positive numbers, hold_ms at most ${MAX_GESTURE_MS}.`, isError: true };
      }
      const point = [String(input.x), String(input.y)];
      // A long press is a swipe that doesn't move.
      const args = hold > 0 ? ["swipe", ...point, ...point, String(hold)] : ["tap", ...point];
      const failed = await sendInput(adbBin, input.serial, args, ctx.signal);
      return failed ?? { content: `Tapped (${input.x},${input.y}). Use mobile_ui to see the result.`, isError: false };
    },
  };
}

interface SwipeInput {
  serial: string;
  from_x: number;
  from_y: number;
  to_x: number;
  to_y: number;
  duration_ms?: number;
}

function createMobileSwipeTool(adbBin: string): ToolDefinition<SwipeInput> {
  return {
    name: "mobile_swipe",
    description: "Swipe on an Android screen, for instance upwards to scroll down. Coordinates are screen pixels, as in mobile_ui.",
    riskLevel: "ask",
    inputSchema: {
      type: "object",
      properties: {
        serial: SERIAL_PROPERTY,
        from_x: POINT,
        from_y: POINT,
        to_x: POINT,
        to_y: POINT,
        duration_ms: { type: "integer", description: `Default ${DEFAULT_SWIPE_MS}` },
      },
      required: ["serial", "from_x", "from_y", "to_x", "to_y"],
    },
    riskKey: (input) => input.serial,
    describeCall: (input) => `swipe (${input.from_x},${input.from_y}) to (${input.to_x},${input.to_y}) on ${input.serial}`,
    async handler(input, ctx) {
      const refused = invalidSerial(input.serial);
      if (refused) return refused;
      const values = [input.from_x, input.from_y, input.to_x, input.to_y, input.duration_ms ?? DEFAULT_SWIPE_MS];
      if (!values.every(isPixel) || values[4]! > MAX_GESTURE_MS) {
        return { content: `Coordinates and duration_ms must be whole positive numbers, duration_ms at most ${MAX_GESTURE_MS}.`, isError: true };
      }
      const failed = await sendInput(adbBin, input.serial, ["swipe", ...values.map(String)], ctx.signal);
      return failed ?? { content: "Swiped. Use mobile_ui to see the result.", isError: false };
    },
  };
}

/**
 * The `input text` arguments typing `text`, quoted: adb joins them into a command
 * line for the device's shell. `input` also reads "%s" as a space, so a literal
 * "%s" is split over two calls.
 */
export function textArguments(text: string): string[] {
  return text.split(/(?<=%)(?=s)/).map((part) => `'${part.replaceAll("'", `'\\''`)}'`);
}

// Beyond ASCII, `input text` crashes. The device's virtual keyboard still has
// these on Alt: a few letters, and "dead keys" that accent the letter typed next.
const ALT = "KEYCODE_ALT_LEFT";
const ALT_LETTERS: Record<string, string[]> = {
  ç: [ALT, "KEYCODE_C"],
  Ç: [ALT, "KEYCODE_SHIFT_LEFT", "KEYCODE_C"],
  ß: [ALT, "KEYCODE_S"],
};
/** Keyed by the Unicode combining mark each dead key puts on a letter. */
const DEAD_KEYS: Record<string, string> = {
  "\u0300": "KEYCODE_GRAVE",
  "\u0301": "KEYCODE_E",
  "\u0302": "KEYCODE_I",
  "\u0303": "KEYCODE_N",
  "\u0308": "KEYCODE_U",
};

/** The `input` commands typing `text`, or the characters of it that can't be typed. */
export function typingSteps(text: string): { steps: string[][] } | { untypable: string[] } {
  const steps: string[][] = [];
  const untypable = new Set<string>();
  let plain = "";
  const flush = () => {
    if (plain) steps.push(...textArguments(plain).map((argument) => ["text", argument]));
    plain = "";
  };
  for (const char of text.normalize("NFC")) {
    const [letter, mark, ...more] = char.normalize("NFD");
    if (/^[ -~]$/.test(char)) {
      plain += char;
    } else if (Object.hasOwn(ALT_LETTERS, char)) {
      flush();
      steps.push(["keycombination", ...ALT_LETTERS[char]!]);
    } else if (/^[A-Za-z]$/.test(letter!) && mark && Object.hasOwn(DEAD_KEYS, mark) && more.length === 0) {
      flush();
      steps.push(["keycombination", ALT, DEAD_KEYS[mark]!]);
      plain = letter!;
    } else {
      untypable.add(char);
    }
  }
  flush();
  return untypable.size > 0 ? { untypable: [...untypable] } : { steps };
}

interface TypeInput {
  serial: string;
  text: string;
}

function createMobileTypeTool(adbBin: string): ToolDefinition<TypeInput> {
  return {
    name: "mobile_type",
    description:
      "Type text into the focused field of an Android device (tap the field first). One line: ASCII and accented " +
      "letters (é è ê ë ñ ç ...), but not œ, €, curly quotes or emoji. Submit with mobile_key enter.",
    riskLevel: "ask",
    inputSchema: {
      type: "object",
      properties: { serial: SERIAL_PROPERTY, text: { type: "string", description: "One line of text" } },
      required: ["serial", "text"],
    },
    riskKey: (input) => input.serial,
    describeCall: (input) => `type ${JSON.stringify(input.text)} on ${input.serial}`,
    async handler(input, ctx) {
      const refused = invalidSerial(input.serial);
      if (refused) return refused;
      if (typeof input.text !== "string" || input.text.length === 0 || input.text.length > MAX_TYPED_CHARS) {
        return { content: `text must be 1 to ${MAX_TYPED_CHARS} characters.`, isError: true };
      }
      // Checked before typing anything, so a refusal never leaves half a text in the field.
      const typing = typingSteps(input.text);
      if ("untypable" in typing) {
        const named = typing.untypable.map((char) => JSON.stringify(char)).join(", ");
        return { content: `Android's virtual keyboard can't type ${named}. Nothing was typed: rewrite the text without it.`, isError: true };
      }
      for (const step of typing.steps) {
        const failed = await sendInput(adbBin, input.serial, step, ctx.signal);
        if (failed) return failed;
      }
      return { content: `Typed ${input.text.length} characters. Use mobile_ui to see the result.`, isError: false };
    },
  };
}

interface KeyInput {
  serial: string;
  key: string;
}

function createMobileKeyTool(adbBin: string): ToolDefinition<KeyInput> {
  return {
    name: "mobile_key",
    description: "Press a key of an Android device: back, home, recent_apps, enter, tab or delete.",
    riskLevel: "ask",
    inputSchema: {
      type: "object",
      properties: { serial: SERIAL_PROPERTY, key: { type: "string", enum: Object.keys(KEYS) } },
      required: ["serial", "key"],
    },
    riskKey: (input) => input.serial,
    describeCall: (input) => `press ${input.key} on ${input.serial}`,
    async handler(input, ctx) {
      const refused = invalidSerial(input.serial);
      if (refused) return refused;
      if (!Object.hasOwn(KEYS, input.key)) return { content: `key must be one of: ${Object.keys(KEYS).join(", ")}.`, isError: true };
      const failed = await sendInput(adbBin, input.serial, ["keyevent", KEYS[input.key]!], ctx.signal);
      return failed ?? { content: `Pressed ${input.key}.`, isError: false };
    },
  };
}

export function createMobileActionTools(adbBin: string): ToolDefinition[] {
  return [createMobileTapTool(adbBin), createMobileSwipeTool(adbBin), createMobileTypeTool(adbBin), createMobileKeyTool(adbBin)];
}
