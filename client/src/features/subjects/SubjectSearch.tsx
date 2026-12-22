// What in a subject has the words searched for, under its study sets on its page: its flashcards (by question or
// answer) and its quiz questions (by question alone), from the server's search, 5 of each and the rest a tap away. A
// row is the item's question with the words found marked (and for a flashcard found by its answer, that part of it),
// where it is ("Python · Basics"), and, in a set you've started, where you stand with it (your report card). A row
// opens the item to read, as a round's list does in its classroom (ReadItem), with its round's button: its set and
// your progress in it are fetched ahead on hover or focus, else on the tap.
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { skipToken } from "@reduxjs/toolkit/query";
import { isFading, reviewLoad, setRounds, setTitle } from "@retainlearn/core";
import type { FoundItem, ProgressView, ReportCard, StudySetContent, When } from "@retainlearn/core";
import { useSession } from "#app/session.ts";
import { Button } from "#components/ui/Button.tsx";
import { Chip } from "#components/ui/Chip.tsx";
import type { ChipTone } from "#components/ui/Chip.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { Loading, SkeletonLine } from "#components/ui/Skeleton.tsx";
import { toast } from "#components/ui/Toast.tsx";
import { guestProgress, keptSnapshot, onKeptChange } from "#features/classes/guestClasses.ts";
import { recallPoints } from "#features/classes/recallPoints.ts";
import { classroomApi, useGetProgressQuery, useGetStudySetQuery } from "#features/classroom/classroomApi.ts";
import { ReadItem } from "#features/classroom/ReadItem.tsx";
import type { Reading } from "#features/classroom/Rounds.tsx";
import { plural } from "#utils/format.ts";
import { useSearchSubjectQuery } from "./subjectsApi.ts";

const SHOWN = 5;
type Kind = "flashcard" | "question";
type Opened = { kind: Kind; found: FoundItem };

// The words searched for, as the server matches them: in any case, every one.
const wordsOf = (q: string): string[] => q.toLowerCase().split(/\s+/).filter(Boolean);
const escaped = (word: string): string => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Text with the words searched for marked (guide: highlight-text-ranges: <mark> when the match means something, as a
// search result's does), drawn by React from the text, never as HTML. The longest words first, so "closures" wins
// over "closure".
function Marked({ text, words }: { text: string; words: readonly string[] }) {
  if (!words.length) return text;
  const parts = text.split(new RegExp(`(${words.toSorted((a, b) => b.length - a.length).map(escaped).join("|")})`, "gi"));
  return parts.map((part, i) =>
    i % 2 ? (
      <mark key={i} className="rounded-sm bg-bell-wash px-0.5 font-semibold text-bell-ink">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

// Where you stand with an item, in a set you've started: not seen (or tried) yet, missed, or fading. Nothing to say
// otherwise, nor in a set you haven't started (every row would say it).
function standingOf(kind: Kind, found: FoundItem, card: ReportCard | null, when: When): { label: string; tone: ChipTone } | null {
  const set = card?.sets.find((s) => s.setId === found.setId);
  if (!set) return null;
  if (kind === "flashcard") {
    const p = set.flashcards[found.itemId];
    if (!p?.seenAt) return { label: "Not seen yet", tone: "neutral" };
    return p.missedOn ? { label: "Missed", tone: "rose" } : null;
  }
  const p = set.questions[found.itemId];
  if (!p) return { label: "Not tried yet", tone: "neutral" };
  if (p.missedOn) return { label: "Missed", tone: "rose" };
  return isFading(p, when) ? { label: "Fading", tone: "orange" } : null;
}

// The item as its classroom's round list opens it: its place in the set and its round, in your order of the set.
function readingOf(set: StudySetContent, progress: ProgressView | null, { kind, found }: Opened): Reading | null {
  const rounds = setRounds(set, progress?.order ?? null, (f) => reviewLoad(recallPoints(f).length));
  if (kind === "flashcard") {
    const index = set.flashcards.findIndex((f) => f._id === found.itemId);
    const flashcard = set.flashcards[index];
    const round = rounds.find((r) => r.flashcards.some((f) => f._id === found.itemId));
    return flashcard && round ? { kind, flashcard, index, round } : null;
  }
  const index = set.questions.findIndex((q) => q._id === found.itemId);
  const question = set.questions[index];
  const round = rounds.find((r) => r.questions.some((q) => q._id === found.itemId));
  return question && round ? { kind, question, index, round } : null;
}

// search: the page's search as the address keeps it, settled once you pause typing. topic: the topic picked on the page
// (its sets only), or null. topicCount: the subject's, for naming a set.
type Props = { subject: string; search: string; topic: string | null; topicCount: number; card: ReportCard | null; when: When; returnTo: string };
export function FoundCards({ subject, search, topic, topicCount, card, when, returnTo }: Props) {
  const signedIn = useSession() === "in";
  const result = useSearchSubjectQuery(search ? { name: subject, q: search, topic } : skipToken);
  const words = useMemo(() => wordsOf(search), [search]);
  const [opened, setOpened] = useState<Opened | null>(null);
  // The opened item's set and your progress in it (a guest's: the classes kept on this device).
  const setId = opened?.found.setId;
  const set = useGetStudySetQuery(setId ?? skipToken);
  const progress = useGetProgressQuery(setId && signedIn ? setId : skipToken);
  const kept = useSyncExternalStore(onKeptChange, keptSnapshot);
  const prefetchSet = classroomApi.usePrefetch("getStudySet");
  const prefetchProgress = classroomApi.usePrefetch("getProgress");
  const prefetch = (id: string) => {
    prefetchSet(id);
    if (signedIn) prefetchProgress(id);
  };
  const loaded = !!opened && set.data?._id === setId && (!signedIn || progress.data?.setId === setId);
  const yours = loaded && set.data ? (signedIn ? (progress.data ?? null) : guestProgress(set.data, kept)) : null;
  const reading = opened && loaded && set.data ? readingOf(set.data, yours, opened) : null;
  const failed = !!opened && (set.isError || progress.isError || (loaded && !reading));
  useEffect(() => {
    if (!failed) return;
    toast(set.isError || progress.isError ? "That card didn't open. Check your connection, then try again." : "That card has changed since the search. Search again to find it.");
    setOpened(null);
  }, [failed, set.isError, progress.isError]);

  if (!search) return null;
  const data = result.currentData;
  const total = data ? data.total.flashcards + data.total.questions : 0;
  const named = (found: FoundItem) => (topic ? found.subtopic : setTitle(found, topicCount));
  return (
    <section aria-labelledby="cards-found" className="mt-6 space-y-4">
      <h2 id="cards-found" className="flex items-baseline gap-1.5 text-base font-semibold">
        {`Cards matching “${search}”`}
        {data && <span className="text-sm font-normal text-ink/65 tabular-nums">{total.toLocaleString("en")}</span>}
      </h2>
      <p role="status" className="sr-only">
        {data ? `${plural(total, "card")} found` : ""}
      </p>
      {result.isError ? (
        <p className="text-sm text-ink/65">
          {"The cards' search didn't load. "}
          <Button tone="link" onClick={() => void result.refetch()}>
            Try again
          </Button>
        </p>
      ) : !data ? (
        <Loading label="Searching the cards">
          <div className="panel space-y-3 bg-surface p-3">
            <SkeletonLine className="w-3/4" />
            <SkeletonLine className="w-2/3" />
            <SkeletonLine className="w-1/2" />
          </div>
        </Loading>
      ) : total === 0 ? (
        <p className="text-sm text-ink/65">{`No flashcard or quiz question has every word of “${search}”.`}</p>
      ) : (
        (["flashcard", "question"] as const).map((kind) => (
          <FoundGroup
            key={`${kind}:${search}:${topic ?? ""}`}
            kind={kind}
            items={kind === "flashcard" ? data.flashcards : data.questions}
            total={kind === "flashcard" ? data.total.flashcards : data.total.questions}
            row={(found) => (
              <FoundRow
                found={found}
                kind={kind}
                words={words}
                where={named(found)}
                standing={standingOf(kind, found, card, when)}
                opening={opened?.found.itemId === found.itemId && !reading}
                onOpen={() => setOpened({ kind, found })}
                onPrefetch={() => prefetch(found.setId)}
              />
            )}
          />
        ))
      )}
      {reading && set.data && opened && <ReadItem set={set.data} item={reading} progress={yours} returnTo={returnTo} eyebrow={named(opened.found)} onClose={() => setOpened(null)} />}
    </section>
  );
}

// One kind of item found: the first 5, then all of those sent (up to the server's limit, which it says).
function FoundGroup({ kind, items, total, row }: { kind: Kind; items: FoundItem[]; total: number; row: (found: FoundItem) => ReactNode }) {
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  const shown = all ? items : items.slice(0, SHOWN);
  return (
    <div>
      <h3 className="mb-1.5 flex items-baseline gap-1.5 text-sm font-semibold">
        {kind === "flashcard" ? "Flashcards" : "Quiz questions"}
        <span className="text-xs font-normal text-ink/65 tabular-nums">{total.toLocaleString("en")}</span>
      </h3>
      <ul className="panel divide-y divide-ink/7 bg-surface p-1">
        {shown.map((found) => (
          <li key={found.itemId}>{row(found)}</li>
        ))}
      </ul>
      {!all && items.length > SHOWN && (
        <Button tone="link" className="mt-2 text-sm" onClick={() => setAll(true)}>
          {`Show all ${items.length.toLocaleString("en")}`}
        </Button>
      )}
      {all && total > items.length && <p className="mt-2 text-xs text-ink/65">{`The first ${items.length} of ${total.toLocaleString("en")}: add a word to narrow it down.`}</p>}
    </div>
  );
}

type RowProps = { found: FoundItem; kind: Kind; words: readonly string[]; where: string; standing: { label: string; tone: ChipTone } | null; opening: boolean; onOpen: () => void; onPrefetch: () => void };
function FoundRow({ found, kind, words, where, standing, opening, onOpen, onPrefetch }: RowProps) {
  return (
    <button
      type="button"
      onClick={onOpen}
      onPointerEnter={onPrefetch}
      onFocus={onPrefetch}
      className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2 py-2 text-left hover:bg-ink/3 focus-visible:outline-2 focus-visible:outline-brand-ink"
    >
      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-brand/8 text-brand-ink">
        <Icon name={kind === "flashcard" ? "review" : "quiz"} className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-medium text-pretty">
          <Marked text={found.text} words={words} />
        </span>
        {found.answer && (
          <span className="mt-0.5 block text-xs text-ink/65">
            {"Answer: "}
            <Marked text={found.answer} words={words} />
          </span>
        )}
        <span className="mt-0.5 block truncate text-[11px] text-ink/65">{opening ? "Opening…" : where}</span>
      </span>
      {standing && (
        <Chip tone={standing.tone} className="shrink-0">
          {standing.label}
        </Chip>
      )}
      <Icon name="chevronRight" className="size-4 shrink-0 text-ink/30" />
    </button>
  );
}
