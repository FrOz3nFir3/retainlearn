// Adding a step (choose one of the subject's study sets, then the whole set or some of its flashcards), or changing a
// step's flashcards. The flashcards: search by their question or their number, a run by its numbers, shift-click for a
// run, select all (or all shown), clear; each with how many quiz questions are linked to it (they come along).
import { useMemo, useState } from "react";
import type { MouseEvent } from "react";
import { skipToken } from "@reduxjs/toolkit/query";
import type { PathStep, StepSet, StudySetContent } from "@retainlearn/core";
import { Button } from "#components/ui/Button.tsx";
import { Dialog } from "#components/ui/Dialog.tsx";
import { Empty } from "#components/ui/Empty.tsx";
import { inputClass } from "#components/ui/Field.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { SearchInput } from "#components/ui/SearchInput.tsx";
import { useGetStudySetQuery } from "#features/classroom/classroomApi.ts";
import { useGetSubjectQuery } from "#features/subjects/subjectsApi.ts";
import { textOf } from "#utils/safeHtml.ts";
import { cx } from "#utils/cx.ts";
import { plural } from "#utils/format.ts";

// A set's content as the rules take it (StepSet).
const stepSetOf = (set: StudySetContent): StepSet => ({
  _id: set._id,
  title: set.subtopic,
  topic: set.topic,
  category: set.category,
  flashcards: set.flashcards.map((f) => ({ _id: f._id })),
  questions: set.questions.map((q) => ({ _id: q._id, flashcardId: q.flashcardId })),
});

type PickerProps = { category: string; step: PathStep | null; onClose: () => void; onDone: (fields: Pick<PathStep, "setId" | "flashcardIds">, set: StepSet) => void };
export function StepPicker({ category, step, onClose, onDone }: PickerProps) {
  const subject = useGetSubjectQuery(step ? skipToken : category);
  const [setId, setSetId] = useState<string | null>(step?.setId ?? null);
  const content = useGetStudySetQuery(setId ?? skipToken);
  const [whole, setWhole] = useState(step ? step.flashcardIds == null : true);
  const [picked, setPicked] = useState(() => new Set(step?.flashcardIds ?? []));
  const [setSearch, setSetSearch] = useState("");
  const [query, setQuery] = useState("");
  const [anchor, setAnchor] = useState<string | null>(null);
  const [range, setRange] = useState({ from: "", to: "" });
  const [error, setError] = useState<string | null>(null);

  const set = setId ? (content.data ?? null) : null;
  const cards = useMemo(() => set?.flashcards ?? [], [set]);
  const rows = useMemo(() => cards.map((c, i) => ({ id: c._id, n: i + 1, text: textOf(c.question) })), [cards]);
  const needle = query.trim().toLowerCase();
  const shown = rows.filter((r) => !needle || r.text.toLowerCase().includes(needle) || String(r.n) === needle);
  const linked = useMemo(() => {
    const counts = new Map<string, number>();
    for (const q of set?.questions ?? []) if (q.flashcardId) counts.set(q.flashcardId, (counts.get(q.flashcardId) ?? 0) + 1);
    return counts;
  }, [set]);

  // A flashcard's row, clicked (its box, its text, or Space on its box): shift held, the run from the last one clicked.
  const toggle = (row: { id: string }, e: MouseEvent<HTMLLabelElement>) => {
    e.preventDefault(); // the box follows what's picked
    const on = !picked.has(row.id);
    const next = new Set(picked);
    const a = e.shiftKey && anchor ? shown.findIndex((r) => r.id === anchor) : -1;
    const b = shown.findIndex((r) => r.id === row.id);
    const span = a >= 0 ? shown.slice(Math.min(a, b), Math.max(a, b) + 1) : [row];
    for (const r of span) {
      if (on) next.add(r.id);
      else next.delete(r.id);
    }
    setPicked(next);
    setAnchor(row.id);
    setError(null);
  };
  const pickRange = () => {
    const from = Number(range.from);
    const to = Number(range.to);
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to > cards.length || from > to) {
      setError(`Use two numbers from 1 to ${cards.length}, the first no bigger than the second.`);
      return;
    }
    setPicked(new Set([...picked, ...cards.slice(from - 1, to).map((c) => c._id)]));
    setError(null);
  };
  const done = () => {
    if (!set) return;
    if (!whole && !picked.size) return setError("Pick at least one flashcard, or use the whole set.");
    onDone({ setId: set._id, flashcardIds: whole ? null : cards.filter((c) => picked.has(c._id)).map((c) => c._id) }, stepSetOf(set));
  };

  const sets = (subject.data?.sets ?? []).filter((s) => s.flashcards + s.questions > 0);
  const term = setSearch.trim().toLowerCase();
  const matching = sets.filter((s) => !term || `${s.topic} ${s.subtopic}`.toLowerCase().includes(term));
  return (
    <Dialog
      title={step ? "Choose flashcards" : setId ? "Add a step" : "Add a step: choose a study set"}
      eyebrow={set ? `${set.category} › ${set.topic} › ${set.subtopic}` : category}
      onClose={onClose}
      wide
      footer={
        setId && (
          <>
            {!step && (
              <Button
                icon="arrowLeft"
                className="mr-auto"
                onClick={() => {
                  setSetId(null);
                  setPicked(new Set());
                  setWhole(true);
                }}
              >
                Other set
              </Button>
            )}
            <Button onClick={onClose}>Cancel</Button>
            <Button tone="primary" disabled={!set} onClick={done}>
              {step ? "Update step" : "Add step"}
            </Button>
          </>
        )
      }
    >
      {!setId ? (
        <div className="space-y-3">
          <SearchInput label={`Search study sets in ${category}`} value={setSearch} onChange={setSetSearch} />
          {subject.isFetching && !subject.data ? (
            <p className="text-sm text-ink/65">Loading the study sets…</p>
          ) : matching.length ? (
            <ul className="space-y-1.5">
              {matching.map((s) => (
                <li key={s._id}>
                  <button type="button" onClick={() => setSetId(s._id)} className="flex w-full cursor-pointer items-center gap-3 rounded-xl border border-ink/8 px-3 py-2.5 text-left hover:border-brand/40 focus-visible:outline-2 focus-visible:outline-brand-ink">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{s.subtopic}</span>
                      <span className="block text-xs text-ink/65">{`${s.topic} · ${plural(s.flashcards, "flashcard")}, ${plural(s.questions, "quiz question")}`}</span>
                    </span>
                    <Icon name="chevronRight" className="size-4 text-ink/30" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon="search" title={sets.length ? "No study set matches" : `No study sets in ${category} yet`} />
          )}
        </div>
      ) : !set ? (
        <p className="text-sm text-ink/65">{content.isError ? "This study set didn't load. Check your connection, then try again." : "Loading its flashcards…"}</p>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-2">
            {(
              [
                [true, "Whole set", `All ${plural(cards.length, "flashcard")}, and new ones as the set grows.`],
                [false, "Pick flashcards", "Only the ones you choose. Quiz questions linked to them come along."],
              ] as const
            ).map(([value, label, hint]) => (
              <label
                key={label}
                className={cx(
                  "flex gap-2.5 rounded-xl border p-3 text-sm",
                  !value && !cards.length ? "cursor-not-allowed opacity-50" : "cursor-pointer",
                  whole === value ? "border-brand bg-brand/4" : "border-ink/10 hover:border-ink/25",
                )}
              >
                <input
                  type="radio"
                  name="step-scope"
                  className="mt-0.5 accent-brand"
                  checked={whole === value}
                  disabled={!value && !cards.length}
                  onChange={() => {
                    setWhole(value);
                    setError(null);
                  }}
                />
                <span>
                  <span className="font-semibold">{label}</span>
                  <span className="block text-xs text-ink/65">{hint}</span>
                </span>
              </label>
            ))}
          </div>

          {!whole && (
            <div className="space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <div className="sm:flex-1">
                  <SearchInput label="Search questions, or type a number" value={query} onChange={setQuery} />
                </div>
                <div className="flex items-end gap-1.5 text-sm">
                  <label className="text-xs text-ink/65">
                    From
                    <input className={cx(inputClass, "mt-0.5 w-16!")} inputMode="numeric" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} aria-label="From flashcard number" />
                  </label>
                  <label className="text-xs text-ink/65">
                    to
                    <input className={cx(inputClass, "mt-0.5 w-16!")} inputMode="numeric" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} aria-label="To flashcard number" />
                  </label>
                  <Button onClick={pickRange}>Select</Button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-ink/65">
                <span className="font-semibold text-ink" role="status">{`${picked.size} selected`}</span>
                <Button tone="link" onClick={() => setPicked(new Set([...picked, ...shown.map((r) => r.id)]))}>
                  {needle ? "Select shown" : "Select all"}
                </Button>
                <Button tone="link" onClick={() => setPicked(new Set())}>
                  Clear
                </Button>
                <span className="hidden sm:inline">Shift-click to select a run of flashcards.</span>
              </div>
              {shown.length ? (
                <ul className="divide-y divide-ink/6 rounded-xl border border-ink/8">
                  {shown.map((r) => {
                    const on = picked.has(r.id);
                    const links = linked.get(r.id) ?? 0;
                    return (
                      <li key={r.id}>
                        <label onClick={(e) => toggle(r, e)} className={cx("flex cursor-pointer items-start gap-3 px-3 py-2.5 text-sm select-none", on ? "bg-brand/5" : "hover:bg-ink/3")}>
                          <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-brand" checked={on} onChange={() => {}} />
                          <span className="w-7 shrink-0 text-xs font-semibold text-ink/65 tabular-nums">{r.n}</span>
                          <span className="min-w-0 flex-1">
                            <span className="line-clamp-2">{r.text || "Untitled flashcard"}</span>
                            <span className="text-xs text-ink/65">{links ? plural(links, "linked quiz question") : "No linked quiz questions"}</span>
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <Empty icon="search" title="No flashcard matches" />
              )}
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm font-medium text-rose-ink">
              {error}
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}
