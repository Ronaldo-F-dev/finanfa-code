#!/usr/bin/env node
// Stand-in for Android's emulator in mobile-emulator.test.ts. "Booting" writes the
// AVD name to FAKE_EMULATOR_STATE, which fake-mobile-adb.mjs reports as running.
import { writeFileSync } from "node:fs";

const args = process.argv.slice(2);

if (args[0] === "-list-avds") {
  process.stdout.write("INFO    | Storing crashdata\nPixel_Test\nBroken_AVD\n");
} else if (args[1] === "Broken_AVD") {
  process.stderr.write("PANIC: Missing system image\n");
  process.exit(1);
} else {
  writeFileSync(process.env.FAKE_EMULATOR_STATE, args.slice(1).join(" "));
  setTimeout(() => {}, 2_000);
}
