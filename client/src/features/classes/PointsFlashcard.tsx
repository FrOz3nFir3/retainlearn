// A flashcard reviewed point by point: each recall point's prompt is shown, you recall it, reveal it, and mark whether
// you knew it (Space to reveal, 1 knew it, 2 didn't, Enter for the next flashcard), or say you don't know before you
// reveal it (2). A point you've marked before can be checked another way instead (formats.ts): fill its gap (Space
// shows the choices, 1 to 4 or A to D; another word picked, the word is shown and you say whether yours fits too, 1, or
// not, 2) or match it with others of the flashcard's points; a right word, and the pairs all found, are said. A key
// pressed twice at once (or held) doesn't also answer what comes next. The point you're on scrolls into view;
// a point you knew glows, one you didn't shakes. At the end, how much of the flashcard you recalled, on a ring, and the
// full answer to read. The marks are the review's (ReviewRun saves each one, and the flashcard with the last), so a
// flashcard carried on opens with the points marked before you left. practice: one more go at points missed in this
// class, kept only on the screen.
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { PointFormat } from "@retainlearn/core";
import { cx } from "#utils/cx.ts";
import { prefersReducedMotion } from "#utils/motion.ts";
import { Button } from "#components/ui/Button.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { RichText } from "#components/ui/RichText.tsx";
import { ClassShell, Kbd } from "./ClassShell.tsx";
import { segmentsOf } from "./formats.ts";
import type { CardFormats, Gap } from "./formats.ts";
import { Note } from "./Note.tsx";
import type { ReviewFlashcard } from "./reviewPlan.ts";
import { GapCard, MatchCard } from "./ReviewFormats.tsx";
import { Ring } from "./Ring.tsx";

// A point marked, and how it was asked when not the usual way.
export type Mark = { key: string; knew: boolean; format?: PointFormat };

type Props = {
  shell: { set: { _id: string; category: string; topic: string; subtopic: string }; mode: "review" | "reviewMissed"; progressText: string; track: ReactNode };
  flashcard: ReviewFlashcard;
  last: boolean;
  marks: Record<string, boolean>;
  onMarks: (marks: Mark[]) => void; // a point marked, or a match's points all at once
  onNext: () => void; // every point marked: on to the next flashcard, or the class's end
  formats?: CardFormats;
  practice?: boolean;
  nextLabel?: string; // the button once every point is marked, when not "Next flashcard" or "Finish class"
  notice?: ReactNode;
  questionRef?: (el: HTMLElement | null) => void; // takes the focus handed on from the flashcard before (ReviewRun)
};

const toneOf = (share: number) => (share >= 0.8 ? "text-mint" : share >= 0.5 ? "text-bell" : "text-danger");

// A point that's only its gap's sentence: shown filled in already, so not again below it.
const squash = (text: string) => text.replace(/\s+/g, " ").trim();
const onlyTheGap = (html: string, gap: Gap) => squash(segmentsOf(html).map((s) => s.text).join("")) === squash(gap.before + gap.answer.text + gap.after);

export function PointsFlashcard({ shell, flashcard, last, marks, onMarks, onNext, formats, practice = false, nextLabel, notice, questionRef }: Props) {
  const [revealed, setRevealed] = useState(false); // the point's text shown, or a gap's choices
  const [wrongPick, setWrongPick] = useState<number | null>(null); // a gap filled with another word, until you say whether yours fits too
  const [justMarked, setJustMarked] = useState<string | null>(null);
  const [heard, setHeard] = useState(""); // a result read out: the right word, or the pairs all found
  // When the last step was taken (a point marked, another word picked): the same key again within half a second is
  // the first press doubled, not an answer to the next question (2 twice would say Don't know to the next point).
  const stepAt = useRef(0);
  const doubled = () => performance.now() - stepAt.current < 500;
  const active = flashcard.points.findIndex((p) => marks[p.key] === undefined);
  const finished = active === -1;
  const known = flashcard.points.filter((p) => marks[p.key]).length;
  const share = known / flashcard.points.length;
  const point = flashcard.points[active];
  // The point you're on, asked another way: a gap; or a match it starts, while none of the match's points is marked
  // (a flashcard carried on can have some marked before you left: then the usual way).
  const gap = point ? formats?.gaps[point.key] : undefined;
  const match = point && formats?.match?.keys.includes(point.key) && formats.match.keys.every((k) => marks[k] === undefined) ? formats.match : null;

  const send = (marked: Mark[], said = "") => {
    const first = marked[0];
    if (!first) return;
    stepAt.current = performance.now();
    setHeard(said);
    setJustMarked(first.key);
    onMarks(marked);
    setRevealed(false);
    setWrongPick(null);
  };
  // Knew it or didn't, once revealed; on a gap, only after another word was picked: whether yours fits too (the rules
  // can't tell when two words fit a sentence, and the review trusts you to say).
  const mark = (knew: boolean) => {
    if (finished || !revealed || !point || match) return;
    if (!gap) send([{ key: point.key, knew }]);
    else if (wrongPick !== null && !doubled()) send([{ key: point.key, knew, format: knew ? "gapfits" : "gap" }]);
  };
  // Don't know: said before the reveal, so seeing the answer can't make it look known.
  const giveUp = () => {
    if (finished || revealed || !point || match || doubled()) return;
    send([{ key: point.key, knew: false, format: "dontknow" }]);
  };
  const fill = (i: number) => {
    const option = gap?.options[i];
    if (!gap || !option || !revealed || !point || wrongPick !== null) return;
    if (option.text === gap.answer.text) send([{ key: point.key, knew: true, format: "gap" }], `Right: ${gap.answer.text}.`);
    else {
      stepAt.current = performance.now();
      setWrongPick(i);
    }
  };
  const matched = (found: { key: string; knew: boolean }[]) =>
    send(
      found.map((m) => ({ ...m, format: "match" as const })),
      `Every pair matched: ${found.filter((m) => m.knew).length} of ${found.length} at the first try.`,
    );

  // The bar's buttons change with each step, each with its own key, so a button never turns into another under the
  // focus (Reveal into Didn't know, which the next Space would press). One pressed with its focus showing (from the
  // keyboard) hands the focus to the first of those replacing it; a clicked one doesn't, as a focus no one can see
  // would turn the next Space into a press. A gap's choices and a match's pairs (inside a data-bar too) hand it on the
  // same way once they're answered.
  const handOff = useRef(false);
  const act = (action: () => void) => {
    const focused = document.activeElement;
    handOff.current = !!focused?.closest("[data-bar]") && focused.matches(":focus-visible");
    action();
  };
  const takeFocus = useCallback((el: HTMLElement | null) => {
    if (el && handOff.current) {
      handOff.current = false;
      el.focus();
    }
  }, []);

  useEffect(() => {
    // 1 and 2 mark the point (2 before the reveal: don't know), 1 to 4 fill a gap once its choices show, and Enter goes
    // on, wherever the focus is (after clicking a button, say); Space reveals (or shows a gap's choices), except on a
    // button, which Space presses, as Enter does.
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as Element | null;
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || target?.closest?.("input, textarea, select, [contenteditable='true']")) return;
      const choice = "1234".includes(e.key) ? Number(e.key) - 1 : "abcd".indexOf(e.key.toLowerCase());
      const native = !!target?.closest?.("button, summary, a[href]");
      if (e.key === " ") {
        if (native) return;
        e.preventDefault();
        if (!finished && !match) act(() => setRevealed(true));
      } else if (gap && revealed && wrongPick === null && e.key.length === 1 && choice >= 0) act(() => fill(choice));
      else if (e.key === "1") act(() => mark(true));
      else if (e.key === "2") act(() => (revealed ? mark(false) : giveUp()));
      else if (e.key === "Enter" && finished && !native) onNext();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    document.getElementById(finished ? "flashcard-result" : `point-${active}`)?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "center" });
  }, [active, finished]);

  let lastSection: string | null = null;
  return (
    <ClassShell
      {...shell}
      bar={
        finished ? (
          <Button key="next" ref={takeFocus} data-bar tone="primary" onClick={onNext}>
            {nextLabel ?? (last ? "Finish class" : "Next flashcard")} <Kbd>Enter</Kbd>
          </Button>
        ) : match ? (
          <span className="mr-auto text-sm text-ink/65">Pair them all to go on</span>
        ) : gap && revealed && wrongPick === null ? (
          <span className="mr-auto text-sm text-ink/65">
            Pick the missing word
            <span className="pointer-coarse:hidden">
              , or press <Kbd>1</Kbd>–<Kbd>4</Kbd>
            </span>
          </span>
        ) : !revealed ? (
          <>
            <Button key="dontknow" data-bar icon="x" className="flex-1 sm:flex-none" onClick={() => act(giveUp)}>
              Don't know <Kbd>2</Kbd>
            </Button>
            <Button key="reveal" ref={takeFocus} data-bar tone="primary" className="flex-1 sm:flex-none" onClick={() => act(() => setRevealed(true))}>
              {gap ? "Show choices" : "Reveal"} <Kbd>Space</Kbd>
            </Button>
          </>
        ) : (
          <>
            <Button key="missed" ref={takeFocus} data-bar icon="x" className="flex-1 sm:flex-none" onClick={() => act(() => mark(false))}>
              Didn't know <Kbd>2</Kbd>
            </Button>
            <Button key="knew" data-bar tone="mint" icon="check" className="flex-1 sm:flex-none" onClick={() => act(() => mark(true))}>
              {gap ? "My word fits too" : "Knew it"} <Kbd>1</Kbd>
            </Button>
          </>
        )
      }
    >
      {notice}
      <p role="status" className="sr-only">
        {heard}
      </p>
      <div ref={questionRef} tabIndex={-1} className="panel bg-surface p-5">
        <p className="text-xs font-semibold text-brand-ink">Question</p>
        <RichText html={flashcard.question} className="mt-1 text-[17px] font-medium text-ink" />
        <p className="mt-3 text-sm text-ink/65">
          {flashcard.focused === "due"
            ? `${flashcard.points.length === 1 ? "The point that's" : `The ${flashcard.points.length} points that are`} fading. Recall, then reveal.`
            : flashcard.focused
            ? `The ${flashcard.points.length === 1 ? "point" : `${flashcard.points.length} points`} you missed ${practice ? "in this class" : "last time"}. Recall, then reveal.`
            : `Try to recall each point before you reveal it. ${flashcard.points.length} points, about ${Math.max(1, Math.round(flashcard.points.length / 4))} min.`}
        </p>
      </div>
      <ol className="mt-4 space-y-2">
        {flashcard.points.map((p, i) => {
          // A part's own text is prompted by the part's title, so the title isn't shown twice.
          const header = p.section && p.section !== lastSection && p.kind !== "section" ? p.section : null;
          lastSection = p.section;
          const state = marks[p.key] === true ? "knew" : marks[p.key] === false ? "missed" : i === active ? "active" : "later";
          const open = state !== "later" && (state !== "active" || revealed);
          const just = p.key === justMarked && (state === "knew" || state === "missed");
          return (
            <li key={`${p.key}-${i}`} id={`point-${i}`} className="scroll-mt-28">
              {header && <h3 className="mt-4 mb-1.5 px-1 font-display text-base font-semibold first:mt-0">{header}</h3>}
              <div
                className={cx(
                  "rounded-2xl border px-4 py-3 transition-colors",
                  just && (state === "knew" ? "motion-safe:animate-[kit-glow_0.9s_ease-out]" : "motion-safe:animate-[kit-shake_0.42s]"),
                  state === "active" ? "border-brand bg-surface shadow-[0_8px_24px_-14px_rgb(79_70_229/0.6)]" : state === "knew" ? "border-mint/40 bg-mint-wash" : state === "missed" ? "border-danger/30 bg-rose-wash" : "border-ink/[0.07] bg-surface/60",
                )}
              >
                <div className="flex items-center gap-2">
                  {/* A match covers several points, its prompts among them: named for what it is, not the first. */}
                  <span className={cx("text-sm font-semibold", state === "later" && "text-ink/65")}>{state === "active" && match ? "Match the pairs" : p.label}</span>
                  {state === "knew" && <Icon name="check" className="size-4 text-mint-ink" strokeWidth={2.4} />}
                  {state === "missed" && <Icon name="x" className="size-4 text-rose-ink" strokeWidth={2.4} />}
                  {state === "active" && !match && (gap || !revealed) && <span className="ml-auto text-xs text-ink/65">{gap ? "Fill the gap" : "Recall it, then reveal"}</span>}
                </div>
                {state === "active" && match ? (
                  <div data-bar ref={takeFocus} tabIndex={-1} role="group" aria-label="Match the pairs" className="outline-none">
                    <MatchCard match={match} onDone={(found) => act(() => matched(found))} />
                  </div>
                ) : state === "active" && gap ? (
                  <div data-bar>
                    <GapCard gap={gap} shown={revealed} wrong={wrongPick} optionsRef={takeFocus} onPick={(i) => act(() => fill(i))} />
                    {wrongPick !== null && !onlyTheGap(p.html, gap) && <RichText html={p.html} className="mt-3 text-[14px]" />}
                  </div>
                ) : (
                  open && <RichText html={p.html} className="mt-1.5 text-[14px]" />
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {finished && (
        <div id="flashcard-result" className="mt-4 flex scroll-mt-28 items-center gap-4 rounded-2xl border border-ink/[0.07] bg-surface p-4 motion-safe:animate-[kit-rise_0.35s_both]" role="status">
          <Ring value={share} tone={toneOf(share)}>
            {known}/{flashcard.points.length}
          </Ring>
          <div className="min-w-0">
            <p className="font-display text-lg font-semibold">{share >= 0.8 ? "Strong recall" : share >= 0.5 ? "Getting there" : "Worth another look"}</p>
            <p className="text-sm text-ink/65">
              {practice
                ? "Practice only: your first marks are kept, and these come back on their day."
                : flashcard.points.length - known
                  ? `${flashcard.points.length - known === 1 ? "The point you missed waits" : `The ${flashcard.points.length - known} points you missed wait`} in "Go over what you missed": just those, not the whole flashcard.`
                  : "Every point recalled."}
            </p>
          </div>
        </div>
      )}
      <details className="mt-5">
        <summary className="cursor-pointer text-sm font-semibold text-brand-ink">Read the full answer</summary>
        <Note html={flashcard.answer} className="panel mt-2 bg-surface p-4" />
      </details>
    </ClassShell>
  );
}
