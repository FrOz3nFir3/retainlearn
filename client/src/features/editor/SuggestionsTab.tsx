// Suggestions (PLAN 14.14; the prototype's QueueTab, one suggestion per person): changes from people who can't edit the
// set, the latest sent first, each with who sent it, when, their note and when it lapses. The set's editors decide
// change by change: each shown before and after, all accepted to begin with; a change that needs another (a question
// linked to a new flashcard) follows it either way, and one whose item someone changed since is said (accepting it
// can't apply it). Their note goes to whoever sent it. Anyone else sees their own: waiting, with Withdraw; or decided,
// change by change, with the reviewer's note, until it goes.
import { useId, useMemo, useState } from "react";
import { EDITING, applyChanges } from "@retainlearn/core";
import type { EditableSet, SuggestedChange, SuggestionView } from "@retainlearn/core";
import { problemOf } from "#api/problem.ts";
import { Avatar } from "#components/ui/Avatar.tsx";
import { Button } from "#components/ui/Button.tsx";
import { Chip } from "#components/ui/Chip.tsx";
import type { ChipTone } from "#components/ui/Chip.tsx";
import { Empty } from "#components/ui/Empty.tsx";
import { inputClass } from "#components/ui/Field.tsx";
import { SkeletonBlock } from "#components/ui/Skeleton.tsx";
import { toast } from "#components/ui/Toast.tsx";
import { cx } from "#utils/cx.ts";
import { plural } from "#utils/format.ts";
import { describeChange } from "./changeText.ts";
import { ChangeView } from "./ChangeView.tsx";
import { useReviewSuggestionMutation } from "./editorApi.ts";
import { CHECKBOX_LABEL } from "./ItemRow.tsx";
import { daysAgo } from "./shared.ts";
import type { Access } from "./shared.ts";

type Props = {
  setId: string;
  access: Exclude<Access, "guest">;
  // The set as it's live now: what the changes are shown against.
  base: EditableSet;
  suggestions: SuggestionView[] | undefined;
  failed: boolean;
  onRetry: () => void;
  // Yours, withdrawn (the editor asks first).
  onWithdraw: () => void;
};

const whoOf = (s: SuggestionView) => s.by?.name || s.by?.username || "Someone";
const daysLeft = (iso: string | null) => (iso ? Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 864e5)) : null);
// Shown open when there are few changes: a long suggestion opens change by change.
const OPEN_UP_TO = 3;

const OUTCOME: Record<SuggestionView["status"], [string, ChipTone]> = {
  open: ["Waiting for review", "bell"],
  legacy: ["Waiting for review", "bell"],
  accepted: ["Accepted", "mint"],
  partly: ["Partly accepted", "bell"],
  declined: ["Declined", "rose"],
};
const CHANGE_STATUS: Record<SuggestedChange["status"], [string, ChipTone]> = {
  open: ["Waiting", "neutral"],
  accepted: ["Accepted", "mint"],
  declined: ["Declined", "rose"],
  clashed: ["Not applied: changed since", "orange"],
};

export function SuggestionsTab({ setId, access, base, suggestions, failed, onRetry, onWithdraw }: Props) {
  if (failed) {
    return (
      <Empty
        icon="inbox"
        title="The suggestions couldn't be loaded"
        body="Check your connection and try again."
        action={
          <Button tone="primary" onClick={onRetry}>
            Try again
          </Button>
        }
      />
    );
  }
  if (!suggestions) {
    return (
      <div className="space-y-2" aria-busy="true">
        <SkeletonBlock className="h-28 w-full rounded-2xl" />
        <SkeletonBlock className="h-28 w-full rounded-2xl" />
      </div>
    );
  }
  const editor = access === "editor";
  const theirs = editor ? suggestions.filter((s) => !s.mine && (s.status === "open" || s.status === "legacy")) : [];
  const mine = suggestions.filter((s) => s.mine);

  if (!theirs.length && !mine.length) {
    return editor ? (
      <Empty icon="inbox" title="No suggestions waiting" body="When someone who can't edit this set suggests changes, they wait here. You accept or decline each change; a suggestion lapses after 15 days." />
    ) : (
      <Empty icon="inbox" title="You haven't suggested anything" body="Make your changes in the other tabs, then press Suggest changes. An editor of this set accepts or declines each one." />
    );
  }
  return (
    <div className="space-y-3">
      {mine.map((s) => (
        <Yours key={s._id} suggestion={s} base={base} onWithdraw={onWithdraw} />
      ))}
      {editor && theirs.length > 0 && (
        <>
          <p className="text-xs text-ink/55">
            {plural(theirs.length, "suggestion")} waiting. What you accept goes live at once, credited to whoever suggested it; what you decline goes back to them with your note.
          </p>
          <ul className="space-y-3">
            {theirs.map((s) => (
              <Review key={s._id} setId={setId} suggestion={s} base={base} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

// Who sent it, when, and when it lapses.
function Header({ suggestion: s, chip }: { suggestion: SuggestionView; chip?: [string, ChipTone] | undefined }) {
  const left = daysLeft(s.expiresAt);
  return (
    <div className="flex items-start gap-3">
      <Avatar name={whoOf(s)} className="size-9" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-sm font-semibold">{s.mine ? "Your suggestion" : whoOf(s)}</span>
          {!s.mine && s.by?.username && <span className="text-xs text-ink/50">@{s.by.username}</span>}
          {chip && <Chip tone={chip[1]}>{chip[0]}</Chip>}
        </div>
        <p className="mt-0.5 text-xs text-ink/55">
          {s.legacy ? s.legacy.summary : plural(s.changes.length, "change")}. Sent {daysAgo(s.sentAt)}.
          {left !== null && ` ${s.status === "open" || s.status === "legacy" ? "It lapses" : "It goes"} in ${plural(left, "day")}.`}
        </p>
        {s.note && <p className="mt-1.5 rounded-lg bg-mist px-2.5 py-1.5 text-sm text-ink/75">"{s.note}"</p>}
      </div>
    </div>
  );
}

// Yours: what it holds, and what became of each change once it's decided.
function Yours({ suggestion: s, base, onWithdraw }: { suggestion: SuggestionView; base: EditableSet; onWithdraw: () => void }) {
  const waiting = s.status === "open" || s.status === "legacy";
  return (
    <section className="rounded-2xl border border-ink/[0.07] bg-surface p-3 sm:p-4">
      <Header suggestion={s} chip={OUTCOME[s.status]} />
      {s.review && (
        <div className="mt-3 rounded-xl bg-brand/[0.05] px-3 py-2 text-sm">
          <p className="text-xs font-semibold text-ink/60">
            {s.review.by?.name || s.review.by?.username || "A reviewer"} reviewed it {daysAgo(s.review.at)}
            {s.review.note ? ":" : "."}
          </p>
          {s.review.note && <p className="mt-0.5 text-ink/80">"{s.review.note}"</p>}
        </div>
      )}
      <ol className="mt-3 space-y-2">
        {s.changes.map((c) => (
          <ChangeItem key={c._id} change={c} base={base} open={s.changes.length <= OPEN_UP_TO} status={waiting ? null : CHANGE_STATUS[c.status]} />
        ))}
      </ol>
      {waiting && (
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
          <p className="mr-auto text-xs text-ink/55">To change it, make more changes in the other tabs and press Update suggestion.</p>
          <Button size="sm" onClick={onWithdraw}>
            Withdraw
          </Button>
        </div>
      )}
    </section>
  );
}

// One change: what it is, its outcome or its box to accept it, and the change itself, before and after.
function ChangeItem({ change, base, open, status, select, clash }: { change: SuggestedChange; base: EditableSet; open: boolean; status: [string, ChipTone] | null; select?: Accepting; clash?: boolean }) {
  const line = describeChange(change.change, base);
  return (
    <li className="rounded-xl border border-ink/[0.07] p-3">
      <div className="flex items-start gap-2">
        {select && (
          <label className={CHECKBOX_LABEL}>
            <input type="checkbox" className="size-4 accent-brand" checked={select.checked} onChange={(e) => select.onChange(e.target.checked)} />
            <span className="sr-only">Accept: {line.what}</span>
          </label>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{line.what}</p>
          {line.about && <p className="mt-0.5 line-clamp-2 text-xs text-ink/60">{line.about}</p>}
          <div className="mt-1 flex flex-wrap gap-1.5 empty:hidden">
            {status && <Chip tone={status[1]}>{status[0]}</Chip>}
            {clash && <Chip tone="orange">Changed since it was sent: accepting it can't apply it</Chip>}
            {select && change.needs.length > 0 && <Chip>Goes with {plural(change.needs.length, "other change")}</Chip>}
          </div>
        </div>
      </div>
      <details className="mt-2" open={open}>
        <summary className="cursor-pointer text-xs font-semibold text-brand hover:underline">Show the change</summary>
        <div className="mt-2">
          <ChangeView change={change.change} set={base} />
        </div>
      </details>
    </li>
  );
}
type Accepting = { checked: boolean; onChange: (on: boolean) => void };

// The changes that go with one, through others too: the ones it needs (accepting it accepts them), or the ones that
// need it (declining it declines them).
function goesWith(changes: readonly SuggestedChange[], id: string, way: "needs" | "neededBy"): Set<string> {
  const found = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of changes) {
      const more = way === "needs" ? (found.has(c._id) ? c.needs : []) : c.needs.some((n) => found.has(n)) ? [c._id] : [];
      for (const m of more) {
        if (found.has(m)) continue;
        found.add(m);
        grew = true;
      }
    }
  }
  return found;
}

// A reviewer's decision on one suggestion.
function Review({ setId, suggestion: s, base }: { setId: string; suggestion: SuggestionView; base: EditableSet }) {
  const open = useMemo(() => s.changes.filter((c) => c.status === "open"), [s.changes]);
  const [accepted, setAccepted] = useState<ReadonlySet<string>>(() => new Set(s.legacy ? [] : open.map((c) => c._id)));
  const [note, setNote] = useState("");
  const [failure, setFailure] = useState<string | null>(null);
  const [review, reviewing] = useReviewSuggestionMutation();
  const noteId = useId();
  // Which changes can't apply to the set as it is now (their item changed since).
  const clashes = useMemo(() => {
    const results = applyChanges(base, open.map((c) => c.change)).results;
    return new Set(open.filter((_c, i) => results[i]?.status === "clash").map((c) => c._id));
  }, [base, open]);
  const who = whoOf(s);

  const toggle = (id: string, on: boolean) =>
    setAccepted((was) => {
      const next = new Set(was);
      for (const linked of goesWith(open, id, on ? "needs" : "neededBy")) {
        if (on) next.add(linked);
        else next.delete(linked);
      }
      return next;
    });
  const n = accepted.size;
  const declined = open.length - n;
  const submit = async () => {
    setFailure(null);
    try {
      const out = await review({ setId, suggestionId: s._id, accept: [...accepted], note: note.trim() }).unwrap();
      const clashed = out.clashes.length ? ` ${plural(out.clashes.length, "change")} couldn't be applied: someone changed ${out.clashes.length === 1 ? "its item" : "their items"} since.` : "";
      toast(
        out.status === "declined"
          ? `Declined ${who}'s suggestion.`
          : out.status === "accepted"
            ? `Accepted ${who}'s ${plural(out.applied, "change")}. ${out.applied === 1 ? "It's" : "They're"} live now.${clashed}`
            : `Accepted ${plural(out.applied, "change")} from ${who}, and declined the rest.${clashed}`,
      );
    } catch (error) {
      setFailure(problemOf(error, "Your decision wasn't sent. Check your connection and try again."));
    }
  };

  return (
    <li className="rounded-2xl border border-ink/[0.07] bg-surface p-3 sm:p-4">
      <Header suggestion={s} />
      {s.legacy ? (
        <p className="mt-3 rounded-xl bg-mist px-3 py-2 text-sm text-ink/70">It was sent with the old editor, so it can only be declined. Make the change yourself if it's right.</p>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button size="sm" icon="check" onClick={() => setAccepted(new Set(open.map((c) => c._id)))} disabled={n === open.length}>
              Accept all
            </Button>
            <Button size="sm" icon="x" onClick={() => setAccepted(new Set())} disabled={n === 0}>
              Decline all
            </Button>
            <span className="text-xs text-ink/55">Untick a change to decline it. A change that goes with another follows it.</span>
          </div>
          <ol className="mt-3 space-y-2">
            {open.map((c) => (
              <ChangeItem
                key={c._id}
                change={c}
                base={base}
                open={open.length <= OPEN_UP_TO}
                status={null}
                clash={clashes.has(c._id)}
                select={{ checked: accepted.has(c._id), onChange: (on) => toggle(c._id, on) }}
              />
            ))}
          </ol>
        </>
      )}
      <div className="mt-3 space-y-1.5">
        <label htmlFor={noteId} className="block text-sm font-semibold">
          A note for {who} (optional)
        </label>
        <textarea id={noteId} value={note} maxLength={EDITING.note} rows={2} onChange={(e) => setNote(e.target.value)} className={cx(inputClass, "min-h-14 resize-y")} />
      </div>
      {failure && (
        <p role="alert" className="mt-2 rounded-xl bg-rose-wash px-3 py-2 text-sm text-rose-ink">
          {failure}
        </p>
      )}
      <div className="mt-3 flex justify-end">
        <Button tone={n ? "primary" : "danger"} disabled={reviewing.isLoading} onClick={() => void submit()}>
          {reviewing.isLoading ? "Sending…" : !n ? "Decline the suggestion" : declined ? `Accept ${n}, decline ${declined}` : `Accept ${plural(n, "change")}`}
        </Button>
      </div>
    </li>
  );
}
