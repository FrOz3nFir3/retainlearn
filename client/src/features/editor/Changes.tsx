// Your changes, said plainly (PLAN 14.14): the bar across the editor while any aren't saved or sent ("5 changes not
// saved yet. Only you can see them.", with Review, Discard all, and Save changes or Suggest changes), the note on
// coming back to changes kept on this device, the note while your suggestion waits for review, and the dialogs they
// open: the list of your changes (each with its Undo), sending a suggestion with a note, and the questions asked first.
import { useEffect, useRef, useState } from "react";
import { EDITING, summarizeChanges } from "@retainlearn/core";
import type { Change, EditableSet, SuggestionView } from "@retainlearn/core";
import { problemOf } from "#api/problem.ts";
import { Button } from "#components/ui/Button.tsx";
import { Confirm } from "#components/ui/Confirm.tsx";
import { Dialog } from "#components/ui/Dialog.tsx";
import { Field, inputClass } from "#components/ui/Field.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { toast } from "#components/ui/Toast.tsx";
import { EDITOR_FOOTER } from "#features/paths/PathEditorSkeleton.tsx";
import { daysAgoInWords } from "#features/report-card/reportCardStats.ts";
import { cx } from "#utils/cx.ts";
import { plural } from "#utils/format.ts";
import { describeChange } from "./changeText.ts";
import { ChangeView } from "./ChangeView.tsx";
import { bigDelete, undoDetails, undoItem, undoOrder } from "./draft.ts";
import type { Draft, Outcome } from "./useDraft.ts";

type Role = "editor" | "contributor";
const changes = (n: number) => plural(n, "change");

// ---------- The bar ----------

type BarProps = { draft: Draft; role: Role; suggestion: SuggestionView | null; onReview: () => void; onDiscard: () => void; onSuggest: () => void };

export function ChangesBar({ draft, role, suggestion, onReview, onDiscard, onSuggest }: BarProps) {
  const [problems, setProblems] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [big, setBig] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const n = draft.unsent.length;
  const shown = n > 0 || draft.clashes.length > 0;

  // Focus never ends up hidden behind the bar: the page keeps clear of it as it scrolls (guide: form-factor-adaptation).
  useEffect(() => {
    const el = bar.current;
    if (!shown || !el) return;
    const root = document.documentElement;
    const fit = () => (root.style.scrollPaddingBottom = `${Math.max(0, window.innerHeight - el.getBoundingClientRect().top) + 8}px`);
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    window.addEventListener("resize", fit);
    fit();
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", fit);
      root.style.scrollPaddingBottom = "";
    };
  }, [shown]);
  useEffect(() => {
    setFailure(null);
    if (!draft.problems.length) setProblems(false);
  }, [draft.changes, draft.problems.length]);

  if (!shown) return null;
  const editor = role === "editor";
  const status = n
    ? `${changes(n)} not ${editor ? "saved" : "sent"} yet. Only you can see ${n === 1 ? "it" : "them"}.`
    : `${plural(draft.clashes.length, "change")} of yours ${draft.clashes.length === 1 ? "clashes" : "clash"} with someone else's.`;

  const save = async () => {
    setFailure(null);
    if (draft.problems.length) return setProblems(true);
    if (!editor) return onSuggest();
    if (bigDelete(draft.base, draft.changes) && !big) return setBig(true);
    const outcome = await draft.save();
    if (!outcome.ok) return setFailure(problemOf(outcome.error, "Your changes weren't saved. Check your connection and try again."));
    toast(savedText(outcome));
  };

  return (
    <div ref={bar} className={cx(EDITOR_FOOTER, "z-10")}>
      {problems && draft.problems.length > 0 && (
        <div role="alert" className="basis-full rounded-xl bg-rose-wash px-3 py-2 text-sm text-rose-ink">
          <p className="font-semibold">Fix {draft.problems.length === 1 ? "this" : "these"} first:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {draft.problems.slice(0, 6).map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
          {draft.problems.length > 6 && <p className="mt-1 text-xs">And {draft.problems.length - 6} more.</p>}
        </div>
      )}
      <div className="min-w-0 basis-full sm:mr-auto sm:basis-auto">
        <p role="status" className="text-sm font-semibold">
          {status}
          {n > 0 && draft.clashes.length > 0 && <span className="font-normal text-orange-ink"> {plural(draft.clashes.length, "clash")} to settle above.</span>}
        </p>
        {failure ? (
          <p role="alert" className="text-xs font-medium text-rose-ink">
            {failure}
          </p>
        ) : (
          <p className="text-xs text-ink/55">
            {editor ? (draft.kept ? "Kept on this device until you save them." : "This browser can't keep them: save them before you leave.") : "An editor reviews suggestions before they go live."}
          </p>
        )}
      </div>
      {n > 0 && (
        <>
          <Button size="sm" icon="eye" onClick={onReview}>
            Review
          </Button>
          <Button size="sm" disabled={draft.busy} onClick={onDiscard}>
            Discard all
          </Button>
          <Button tone="primary" disabled={draft.busy} onClick={() => void save()} className="max-sm:flex-1">
            {draft.busy ? (editor ? "Saving…" : "Sending…") : editor ? "Save changes" : suggestion ? "Update suggestion" : "Suggest changes"}
          </Button>
        </>
      )}
      {big && (
        <BigDelete
          base={draft.base}
          changes={draft.changes}
          onClose={() => setBig(false)}
          onConfirm={() =>
            void draft.save().then((outcome) => {
              setBig(false);
              if (outcome.ok) toast(savedText(outcome));
              else setFailure(problemOf(outcome.error, "Your changes weren't saved. Check your connection and try again."));
            })
          }
        />
      )}
    </div>
  );
}

const savedText = (outcome: Extract<Outcome, { ok: true }>) => {
  const applied = outcome.saved?.applied ?? 0;
  // Nothing applied: every change clashed (they wait at the top), or a save that went through already left none.
  const first = applied ? `Saved ${changes(applied)}.` : outcome.clashes ? "Nothing saved yet." : "Already saved: nothing more to change.";
  const clash = outcome.clashes ? ` ${plural(outcome.clashes, "change")} clashed with someone else's: settle ${outcome.clashes === 1 ? "it" : "them"} at the top.` : "";
  const stale = outcome.reloaded ? "" : " Reload the page to see the set as it is now.";
  return `${first}${clash}${stale}`;
};

// Deleting a big part of the set asks first (PLAN 14.14, point 2).
function BigDelete({ base, changes: list, onClose, onConfirm }: { base: EditableSet; changes: readonly Change[]; onClose: () => void; onConfirm: () => void }) {
  const counts = bigDelete(base, list) ?? { flashcards: 0, questions: 0 };
  const parts = [
    counts.flashcards ? `${counts.flashcards} of the ${plural(base.flashcards.length, "flashcard")}` : "",
    counts.questions ? `${counts.questions} of the ${plural(base.questions.length, "quiz question")}` : "",
  ].filter(Boolean);
  return (
    <Confirm
      title="Delete a big part of the set?"
      tone="danger"
      confirmLabel="Save changes"
      onClose={onClose}
      onConfirm={onConfirm}
      body={
        <>
          <p>Saving deletes {parts.join(" and ")}. Learners lose them, and their progress in them.</p>
          <p className="mt-2">If it's a mistake, you can undo the whole save from the history.</p>
        </>
      }
    />
  );
}

// ---------- Notes at the top ----------

// Coming back to changes kept on this device from an earlier visit.
export function ReturnNote({ draft, role, onReview, onDiscard }: { draft: Draft; role: Role; onReview: () => void; onDiscard: () => void }) {
  const n = draft.unsent.length;
  if (draft.since === null || !n) return null;
  // In calendar days: changes made at 11pm are "from yesterday" at 1am (rounded, for the days clocks change).
  const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.max(0, Math.round((midnight(Date.now()) - midnight(draft.since)) / 864e5));
  const when = days === 0 ? "from earlier today" : `from ${daysAgoInWords(days)}`;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-bell-wash px-4 py-3 text-sm text-bell-ink">
      <Icon name="clock" className="size-5 shrink-0" />
      <p className="min-w-0 flex-1 basis-60">
        <span className="font-semibold">
          You have {changes(n)} {when} that {n === 1 ? "isn't" : "aren't"} {role === "editor" ? "saved" : "sent"}.
        </span>{" "}
        They were kept on this device.
      </p>
      <Button size="sm" onClick={onDiscard}>
        Discard
      </Button>
      <Button
        size="sm"
        tone="primary"
        onClick={() => {
          draft.acknowledge();
          onReview();
        }}
      >
        Review
      </Button>
    </div>
  );
}

// Your suggestion, while it waits for review (anyone else's editor).
export function WaitingNote({ suggestion, onView, onWithdraw }: { suggestion: SuggestionView; onView: () => void; onWithdraw: () => void }) {
  const left = suggestion.expiresAt ? Math.max(0, Math.ceil((Date.parse(suggestion.expiresAt) - Date.now()) / 864e5)) : null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-brand/[0.06] px-4 py-3 text-sm">
      <Icon name="inbox" className="size-5 shrink-0 text-brand" />
      <p className="min-w-0 flex-1 basis-60">
        <span className="font-semibold">Your suggestion is waiting for review: {changes(suggestion.changes.length)}.</span>{" "}
        <span className="text-ink/60">
          Its changes show in the lists, marked.{left !== null && ` It lapses in ${plural(left, "day")} if no one decides.`}
        </span>
      </p>
      <Button size="sm" onClick={onWithdraw}>
        Withdraw
      </Button>
      <Button size="sm" onClick={onView}>
        View
      </Button>
    </div>
  );
}

// ---------- Dialogs ----------

// Every change, each with its Undo, and each shown in full a tap away.
export function ChangesDialog({ draft, role, onClose }: { draft: Draft; role: Role; onClose: () => void }) {
  const undo = (c: Change) =>
    draft.edit((d, base) => {
      if (c.kind === "editDetails") return undoDetails(base, d);
      if (c.kind === "orderFlashcards") return undoOrder(base, d, "flashcard");
      if (c.kind === "orderQuestions") return undoOrder(base, d, "question");
      return undoItem(base, d, c.kind.endsWith("Flashcard") ? "flashcard" : "question", c.id);
    });
  const list = draft.changes;
  return (
    <Dialog
      title="Your changes"
      onClose={onClose}
      wide
      footer={
        <Button tone="primary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <p className="text-sm text-ink/65">
        {list.length ? `${summarizeChanges(list)}. ` : "No changes. "}
        {role === "editor" ? "Nothing here is live until you save." : "Nothing here is live until an editor accepts it."}
      </p>
      <ol className="mt-3 space-y-2">
        {list.map((c) => {
          const line = describeChange(c, draft.draft);
          const key = `${c.kind}:${"id" in c ? c.id : ""}`;
          return (
            <li key={key} className="rounded-xl border border-ink/[0.07] p-3">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{line.what}</p>
                  {line.about && <p className="mt-0.5 line-clamp-2 text-xs text-ink/60">{line.about}</p>}
                </div>
                <Button size="sm" icon="rotateLeft" onClick={() => undo(c)}>
                  Undo<span className="sr-only">: {line.what}</span>
                </Button>
              </div>
              <details className="mt-2">
                <summary className="cursor-pointer text-xs font-semibold text-brand hover:underline">Show the change</summary>
                <div className="mt-2">
                  <ChangeView change={c} set={draft.draft} />
                </div>
              </details>
            </li>
          );
        })}
      </ol>
    </Dialog>
  );
}

// Sending your suggestion, or replacing the one waiting: what it holds, and a note for its reviewers.
export function SuggestDialog({ draft, suggestion, onClose }: { draft: Draft; suggestion: SuggestionView | null; onClose: () => void }) {
  const [note, setNote] = useState(suggestion?.note ?? "");
  const [failure, setFailure] = useState<string | null>(null);
  const send = async () => {
    setFailure(null);
    const outcome = await draft.suggest(note.trim());
    if (!outcome.ok) return setFailure(problemOf(outcome.error, "Your suggestion wasn't sent. Check your connection and try again."));
    const n = draft.changes.length;
    toast(
      `${suggestion ? "Suggestion updated" : "Suggestion sent"}: ${changes(n)}. ${suggestion ? "It's back at the start of review." : "An editor reviews it before it goes live."}${outcome.clashes ? ` ${plural(outcome.clashes, "change")} ${outcome.clashes === 1 ? "clashes" : "clash"} with what someone changed since: the reviewer sees both.` : ""}`,
    );
    onClose();
  };
  return (
    <Dialog
      title={suggestion ? "Update your suggestion" : "Suggest changes"}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone="primary" disabled={draft.busy} onClick={() => void send()}>
            {draft.busy ? "Sending…" : suggestion ? "Update suggestion" : "Send suggestion"}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <p className="text-ink/70">
          <span className="font-semibold text-ink">{summarizeChanges(draft.changes)}.</span> An editor of this set accepts or declines each change.
          {suggestion ? " This replaces the suggestion that's waiting, and it goes back to the start of review." : " Until they decide, you can change it or withdraw it."}
        </p>
        <Field label="A note for the reviewers (optional)" hint="Why these changes: a source, what was wrong. Up to 500 characters.">
          {({ id, describedBy }) => (
            <textarea id={id} aria-describedby={describedBy} value={note} maxLength={EDITING.note} rows={3} onChange={(e) => setNote(e.target.value)} className={cx(inputClass, "min-h-20 resize-y")} />
          )}
        </Field>
        {failure && (
          <p role="alert" className="rounded-xl bg-rose-wash px-3 py-2 text-rose-ink">
            {failure}
          </p>
        )}
      </div>
    </Dialog>
  );
}

// Discarding: everything not saved or sent goes from this device.
export function DiscardConfirm({ draft, role, suggestion, onClose }: { draft: Draft; role: Role; suggestion: SuggestionView | null; onClose: () => void }) {
  const n = draft.unsent.length;
  return (
    <Confirm
      title={`Discard your ${changes(n)}?`}
      tone="danger"
      confirmLabel="Discard"
      onClose={onClose}
      onConfirm={() => {
        draft.discard();
        toast(`Discarded ${changes(n)}.`);
      }}
      body={
        <p>
          {role === "editor"
            ? "They're taken off this device, and the set stays as it is."
            : suggestion
              ? "What you changed since you sent your suggestion is taken off this device. Your suggestion stays as you sent it."
              : "They're taken off this device. Nothing was sent."}
        </p>
      }
    />
  );
}

// Withdrawing your suggestion: its changes go too.
export function WithdrawConfirm({ draft, suggestion, onClose }: { draft: Draft; suggestion: SuggestionView; onClose: () => void }) {
  return (
    <Confirm
      title="Withdraw your suggestion?"
      tone="danger"
      confirmLabel="Withdraw"
      onClose={onClose}
      onConfirm={() =>
        void draft.withdraw().then((outcome) => toast(outcome.ok ? "Suggestion withdrawn." : problemOf(outcome.error, "Your suggestion wasn't withdrawn. Check your connection and try again.")))
      }
      body={<p>It's taken out of review, and its {changes(suggestion.changes.length)} are discarded from this device too. The set stays as it is.</p>}
    />
  );
}
