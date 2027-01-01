import type { ToolDefinition, ToolResult } from "../../core/types.js";
import { adbFailure, invalidSerial, runAdb, SERIAL_PROPERTY } from "./mobile.js";

// Acting on an Android device: tap and swipe (type and keys follow). All of it
// goes through `adb shell input`, and asks first: on a real phone a tap can
// send a message or buy something.

const DEFAULT_SWIPE_MS = 300;
const MAX_GESTURE_MS = 10_000;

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

export function createMobileActionTools(adbBin: string): ToolDefinition[] {
  return [createMobileTapTool(adbBin), createMobileSwipeTool(adbBin)];
}
