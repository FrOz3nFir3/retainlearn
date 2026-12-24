// The editor's flashcards on your changes: a list to search, each flashcard with its recall points and its
// quiz questions (a link to them in the next tab), marked while your changes to it aren't saved, with its Undo, and its
// buttons: edit, add a quiz question linked to it, move it up or down, delete it. Select several to delete them at
// once, or paste several to add them. Deleting a flashcard deletes the questions linked to it, as it always has. A
// guest can open each one to read it.
import { useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { EDITING } from "@retainlearn/core";
import type { FlashcardFields, QuestionFields } from "@retainlearn/core";
import { Button, buttonClass } from "#components/ui/Button.tsx";
import { Chip } from "#components/ui/Chip.tsx";
import { Confirm } from "#components/ui/Confirm.tsx";
import { Empty } from "#components/ui/Empty.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { IconButton } from "#components/ui/IconButton.tsx";
import { SearchInput } from "#components/ui/SearchInput.tsx";
import { MIN_POINTS, recallPoints } from "#features/classes/recallPoints.ts";
import { ordinal, plural } from "#utils/format.ts";
import { textOf } from "#utils/safeHtml.ts";
import { addItems, deleteItems, editItem, linkedTo, moveItem, newFlashcard, newQuestion, roomFor, rowsOf, undoItem, undoOrder } from "./draft.ts";
import { FlashcardDialog } from "./FlashcardDialog.tsx";
import { ItemRow, SelectAll, SelectionBar, focusSoon, useAnnouncer, useSelection } from "./ItemRow.tsx";
import { PasteDialog } from "./PasteDialog.tsx";
import { QuestionDialog } from "./QuestionDialog.tsx";
import type { Access } from "./shared.ts";
import type { Draft } from "./useDraft.ts";

type Props = {
  draft: Draft;
  access: Access;
  eyebrow: string;
  // How many changes other people's open suggestions make to each item (the set's editors see them).
  pending: ReadonlyMap<string, number>;
};
type Open = { kind: "flashcard"; id: string | null } | { kind: "question"; linkTo: string } | { kind: "paste" } | { kind: "delete"; ids: string[]; fresh: number } | null;

export function FlashcardsTab({ draft, access, eyebrow, pending }: Props) {
  const location = useLocation();
  const [, setParams] = useSearchParams();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Open>(null);
  const root = useRef<HTMLDivElement>(null);
  const { say, region } = useAnnouncer();
  const { base, draft: set, marks } = draft;
  const canEdit = access !== "guest";
  const room = roomFor(draft.changes);

  const linked = useMemo(() => {
    const counts = new Map<string, number>();
    for (const q of set.questions) if (q.flashcardId) counts.set(q.flashcardId, (counts.get(q.flashcardId) ?? 0) + 1);
    return counts;
  }, [set.questions]);
  const rows = useMemo(
    () =>
      rowsOf(base.flashcards, set.flashcards).map((row) => ({
        ...row,
        id: row.item._id,
        question: textOf(row.item.question),
        answer: textOf(row.item.answer),
        points: recallPoints(row.item).length,
        // Reviewed as one card by an editor's choice (rather than for having too few points), and whether an editor
        // changed how it's reviewed at all (that, or a point named, hidden, split or added).
        whole: row.item.recall?.mode === "whole",
        edited: row.item.recall?.mode === "whole" || Object.keys(row.item.recall?.points ?? {}).length > 0,
      })),
    [base.flashcards, set.flashcards],
  );
  const needle = query.trim().toLocaleLowerCase();
  const shown = needle ? rows.filter((r) => `${r.question} ${r.answer}`.toLocaleLowerCase().includes(needle)) : rows;
  const live = rows.filter((r) => r.index !== null);
  const selection = useSelection(shown.filter((r) => r.index !== null).map((r) => r.id));
  const selectable = shown.filter((r) => r.index !== null).length;
  const points = live.reduce((n, r) => n + (r.points >= MIN_POINTS ? r.points : 0), 0);
  const unasked = live.filter((r) => !linked.get(r.id)).length;
  const numberOf = (id: string) => set.flashcards.findIndex((f) => f._id === id) + 1;

  const move = (id: string, to: number, dir: "up" | "down") => {
    draft.edit((d) => moveItem(d, "flashcard", id, to));
    say(`Moved flashcard ${numberOf(id)} to ${ordinal(to + 1)}.`);
    focusSoon(root, `[data-item="${id}"] [data-move="${dir}"]`, `[data-item="${id}"] [data-move="${dir === "up" ? "down" : "up"}"]`);
  };
  const removeNow = (ids: string[]) => {
    const questions = linkedTo(set, ids).length;
    const what = ids.length === 1 ? `flashcard ${numberOf(ids[0] ?? "")}` : plural(ids.length, "flashcard");
    draft.edit((d) => deleteItems(d, "flashcard", ids));
    selection.clear();
    say(`Deleted ${what}${questions ? ` and the ${plural(questions, "quiz question")} linked to ${ids.length === 1 ? "it" : "them"}` : ""}.`);
    focusSoon(root, ...(ids.length === 1 ? [`[data-item="${ids[0]}"] [data-undo]`] : []), "[data-list-start]");
  };
  // A new flashcard isn't saved anywhere, so deleting it asks first: it can't be undone.
  const remove = (ids: string[]) => {
    const fresh = ids.filter((id) => marks.flashcards.get(id) === "new").length;
    if (fresh) setOpen({ kind: "delete", ids, fresh });
    else removeNow(ids);
  };
  const undo = (id: string, name: string) => {
    draft.edit((d, b) => undoItem(b, d, "flashcard", id));
    say(`Undid the change to ${name}.`);
    focusSoon(root, `[data-item="${id}"] [data-edit]`, "[data-list-start]");
  };
  const undoMoves = () => {
    draft.edit((d, b) => undoOrder(b, d, "flashcard"));
    say("The flashcards are back in their saved order.");
  };
  const saveFlashcard = (id: string | null, fields: Partial<FlashcardFields>) => {
    if (!id) {
      draft.edit((d) => addItems(d, "flashcard", [newFlashcard(fields)]));
      say(`Added flashcard ${set.flashcards.length + 1}.`);
    } else if (Object.keys(fields).length) {
      draft.edit((d) => editItem(d, "flashcard", id, fields));
      say(`Changed flashcard ${numberOf(id)}.`);
    }
  };
  const addQuestion = (fields: Partial<QuestionFields>) => {
    draft.edit((d) => addItems(d, "question", [newQuestion(fields)]));
    say(`Added quiz question ${set.questions.length + 1}.`);
  };
  // The same filter the questions tab offers, pushed (not replaced) so Back returns to this list.
  const showQuestions = (id: string) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      next.set("view", "questions");
      next.set("flashcard", id);
      return next;
    });

  const editing = open?.kind === "flashcard" ? (open.id ? set.flashcards.find((f) => f._id === open.id) : null) : undefined;
  const create = canEdit ? (
    <div className="flex flex-wrap gap-2">
      <Button icon="layers" disabled={!room} onClick={() => setOpen({ kind: "paste" })}>
        Paste several
      </Button>
      <Button tone="primary" icon="plus" disabled={!room} onClick={() => setOpen({ kind: "flashcard", id: null })} className="max-sm:flex-1">
        New flashcard
      </Button>
    </div>
  ) : (
    <Link to="/sign-in" state={{ returnTo: `${location.pathname}${location.search}` }} className={buttonClass("primary")}>
      <Icon name="lock" className="size-4" /> Sign in to add flashcards
    </Link>
  );

  return (
    <div ref={root} className="space-y-3">
      {region}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <SearchInput data-list-start label="Search the flashcards" value={query} onChange={setQuery} placeholder="Search questions and answers" className="sm:flex-1" />
        {create}
      </div>
      {live.length > 0 && (
        <p className="text-xs text-ink/65">
          {plural(live.length, "flashcard")}, {plural(points, "recall point")}.{unasked > 0 && ` ${unasked} without quiz questions, so they can't become player cards.`}
          {needle && ` ${shown.length} match "${query.trim()}".`}
        </p>
      )}
      {canEdit && marks.order.flashcards && (
        <p className="flex flex-wrap items-center gap-2 text-xs text-ink/65">
          You've changed their order.
          <Button size="sm" icon="rotateLeft" onClick={undoMoves}>
            Undo the new order
          </Button>
        </p>
      )}
      {canEdit && !room && (
        <p className="text-xs font-medium text-orange-ink">
          That's {EDITING.changes} changes, the most one save takes: {access === "editor" ? "save them" : "send them as your suggestion"} before adding more.
        </p>
      )}

      {!rows.length && (
        <Empty
          icon="review"
          title="No flashcards yet"
          body="Add the first one, or paste several. Long answers are fine: bullets that start with a bold label become recall points, reviewed one at a time."
          action={create}
        />
      )}
      {rows.length > 0 && !shown.length && <Empty icon="search" title={`No flashcards match "${query.trim()}"`} body="The search looks at the text of the questions and answers." />}

      {canEdit && selectable > 1 && <SelectAll count={selection.chosen.length} total={selectable} filtered={!!needle} onChange={selection.all} />}
      <SelectionBar count={selection.chosen.length} word="flashcard" onDelete={() => remove(selection.chosen)} onClear={selection.clear} />

      <ul className="space-y-2">
        {shown.map((r) => {
          const mark = marks.flashcards.get(r.id) ?? null;
          const number = r.index === null ? null : r.index + 1;
          const name = number === null ? "the deleted flashcard" : `flashcard ${number}`;
          const count = linked.get(r.id) ?? 0;
          const goes = r.index === null ? base.questions.filter((q) => q.flashcardId === r.id).length : 0;
          const waiting = pending.get(r.id) ?? 0;
          return (
            <ItemRow
              key={r.id}
              id={r.id}
              number={number}
              tone="brand"
              mark={mark}
              name={name}
              select={canEdit && r.index !== null ? { checked: selection.has(r.id), onChange: (on) => selection.toggle(r.id, on) } : null}
              onUndo={canEdit && mark ? () => undo(r.id, name) : null}
              actions={
                <>
                  <Button size="sm" icon={canEdit ? "edit" : "eye"} data-edit onClick={() => setOpen({ kind: "flashcard", id: r.id })}>
                    {canEdit ? "Edit" : "View"}
                    <span className="sr-only"> {name}</span>
                  </Button>
                  {canEdit && (
                    <>
                      <Button size="sm" icon="plus" disabled={!room} onClick={() => setOpen({ kind: "question", linkTo: r.id })}>
                        <span className="sr-only">Add a </span>Question<span className="sr-only"> linked to {name}</span>
                      </Button>
                      <IconButton icon="chevronUp" label={`Move ${name} up`} size="sm" data-move="up" disabled={r.index === 0} onClick={() => move(r.id, (r.index ?? 0) - 1, "up")} />
                      <IconButton
                        icon="chevronDown"
                        label={`Move ${name} down`}
                        size="sm"
                        data-move="down"
                        disabled={r.index === set.flashcards.length - 1}
                        onClick={() => move(r.id, (r.index ?? 0) + 1, "down")}
                      />
                      <IconButton icon="trash" label={`Delete ${name}`} size="sm" onClick={() => remove([r.id])} className="hover:bg-rose-wash hover:text-rose-ink" />
                    </>
                  )}
                </>
              }
            >
              <p className="line-clamp-2 text-sm font-semibold">{r.question || "No question yet"}</p>
              <p className="mt-0.5 line-clamp-2 text-[13px] text-ink/65">{r.answer || "No answer yet"}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {r.index === null ? (
                  goes > 0 && (
                    <Chip tone="rose">
                      Its {plural(goes, "quiz question")} {goes === 1 ? "goes" : "go"} too
                    </Chip>
                  )
                ) : (
                  <>
                    <Chip tone={r.points >= MIN_POINTS ? "brand" : "neutral"}>
                      {r.points >= MIN_POINTS ? plural(r.points, "recall point") : r.whole ? "Reviewed as one card" : "Whole card"}
                      {r.edited && " · edited"}
                    </Chip>
                    {count > 0 ? (
                      <button type="button" onClick={() => showQuestions(r.id)} className="inline-flex cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-brand-ink">
                        <Chip className="hover:bg-ink/10">
                          {plural(count, "quiz question")} <Icon name="chevronRight" className="size-3" />
                        </Chip>
                      </button>
                    ) : (
                      // The hint on hover; the list's summary says the same to everyone.
                      <span title="Flashcards without quiz questions can't become player cards" className="inline-flex">
                        <Chip tone="cold">No quiz questions yet</Chip>
                      </span>
                    )}
                    {waiting > 0 && <Chip tone="bell">{plural(waiting, "suggested change")}</Chip>}
                  </>
                )}
              </div>
            </ItemRow>
          );
        })}
      </ul>

      {open?.kind === "flashcard" && editing !== undefined && (
        <FlashcardDialog
          eyebrow={eyebrow}
          flashcard={editing}
          index={editing ? numberOf(editing._id) - 1 : set.flashcards.length}
          otherAnswers={set.flashcards.filter((f) => f._id !== editing?._id).map((f) => f.answer)}
          access={access}
          onClose={() => setOpen(null)}
          onDone={(fields) => saveFlashcard(open.id, fields)}
        />
      )}
      {open?.kind === "question" && (
        <QuestionDialog eyebrow={eyebrow} question={null} index={set.questions.length} flashcards={set.flashcards} linkTo={open.linkTo} access={access} onClose={() => setOpen(null)} onDone={addQuestion} />
      )}
      {open?.kind === "paste" && <PasteDialog kind="flashcard" draft={draft} eyebrow={eyebrow} onClose={() => setOpen(null)} onAdded={(n) => say(`Added ${plural(n, "flashcard")} at the end.`)} />}
      {open?.kind === "delete" && (
        <Confirm
          title={open.ids.length === 1 ? "Delete your new flashcard?" : `Delete ${plural(open.ids.length, "flashcard")}?`}
          tone="danger"
          confirmLabel="Delete"
          onConfirm={() => removeNow(open.ids)}
          onClose={() => setOpen(null)}
          body={
            <p>
              {open.ids.length === 1
                ? "It isn't saved yet, so it can't be brought back."
                : `${open.fresh === open.ids.length ? "They're" : `${open.fresh} of them ${open.fresh === 1 ? "is" : "are"}`} new and not saved yet, so ${open.fresh === 1 ? "it" : "they"} can't be brought back.`}
              {linkedTo(set, open.ids).length > 0 && ` The ${plural(linkedTo(set, open.ids).length, "quiz question")} linked to ${open.ids.length === 1 ? "it" : "them"} ${linkedTo(set, open.ids).length === 1 ? "goes" : "go"} too.`}
            </p>
          }
        />
      )}
    </div>
  );
}
