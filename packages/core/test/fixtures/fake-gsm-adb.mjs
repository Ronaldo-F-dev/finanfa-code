#!/usr/bin/env node
// Stand-in for adb in gsm-flash.test.ts. Devices: "has-service" answers the
// iphonesubinfo service call; "getprop-only" blocks that call but exposes the IMEI
// as a property instead; "bare" exposes neither; "frp-device" exposes FRP-related
// properties; "managed-device" has an active Device Owner (dumpsys device_policy);
// "sim-locked" reports gsm.sim.state as PERSO_LOCKED; "gone" is not connected, like
// adb's own "device not found".
const args = process.argv.slice(2);
const serial = args[1];

// Real `service call` output quotes each 16-byte parcel chunk as its printable form,
// one visible digit per null-padded UTF-16 code unit. "356938035643809" (15 digits,
// the placeholder IMEI used in AOSP's own docs) decodes out of exactly this shape.
const SERVICE_CALL_REPLY =
  "Result: Parcel(\n" +
  "  0x00000000: 00340033 00360039 '3.5.6.9.3.8.0.3.'\n" +
  "  0x00000010: 00350036 00000039 '5.6.4.3.8.0.9...'\n" +
  ")\n";

if (serial === "gone") {
  process.stderr.write("error: device 'gone' not found\n");
  process.exit(1);
} else if (args.join(" ") === `-s ${serial} shell service call iphonesubinfo 1`) {
  if (serial === "has-service") {
    process.stdout.write(SERVICE_CALL_REPLY);
  } else {
    process.stderr.write("Exception occurred while executing 'call': java.lang.SecurityException\n");
    process.exit(1);
  }
} else if (args.join(" ") === `-s ${serial} shell getprop`) {
  if (serial === "getprop-only") {
    process.stdout.write("[persist.radio.gsm.imei]: [999888777666555]\n[ro.build.version.sdk]: [28]\n");
  } else if (serial === "frp-device") {
    process.stdout.write("[ro.frp.pst]: [/dev/block/bootdevice/by-name/frp]\n[sys.oem_unlock_allowed]: [0]\n");
  } else {
    process.stdout.write("[ro.build.version.sdk]: [28]\n");
  }
} else if (args.join(" ") === `-s ${serial} shell dumpsys device_policy`) {
  if (serial === "managed-device") {
    process.stdout.write(
      "Current Device Policy Manager state:\n" +
        "  Enabled Device Admins (User 0, provisioningState: 3):\n" +
        "    admin=ComponentInfo{com.example.mdm/.DeviceAdminReceiver}\n" +
        "      uid=10123\n" +
        "  Device Owner:\n" +
        "    admin=ComponentInfo{com.example.mdm/.DeviceAdminReceiver}\n" +
        "    package=com.example.mdm\n",
    );
  } else {
    process.stdout.write("Current Device Policy Manager state:\n  Enabled Device Admins: none\n");
  }
} else if (args.join(" ") === `-s ${serial} shell getprop gsm.sim.state`) {
  if (serial === "sim-locked") process.stdout.write("PERSO_LOCKED\n");
  else if (serial === "bare") process.stdout.write("\n");
  else process.stdout.write("READY\n");
} else {
  process.stderr.write(`fake gsm adb: unexpected arguments ${args.join(" ")}\n`);
  process.exit(1);
}
