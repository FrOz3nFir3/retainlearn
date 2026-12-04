// A flashcard in a dialog, new or changed (the prototype's FlashcardEditor): its question and answer, how the answer is
// reviewed (in recall points worked out from its bold labels, titles and lists, which its editors can rename, leave out,
// split or add to, or as one card), and a preview as learners see it. What's done here goes into your changes (the
// bar saves or suggests them). A guest sees it as learners do, with a way to sign in.
import { useId, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { EDITING } from "@retainlearn/core";
import type { Flashcard, FlashcardFields, RecallOverrides } from "@retainlearn/core";
import { Button, buttonClass } from "#components/ui/Button.tsx";
import { Dialog } from "#components/ui/Dialog.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { RichField } from "#components/ui/RichEditor.tsx";
import { RichText } from "#components/ui/RichText.tsx";
import { MIN_POINTS, analyzeAnswer, knownKeys, orphanedOverrides, withOverrides } from "#features/classes/recallPoints.ts";
import { cx } from "#utils/cx.ts";
import { plural } from "#utils/format.ts";
import { textOf } from "#utils/safeHtml.ts";
import { RecallMap } from "./RecallMap.tsx";
import type { Override, Overrides } from "./RecallMap.tsx";
import { isBlank } from "./shared.ts";
import type { Access } from "./shared.ts";

// The changes worth keeping: only for points and parts the answer still has, only real ones. null: all as worked out.
function recallOf(mode: RecallOverrides["mode"], overrides: Overrides, keys: ReadonlySet<string>): RecallOverrides | null {
  const points: RecallOverrides["points"] = {};
  for (const [key, o] of Object.entries(overrides)) {
    if (!keys.has(key)) continue;
    const label = o.label?.trim().slice(0, EDITING.recallLabel);
    const kept = { ...(o.hidden ? { hidden: true as const } : {}), ...(o.add ? { add: true as const } : {}), ...(o.split ? { split: true as const } : {}), ...(label ? { label } : {}) };
    if (Object.keys(kept).length) points[key] = kept;
  }
  return mode === "whole" || Object.keys(points).length ? { mode, points } : null;
}
const canon = (r: RecallOverrides | null | undefined) =>
  JSON.stringify([
    r?.mode ?? "auto",
    Object.entries(r?.points ?? {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, p]) => [k, !!p.hidden, !!p.add, !!p.split, p.label ?? ""]),
  ]);
const wordsIn = (html: string) => textOf(html).split(" ").filter(Boolean).length;
const tooLong = (html: string) => html.length > EDITING.html;

type Props = {
  eyebrow: string;
  // As it is in your changes; null: a new one.
  flashcard: Flashcard | null;
  index: number;
  access: Access;
  onClose: () => void;
  // A change's fields: the ones changed, or all of a new one's.
  onDone: (fields: Partial<FlashcardFields>) => void;
};

export function FlashcardDialog({ eyebrow, flashcard, index, access, onClose, onDone }: Props) {
  const readOnly = access === "guest";
  const location = useLocation();
  const [question, setQuestion] = useState({ html: flashcard?.question ?? "", changed: false });
  const [answer, setAnswer] = useState({ html: flashcard?.answer ?? "", changed: false });
  const [mode, setMode] = useState<RecallOverrides["mode"]>(flashcard?.recall?.mode ?? "auto");
  const [overrides, setOverrides] = useState<Overrides>(() => ({ ...(flashcard?.recall?.points ?? {}) }));
  const [preview, setPreview] = useState(false);
  const [tried, setTried] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const radioName = useId();

  // The editor tidies what it loads, so a field you didn't touch keeps its text as it was.
  const questionHtml = question.changed || !flashcard ? question.html : flashcard.question;
  const answerHtml = answer.changed || !flashcard ? answer.html : flashcard.answer;
  const analysis = useMemo(() => analyzeAnswer(answerHtml), [answerHtml]);
  const keys = useMemo(() => knownKeys(analysis), [analysis]);
  const recall = recallOf(mode, overrides, keys);
  const used = mode === "whole" ? [] : withOverrides(analysis, recall);
  // Points in use whose prompt is only their first words (a bullet with nothing to prompt it, or a part made a point
  // without a prompt yet).
  const unnamed = used.filter((p) => !p.cue).length;
  const added = used.filter((p) => p.kind === "added").length;
  const hasParts = analysis.blocks.some((b) => b.kind !== "title");
  const orphans = flashcard ? orphanedOverrides(analysis, flashcard.recall) : [];
  const words = wordsIn(answerHtml);

  const errors = {
    question: isBlank(questionHtml) ? "Add a question." : tooLong(questionHtml) ? `Keep the question to ${EDITING.html.toLocaleString("en")} characters.` : null,
    answer: isBlank(answerHtml) ? "Add an answer." : tooLong(answerHtml) ? `Keep the answer to ${EDITING.html.toLocaleString("en")} characters.` : null,
  };
  const knownRecall = flashcard?.recall ? { ...flashcard.recall, points: Object.fromEntries(Object.entries(flashcard.recall.points).filter(([k]) => keys.has(k))) } : null;
  // Changes to points the answer no longer has go with an edit to the answer; on their own they aren't a change.
  const recallChanged = !!flashcard && (canon(recall) !== canon(knownRecall) || (answer.changed && orphans.length > 0));
  const changed = flashcard ? question.changed || answer.changed || recallChanged : !isBlank(questionHtml) || !isBlank(answerHtml);

  const override = (key: string, patch: Override) => setOverrides((o) => ({ ...o, [key]: { ...(o[key] ?? {}), ...patch } }));
  const done = () => {
    setTried(true);
    if (readOnly || errors.question || errors.answer || !changed) return;
    onDone(
      flashcard
        ? { ...(question.changed ? { question: questionHtml } : {}), ...(answer.changed ? { answer: answerHtml } : {}), ...(recallChanged ? { recall } : {}) }
        : { question: questionHtml, answer: answerHtml, recall },
    );
    onClose();
  };

  const title = readOnly ? `Flashcard ${index + 1}` : flashcard ? `Edit flashcard ${index + 1}` : "New flashcard";
  const footer = readOnly ? (
    <>
      <Button onClick={onClose}>Close</Button>
      <Link to="/sign-in" state={{ returnTo: `${location.pathname}${location.search}` }} className={buttonClass("primary")}>
        Sign in to edit
      </Link>
    </>
  ) : leaving ? (
    <>
      <span className="mr-auto self-center text-sm font-semibold text-bell-ink">Close without keeping your edits?</span>
      <Button data-autofocus onClick={() => setLeaving(false)}>
        Keep editing
      </Button>
      <Button tone="danger" onClick={onClose}>
        Discard edits
      </Button>
    </>
  ) : (
    <>
      {flashcard && !changed && <span className="mr-auto self-center text-xs text-ink/50">No changes yet</span>}
      <Button onClick={onClose}>Cancel</Button>
      <Button tone="primary" disabled={!changed} onClick={done}>
        {flashcard ? "Update flashcard" : "Add flashcard"}
      </Button>
    </>
  );

  return (
    <Dialog
      title={title}
      eyebrow={eyebrow}
      onClose={onClose}
      onCloseRequest={() => {
        if (readOnly || !changed) return true;
        setLeaving(true);
        return false;
      }}
      wide
      footer={footer}
    >
      <div className="space-y-4">
        {readOnly && flashcard ? (
          <>
            <section>
              <h2 className="mb-1 text-xs font-semibold text-ink/50">Question</h2>
              <RichText html={flashcard.question} />
            </section>
            <section>
              <h2 className="mb-1 text-xs font-semibold text-ink/50">Answer</h2>
              <RichText html={flashcard.answer} />
            </section>
          </>
        ) : (
          <>
            <RichField
              label="Question"
              value={flashcard?.question ?? ""}
              onChange={(html, c) => setQuestion({ html, changed: c })}
              error={tried ? errors.question : null}
              placeholder="What should someone be able to recall?"
              className="min-h-20"
            />
            <RichField
              label="Answer"
              value={flashcard?.answer ?? ""}
              onChange={(html, c) => setAnswer({ html, changed: c })}
              error={tried ? errors.answer : null}
              hint="Bold labels, titles and lists become recall points by themselves. You can make any other part a point below."
              placeholder="The full answer. Detail is welcome."
              className="min-h-44"
            />
          </>
        )}

        <section aria-labelledby={`${radioName}-reviewed`} className="rounded-xl bg-brand/[0.05] p-3 text-sm">
          <h2 id={`${radioName}-reviewed`} className="flex flex-wrap items-center gap-2 font-semibold text-brand">
            <Icon name="sparkle" className="size-4" />
            {mode === "whole" || (hasParts && used.length < MIN_POINTS) ? "Reviewed as one card" : hasParts ? `Reviewed in ${plural(used.length, "recall point")}` : "No recall points yet"}
            {mode !== "whole" && added > 0 && <span className="font-normal text-ink/60">({added} added by you)</span>}
          </h2>
          <details className="mt-1 text-xs text-ink/60">
            <summary className="cursor-pointer font-semibold hover:text-brand">How points are found</summary>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              <li>
                A bullet that starts with bold words (<strong>Scope:</strong> …) is a point, asked by those words.
              </li>
              <li>Plain bullets are one point together, asked by the sentence before them.</li>
              <li>A titled part with no list is a point, asked by its title.</li>
              <li>The opening is a point, asked by the term it defines, or as "The short answer".</li>
              <li>Text after a list, and code, aren't asked: make any of them a point below.</li>
            </ul>
            <p className="mt-1">Learners recall one point at a time, and only the ones they miss come back.</p>
          </details>
          {unnamed > 0 && mode !== "whole" && !readOnly && (
            <p className="mt-2 rounded-lg bg-bell-wash px-2.5 py-1.5 text-xs text-bell-ink">
              {plural(unnamed, "point")} {unnamed === 1 ? "has" : "have"} no prompt, so learners only see {unnamed === 1 ? "its" : "their"} first words. Write one below (marked "Needs a prompt").
            </p>
          )}

          {hasParts && (
            <fieldset className="mt-3" disabled={readOnly}>
              <legend className="sr-only">How this flashcard is reviewed</legend>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ["auto", "Review in recall points"],
                    ["whole", "Review as one card"],
                  ] as const
                ).map(([value, label]) => (
                  <label
                    key={value}
                    className={cx(
                      "flex min-h-9 items-center rounded-full border px-3 text-xs font-semibold transition-colors has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-brand/20 pointer-coarse:min-h-11",
                      !readOnly && "cursor-pointer",
                      mode === value ? "border-brand bg-brand text-white" : "border-ink/12 bg-surface text-ink/70 hover:border-brand/50",
                    )}
                  >
                    <input type="radio" name={radioName} className="sr-only" checked={mode === value} onChange={() => setMode(value)} />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          {hasParts && mode !== "whole" && (
            <div className="mt-3">
              <p className="text-[11px] font-semibold text-ink/55">
                {readOnly ? "The answer, part by part" : "The answer, part by part: untick a point to stop asking it, rename its prompt, or make a part that isn't asked a point"}
              </p>
              <RecallMap analysis={analysis} overrides={overrides} onOverride={override} readOnly={readOnly} />
            </div>
          )}

          {hasParts && mode !== "whole" && used.length < MIN_POINTS && <p className="mt-2 text-xs text-ink/60">With fewer than {MIN_POINTS} points in use, the flashcard is reviewed as one card.</p>}
          {mode === "whole" && <p className="mt-2 text-xs text-ink/60">Learners see the whole answer and rate how well they knew it.</p>}
          {orphans.length > 0 && !readOnly && (
            <p className="mt-2 rounded-lg bg-bell-wash px-2.5 py-1.5 text-xs text-bell-ink">
              {orphans.length === 1 ? "1 earlier change to a point no longer matches" : `${orphans.length} earlier changes to points no longer match`} the answer (its words changed), so{" "}
              {orphans.length === 1 ? "it's" : "they're"} dropped when you update the flashcard.
            </p>
          )}
          {words > 150 && !readOnly && (
            <p className="mt-2 text-xs text-bell-ink">This answer is {words} words. It stays one flashcard: learners recall it point by point, and only the points they miss come back.</p>
          )}
        </section>

        {!readOnly && (
          <div>
            <Button size="sm" icon={preview ? "chevronUp" : "eye"} aria-expanded={preview} onClick={() => setPreview((p) => !p)}>
              {preview ? "Hide preview" : "Show preview"}
            </Button>
            {preview && (
              <div className="mt-2 overflow-hidden rounded-2xl border border-ink/10">
                <div className="bg-brand px-4 py-3">
                  <p className="text-[11px] font-semibold text-white/70">Question</p>
                  {isBlank(questionHtml) ? <p className="text-sm text-white/60">Nothing yet</p> : <RichText html={questionHtml} className="!text-white [&_strong]:!text-white" />}
                </div>
                <div className="bg-surface px-4 py-3">
                  <p className="text-[11px] font-semibold text-bell-ink">Answer</p>
                  {isBlank(answerHtml) ? <p className="text-sm text-ink/45">Nothing yet</p> : <RichText html={answerHtml} />}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
