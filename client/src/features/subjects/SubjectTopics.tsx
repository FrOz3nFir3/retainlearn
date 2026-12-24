// Which of a subject's topics you study on your campus, in a subject with two or more: what your building, its
// numbers, Up next and your timetable hold. A dialog with the topics as checkboxes, the biggest first, each with its
// sets and whether you've started it, sent with Save (guide: forms: a choice isn't sent as you tick). At least one
// stays ticked; every one ticked is all of them, the ones added later too. Your progress in a topic you untick stays,
// and shows again when you tick it again. With many topics, a box finds one (in <search>, outside the form, so Enter
// there doesn't save), and they can all be ticked again at once. And TopicList: a subject's topics all at once, to pick one.
import { useId, useState } from "react";
import { Link } from "react-router-dom";
import type { FormEvent } from "react";
import { STUDIED_TOPICS_MAX, largestFirst, sameTopic, studiesTopic } from "@retainlearn/core";
import type { TopicCount } from "@retainlearn/core";
import { problemOf } from "#api/problem.ts";
import { Button } from "#components/ui/Button.tsx";
import { Dialog } from "#components/ui/Dialog.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { SearchInput } from "#components/ui/SearchInput.tsx";
import { browserTimeZone, plural } from "#utils/format.ts";
import { studiedInWords } from "./SubjectSkeleton.tsx";
import { useStudyTopicsMutation } from "./subjectsApi.ts";

// From this many topics, the box to find one and "Tick them all", and on the subject's page, the list of them all.
export const MANY_TOPICS = 9;

// The words of a box that finds topics, and whether a topic's name has them all.
const wordsOf = (find: string): string[] => find.toLocaleLowerCase().split(/\s+/).filter(Boolean);
const named = (topic: TopicCount, words: readonly string[]): boolean => words.every((word) => topic.name.toLocaleLowerCase().includes(word));

// started: the topics you've started a set in (your report card).
type Props = { subject: string; topics: readonly TopicCount[]; studied: readonly string[] | null; started: readonly string[]; onClose: () => void; onSaved: (said: string) => void };
export function TopicsDialog({ subject, topics, studied, started, onClose, onSaved }: Props) {
  const formId = useId();
  const [ticked, setTicked] = useState(() => topics.filter((t) => studiesTopic(studied, t.name)).map((t) => t.name));
  const [problem, setProblem] = useState<string | null>(null);
  const [find, setFind] = useState("");
  const [save, saving] = useStudyTopicsMutation();
  const many = topics.length >= MANY_TOPICS;
  const words = wordsOf(find);
  const listed = largestFirst(topics).map((t) => ({ ...t, shown: named(t, words) }));
  const shown = listed.filter((t) => t.shown).length;
  const toggle = (name: string, on: boolean) => {
    setProblem(null);
    setTicked((names) => (on ? [...names, name] : names.filter((n) => n !== name)));
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ticked.length) return setProblem("Tick at least one topic.");
    if (ticked.length > STUDIED_TOPICS_MAX && ticked.length < topics.length) return setProblem(`Tick up to ${STUDIED_TOPICS_MAX} topics, or all of them.`);
    try {
      const kept = await save({ name: subject, topics: ticked.length === topics.length ? null : ticked, tz: browserTimeZone() }).unwrap();
      onSaved(`${studiedInWords(kept.topics, topics.length)} now.`);
      onClose();
    } catch (error) {
      setProblem(problemOf(error, "Your topics weren't saved. Check your connection, then try again."));
    }
  };
  return (
    <Dialog
      title={`What you study in ${subject}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone="primary" type="submit" form={formId} disabled={saving.isLoading}>
            Save
          </Button>
        </>
      }
    >
      {many && (
        <search className="mb-3 block">
          <SearchInput name="find" label={`Find one of ${subject}'s ${topics.length} topics`} placeholder="Find a topic" value={find} onChange={setFind} maxLength={100} />
          <p role="status" className="sr-only">
            {words.length ? `${plural(shown, "topic")} found` : ""}
          </p>
        </search>
      )}
      <form id={formId} onSubmit={(e) => void submit(e)} noValidate>
        <fieldset>
          <legend className="text-sm font-semibold">Topics you study</legend>
          {many && (
            <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-xs text-ink/65">
              {`${ticked.length} of ${topics.length} ticked`}
              <Button
                tone="link"
                className="text-xs"
                onClick={() => {
                  setProblem(null);
                  setTicked(topics.map((t) => t.name));
                }}
              >
                Tick them all
              </Button>
            </p>
          )}
          <ul className="mt-1">
            {listed.map((t, i) => {
              const id = `${formId}-${i}`;
              return (
                <li key={t.name} hidden={!t.shown} className="flex items-center gap-2.5 py-1.5">
                  <input id={id} type="checkbox" className="size-4 shrink-0 accent-brand" checked={ticked.includes(t.name)} onChange={(e) => toggle(t.name, e.target.checked)} />
                  <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer items-baseline justify-between gap-2">
                    <span className="truncate font-medium">{t.name}</span>
                    <span className="shrink-0 text-xs text-ink/65">{`${plural(t.sets, "study set")}${started.some((s) => sameTopic(s, t.name)) ? ", started" : ""}`}</span>
                  </label>
                </li>
              );
            })}
          </ul>
          {shown === 0 && <p className="py-1.5 text-sm text-ink/65">{`No topic has “${find.trim()}”.`}</p>}
        </fieldset>
        <p className="mt-3 text-xs text-ink/65">Your building, Up next and your timetable hold the topics you tick. Your progress in the others stays.</p>
        <p role="alert" className="mt-2 text-sm text-rose-ink empty:hidden">
          {problem}
        </p>
      </form>
    </Dialog>
  );
}

// The topics on a subject's topic row, all at once (from the button after the row, when there are many: the row
// scrolls sideways, and this shows every name without it, guide: tabs): All first, then the biggest first, with a box
// that finds one by the words of its name. Each is a link to the subject's page on it, as the row's pick (replacing
// the address, as the row does), and picking one closes the list. picked: the row's topic, null for All.
type ListProps = { subject: string; topics: readonly TopicCount[]; picked: string | null; hrefOf: (topic: string | null) => string; onClose: () => void };
export function TopicList({ subject, topics, picked, hrefOf, onClose }: ListProps) {
  const [find, setFind] = useState("");
  const words = wordsOf(find);
  const listed = largestFirst(topics).filter((t) => named(t, words));
  const row = (topic: string | null, sets: number) => {
    const on = topic === picked;
    return (
      <li key={topic ?? ""}>
        <Link
          to={hrefOf(topic)}
          replace
          onClick={onClose}
          aria-current={on ? "true" : undefined}
          className="flex items-baseline justify-between gap-2 rounded-xl px-2 py-1.5 hover:bg-ink/4 focus-visible:outline-2 focus-visible:outline-brand-ink aria-[current]:bg-brand/8"
        >
          <span className="flex min-w-0 items-center gap-1.5 self-center">
            {on && <Icon name="check" className="size-3.5 shrink-0 text-brand-ink" />}
            <span className="truncate font-medium">{topic ?? "All"}</span>
          </span>
          <span className="shrink-0 text-xs text-ink/65">{plural(sets, "study set")}</span>
        </Link>
      </li>
    );
  };
  return (
    <Dialog title={`Topics in ${subject}`} onClose={onClose}>
      <search className="mb-3 block">
        <SearchInput name="find" label={`Find one of ${subject}'s ${topics.length} topics`} placeholder="Find a topic" value={find} onChange={setFind} maxLength={100} />
        <p role="status" className="sr-only">
          {words.length ? `${plural(listed.length, "topic")} found` : ""}
        </p>
      </search>
      <ul>
        {!words.length && row(null, topics.reduce((n, t) => n + t.sets, 0))}
        {listed.map((t) => row(t.name, t.sets))}
      </ul>
      {words.length > 0 && listed.length === 0 && <p className="py-1.5 text-sm text-ink/65">{`No topic has “${find.trim()}”.`}</p>}
    </Dialog>
  );
}
