// What a turn looks like on the stadium's screens: a question's answers as buttons (a match's, the daily penalties' and
// training's), the countdown to what comes next, and for a penalty or a training card, the footer under it and its keys.
import { useEffect, useEffectEvent } from "react";
import type { ReactNode } from "react";
import type { AnswerPick } from "@retainlearn/core";
import { Button } from "#components/ui/Button.tsx";
import { RichText } from "#components/ui/RichText.tsx";
import { cx } from "#utils/cx.ts";
import { LETTERS, focusOnMount } from "./stadiumView.ts";
import type { Shown } from "./stadiumView.ts";

// After a penalty or a training card, the next comes by itself this many seconds after a right answer, or after a miss
// (longer, to read the answer).
export const NEXT_AFTER = { right: 4, miss: 8 } as const;

// An answer's looks: right and wrong once it's answered (the others faded), and in a match, the answer shown to you on
// your own card (keyed), and the one the bot is looking at (looked).
const LOOKS = {
  plain: "border-ink/10 enabled:hover:border-brand/60",
  right: "border-mint/60 bg-mint-wash",
  wrong: "border-rose-400 bg-rose-wash",
  faded: "border-ink/5 opacity-50",
  keyed: "border-mint/50 bg-mint-wash/70",
  looked: "border-brand bg-brand/5 ring-2 ring-brand/25",
} as const;
export type AnswerLook = keyof typeof LOOKS;

// The answers, a group named for screen readers.
export function Answers({ children }: { children: ReactNode }) {
  return (
    <div className="mt-3 grid gap-2" role="group" aria-label="Answers">
      {children}
    </div>
  );
}

// One answer: its letter (its key), the answer, and whatever goes after it (who picked it).
export function AnswerButton({ index, html, look, disabled, onPick, className, children }: { index: number; html: string; look: AnswerLook; disabled: boolean; onPick: () => void; className?: string | undefined; children?: ReactNode }) {
  return (
    <button type="button" disabled={disabled} onClick={onPick} className={cx("flex items-start gap-2.5 rounded-2xl border px-3.5 py-2.5 text-left text-sm transition-colors", LOOKS[look], className)}>
      <span className={cx("mt-px grid size-6 shrink-0 place-items-center rounded-md text-[11px] font-bold", look === "right" ? "bg-mint text-white" : look === "wrong" ? "bg-rose-500 text-white" : "bg-ink/6 text-ink/55")} aria-hidden="true">
        {LETTERS[index]}
      </span>
      <RichText html={html} className="min-w-0 flex-1 text-sm" />
      {children}
    </button>
  );
}

// A penalty's or a training card's answers. answer: yours (null: none in time), undefined until you've answered; then
// the right one shows, and yours if it wasn't.
export function TurnAnswers({ options, answer, onPick }: { options: readonly Shown[]; answer: AnswerPick | undefined; onPick: (o: Shown) => void }) {
  const answered = answer !== undefined;
  return (
    <Answers>
      {options.map((o, i) => {
        const right = answered && o.pick === "answer";
        const wrong = answered && answer === o.pick && o.pick !== "answer";
        return (
          <AnswerButton key={String(o.pick)} index={i} html={o.html} look={right ? "right" : wrong ? "wrong" : answered ? "faded" : "plain"} disabled={answered} onPick={() => onPick(o)}>
            {right && <span className="sr-only">The right answer</span>}
            {wrong && <span className="sr-only">Your answer</span>}
          </AnswerButton>
        );
      })}
    </Answers>
  );
}

// The countdown to what comes next (the next turn, penalty or card): a bar, and in words.
export function NextBar({ left, total, children }: { left: number; total: number; children: ReactNode }) {
  return (
    <div className="mb-2 flex items-center gap-2 text-[11px] text-white/55">
      <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
        <div className="h-full rounded-full bg-white/45 transition-[width] duration-1000 ease-linear" style={{ width: `${(left / total) * 100}%` }} />
      </div>
      <span className="shrink-0 tabular-nums">{children}</span>
    </div>
  );
}

// Under a penalty or a training card. Until it's answered: before (its clock, or a word on the keys). Then: next (the
// countdown, once it's called), Why?, and Next, focused so Enter or Space takes you on; until the call (onNext null) it's
// dimmed and does nothing, but keeps the focus (aria-disabled: disabled would take it out of the focus order, guide:
// accessibility). The call's status is in the page from the start, out of sight and empty until the call, so it's read
// out as it comes (guide: toast).
export function TurnFooter({
  answered,
  before,
  next,
  problem = null,
  call,
  nextLabel,
  onWhy,
  onNext,
}: {
  answered: boolean;
  before: ReactNode;
  next: ReactNode;
  problem?: string | null;
  call: { text: string; good: boolean } | null;
  nextLabel: string;
  onWhy: () => void;
  onNext: (() => void) | null;
}) {
  return (
    <div>
      {answered ? next : before}
      {problem && (
        <p role="alert" className="mb-2 rounded-xl bg-rose-500/20 px-3 py-2 text-sm text-rose-100">
          {problem}
        </p>
      )}
      <div className="flex items-center gap-2.5">
        <span role="status" className={call ? cx("truncate rounded-full px-3 py-1 text-sm font-bold", call.good ? "bg-mint" : "bg-rose-500") : "sr-only"}>
          {call?.text}
        </span>
        {answered && (
          <Button tone="dark" className="shrink-0" onClick={onWhy}>
            Why?
          </Button>
        )}
        {answered && (
          <Button ref={focusOnMount} tone="surface" aria-disabled={!onNext || undefined} className="ml-auto shrink-0 aria-disabled:cursor-not-allowed aria-disabled:opacity-60" onClick={() => onNext?.()}>
            {nextLabel}
          </Button>
        )}
      </div>
    </div>
  );
}

// Keys for a penalty or a training card: 1 to 8 (or A to H) pick an answer; Enter, once it's called, goes on (a focused
// button or link takes its own Enter). on: while it's being played, and Why? isn't open.
export function useTurnKeys(on: boolean, keys: { answered: boolean; count: number; onPick: (index: number) => void; onNext: (() => void) | null }): void {
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const target = e.target as Element | null;
    if (e.metaKey || e.ctrlKey || e.altKey || target?.closest("input, textarea, select, [contenteditable]")) return;
    if (!keys.answered) {
      const n = /^[1-8]$/.test(e.key) ? Number(e.key) - 1 : e.key.length === 1 ? LETTERS.indexOf(e.key.toUpperCase()) : -1;
      if (n >= 0 && n < keys.count) keys.onPick(n);
    } else if (e.key === "Enter" && keys.onNext && !target?.closest("button, a")) keys.onNext();
  });
  useEffect(() => {
    if (!on) return;
    const listen = (e: KeyboardEvent) => onKey(e);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, [on]);
}
