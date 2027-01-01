import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { createLiter8Tool } from "../../src/tools/builtin/ios-jailbreak.js";

const ctx = { cwd: "/tmp", sessionId: "s", signal: new AbortController().signal };
const FAKE_BIN = fileURLToPath(new URL("../fixtures/fake-terraform.mjs", import.meta.url));

describe("run_liter8", () => {
  const tool = createLiter8Tool({ liter8Binary: FAKE_BIN });

  it("is dangerous, scoped per two-word subcommand rather than just 'fw'", () => {
    expect(tool.riskLevel).toBe("dangerous");
    expect(tool.riskKey!({ args: ["fw", "prepare", "--file", "firmware.ipsw"] })).toBe("run_liter8:fw prepare");
    expect(tool.riskKey!({ args: ["fw", "restore-cfw"] })).toBe("run_liter8:fw restore-cfw");
    expect(tool.riskKey!({ args: ["fw", "prepare", "--file", "x"] })).not.toBe(tool.riskKey!({ args: ["fw", "restore-cfw"] }));
  });

  it("warns about the bypass, the tether, and the wipe in its own description", () => {
    expect(tool.description).toContain("not a vendor-sanctioned unlock");
    expect(tool.description).toContain("tethered");
    expect(tool.description).toContain("erases");
  });

  it("runs the real subcommand and surfaces its output", async () => {
    const result = await tool.handler({ args: ["fw", "prepare", "--file", "firmware.ipsw"] }, ctx);
    expect(result.content).toContain('["fw","prepare","--file","firmware.ipsw"]');
  });

  it("reports a real missing-binary error instead of throwing", async () => {
    const missing = createLiter8Tool({ liter8Binary: "/nonexistent/definitely-not-liter8" });
    const result = await missing.handler({ args: ["fw", "prepare"] }, ctx);
    expect(result.isError).toBe(true);
  });
});
