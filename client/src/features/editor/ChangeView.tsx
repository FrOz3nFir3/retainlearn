// One change to a study set, shown in full: before and after for each field it edits (of a long text, only the
// paragraphs that changed, with the whole text a tap away), a new or deleted item whole, how a flashcard is reviewed in
// sentences, and a new order as the items it moved. For a suggestion's changes, the history and the list of your own;
// items are named against the set given (its numbers).
import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { DIFFICULTY } from "@retainlearn/core";
import type { Change, Difficulty, EditableSet, Flashcard, Question, RecallOverrides } from "@retainlearn/core";
import { Chip } from "#components/ui/Chip.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { RichText } from "#components/ui/RichText.tsx";
import { Button } from "#components/ui/Button.tsx";
import { analyzeAnswer, knownKeys } from "#features/classes/recallPoints.ts";
import { cx } from "#utils/cx.ts";
import { ordinal, plural } from "#utils/format.ts";
import { textOf } from "#utils/safeHtml.ts";
import { FIELD_NAMES, describeRecall, movedIn } from "./changeText.ts";
import { DifficultyChip, whyOf } from "./QuestionMeta.tsx";
import { clip } from "./shared.ts";

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const difficultyName = (d: Difficulty | null | undefined) => (d ? DIFFICULTY[d].label : "Auto");
const yesNo = (on: boolean | undefined) => (on ? "Yes" : "No");
const linkName = (set: EditableSet, id: string | null | undefined) => {
  if (!id) return "Not linked";
  const i = set.flashcards.findIndex((f) => f._id === id);
  return i < 0 ? "A flashcard that isn't in the set" : `Flashcard ${i + 1}: ${clip(textOf(set.flashcards[i]?.question), 80)}`;
};
const listHtml = (items: readonly string[] | undefined) => (items?.length ? `<ol>${items.map((html) => `<li>${html}</li>`).join("")}</ol>` : "");

// labels: what the two sides of an edit are ("Before" and "After"; a clash's "Theirs, live now" and "Yours").
export function ChangeView({ change, set, labels }: { change: Change; set: EditableSet; labels?: [string, string] }) {
  switch (change.kind) {
    case "addFlashcard":
      return <FlashcardPreview flashcard={{ _id: change.id, ...change.flashcard }} tone="mint" />;
    case "deleteFlashcard":
      return <FlashcardPreview flashcard={{ _id: change.id, ...change.before }} tone="rose" />;
    case "addQuestion":
      return <QuestionPreview question={{ _id: change.id, ...change.question }} set={set} tone="mint" />;
    case "deleteQuestion":
      return <QuestionPreview question={{ _id: change.id, ...change.before }} set={set} tone="rose" />;
    case "editFlashcard": {
      const answer = change.after.answer ?? set.flashcards.find((f) => f._id === change.id)?.answer ?? change.before.answer ?? "";
      return (
        <div className="space-y-3">
          {change.after.question !== undefined && <BeforeAfter labels={labels} label="Question" before={change.before.question ?? ""} after={change.after.question} />}
          {change.after.answer !== undefined && <BeforeAfter labels={labels} label="Answer" before={change.before.answer ?? ""} after={change.after.answer} />}
          {change.after.recall !== undefined && <RecallChanges before={change.before.recall} after={change.after.recall} answer={answer} />}
          {change.after.usualOnly !== undefined && <BeforeAfter labels={labels} label={capital(FIELD_NAMES.usualOnly)} before={yesNo(change.before.usualOnly)} after={yesNo(change.after.usualOnly)} plain />}
        </div>
      );
    }
    case "editQuestion":
      return (
        <div className="space-y-3">
          {(Object.keys(change.after) as (keyof typeof change.after)[]).map((field) => {
            const label = capital(FIELD_NAMES[field]);
            if (field === "wrongAnswers") return <BeforeAfter key={field} labels={labels} label={label} before={listHtml(change.before.wrongAnswers)} after={listHtml(change.after.wrongAnswers)} />;
            if (field === "flashcardId") return <BeforeAfter key={field} labels={labels} label={label} before={linkName(set, change.before.flashcardId)} after={linkName(set, change.after.flashcardId)} plain />;
            if (field === "difficulty") return <BeforeAfter key={field} labels={labels} label={label} before={difficultyName(change.before.difficulty)} after={difficultyName(change.after.difficulty)} plain />;
            if (field === "usualOnly") return <BeforeAfter key={field} labels={labels} label={label} before={yesNo(change.before.usualOnly)} after={yesNo(change.after.usualOnly)} plain />;
            return <BeforeAfter key={field} labels={labels} label={label} before={(change.before[field] as string | undefined) ?? ""} after={(change.after[field] as string | undefined) ?? ""} />;
          })}
        </div>
      );
    case "editDetails":
      return (
        <div className="space-y-3">
          {(Object.keys(change.after) as (keyof typeof change.after)[]).map((field) => (
            <BeforeAfter key={field} labels={labels} label={capital(FIELD_NAMES[field])} before={change.before[field] ?? ""} after={change.after[field] ?? ""} plain={field !== "description"} />
          ))}
        </div>
      );
    case "orderFlashcards":
    case "orderQuestions": {
      const items: readonly (Flashcard | Question)[] = change.kind === "orderFlashcards" ? set.flashcards : set.questions;
      return <OrderView moved={movedIn(change.before, change.after)} items={items} word={change.kind === "orderFlashcards" ? "flashcard" : "quiz question"} />;
    }
  }
}

// A new order as the items it moved: "Moved to 1st: What is a closure?".
function OrderView({ moved, items, word }: { moved: { id: string; to: number }[]; items: readonly (Flashcard | Question)[]; word: string }) {
  const SHOWN = 8;
  if (!moved.length) return <p className="text-sm text-ink/65">The {word}s that moved are no longer in the set.</p>;
  return (
    <div>
      <p className="text-xs font-semibold text-ink/65">{plural(moved.length, `${word} moved`, `${word}s moved`)}</p>
      <ul className="mt-1 space-y-1 text-sm">
        {moved.slice(0, SHOWN).map(({ id, to }) => {
          const item = items.find((x) => x._id === id);
          return (
            <li key={id} className="flex gap-2">
              <span className="shrink-0 font-semibold text-ink/65">To {ordinal(to)}:</span>
              <span className="min-w-0 truncate">{item ? clip(textOf(item.question), 100) || "No question yet" : `A ${word} no longer in the set`}</span>
            </li>
          );
        })}
      </ul>
      {moved.length > SHOWN && <p className="mt-1 text-xs text-ink/65">And {moved.length - SHOWN} more.</p>}
    </div>
  );
}

function RecallChanges({ before, after, answer }: { before: RecallOverrides | null | undefined; after: RecallOverrides | null; answer: string }) {
  const lines = useMemo(() => describeRecall(before, after, knownKeys(analyzeAnswer(answer))), [before, after, answer]);
  return (
    <section>
      <h3 className="mb-1 text-xs font-semibold text-ink/65">How it's reviewed</h3>
      <ul className="list-disc space-y-0.5 pl-5 text-sm">{lines.length ? lines.map((line) => <li key={line}>{line}</li>) : <li>Back to the points worked out from the answer</li>}</ul>
    </section>
  );
}

// ---------- Before and after ----------

// A text's top-level blocks (its paragraphs, lists and code), so a long answer with one tip added shows just that tip.
// Parsed into a document that's never shown; what's shown goes through RichText, which sanitizes.
const parser = typeof DOMParser === "undefined" ? null : new DOMParser();
function blocksOf(html: string): string[] {
  if (!parser) return [html];
  return [...parser.parseFromString(html, "text/html").body.childNodes].map((n) => (n.nodeType === 1 ? (n as Element).outerHTML : (n.textContent ?? ""))).filter((s) => s.trim());
}
// The blocks that changed between two texts: what's the same at the start and the end is left out, and counted.
function changedBlocks(before: string, after: string) {
  const a = blocksOf(before);
  const b = blocksOf(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  return { before: a.slice(start, a.length - end).join(""), after: b.slice(start, b.length - end).join(""), same: start + end };
}

// plain: text, not HTML (a name, a link, a difficulty).
function BeforeAfter({ label, before, after, plain = false, labels = ["Before", "After"] }: { label: string; before: string; after: string; plain?: boolean; labels?: [string, string] }) {
  const [full, setFull] = useState(false);
  const diff = useMemo(() => (plain ? null : changedBlocks(before, after)), [plain, before, after]);
  const partial = !!diff && diff.same > 0 && !full;
  const side = (html: string, empty: string) =>
    plain ? <p className="text-sm">{html || "Nothing"}</p> : textOf(html) ? <RichText html={html} className="!text-sm" /> : <p className="text-sm text-ink/65">{empty}</p>;
  return (
    <section>
      <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
        <h3 className="text-xs font-semibold text-ink/65">{label}</h3>
        {!!diff && diff.same > 0 && (
          <>
            <span className="text-[11px] text-ink/65">{full ? "The full text" : `Only the changed part: ${plural(diff.same, "unchanged paragraph")} left out`}</span>
            <Button tone="link" className="text-[11px]" onClick={() => setFull((f) => !f)}>
              {full ? "Show only the changes" : "Show the full text"}
            </Button>
          </>
        )}
      </div>
      <div className="grid gap-2 md:grid-cols-2">
        <div className="min-w-0 rounded-xl border border-rose-ink/20 bg-rose-wash/40 p-3">
          <p className="mb-1 text-[11px] font-semibold text-rose-ink">{labels[0]}</p>
          {side(partial ? (diff?.before ?? "") : before, partial ? "Nothing removed here" : "Empty")}
        </div>
        <div className="min-w-0 rounded-xl border border-mint/30 bg-mint-wash/40 p-3">
          <p className="mb-1 text-[11px] font-semibold text-mint-ink">{labels[1]}</p>
          {side(partial ? (diff?.after ?? "") : after, partial ? "Removed" : "Empty")}
        </div>
      </div>
    </section>
  );
}

// ---------- Whole items ----------

const BOX: Record<"mint" | "rose" | "plain", string> = {
  mint: "border-mint/30 bg-mint-wash/40",
  rose: "border-rose-ink/20 bg-rose-wash/40",
  plain: "border-ink/10 bg-surface",
};
const HEAD: Record<"mint" | "rose" | "plain", [string, string]> = { mint: ["Added", "text-mint-ink"], rose: ["Deleted", "text-rose-ink"], plain: ["", ""] };

function FlashcardPreview({ flashcard, tone = "plain" }: { flashcard: Flashcard; tone?: "mint" | "rose" | "plain" }) {
  return (
    <div className={cx("space-y-2 rounded-xl border p-3", BOX[tone])}>
      {tone !== "plain" && <p className={cx("text-[11px] font-semibold", HEAD[tone][1])}>{HEAD[tone][0]}</p>}
      <RichText html={flashcard.question} className="!text-sm font-semibold" />
      <RichText html={flashcard.answer} className="!text-sm" />
      {flashcard.recall && <RecallChanges before={null} after={flashcard.recall} answer={flashcard.answer} />}
      {flashcard.usualOnly && <Chip tone="neutral">Asked the usual way only</Chip>}
    </div>
  );
}

export function QuestionPreview({ question, set, tone = "plain" }: { question: Question; set: EditableSet; tone?: "mint" | "rose" | "plain" }) {
  const why = whyOf(question, set.flashcards);
  return (
    <div className={cx("space-y-2 rounded-xl border p-3", BOX[tone])}>
      {tone !== "plain" && <p className={cx("text-[11px] font-semibold", HEAD[tone][1])}>{HEAD[tone][0]}</p>}
      <RichText html={question.question} className="!text-sm font-semibold" />
      <ul className="space-y-1">
        <Option right html={question.answer} />
        {question.wrongAnswers.map((html, i) => (
          <Option key={i} html={html} />
        ))}
      </ul>
      <div className="flex flex-wrap gap-1.5">
        {why.linked >= 0 ? <Chip tone="brand">Linked to flashcard {why.linked + 1}</Chip> : why.missing ? <Chip tone="rose">Its flashcard is gone</Chip> : <Chip tone="cold">Not linked</Chip>}
        {!why.has && <Chip tone="orange">No "why" yet</Chip>}
        <DifficultyChip question={question} />
        {question.usualOnly && <Chip tone="neutral">Asked the usual way only</Chip>}
      </div>
      {why.explained && (
        <div>
          <p className="text-[11px] font-semibold text-ink/65">Explanation</p>
          <RichText html={question.explanation} className="!text-sm" />
        </div>
      )}
    </div>
  );
}

function Option({ html, right = false }: { html: string; right?: boolean }): ReactNode {
  return (
    <li className="flex items-start gap-2 rounded-lg bg-surface px-2.5 py-1.5">
      <Icon name={right ? "check" : "x"} className={cx("mt-0.5 size-4 shrink-0", right ? "text-mint-ink" : "text-ink/35")} />
      <span className="sr-only">{right ? "Right answer: " : "Wrong answer: "}</span>
      <RichText html={html} className="!text-sm" />
    </li>
  );
}
