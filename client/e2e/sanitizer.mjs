// utils/safeHtml.ts's setSafeHTML, both ways: Chrome's own setHTML, and with that hidden, DOMPurify (Safari's way).
// Each attack below must leave nothing that runs: no script, no event handler, no javascript: link, no style, no
// utility classes, no frames or forms; and the editor's own markup must survive. Also the canonical link, one per
// page: the path without a trailing slash or a query, following the app's moves.
// Needs: the client's dev server (the page imports the app's own modules; no API needed).
// Run from client/: node e2e/sanitizer.mjs
import { BASE, check, finish, launch, stopped } from "./lib.mjs";

const ATTACKS = [
  ["script", '<p>ok</p><script>window.__xss="script"</script>'],
  ["img onerror", '<img src=x onerror="window.__xss=\'img\'">'],
  ["svg onload", '<svg onload="window.__xss=\'svg\'"><circle r="1"/></svg>'],
  ["javascript: link", '<a href="javascript:window.__xss=\'js-link\'">click</a>'],
  ["obfuscated javascript: link", '<a href=" JaVaScRiPt&colon;window.__xss=\'js-link2\'">click</a>'],
  ["handler on an allowed element", '<p onclick="window.__xss=\'onclick\'" onmouseover="window.__xss=\'over\'">x</p>'],
  ["iframe", '<iframe src="javascript:parent.__xss=\'iframe\'"></iframe>'],
  ["object and embed", '<object data="javascript:window.__xss=\'object\'"></object><embed src="javascript:window.__xss=\'embed\'">'],
  ["form and button", '<form action="javascript:window.__xss=\'form\'"><button formaction="javascript:window.__xss=\'button\'">go</button></form>'],
  ["style element and attribute", '<style>body{display:none}</style><span style="position:fixed;inset:0">cover</span>'],
  ["utility classes", '<p class="fixed inset-0 z-50 bg-red-500">over the page</p>'],
  ["math and xlink", '<math><mi xlink:href="javascript:window.__xss=\'math\'">x</mi></math>'],
  ["meta refresh", '<meta http-equiv="refresh" content="0;url=javascript:window.__xss=\'meta\'">'],
  ["template", '<template><img src=x onerror="window.__xss=\'template\'"></template>'],
  ["data: link", '<a href="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">click</a>'],
  ["links that open other apps", '<a href="ms-msdt:/id PCWDiagnostic">a</a><a href="search-ms:query=x">b</a><a href=" vbscript:x">c</a><a href="java\tscript:window.__xss=\'tab\'">d</a>'],
  ["href on something that isn't a link", '<p href="https://example.com/">p</p>'],
];
// The kinds of link DOMPurify keeps, here and on the server: anything else must lose its href.
const LINK = /^(https?|ftps?|mailto|tel|callto|sms|cid|xmpp|matrix):/i;
// What the editor writes, which must come through as it is.
const EDITOR = '<div class="code-block-wrapper relative" data-language="javascript" data-x="1" aria-label="x"><div class="code-block-header"><span class="language-label">JavaScript</span></div><pre><code>let a = 1;</code></pre></div><p>Use <span class="inline-code">let</span> and <a href="https://developer.mozilla.org/" title="MDN">MDN</a>.</p><p><a href="mailto:someone@example.com">mail</a> <a href="tel:+15550100">call</a> <a href="/subjects">subjects</a></p>';

const browser = await launch();
try {
  const page = await browser.newPage();
  await page.goto(`${BASE}/privacy`);
  await page.waitForLoadState("domcontentloaded");
  const native = await page.evaluate(() => "setHTML" in Element.prototype);
  console.log(`this Chrome has setHTML: ${native}`);
  for (const way of native ? ["setHTML", "DOMPurify"] : ["DOMPurify"]) {
    const results = await page.evaluate(
      async ({ attacks, editor, hide, link }) => {
        const LINK = new RegExp(link, "i");
        if (hide) delete Element.prototype.setHTML;
        const { setSafeHTML } = await import("/utils/safeHtml.ts");
        // safeHtml.ts picks its way on each call ("setHTML" in el): hidden, it's DOMPurify's turn.
        const out = [{ name: "the way under test", ran: null, bad: "setHTML" in document.createElement("p") === hide ? ["the wrong way"] : [], html: hide ? "DOMPurify" : "setHTML" }];
        for (const [name, html] of attacks) {
          window.__xss = undefined;
          const host = document.createElement("div");
          document.body.append(host);
          await setSafeHTML(host, html);
          await new Promise((resolve) => setTimeout(resolve, 150)); // an onerror or onload would have run by now
          host.querySelectorAll("*").forEach((el) => {
            el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
            el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
          });
          const bad = [...host.querySelectorAll("*")].flatMap((el) => [
            ...(["SCRIPT", "IFRAME", "OBJECT", "EMBED", "FORM", "BUTTON", "STYLE", "IMG", "SVG", "MATH", "META", "TEMPLATE"].includes(el.tagName.toUpperCase()) ? [`<${el.tagName.toLowerCase()}>`] : []),
            ...[...el.attributes].filter((a) => /^on/i.test(a.name) || a.name === "style" || (a.name === "href" && (el.tagName !== "A" || !LINK.test(el.protocol))) || /^(aria-|data-)/.test(a.name) && a.name !== "data-language").map((a) => `${a.name}="${a.value.slice(0, 30)}"`),
            ...(el.className && [...el.classList].some((c) => !["inline-code", "code-block-wrapper", "code-block-header", "language-label"].includes(c)) ? [`class="${el.className}"`] : []),
          ]);
          out.push({ name, ran: window.__xss ?? null, bad, html: host.innerHTML.slice(0, 120) });
          host.remove();
        }
        const host = document.createElement("div");
        document.body.append(host);
        await setSafeHTML(host, editor);
        const kept = {
          wrapper: host.querySelector(".code-block-wrapper")?.getAttribute("data-language") ?? null,
          wrapperClass: host.querySelector("[data-language]")?.className ?? null,
          header: !!host.querySelector(".code-block-header .language-label"),
          code: host.querySelector("pre code")?.textContent ?? null,
          inline: host.querySelector("span.inline-code")?.textContent ?? null,
          link: host.querySelector("a")?.getAttribute("href") ?? null,
          title: host.querySelector("a")?.getAttribute("title") ?? null,
          extra: [...host.querySelectorAll("[data-x], [aria-label]")].length,
          others: [...host.querySelectorAll("a")].slice(1).map((a) => a.getAttribute("href")),
        };
        host.remove();
        return { out, kept };
      },
      { attacks: ATTACKS, editor: EDITOR, hide: way === "DOMPurify", link: LINK.source },
    );
    for (const r of results.out) check(r.ran === null && r.bad.length === 0, `${way}: ${r.name}: nothing runs, nothing unsafe left${r.ran ? ` (RAN: ${r.ran})` : ""}${r.bad.length ? ` (left: ${r.bad.join(" ")})` : ""} → ${r.html || "(empty)"}`);
    const k = results.kept;
    check(k.wrapper === "javascript" && k.wrapperClass === "code-block-wrapper" && k.header && k.code === "let a = 1;" && k.inline === "let" && k.link === "https://developer.mozilla.org/" && k.title === "MDN" && k.extra === 0 && k.others.join(" ") === "mailto:someone@example.com tel:+15550100 /subjects", `${way}: the editor's markup comes through (code block, its language and header, inline code, a link and its title, mail, phone and this site's links; no other data-/aria-) ${JSON.stringify(k)}`);
  }

  // The canonical link, as the address changes.
  for (const [path, want] of [["/", "https://retainlearn.com/"], ["/subjects/", "https://retainlearn.com/subjects"], ["/subjects?search=java", "https://retainlearn.com/subjects"], ["/privacy", "https://retainlearn.com/privacy"]]) {
    await page.goto(`${BASE}${path}`);
    await page.waitForTimeout(800);
    const links = await page.evaluate(() => [...document.querySelectorAll('link[rel="canonical"]')].map((l) => l.getAttribute("href")));
    check(links.length === 1 && links[0] === want, `canonical on ${path}: ${links.join(", ") || "none"}`);
  }
  // A page changed in the app (no reload) moves it along.
  await page.goto(`${BASE}/privacy`);
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    history.pushState({}, "", "/terms");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await page.waitForTimeout(800);
  const moved = await page.evaluate(() => [...document.querySelectorAll('link[rel="canonical"]')].map((l) => l.getAttribute("href")));
  check(moved.length === 1 && moved[0] === "https://retainlearn.com/terms", `canonical follows an in-app move: ${moved.join(", ")}`);
} catch (error) {
  stopped(error);
} finally {
  await browser.close();
}
finish();
