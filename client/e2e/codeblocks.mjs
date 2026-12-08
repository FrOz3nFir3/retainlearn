// User content with the old editor's code block, inline code and stray utility classes, put in the page by
// utils/safeHtml.ts both ways (the browser's Sanitizer API, and DOMPurify where there isn't one), in .rich styles: the
// code block and inline code kept with only their own classes, coloured, and no utility classes or styles left.
// Needs: the client's dev server (the page imports the app's own modules; no API needed).
// Run from client/: node e2e/codeblocks.mjs
import { BASE, SHOTS, check, finish, launch, stopped } from "./lib.mjs";

const browser = await launch();
const html = '<p>What does <span class="inline-code">let</span> do here?</p><div class="code-block-wrapper relative" data-language="javascript"><div class="code-block-header flex justify-between items-center px-3 py-2 bg-gray-100 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-600 text-sm text-gray-600 dark:text-gray-300"><span class="language-label font-medium">JavaScript</span></div><pre data-language="javascript" class=" !mt-0 !rounded-t-none"><code>for (let i = 0; i &lt; 3; i++) {\n  setTimeout(() =&gt; console.log(i), 0);\n}</code></pre></div><p class="fixed inset-0 z-50">It logs <code>0 1 2</code>, <span style="font-size: 20px">each</span> on its own line.</p>';
try {
  for (const way of ["setHTML", "DOMPurify"]) {
    const page = await browser.newPage({ viewport: { width: 640, height: 600 }, deviceScaleFactor: 2 });
    await page.goto(`${BASE}/privacy`);
    await page.waitForLoadState("networkidle");
    const out = await page.evaluate(async ({ html, way }) => {
      if (way === "DOMPurify") delete Element.prototype.setHTML;
      const { setSafeHTML } = await import("/utils/safeHtml.ts");
      const { highlightCode } = await import("/utils/highlight.ts");
      document.body.innerHTML = '<main style="padding:24px;max-width:560px"><div class="rich" id="t"></div></main>';
      const el = document.getElementById("t");
      await setSafeHTML(el, html);
      await highlightCode(el);
      const look = (q) => { const c = getComputedStyle(el.querySelector(q)); return [c.backgroundColor, c.color, c.fontFamily, c.display, c.paddingTop].join("|"); };
      return { hasSetHTML: "setHTML" in el, html: el.innerHTML, span: look(".inline-code"), code: look("p code") };
    }, { html, way });
    check(way === "setHTML" ? out.hasSetHTML : !out.hasSetHTML, `${way}: the way used`);
    check(out.html.includes('<div class="code-block-wrapper" data-language="javascript">'), `${way}: the code block is kept, with only its own class`);
    check(out.html.includes('<div class="code-block-header"><span class="language-label">JavaScript</span></div>'), `${way}: its header, with only its own classes`);
    check(/<pre data-language="javascript"><code[^>]*>/.test(out.html) && out.html.includes("setTimeout"), `${way}: the code itself`);
    check(out.html.includes("hljs-keyword"), `${way}: coloured`);
    check(out.html.includes('<span class="inline-code">let</span>'), `${way}: inline code kept`);
    check(!out.html.includes("fixed") && !out.html.includes("z-50") && !out.html.includes("style="), `${way}: no utility classes or styles left`);
    check(out.span === out.code, `${way}: inline code looks the same as <code> (${out.span} / ${out.code})`);
    await page.screenshot({ path: `${SHOTS}codeblocks-${way}.png`, clip: { x: 0, y: 0, width: 640, height: 330 } });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.evaluate(() => (document.body.style.background = "var(--color-chalk)"));
    await page.screenshot({ path: `${SHOTS}codeblocks-${way}-dark.png`, clip: { x: 0, y: 0, width: 640, height: 330 } });
    await page.close();
  }
} catch (error) {
  stopped(error);
} finally {
  await browser.close();
}
finish();
