// A recall point you've marked before, checked another way (formats.ts): fill the gap (a term blanked in one of its
// sentences, the choices shown once you've thought of it, 1 to 4), or match the pairs (three or four of the flashcard's
// prompts to their first sentences, tapped a pair at a time). PointsFlashcard marks the points from the result.
import { useState } from "react";
import { cx } from "#utils/cx.ts";
import { AnswerOption } from "./AnswerOption.tsx";
import type { Gap, Match, Term } from "./formats.ts";

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const termHtml = (term: Term) => (term.code ? `<code>${escape(term.text)}</code>` : escape(term.text));

// The sentence with its gap, and (once shown) the four terms to fill it with; optionsRef takes the focus handed on from
// Show choices. wrong: the one picked when it wasn't the word, then shown with the word in its gap.
type GapProps = { gap: Gap; shown: boolean; wrong: number | null; onPick: (i: number) => void; optionsRef?: (el: HTMLElement | null) => void };
export function GapCard({ gap, shown, wrong, onPick, optionsRef }: GapProps) {
  const answered = wrong !== null;
  return (
    <div className="mt-2 space-y-3">
      <p className="text-[15px] leading-relaxed">
        {gap.before}
        {answered ? (
          <span className="mx-0.5 rounded bg-mint-wash px-1 font-semibold text-mint-ink [&_code]:text-mint-ink" dangerouslySetInnerHTML={{ __html: termHtml(gap.answer) }} />
        ) : (
          <span className="mx-0.5 inline-block min-w-16 border-b-2 border-brand-ink align-baseline" aria-label="a missing word" role="img" />
        )}
        {gap.after}
      </p>
      {shown ? (
        <div ref={optionsRef} tabIndex={-1} aria-label="Choices" role="group" className="grid gap-2 outline-none sm:grid-cols-2">
          {gap.options.map((option, i) => (
            <AnswerOption key={option.text} html={termHtml(option)} index={i} answered={answered} correct={option.text === gap.answer.text} picked={i === wrong} xp={0} onPick={() => onPick(i)} />
          ))}
        </div>
      ) : (
        <p className="text-sm text-ink/65">Think of the missing word, then show the choices.</p>
      )}
      <p role="status" className="sr-only">
        {answered ? `Not this one: the word is ${gap.answer.text}. If yours fits too, say so.` : ""}
      </p>
    </div>
  );
}

type Side = "label" | "text";
// Match the pairs: a prompt, then what it says (or the other way round). A wrong pair shakes and counts that prompt as
// missed the first time; every pair found, onDone has each prompt's point: known when matched at the first try (and
// PointsFlashcard says so: this card goes as it does).
export function MatchCard({ match, onDone }: { match: Match; onDone: (marks: { key: string; knew: boolean }[]) => void }) {
  const [picked, setPicked] = useState<{ side: Side; key: string } | null>(null);
  const [found, setFound] = useState<ReadonlySet<string>>(new Set());
  const [missed, setMissed] = useState<ReadonlySet<string>>(new Set());
  const [wrong, setWrong] = useState<{ side: Side; key: string; n: number } | null>(null);
  const [said, setSaid] = useState("");

  const tap = (side: Side, key: string, name: string) => {
    if (found.has(key)) return;
    setWrong(null);
    if (!picked || picked.side === side) {
      setPicked({ side, key });
      setSaid(`${name}: now pick what it pairs with.`);
      return;
    }
    const prompt = side === "label" ? key : picked.key;
    if (picked.key === key) {
      const now = new Set(found).add(key);
      setFound(now);
      setPicked(null);
      if (now.size === match.keys.length) onDone(match.keys.map((k) => ({ key: k, knew: !missed.has(k) })));
      else setSaid("A pair.");
      return;
    }
    setMissed(new Set(missed).add(prompt));
    setWrong({ side, key, n: (wrong?.n ?? 0) + 1 });
    setPicked(null);
    setSaid("Not a pair. Try again.");
  };

  // A wrong pair shakes the one tapped: its text, keyed by the try, so the button (and the focus on it) stays.
  const button = (side: Side, key: string, content: string, name: string) => {
    const done = found.has(key);
    const on = picked?.side === side && picked.key === key;
    const shaken = wrong?.side === side && wrong.key === key;
    return (
      <button
        key={`${side}-${key}`}
        type="button"
        aria-pressed={on}
        aria-disabled={done || undefined}
        onClick={() => tap(side, key, name)}
        className={cx(
          "w-full cursor-pointer rounded-2xl border px-3 py-2.5 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-brand-ink",
          done ? "cursor-default border-mint/40 bg-mint-wash text-mint-ink" : on ? "border-brand bg-brand/10" : shaken ? "border-danger bg-rose-wash" : "border-ink/10 bg-surface hover:border-brand/50",
          side === "label" && "font-semibold",
        )}
      >
        <span key={shaken ? wrong.n : 0} className={cx("block", shaken && "motion-safe:animate-[kit-shake_0.42s]")}>
          {content}
        </span>
      </button>
    );
  };

  return (
    <div className="mt-2 space-y-3">
      <p className="text-sm text-ink/65">Match each prompt to what it says: tap one, then its pair.</p>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div role="group" aria-label="Prompts" className="grid content-start gap-2">
          {match.labels.map((l) => button("label", l.key, l.label, l.label))}
        </div>
        <div role="group" aria-label="What they say" className="grid content-start gap-2">
          {match.texts.map((t) => button("text", t.key, t.text, t.text))}
        </div>
      </div>
      <p role="status" className="sr-only">
        {said}
      </p>
    </div>
  );
}
