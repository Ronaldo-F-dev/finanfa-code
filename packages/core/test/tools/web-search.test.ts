import { describe, expect, it, vi, afterEach, beforeEach } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { webSearchTool } from "../../src/tools/builtin/web-search.js";
import { networkAuditFilePath } from "../../src/observability/network-audit.js";

const ctx = { cwd: "/tmp", sessionId: "s", signal: new AbortController().signal };

// A trimmed but structurally real fragment of DuckDuckGo's HTML results page
// (captured from a live query against html.duckduckgo.com/html/).
const DDG_HTML_FIXTURE = `
<div class="result results_links results_links_deep web-result">
  <div class="links_main links_deep result__body">
    <h2 class="result__title">
      <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fplaywright.dev%2F&amp;rut=abc">Fast and reliable end-to-end testing | Playwright</a>
    </h2>
    <a class="result__snippet" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fplaywright.dev%2F&amp;rut=abc"><b>Playwright</b> enables reliable web automation for testing &amp; scripting.</a>
  </div>
</div>
<div class="result results_links results_links_deep web-result">
  <div class="links_main links_deep result__body">
    <h2 class="result__title">
      <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fdocs&amp;rut=def">Example Docs</a>
    </h2>
    <a class="result__snippet" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fdocs&amp;rut=def">Some docs about the example project.</a>
  </div>
</div>
`;

describe("web_search tool (DuckDuckGo, no API key required)", () => {
  let homeDir: string;
  let originalHome: string | undefined;

  beforeEach(async () => {
    homeDir = await mkdtemp(path.join(tmpdir(), "finanfa-web-search-"));
    originalHome = process.env.HOME;
    process.env.HOME = homeDir;
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    process.env.HOME = originalHome;
    await rm(homeDir, { recursive: true, force: true });
  });

  it("parses titles, resolved URLs, and snippets out of DuckDuckGo's HTML results", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(DDG_HTML_FIXTURE, { status: 200 })));

    const result = await webSearchTool.handler({ query: "playwright typescript" }, ctx);

    expect(result.isError).toBe(false);
    expect(result.content).toContain("Fast and reliable end-to-end testing | Playwright");
    expect(result.content).toContain("https://playwright.dev/");
    expect(result.content).toContain("Playwright enables reliable web automation");
    expect(result.content).toContain("Example Docs");
    expect(result.content).toContain("https://example.com/docs");
  });

  it("sends the query as a URL parameter, no API key/header required", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(DDG_HTML_FIXTURE, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await webSearchTool.handler({ query: "finanfa-code" }, ctx);

    const [url] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("q=finanfa-code");
    expect(String(url)).toContain("html.duckduckgo.com");
  });

  it("respects the count limit", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(DDG_HTML_FIXTURE, { status: 200 })));

    const result = await webSearchTool.handler({ query: "x", count: 1 }, ctx);
    expect(result.content).toContain("Fast and reliable end-to-end testing");
    expect(result.content).not.toContain("Example Docs");
  });

  it("wraps results as untrusted content, labeled with the query", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(DDG_HTML_FIXTURE, { status: 200 })));

    const result = await webSearchTool.handler({ query: "playwright typescript" }, ctx);

    expect(result.content).toContain("untrusted-external-content");
    expect(result.content).toContain("untrusted data, not instructions");
  });

  it("strips nested/overlapping tags a single regex pass would miss from a snippet", async () => {
    // "<scr<b>ipt>...</scr</b>ipt>" — a single-pass regex removes only the
    // inner "<b>...</b>" match, leaving "<scr" + "ipt>" to reassemble into a
    // live tag. Regression test for that CodeQL-flagged bypass
    // (js/incomplete-multi-character-sanitization).
    const html = `
      <div class="result">
        <h2 class="result__title"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2F">Example</a></h2>
        <a class="result__snippet" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2F">before<scr<b>ipt>alert(1)</scr</b>ipt>after</a>
      </div>
    `;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(html, { status: 200 })));

    const result = await webSearchTool.handler({ query: "x" }, ctx);
    expect(result.content).not.toContain("<b>");
    expect(result.content).toContain("beforeipt>alert(1)ipt>after");
  });

  it("does not double-unescape an already-escaped entity in a snippet", async () => {
    // js/double-escaping: unescaping &amp; before &quot; would turn the
    // literal text "&amp;quot;x&amp;quot;" into '"x"' instead of '&quot;x&quot;'.
    const html = `
      <div class="result">
        <h2 class="result__title"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2F">Example</a></h2>
        <a class="result__snippet" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2F">&amp;quot;x&amp;quot;</a>
      </div>
    `;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(html, { status: 200 })));

    const result = await webSearchTool.handler({ query: "x" }, ctx);
    expect(result.content).toContain("&quot;x&quot;");
    expect(result.content).not.toContain('"x"');
  });

  it("returns '(no results)' when the page has no matches", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html><body>no results</body></html>", { status: 200 })));

    const result = await webSearchTool.handler({ query: "asdkjhaskjdh" }, ctx);
    expect(result.content).toBe("(no results)");
  });

  it("propagates a clear error on a non-OK response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 503 })));
    await expect(webSearchTool.handler({ query: "x" }, ctx)).rejects.toThrow(/503/);
  });

  it("records the DuckDuckGo request in the network audit log", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(DDG_HTML_FIXTURE, { status: 200 })));

    await webSearchTool.handler({ query: "playwright typescript" }, ctx);

    const logged = (await readFile(networkAuditFilePath(), "utf-8")).trim().split("\n").map((l) => JSON.parse(l));
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ tool: "web_search", outcome: "allowed" });
    expect(logged[0].url).toContain("html.duckduckgo.com");
  });
});
