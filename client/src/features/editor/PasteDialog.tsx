// Pasting several flashcards or quiz questions at once (paste.ts reads them; PLAN 14.14, point 3): the text, what it
// found as you type, what can't be read and where, and for questions the flashcard to link them to. They're added to
// your changes at the end of the list, as many as one save takes.
import { useId, useMemo, useState } from "react";
import { EDITING } from "@retainlearn/core";
import { Button } from "#components/ui/Button.tsx";
import { Dialog } from "#components/ui/Dialog.tsx";
import { Field, inputClass } from "#components/ui/Field.tsx";
import { PickList } from "#components/ui/PickList.tsx";
import { cx } from "#utils/cx.ts";
import { plural } from "#utils/format.ts";
import { textOf } from "#utils/safeHtml.ts";
import { addItems, newFlashcard, newQuestion, roomFor } from "./draft.ts";
import type { ItemKind } from "./draft.ts";
import { pasteFlashcards, pasteQuestions } from "./paste.ts";
import { clip, flashcardOptions } from "./shared.ts";
import type { Draft } from "./useDraft.ts";

const SHOWN = 30;

const HOW = {
  flashcard:
    "From a spreadsheet, Quizlet or Anki: the question and its answer in two columns. From a document, or typed: each question on a line, its answer on the lines under it, and a blank line before the next. Lines starting with \"- \" or \"1. \" become lists.",
  question:
    "From a spreadsheet: the question, the right answer, then the wrong answers in the columns after. From a document, or typed: the question, the right answer, then 1 to 7 wrong answers, one to a line, and a blank line before the next question.",
};
const EXAMPLE = {
  flashcard: "What does HTTP stand for?\nHyperText Transfer Protocol\n\nName two HTTP methods.\n- GET\n- POST",
  question: "Which HTTP method reads a resource?\nGET\nPOST\nDELETE\n\nWhat does a 404 mean?\nNot found\nServer error",
};

type Props = {
  kind: ItemKind;
  draft: Draft;
  eyebrow: string;
  // Questions pasted while the list shows one flashcard's are linked to it, unless you pick otherwise.
  linkTo?: string | null;
  onClose: () => void;
  onAdded: (count: number) => void;
};

export function PasteDialog({ kind, draft, eyebrow, linkTo = null, onClose, onAdded }: Props) {
  const [text, setText] = useState("");
  const [link, setLink] = useState(linkTo ?? "");
  const linkLabel = useId();
  const word = kind === "flashcard" ? "flashcard" : "quiz question";
  const found = useMemo(() => (kind === "flashcard" ? { kind, ...pasteFlashcards(text) } : { kind, ...pasteQuestions(text) }), [kind, text]);
  const preview = useMemo(
    () =>
      found.kind === "flashcard"
        ? found.items.map((f) => ({ title: textOf(f.question), detail: textOf(f.answer) }))
        : found.items.map((q) => ({ title: textOf(q.question), detail: `Right answer: ${textOf(q.answer)}. Wrong: ${q.wrongAnswers.map((w) => textOf(w)).join(", ")}.` })),
    [found],
  );
  const list = kind === "flashcard" ? draft.draft.flashcards : draft.draft.questions;
  const room = Math.max(0, Math.min(roomFor(draft.changes), EDITING.items - list.length));
  const n = preview.length;
  const problems = found.problems;
  const ready = n > 0 && !problems.length && n <= room;

  const add = () => {
    if (!ready) return;
    const items = found.kind === "flashcard" ? found.items.map((f) => newFlashcard(f)) : found.items.map((q) => newQuestion({ ...q, flashcardId: link || null }));
    draft.edit((d) => addItems(d, kind, items));
    onAdded(items.length);
    onClose();
  };

  return (
    <Dialog
      title={`Paste ${word}s`}
      eyebrow={eyebrow}
      onClose={onClose}
      wide
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone="primary" disabled={!ready} onClick={add}>
            {n ? `Add ${plural(n, word)}` : `Add ${word}s`}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <Field label={`Your ${word}s`} hint={HOW[kind]}>
          {({ id, describedBy }) => (
            <textarea
              id={id}
              aria-describedby={describedBy}
              data-autofocus
              value={text}
              rows={9}
              placeholder={EXAMPLE[kind]}
              onChange={(e) => setText(e.target.value)}
              className={cx(inputClass, "min-h-40 resize-y")}
            />
          )}
        </Field>

        {kind === "question" && (
          <div className="space-y-1.5">
            <label id={linkLabel} className="block text-sm font-semibold">
              Link them to
            </label>
            <PickList aria-labelledby={linkLabel} value={link} onChange={setLink} options={flashcardOptions(draft.draft.flashcards, [{ value: "", label: "No flashcard yet" }])} />
            <p className="text-xs text-ink/50">A new quiz question needs the flashcard that teaches it, or an explanation, before it's saved. You can link each one to its own flashcard after.</p>
          </div>
        )}

        <p role="status" className="font-semibold">
          {!text.trim()
            ? ""
            : n
              ? `Found ${plural(n, word)}.${problems.length ? ` ${plural(problems.length, "part")} can't be read yet.` : ""}`
              : problems.length
                ? `No ${word}s can be read yet.`
                : ""}
        </p>
        {n > room && (
          <p className="rounded-xl bg-orange-wash px-3 py-2 text-orange-ink">
            {room ? `Only ${room} more fit in one save (${EDITING.changes} changes, ${EDITING.items.toLocaleString("en")} ${word}s a set): paste up to ${room}, save, then paste the rest.` : `There's no room for more in one save: save your changes first.`}
          </p>
        )}
        {problems.length > 0 && (
          <div className="rounded-xl bg-rose-wash px-3 py-2 text-rose-ink">
            <p className="font-semibold">Fix {problems.length === 1 ? "this" : "these"} in the text to add them:</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {problems.slice(0, 8).map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            {problems.length > 8 && <p className="mt-1 text-xs">And {problems.length - 8} more.</p>}
          </div>
        )}
        {n > 0 && (
          <ol className="space-y-1.5" aria-label={`The ${word}s found`}>
            {preview.slice(0, SHOWN).map((item, i) => (
              <li key={i} className="flex gap-2.5 rounded-xl border border-ink/[0.07] px-3 py-2">
                <span className={cx("grid size-7 shrink-0 place-items-center rounded-lg text-xs font-bold tabular-nums", kind === "flashcard" ? "bg-brand/10 text-brand" : "bg-bell-wash text-bell-ink")}>
                  {list.length + i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 font-semibold">{clip(item.title, 160)}</span>
                  <span className="mt-0.5 line-clamp-2 text-xs text-ink/60">{clip(item.detail, 200)}</span>
                </span>
              </li>
            ))}
          </ol>
        )}
        {n > SHOWN && <p className="text-xs text-ink/50">And {n - SHOWN} more.</p>}
      </div>
    </Dialog>
  );
}
