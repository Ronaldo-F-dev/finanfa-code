#!/usr/bin/env node
// Stand-in for adb in mobile.test.ts.
const args = process.argv.slice(2);

if (args.join(" ") === "devices -l") {
  process.stdout.write(
    "* daemon started successfully\n" +
      "List of devices attached\n" +
      "emulator-5554          device product:sdk_gphone64 model:sdk_gphone64_arm64 device:emu64a transport_id:1\n" +
      "R58N90ABCDE            unauthorized usb:1-1 transport_id:2\n\n",
  );
} else {
  process.stderr.write(`fake adb: unexpected arguments ${args.join(" ")}\n`);
  process.exit(1);
}
