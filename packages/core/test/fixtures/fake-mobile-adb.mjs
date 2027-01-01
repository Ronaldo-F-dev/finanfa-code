#!/usr/bin/env node
// Stand-in for adb in mobile.test.ts.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import sharp from "sharp";

const args = process.argv.slice(2);

const booted = () => {
  const file = process.env.FAKE_EMULATOR_STATE;
  return file && existsSync(file) ? readFileSync(file, "utf-8").split(" ")[0] : "";
};

if (args.join(" ") === "devices") {
  process.stdout.write("List of devices attached\nemulator-5554\tdevice\n\n");
} else if (args.join(" ") === "-s emulator-5554 emu avd name") {
  process.stdout.write(`${booted() || "Other_AVD"}\r\nOK\r\n`);
} else if (args.join(" ") === "-s emulator-5554 shell getprop sys.boot_completed") {
  process.stdout.write("1\n");
} else if (args.join(" ") === "devices -l") {
  process.stdout.write(
    "* daemon started successfully\n" +
      "List of devices attached\n" +
      "emulator-5554          device product:sdk_gphone64 model:sdk_gphone64_arm64 device:emu64a transport_id:1\n" +
      "R58N90ABCDE            unauthorized usb:1-1 transport_id:2\n\n",
  );
} else if (args.join(" ") === "-s emulator-5554 exec-out screencap -p") {
  const screen = { width: 1080, height: 2400, channels: 3, background: "#336699" };
  process.stdout.write(await sharp({ create: screen }).png().toBuffer());
} else if (args.join(" ") === "-s emulator-5554 exec-out uiautomator dump /dev/tty") {
  const node = (attrs) => `<node class="android.widget.TextView" enabled="true" ${attrs} />`;
  process.stdout.write(
    "<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation=\"0\">" +
      '<node class="android.widget.FrameLayout" text="" content-desc="" bounds="[0,0][1080,2160]">' +
      node('text="Sign &amp; &quot;go&quot;&#10;now" resource-id="com.app:id/login" clickable="true" bounds="[100,200][300,300]"') +
      node('text="hunter2" password="true" focused="true" bounds="[0,400][200,500]"') +
      node('text="" content-desc="Back" clickable="true" enabled="false" bounds="[0,0][100,100]"') +
      node(`text='Say "hi" &apos;now&apos;' bounds="[0,600][200,700]"`) +
      node('text="off screen" bounds="[221,2133][717,2097]"') +
      "</node></hierarchy>UI hierchary dumped to: /dev/tty\n",
  );
} else if (args[1] === "emulator-5554" && args[2] === "shell" && args[3] === "input") {
  // Succeeds silently, like the real one; FAKE_ADB_LOG records what it was asked.
  if (process.env.FAKE_ADB_LOG) appendFileSync(process.env.FAKE_ADB_LOG, `${JSON.stringify(args.slice(4))}\n`);
  if (args.includes("9999")) process.stdout.write("Error: Invalid arguments for command: tap\n");
} else if (args[1] === "emulator-5554" && (args[2] === "install" || args[2] === "shell")) {
  // The app "com.app" is installed and running; "com.crashed" has crashed.
  if (process.env.FAKE_ADB_LOG) appendFileSync(process.env.FAKE_ADB_LOG, `${JSON.stringify(args.slice(2))}\n`);
  const command = args.slice(2).join(" ");
  const line = (pid, level, text) => `01-01 10:00:00.000  ${pid}  ${pid} ${level} ${text}\n`;
  if (args[2] === "install") process.stdout.write(command.includes("broken") ? "Failure [INSTALL_FAILED_INVALID_APK]\n" : "Success\n");
  else if (command.includes("resolve-activity")) process.stdout.write(args.at(-1) === "com.app" ? "priority=0\ncom.app/.Main$Inner\n" : "No activity found\n");
  else if (command.startsWith("shell pidof")) process.stdout.write(args.at(-1) === "com.app" ? "42\n" : "");
  else if (command.includes("-b crash")) {
    process.stdout.write(line(7, "E", "AndroidRuntime: Process: com.crashed, PID: 7") + line(7, "E", "AndroidRuntime: boom") + line(8, "E", "AndroidRuntime: Process: com.other, PID: 8"));
  } else if (command.includes("logcat")) process.stdout.write(line(42, "I", "App: one") + line(42, "I", "App: two") + line(42, "E", "App: three"));
} else if (args[1] === "emulator-5556") {
  process.stdout.write("ERROR: could not get idle state.\n");
} else if (args[1] === "gone") {
  process.stderr.write("error: device 'gone' not found\n");
  process.exit(1);
} else {
  process.stderr.write(`fake adb: unexpected arguments ${args.join(" ")}\n`);
  process.exit(1);
}
