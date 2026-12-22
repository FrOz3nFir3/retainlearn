// The Privacy Policy and the Terms of Service (/privacy, /terms), word for word as on the live site, in the new design
// (LegalFrame): a contents list that stays beside the text on wide screens and shows which section you're reading.
import { useEffect, useRef, useState } from "react";
import type { MouseEvent } from "react";
import { cx } from "#utils/cx.ts";
import { prefersReducedMotion } from "#utils/motion.ts";
import { LEGAL_TEXT, LegalFrame } from "./LegalSkeleton.tsx";
import type { LegalKind, LegalSection } from "./LegalSkeleton.tsx";
import { PRIVACY, PRIVACY_UPDATED } from "./privacyText.tsx";
import { TERMS, TERMS_UPDATED } from "./termsText.tsx";

const TEXTS: Record<LegalKind, { sections: LegalSection[]; updated: string }> = {
  privacy: { sections: PRIVACY, updated: PRIVACY_UPDATED },
  terms: { sections: TERMS, updated: TERMS_UPDATED },
};
// A section's id in the address: its title, without its number ("2. Data We Collect" -> "data-we-collect").
const idFor = (title: string) =>
  title
    .replace(/^\d+\.\s*/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

// The section in view, marked in the contents (guide: scrollspy). Where the browser tracks it (scroll-target-group:
// Chrome and Edge), it marks the link as you scroll (:target-current, styles/kit.css's .legal-contents), the last
// section included once the page can't scroll further, and aria-current follows when the scroll ends. Elsewhere, an
// observer marks the section crossing the middle of the screen (.target-current), aria-current with it.
const TRACKED = typeof CSS !== "undefined" && CSS.supports("scroll-target-group: auto");

export default function Legal({ kind }: { kind: LegalKind }) {
  const { sections, updated } = TEXTS[kind];
  const [reading, setReading] = useState<string | null>(null);
  const contents = useRef<HTMLElement>(null);
  useEffect(() => {
    if (TRACKED) {
      // :target-current names the new section two frames after the scroll ends, not at scrollend itself (measured in
      // Chrome 158, for a jump and a wheel scroll alike), so it's read then; and once as the page opens.
      let frame = 0;
      const sync = () => setReading(contents.current?.querySelector<HTMLAnchorElement>("a:target-current")?.hash.slice(1) ?? null);
      const soon = () => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => (frame = requestAnimationFrame(sync)));
      };
      soon();
      document.addEventListener("scrollend", soon);
      return () => {
        cancelAnimationFrame(frame);
        document.removeEventListener("scrollend", soon);
      };
    }
    const seen = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) setReading(entry.target.id);
      },
      { rootMargin: "-50% 0px -50% 0px" },
    );
    for (const s of sections) {
      const el = document.getElementById(idFor(s.title));
      if (el) seen.observe(el);
    }
    return () => seen.disconnect();
  }, [sections]);
  // A section picked in the contents slides into view (it jumps, with reduced motion; guide: motion), and its heading
  // takes the focus, so the keyboard and a screen reader carry on from there (guide: scrollspy). Not left to the link's
  // #address: the router's scroll restoration (app/App.tsx) answers such a jump by putting an earlier scroll position
  // back, and a smooth scroll for the whole page would glide every page you open to its top as well. A click for a new
  // tab or window is the browser's.
  const show = (e: MouseEvent<HTMLAnchorElement>, id: string) => {
    const section = document.getElementById(id);
    if (!section || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    section.querySelector("h2")?.focus({ preventScroll: true });
    section.scrollIntoView({ block: "start", behavior: prefersReducedMotion() ? "instant" : "smooth" });
    setReading(id);
  };

  return (
    <LegalFrame
      kind={kind}
      updated={updated}
      contents={
        <nav ref={contents} aria-label="On this page" className="legal-contents sticky top-24">
          <p className="mb-3 px-2 text-[10px] font-semibold tracking-[0.16em] text-ink/65 uppercase">On this page</p>
          <ul className="space-y-0.5">
            {sections.map(({ title }) => {
              const id = idFor(title);
              return (
                <li key={id}>
                  <a
                    href={`#${id}`}
                    onClick={(e) => show(e, id)}
                    aria-current={reading === id ? "location" : undefined}
                    className={cx(
                      "block rounded-md border-l-2 border-transparent px-2 py-1.5 text-sm text-ink/65 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-brand-ink",
                      !TRACKED && reading === id && "target-current",
                    )}
                  >
                    {title}
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>
      }
    >
      <article className={LEGAL_TEXT}>
        {sections.map(({ title, body }) => (
          <section key={title} id={idFor(title)}>
            <h2 tabIndex={-1}>{title}</h2>
            {body}
          </section>
        ))}
      </article>
    </LegalFrame>
  );
}
