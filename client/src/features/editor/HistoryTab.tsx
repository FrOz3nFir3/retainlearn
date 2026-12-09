// The set's history (PLAN 14.14, point 5): one entry per save (an editor's, an accepted suggestion, an undo), newest
// first, with who and when, what it did in words, and its changes a tap away, before and after; ten at a time, and
// searchable by what each says. The set's editors can undo a save: its opposite is saved as a new save, and an item
// someone changed since stays as it is (and is said). Entries from before the editing API are shown as they were
// written.
import { useState } from "react";
import type { Change, EditableSet, HistoryEntryView } from "@retainlearn/core";
import { problemOf } from "#api/problem.ts";
import { Button } from "#components/ui/Button.tsx";
import { Chip } from "#components/ui/Chip.tsx";
import { Confirm } from "#components/ui/Confirm.tsx";
import { Empty } from "#components/ui/Empty.tsx";
import { SearchInput } from "#components/ui/SearchInput.tsx";
import { useDebounced } from "#hooks/useDebounced.ts";
import { SkeletonBlock } from "#components/ui/Skeleton.tsx";
import { toast } from "#components/ui/Toast.tsx";
import { daysAgo, plural } from "#utils/format.ts";
import { describeChange } from "./changeText.ts";
import { ChangeView } from "./ChangeView.tsx";
import { useGetHistoryInfiniteQuery, useUndoSaveMutation } from "./editorApi.ts";

type Props = {
  setId: string;
  editor: boolean;
  // The set as it's live now: what the changes are named against.
  base: EditableSet;
  // How many of your changes aren't saved (an undo leaves them as they are, applied again after it).
  unsaved: number;
};

const nameOf = (person: HistoryEntryView["by"], fallback = "A deleted account") => (person ? person.name || `@${person.username}` : fallback);
const canUndo = (entry: HistoryEntryView) => entry.v === 2 && entry.kind !== "created" && !entry.undone && entry.changes.length > 0;

export function HistoryTab({ setId, editor, base, unsaved }: Props) {
  const [search, setSearch] = useState("");
  const [undoing, setUndoing] = useState<HistoryEntryView | null>(null);
  const term = useDebounced(search.trim());
  const history = useGetHistoryInfiniteQuery({ setId, search: term });
  const [undoSave] = useUndoSaveMutation();
  const entries = history.data?.pages.flatMap((page) => page.entries) ?? [];

  const undo = async (entry: HistoryEntryView) => {
    try {
      const out = await undoSave({ setId, entryId: entry._id }).unwrap();
      const kept = out.clashes.length;
      toast(
        !out.applied && kept
          ? `Nothing could be undone: someone changed ${kept === 1 ? "its item" : "all its items"} since. The save counts as undone.`
          : `Undid the save: ${plural(out.applied, "change")} reversed.${kept ? ` ${plural(kept, "change")} stayed as ${kept === 1 ? "it is" : "they are"}: someone changed ${kept === 1 ? "its item" : "their items"} since.` : ""}`,
      );
    } catch (error) {
      toast(problemOf(error, "The save wasn't undone. Check your connection and try again."), "bell");
    }
  };

  return (
    <div className="space-y-3">
      <SearchInput label="Search the history" value={search} onChange={setSearch} placeholder="Search what changed" />
      {history.isLoading ? (
        <div className="space-y-2" aria-busy="true">
          <SkeletonBlock className="h-20 w-full rounded-2xl" />
          <SkeletonBlock className="h-20 w-full rounded-2xl" />
        </div>
      ) : history.isError ? (
        <Empty icon="x" title="The history didn't load" body={problemOf(history.error, "Check your connection, then open this tab again.")} />
      ) : !entries.length ? (
        <Empty icon="clock" title={term ? `No saves match "${term}"` : "No changes yet"} body={term ? "The search looks at what each save says it did." : undefined} />
      ) : (
        <ol className="space-y-2">
          {entries.map((entry) => (
            <li key={entry._id} className="rounded-2xl border border-ink/[0.07] bg-surface p-3">
              <p className="text-sm">{entry.summary}</p>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink/50">
                <span>
                  {nameOf(entry.by)}
                  {entry.by?.username && entry.by.name && ` (@${entry.by.username})`}, {daysAgo(entry.at)}
                </span>
                {entry.kind === "created" && <Chip tone="mint">Created the set</Chip>}
                {entry.kind === "accepted" && <Chip tone="bell">Suggested by {nameOf(entry.suggestion?.by ?? null, "someone")}, then accepted</Chip>}
                {entry.kind === "undo" && <Chip tone="cold">Undid a save</Chip>}
                {entry.undone && (
                  <Chip tone="rose">
                    Undone by {nameOf(entry.undone.by)}, {daysAgo(entry.undone.at)}
                  </Chip>
                )}
              </p>
              {entry.v === 2 && entry.changes.length > 0 && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-xs font-semibold text-brand hover:underline">Show the {plural(entry.changes.length, "change")}</summary>
                  <ol className="mt-2 space-y-2">
                    {(entry.changes as Change[]).map((change, i) => (
                      <li key={i} className="rounded-xl border border-ink/[0.07] p-3">
                        <p className="mb-2 text-sm font-semibold">{describeChange(change, base).what}</p>
                        <ChangeView change={change} set={base} />
                      </li>
                    ))}
                  </ol>
                </details>
              )}
              {editor && canUndo(entry) && (
                <div className="mt-2 flex justify-end">
                  <Button size="sm" icon="rotateLeft" onClick={() => setUndoing(entry)}>
                    Undo this save
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {history.hasNextPage && (
        <Button disabled={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>
          {history.isFetchingNextPage ? "Loading…" : "Show older"}
        </Button>
      )}
      {undoing && (
        <Confirm
          title="Undo this save?"
          confirmLabel="Undo the save"
          tone="danger"
          onConfirm={() => void undo(undoing)}
          onClose={() => setUndoing(null)}
          body={
            <>
              <p>
                Its {plural(undoing.changes.length, "change")} {undoing.changes.length === 1 ? "is" : "are"} reversed, as a new save in the history. Anything someone changed since stays as it is.
              </p>
              {unsaved > 0 && <p className="mt-2">Your {plural(unsaved, "change")} that {unsaved === 1 ? "isn't" : "aren't"} saved stay, applied again to the set after it.</p>}
            </>
          }
        />
      )}
    </div>
  );
}
