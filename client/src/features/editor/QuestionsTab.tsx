// The editor's quiz questions (the prototype's QuizzesTab) on your changes (PLAN 14.14): a list to search and to narrow
// (in the address, ?flashcard=: one flashcard's questions, so a flashcard's count links here, the ones not linked, or
// the ones with no "why"), each with its right answer, its options, its why (the flashcard that teaches it, or an
// explanation) and its difficulty, marked while your changes to it aren't saved, with its Undo; and its buttons: edit,
// move up or down, delete. The questions with no why are counted at the top, with the screen that links them. Select
// several to delete them, or paste several to add them. A guest can open each one to read it.
import { useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { EDITING } from "@retainlearn/core";
import type { QuestionFields } from "@retainlearn/core";
import { Button, buttonClass } from "#components/ui/Button.tsx";
import { Chip } from "#components/ui/Chip.tsx";
import { Confirm } from "#components/ui/Confirm.tsx";
import { Empty } from "#components/ui/Empty.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { IconButton } from "#components/ui/IconButton.tsx";
import { PickList } from "#components/ui/PickList.tsx";
import { SearchInput } from "#components/ui/SearchInput.tsx";
import { ordinal, plural } from "#utils/format.ts";
import { textOf } from "#utils/safeHtml.ts";
import { addItems, deleteItems, editItem, moveItem, newQuestion, roomFor, rowsOf, undoItem, undoOrder } from "./draft.ts";
import { ItemRow, SelectAll, SelectionBar, focusSoon, useAnnouncer, useSelection } from "./ItemRow.tsx";
import { LinkDialog } from "./LinkDialog.tsx";
import { PasteDialog } from "./PasteDialog.tsx";
import { QuestionDialog } from "./QuestionDialog.tsx";
import { DifficultyChip, whyOf } from "./QuestionMeta.tsx";
import { flashcardOptions } from "./shared.ts";
import type { Access } from "./shared.ts";
import type { Draft } from "./useDraft.ts";

type Props = {
  draft: Draft;
  access: Access;
  eyebrow: string;
  // How many changes other people's open suggestions make to each item (the set's editors see them).
  pending: ReadonlyMap<string, number>;
};
type Open = { kind: "question"; id: string | null } | { kind: "paste" } | { kind: "link"; ids: string[] } | { kind: "delete"; ids: string[] } | null;

const FILTERS: readonly string[] = ["all", "none", "nowhy"];

export function QuestionsTab({ draft, access, eyebrow, pending }: Props) {
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Open>(null);
  const root = useRef<HTMLDivElement>(null);
  const { say, region } = useAnnouncer();
  const { base, draft: set, marks } = draft;
  const canEdit = access !== "guest";
  const room = roomFor(draft.changes);

  // ?flashcard=: one flashcard's questions, "none" (linked to none) or "nowhy" (no flashcard and no explanation).
  const raw = params.get("flashcard") ?? "all";
  const filter = FILTERS.includes(raw) || set.flashcards.some((f) => f._id === raw) ? raw : "all";
  const setFilter = (value: string) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (value === "all") next.delete("flashcard");
        else next.set("flashcard", value);
        return next;
      },
      { replace: true },
    );
  const filteredTo = FILTERS.includes(filter) ? null : filter;

  const rows = useMemo(
    () =>
      rowsOf(base.questions, set.questions).map((row) => {
        const q = row.item;
        const text = textOf(q.question);
        const answer = textOf(q.answer);
        return { ...row, id: q._id, text, answer, search: `${text} ${answer} ${q.wrongAnswers.map((w) => textOf(w)).join(" ")}`.toLocaleLowerCase(), why: whyOf(q, set.flashcards) };
      }),
    [base.questions, set.questions, set.flashcards],
  );
  type Row = (typeof rows)[number];
  const live = rows.filter((r) => r.index !== null);
  const noWhy = live.filter((r) => !r.why.has);
  const needle = query.trim().toLocaleLowerCase();
  const passes = (r: Row) => filter === "all" || (filter === "none" ? !r.item.flashcardId : filter === "nowhy" ? r.index !== null && !r.why.has : r.item.flashcardId === filter);
  const shown = rows.filter((r) => (!needle || r.search.includes(needle)) && passes(r));
  const selection = useSelection(shown.filter((r) => r.index !== null).map((r) => r.id));
  const selectable = shown.filter((r) => r.index !== null).length;
  const numberOf = (id: string) => set.questions.findIndex((q) => q._id === id) + 1;
  const one = noWhy.length === 1;

  const move = (id: string, to: number, dir: "up" | "down") => {
    draft.edit((d) => moveItem(d, "question", id, to));
    say(`Moved quiz question ${numberOf(id)} to ${ordinal(to + 1)}.`);
    focusSoon(root, `[data-item="${id}"] [data-move="${dir}"]`, `[data-item="${id}"] [data-move="${dir === "up" ? "down" : "up"}"]`);
  };
  const removeNow = (ids: string[]) => {
    const what = ids.length === 1 ? `quiz question ${numberOf(ids[0] ?? "")}` : plural(ids.length, "quiz question");
    draft.edit((d) => deleteItems(d, "question", ids));
    selection.clear();
    say(`Deleted ${what}.`);
    focusSoon(root, ...(ids.length === 1 ? [`[data-item="${ids[0]}"] [data-undo]`] : []), "[data-list-start]");
  };
  // A new question isn't saved anywhere, so deleting it asks first: it can't be undone.
  const remove = (ids: string[]) => (ids.some((id) => marks.questions.get(id) === "new") ? setOpen({ kind: "delete", ids }) : removeNow(ids));
  const undo = (id: string, name: string) => {
    draft.edit((d, b) => undoItem(b, d, "question", id));
    say(`Undid the change to ${name}.`);
    focusSoon(root, `[data-item="${id}"] [data-edit]`, "[data-list-start]");
  };
  const undoMoves = () => {
    draft.edit((d, b) => undoOrder(b, d, "question"));
    say("The quiz questions are back in their saved order.");
  };
  const saveQuestion = (id: string | null, fields: Partial<QuestionFields>) => {
    if (!id) {
      draft.edit((d) => addItems(d, "question", [newQuestion(fields)]));
      say(`Added quiz question ${set.questions.length + 1}.`);
    } else if (Object.keys(fields).length) {
      draft.edit((d) => editItem(d, "question", id, fields));
      say(`Changed quiz question ${numberOf(id)}.`);
    }
  };

  const editing = open?.kind === "question" ? (open.id ? set.questions.find((q) => q._id === open.id) : null) : undefined;
  const signIn = (text: string) => (
    <Link to="/sign-in" state={{ returnTo: `${location.pathname}${location.search}` }} className={buttonClass("primary")}>
      <Icon name="lock" className="size-4" /> {text}
    </Link>
  );
  const create = canEdit ? (
    <div className="flex flex-wrap gap-2">
      <Button icon="layers" disabled={!room} onClick={() => setOpen({ kind: "paste" })}>
        Paste several
      </Button>
      <Button tone="primary" icon="plus" disabled={!room} onClick={() => setOpen({ kind: "question", id: null })} className="max-sm:flex-1">
        New quiz question
      </Button>
    </div>
  ) : (
    signIn("Sign in to add quiz questions")
  );

  return (
    <div ref={root} className="space-y-3">
      {region}
      {noWhy.length > 0 && (
        <div className="flex flex-col gap-3 rounded-2xl bg-orange-wash px-4 py-3 text-sm sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <Icon name="review" className="mt-0.5 size-5 shrink-0 text-orange-ink" />
            <p className="text-ink/75">
              <span className="font-semibold text-orange-ink">{one ? "1 quiz question has" : `${noWhy.length} quiz questions have`} no "why".</span> People who miss {one ? "it" : "them"} get nothing to read. Link
              the flashcard that teaches {one ? "it" : "each one"}, or write an explanation.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {filter !== "nowhy" && (
              <Button size="sm" onClick={() => setFilter("nowhy")}>
                Show {one ? "it" : "them"}
              </Button>
            )}
            {canEdit ? (
              <Button size="sm" tone="primary" onClick={() => setOpen({ kind: "link", ids: noWhy.map((r) => r.id) })}>
                Link {one ? "it" : "them"}
              </Button>
            ) : (
              signIn(`Sign in to fix ${one ? "it" : "them"}`)
            )}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <SearchInput data-list-start label="Search the quiz questions" value={query} onChange={setQuery} placeholder="Search questions, answers and options" className="lg:flex-1" />
        <label className="flex items-center gap-2 text-sm">
          <span className="shrink-0 text-ink/55">Show</span>
          <PickList
            value={filter}
            onChange={setFilter}
            options={flashcardOptions(set.flashcards, [
              { value: "all", label: "All quiz questions" },
              { value: "nowhy", label: `No "why": no flashcard or explanation` },
              { value: "none", label: "Not linked to a flashcard" },
            ])}
            className="lg:w-60"
          />
        </label>
        {create}
      </div>
      {live.length > 0 && (
        <p className="text-xs text-ink/55">
          {plural(live.length, "quiz question")}, {live.filter((r) => r.why.linked >= 0).length} linked to a flashcard, {live.filter((r) => r.why.explained).length} with an explanation.
          {(needle || filter !== "all") && ` Showing ${shown.length}.`}
          {filteredTo && canEdit && " A new question you add now is linked to this flashcard."}
        </p>
      )}
      {canEdit && marks.order.questions && (
        <p className="flex flex-wrap items-center gap-2 text-xs text-ink/60">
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
          icon="quiz"
          title="No quiz questions yet"
          body="Quiz questions are what learners collect as player cards and play in matches. Link each one to the flashcard that teaches it."
          action={create}
        />
      )}
      {rows.length > 0 && !shown.length && <Empty icon="search" title="No quiz questions match" body="Try another search, or show another flashcard's questions." />}

      {canEdit && selectable > 1 && <SelectAll count={selection.chosen.length} total={selectable} filtered={!!needle || filter !== "all"} onChange={selection.all} />}
      <SelectionBar count={selection.chosen.length} word="quiz question" onDelete={() => remove(selection.chosen)} onClear={selection.clear} />

      <ul className="space-y-2">
        {shown.map((r) => {
          const mark = marks.questions.get(r.id) ?? null;
          const number = r.index === null ? null : r.index + 1;
          const name = number === null ? "the deleted quiz question" : `quiz question ${number}`;
          const waiting = pending.get(r.id) ?? 0;
          return (
            <ItemRow
              key={r.id}
              id={r.id}
              number={number}
              tone="bell"
              mark={mark}
              name={name}
              select={canEdit && r.index !== null ? { checked: selection.has(r.id), onChange: (on) => selection.toggle(r.id, on) } : null}
              onUndo={canEdit && mark ? () => undo(r.id, name) : null}
              actions={
                <>
                  <Button size="sm" icon={canEdit ? "edit" : "eye"} data-edit onClick={() => setOpen({ kind: "question", id: r.id })}>
                    {canEdit ? "Edit" : "View"}
                    <span className="sr-only"> {name}</span>
                  </Button>
                  {canEdit && (
                    <>
                      <IconButton icon="chevronUp" label={`Move ${name} up`} size="sm" data-move="up" disabled={r.index === 0} onClick={() => move(r.id, (r.index ?? 0) - 1, "up")} />
                      <IconButton
                        icon="chevronDown"
                        label={`Move ${name} down`}
                        size="sm"
                        data-move="down"
                        disabled={r.index === set.questions.length - 1}
                        onClick={() => move(r.id, (r.index ?? 0) + 1, "down")}
                      />
                      <IconButton icon="trash" label={`Delete ${name}`} size="sm" onClick={() => remove([r.id])} className="hover:bg-rose-wash hover:text-rose-ink" />
                    </>
                  )}
                </>
              }
            >
              <p className="line-clamp-2 text-sm font-semibold">{r.text || "No question yet"}</p>
              <p className="mt-0.5 line-clamp-1 text-[13px] text-mint-ink">
                <span className="font-semibold">Answer:</span> {r.answer}
              </p>
              {r.index !== null && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Chip>{plural(r.item.wrongAnswers.length + 1, "option")}</Chip>
                  {r.why.linked >= 0 ? (
                    <Chip tone="brand">Linked to flashcard {r.why.linked + 1}</Chip>
                  ) : r.why.missing ? (
                    <Chip tone="rose">Its flashcard is gone</Chip>
                  ) : r.why.explained ? (
                    <Chip tone="cold">Not linked</Chip>
                  ) : (
                    <Chip tone="orange">No "why" yet</Chip>
                  )}
                  {r.why.explained && <Chip tone="mint">Explanation</Chip>}
                  <DifficultyChip question={r.item} />
                  {waiting > 0 && <Chip tone="bell">{plural(waiting, "suggested change")}</Chip>}
                </div>
              )}
            </ItemRow>
          );
        })}
      </ul>

      {open?.kind === "question" && editing !== undefined && (
        <QuestionDialog
          eyebrow={eyebrow}
          question={editing}
          index={editing ? numberOf(editing._id) - 1 : set.questions.length}
          flashcards={set.flashcards}
          linkTo={editing ? null : filteredTo}
          access={access}
          onClose={() => setOpen(null)}
          onDone={(fields) => saveQuestion(open.id, fields)}
        />
      )}
      {open?.kind === "paste" && (
        <PasteDialog kind="question" draft={draft} eyebrow={eyebrow} linkTo={filteredTo} onClose={() => setOpen(null)} onAdded={(n) => say(`Added ${plural(n, "quiz question")} at the end.`)} />
      )}
      {open?.kind === "link" && <LinkDialog draft={draft} ids={open.ids} eyebrow={eyebrow} onExplain={(id) => setOpen({ kind: "question", id })} onClose={() => setOpen(null)} />}
      {open?.kind === "delete" && (
        <Confirm
          title={open.ids.length === 1 ? "Delete your new quiz question?" : `Delete ${plural(open.ids.length, "quiz question")}?`}
          tone="danger"
          confirmLabel="Delete"
          onConfirm={() => removeNow(open.ids)}
          onClose={() => setOpen(null)}
          body={<p>{open.ids.length === 1 ? "It isn't saved yet, so it can't be brought back." : "Some of them are new and not saved yet, so they can't be brought back."}</p>}
        />
      )}
    </div>
  );
}
