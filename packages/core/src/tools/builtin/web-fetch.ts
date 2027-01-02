import type { ToolDefinition } from "../../core/types.js";
import { wrapUntrustedContent } from "../../core/untrusted-content.js";
import { truncateOrSpill, TRUNCATE_TINY } from "../../util/truncate.js";
import { guardedFetch } from "../../util/net-policy.js";
import { replaceToFixedPoint } from "../../util/strip-html.js";
import { appendNetworkEgressEvent } from "../../observability/network-audit.js";

interface WebFetchInput {
  url: string;
}

function stripHtml(html: string): string {
  // A single pass over script/style/tag removal can be bypassed by
  // overlapping or nested markup (e.g. "<scr<script>ipt>" reassembles into
  // "<script>" once the inner match is stripped) — so repeat until a pass
  // makes no further change, which closes that class of bypass: by
  // definition, the loop only stops once no "<[^>]+>" match remains
  // anywhere in the string, so no literal "<script" or "<style" substring
  // can still be present at that point (the one case a regex can never
  // resolve — a "<" with no ">" anywhere after it in the rest of the
  // string — can't function as a real tag either, on this page or any
  // later one it's pasted into, since nothing ever closes it). Verified
  // against nested/overlapping adversarial inputs, not just assumed.
  const stripped = replaceToFixedPoint(html, (s) =>
    s
      // The closing delimiter tolerates anything up to the next ">" (not
      // just whitespace) — a browser still treats "</script foo>" as a
      // real closing tag.
      .replace(/<script[\s\S]*?<\/script[^>]*>/gi, "")
      .replace(/<style[\s\S]*?<\/style[^>]*>/gi, "")
      .replace(/<[^>]+>/g, " "),
  );

  return stripped
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    // &amp; must unescape last: doing it earlier would turn a literal
    // "&amp;lt;" into "&lt;" and then "<" on the next line, double-decoding
    // text that was never meant to become a tag.
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

export const webFetchTool: ToolDefinition<WebFetchInput> = {
  name: "web_fetch",
  description:
    "Fetch a specific URL and return its text content (HTML tags stripped), text only, you will not see how " +
    "the page actually looks. Use this when the user gives you a link or you already know the exact page to " +
    "read; for open-ended searching, use web_search instead. If the user wants to see, describe the appearance " +
    "of, or capture/screenshot a page, use browser_navigate + browser_screenshot instead, not this tool.",
  riskLevel: "safe",
  inputSchema: {
    type: "object",
    properties: { url: { type: "string", description: "The URL to fetch" } },
    required: ["url"],
  },
  describeCall: (input) => `fetch ${input.url}`,
  async handler(input, ctx) {
    let response: Response;
    try {
      response = await guardedFetch(input.url, {}, undefined, (url, check) =>
        appendNetworkEgressEvent({ sessionId: ctx.sessionId, tool: "web_fetch", url, outcome: check.ok ? "allowed" : "blocked", reason: check.reason }),
      );
    } catch (err) {
      return { content: err instanceof Error ? err.message : String(err), isError: true };
    }
    if (!response.ok) {
      return { content: `Failed to fetch ${input.url}: HTTP ${response.status}`, isError: true };
    }

    const contentType = response.headers.get("content-type") ?? "";
    const raw = await response.text();
    const text = contentType.includes("html") ? stripHtml(raw) : raw.trim();
    const truncated = await truncateOrSpill(ctx.cwd, ctx.sessionId, "web-fetch", text, TRUNCATE_TINY);

    return {
      content: truncated ? wrapUntrustedContent(input.url, truncated) : "(empty response)",
      isError: false,
    };
  },
};
