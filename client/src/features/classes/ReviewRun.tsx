// A review under way: its flashcards one at a time, point by point (PointsFlashcard) or whole (WholeFlashcard), with
// every recall point in the header's track. Each flashcard is saved as it's done (its last point marked, or rated
// whole), with the points you marked, and each point marked before that says where the class stands (useClassSaver),
// so leaving loses nothing: carried on, the class opens on the same flashcard with the same points marked, and the
// flashcards done before count in its track and at its end. The last flashcard finishes the class as it's done, so
// leaving before its end still counts it (the streak, the timetable). Then one more go at the points you missed in this
// class, while they're fresh: practice only (the class is saved, and they still come back on their day), skippable.
// Each flashcard done point by point also sends its points as they are now, so marks for points edited away go.
// The end: the share of recall points you knew on a
// ring, the flashcards with points missed before and after, the round's panel with every round to jump to, the next
// class (reviewEnd, reviewPlan.ts), what comes back sooner, and the XP, streak and timetable.
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { MAX_RECALL_POINTS, reviewFlashcard, studySetStats } from "@retainlearn/core";
import type { FlashcardProgress, PointFormat, ProgressView, SavedAnswers, StudySetContent, When } from "@retainlearn/core";
import { Button, buttonClass } from "#components/ui/Button.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { ClassShell, Resumed, useFocusHandOff, useReturnTo } from "./ClassShell.tsx";
import { formatOdds } from "./formatOdds.ts";
import { formatPointOf, reviewFormats, termsOfAnswers } from "./formats.ts";
import type { CardFormats } from "./formats.ts";
import { classPath } from "./modes.ts";
import { PointsFlashcard } from "./PointsFlashcard.tsx";
import type { Mark } from "./PointsFlashcard.tsx";
import { PointTrack } from "./PointTrack.tsx";
import type { PointState } from "./PointTrack.tsx";
import { recallPoints } from "./recallPoints.ts";
import { RoundStrip } from "./RoundStrip.tsx";
import { byPoints, pointsResult, reviewEnd } from "./reviewPlan.ts";
import type { FlashcardResult, ReviewFlashcard, ReviewPlan } from "./reviewPlan.ts";
import { Ring } from "./Ring.tsx";
import { Summary, useWasCold } from "./Summary.tsx";
import { useClassSaver, useSaveProblem } from "./useClassSaver.ts";
import { WholeFlashcard } from "./WholeFlashcard.tsx";

const MAX_MS = 3_600_000;

// A flashcard's share of the class's recall points: its points, or one for a flashcard reviewed whole.
const sizeOf = (flashcard: ReviewFlashcard) => (byPoints(flashcard) ? flashcard.points.length : 1);

type Props = {
  set: StudySetContent;
  progress: ProgressView | null;
  mode: "review" | "reviewMissed";
  when: When;
  plan: ReviewPlan;
  keyRound: string; // what the class is, in its sitting's key (resume.ts)
  due?: boolean; // the fading flashcards, only their fading points (?due=1)
  // In a class carried on: how each flashcard done before you left went (null where your progress doesn't say), and
  // the points marked on the one you were on.
  done: readonly (FlashcardResult | null)[];
  marks: Record<string, boolean>;
  resume: { key: string; seq: number } | null;
  onRestart?: () => void;
};

// The marks sent for a flashcard: its latest MAX_RECALL_POINTS, the most it keeps (core's reviewFlashcard keeps the
// latest), and the most the API takes. A long answer can have more points; sending them all would have the batch
// refused, and the class's finish with it.
const latest = <T,>(marks: T[]): T[] => marks.slice(-MAX_RECALL_POINTS);

// One more go: the flashcards with points missed in this class, each with just those points; the marks of the ones
// done (history) and of the one on screen; nothing of it is saved.
type Again = { cards: ReviewFlashcard[]; index: number; marks: Record<string, boolean>; history: Record<string, boolean>[] };
const tally = (again: Again) => {
  const all = [...again.history, again.marks].flatMap((m) => Object.values(m));
  return { known: all.filter(Boolean).length, total: all.length };
};

// How the class asks the points you've marked before, when not the usual way (formats.ts): a review's, not going over
// what you missed (those are asked plainly), only points your progress has (a guest's too, from the classes kept on
// this device), and never a flashcard its editors ask the usual way only.
function formatsOf(set: StudySetContent, progress: ProgressView | null, mode: Props["mode"], flashcards: readonly ReviewFlashcard[]): Record<string, CardFormats> {
  if (mode !== "review" || !progress) return {};
  const pool = termsOfAnswers(set.flashcards.map((f) => f.answer));
  const cards = flashcards.filter((c) => byPoints(c) && !c.usualOnly).map((c) => ({
    id: c._id,
    question: c.question,
    points: c.points.map(formatPointOf),
    seen: new Set(progress.flashcards[c._id]?.points?.map((p) => p.key)),
  }));
  return reviewFormats(cards, pool, formatOdds(), Math.random);
}

export function ReviewRun({ set, progress, mode, when, plan, keyRound, due, done, marks: markedBefore, resume, onRestart }: Props) {
  const wasCold = useWasCold(set.category);
  const flashcards = plan.flashcards;
  const start = done.length;
  const saver = useClassSaver(set._id, mode, keyRound, resume);
  const problem = useSaveProblem(saver);
  const [index, setIndex] = useState(start);
  const [marks, setMarks] = useState<Record<string, boolean>>(markedBefore);
  const [results, setResults] = useState<(FlashcardResult | null)[]>(() => [...done]); // by each flashcard's place
  const [mine, setMine] = useState<Record<string, FlashcardProgress>>(() => ({ ...(progress?.flashcards ?? {}) }));
  // The class's last batch answered (what the server said of the streak and the timetable, if it said), and whether
  // you've gone on to the end.
  const [saved, setSaved] = useState<{ xp: number; finished?: SavedAnswers["finished"] } | null>(null);
  const [atEnd, setAtEnd] = useState(false);
  const [again, setAgain] = useState<Again | null>(null);
  const xp = useRef(0);
  const shownAt = useRef(performance.now());
  const returnTo = useReturnTo(set._id);
  const focus = useFocusHandOff(); // from one flashcard to the next (each is new), at the end to the summary
  const [formats] = useState(() => formatsOf(set, progress, mode, flashcards));
  const asked = useRef<Record<string, PointFormat>>({}); // how the flashcard on screen asked its points, saved with them

  useEffect(() => {
    saver.onSaved = (reply) => {
      xp.current += reply.xp;
    };
  }, [saver]);

  // A flashcard done: saved, with where the class now stands. The last one finishes the class there and then.
  const answer = (flashcard: ReviewFlashcard, result: FlashcardResult) => {
    if (results[index]) return;
    // Its points as they are now, when it's done point by point and they fit what the API takes.
    const now = result.points.length ? recallPoints(flashcard).map((p) => p.key) : [];
    const keys = now.length && now.length <= MAX_RECALL_POINTS ? { keys: now } : {};
    setMine((m) => ({ ...m, [flashcard._id]: reviewFlashcard(m[flashcard._id], result.knew, { at: new Date(), timeZone: when.timeZone, points: result.points, ...keys }) }));
    const ms = Math.min(MAX_MS, Math.round(performance.now() - shownAt.current));
    const points = latest(result.points).map((p) => {
      const format = asked.current[p.key];
      return format ? { ...p, format } : p;
    });
    saver.record({ kind: "flashcard", itemId: flashcard._id, knew: result.knew, points, ...keys, ms }, { ids: flashcards.map((c) => c._id), index: index + 1 });
    setResults((r) => [...r.slice(0, index), result]);
    if (index + 1 < flashcards.length) return;
    void saver
      .finish()
      .catch(() => null)
      .then((reply) => setSaved({ xp: xp.current, finished: reply?.finished }));
  };

  // Points marked (one, or a match's all at once). The flashcard's last one does it; one before says where the class
  // stands, so a class left now carries on with it marked.
  const mark = (flashcard: ReviewFlashcard, marked: Mark[]) => {
    const now = { ...marks };
    for (const m of marked) {
      now[m.key] = m.knew;
      if (m.format) asked.current[m.key] = m.format;
    }
    setMarks(now);
    if (flashcard.points.every((p) => now[p.key] !== undefined)) answer(flashcard, pointsResult(flashcard, now));
    else saver.standAt({ ids: flashcards.map((c) => c._id), index, marks: latest(Object.entries(now).map(([k, v]) => ({ key: k, knew: v }))) });
  };

  // On to the next flashcard; after the last, one more go at what you missed in this class, or the class's end.
  const goOn = () => {
    focus.handOff();
    if (index + 1 >= flashcards.length) {
      const cards = flashcards.flatMap((c, i): ReviewFlashcard[] => {
        const missed = new Set(byPoints(c) ? (results[i]?.points.filter((p) => !p.knew).map((p) => p.key) ?? []) : []);
        const points = c.points.filter((p) => missed.has(p.key));
        return points.length ? [{ ...c, points, focused: "missed" as const }] : [];
      });
      if (cards.length) setAgain({ cards, index: 0, marks: {}, history: [] });
      else setAtEnd(true);
      return;
    }
    setIndex(index + 1);
    setMarks({});
    asked.current = {};
    shownAt.current = performance.now();
  };

  const shellBase = { set, mode, problem };
  const againTally = again && tally(again);
  if (again && !atEnd) {
    const card = again.cards[again.index];
    if (!card) return null;
    const lastAgain = again.index + 1 >= again.cards.length;
    const toEnd = () => {
      focus.handOff();
      setAtEnd(true);
    };
    const nextAgain = () => {
      if (lastAgain) return toEnd();
      focus.handOff();
      setAgain({ ...again, index: again.index + 1, marks: {}, history: [...again.history, again.marks] });
    };
    const groups: PointState[][] = again.cards.map((c, i) => {
      const marked = i < again.index ? again.history[i] : i === again.index ? again.marks : {};
      const now = c.points.findIndex((p) => marked?.[p.key] === undefined);
      return c.points.map((p, j) => (marked?.[p.key] === true ? "knew" : marked?.[p.key] === false ? "missed" : i === again.index && j === now ? "now" : "later"));
    });
    const shell = { ...shellBase, progressText: `One more go · Flashcard ${again.index + 1} of ${again.cards.length}`, track: <PointTrack groups={groups} /> };
    return (
      <PointsFlashcard
        key={`again-${card._id}`}
        questionRef={focus.takeFocus}
        shell={shell}
        flashcard={card}
        last={lastAgain}
        marks={again.marks}
        onMarks={(marked) => setAgain({ ...again, marks: { ...again.marks, ...Object.fromEntries(marked.map((m) => [m.key, m.knew])) } })}
        onNext={nextAgain}
        practice
        nextLabel={lastAgain ? "See results" : undefined}
        notice={
          <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-brand/[0.07] px-3.5 py-2.5 text-sm">
            <Icon name="focus" className="size-4 shrink-0 text-brand-ink" />
            <span className="flex-1">
              <strong className="font-semibold">One more go</strong> at what you missed, while it's fresh. Practice only: your review is saved.
            </span>
            <Button tone="link" onClick={toEnd}>
              Skip to results
            </Button>
          </div>
        }
      />
    );
  }

  if (atEnd) {
    // The flashcards whose outcome is known: all of them, but for one done before you left that your progress doesn't say.
    const all = results.filter((r): r is FlashcardResult => r !== null);
    const known = all.reduce((n, r) => n + r.known, 0);
    const total = all.reduce((n, r) => n + r.weight, 0);
    const share = total ? known / total : 0;
    const comeBack = all.filter((r) => !r.knew);
    const missedNow = Object.values(mine).filter((f) => f.missedOn != null).length;
    const missedBefore = Object.values(progress?.flashcards ?? {}).filter((f) => f.missedOn != null).length;
    // The set's rounds as they stand now (the round's panel), and the class that comes next.
    const { rounds, states, round, here, next } = reviewEnd({ set, progress, mine, when, mode, plan, pointsOf: recallPoints, due });
    const result = saved && {
      xp: saved.xp,
      streak: saved.finished?.streak,
      firstToday: saved.finished?.firstToday,
      timetableDone: saved.finished?.timetableDone,
      masteryBefore: studySetStats(set, progress, when).mastery,
      masteryAfter: studySetStats(set, { ...progress, flashcards: mine }, when).mastery,
    };
    return (
      <ClassShell {...shellBase} progress={1}>
        {result ? (
          <Summary
            headingRef={focus.takeFocus}
            setId={set._id}
            category={set.category}
            warmAgain={wasCold}
            title={mode === "reviewMissed" ? "Gone over" : due ? "Kept fresh" : plan.round ? `Round ${plan.round} reviewed` : "Review done"}
            result={result}
            hero={
              <div className="flex items-center justify-center gap-4 rounded-2xl bg-mist px-4 py-4">
                <Ring value={share} size="size-16" tone={share >= 0.8 ? "text-mint" : share >= 0.5 ? "text-bell" : "text-danger"}>
                  {Math.round(share * 100)}%
                </Ring>
                <div className="min-w-0 text-sm">
                  <p className="font-semibold">
                    {known} of {total} recall points
                  </p>
                  <p className="text-ink/65">
                    {all.length} flashcard{all.length === 1 ? "" : "s"}: {all.length - comeBack.length} solid{comeBack.length ? `, ${comeBack.length} to revisit` : ""}
                  </p>
                </div>
              </div>
            }
            lines={[
              ...(missedBefore || missedNow ? [["Flashcards with points you missed", `${missedBefore} → ${missedNow}`] as [string, string]] : []),
              ...(againTally?.total ? [["One more go", `${againTally.known} of ${againTally.total} back on track`] as [string, string]] : []),
            ]}
            extra={
              <>
                {round && here && (
                  <div className="panel bg-surface p-4">
                    <p className="font-semibold">
                      Round {round.n} of {rounds.filter((r) => r.flashcards.length).length}: {here.reviewed} of {here.flashcards} flashcards reviewed
                    </p>
                    <p className="text-sm text-ink/65">{here.weak ? `${here.weak === 1 ? "1 has" : `${here.weak} have`} points you missed: they wait in “Go over what you missed”.` : "Nothing missed in this round."}</p>
                    <RoundStrip setId={set._id} rounds={rounds} states={states} current={round.n} kind="review" returnTo={returnTo} />
                  </div>
                )}
                {next && (
                  <div className="panel flex items-center gap-3 bg-surface p-4">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand-ink">
                      <Icon name={next.to.includes("/retry-missed") ? "focus" : next.to.includes("/review") ? "review" : "quiz"} className="size-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{next.title}</p>
                      <p className="text-sm text-ink/65">{next.body}</p>
                    </div>
                    <Link to={next.to} state={{ returnTo }} className={buttonClass("primary")}>
                      Start
                    </Link>
                  </div>
                )}
                {comeBack.length > 0 && (
                  <div className="panel bg-surface p-4 text-sm">
                    <h3 className="mb-2 font-semibold">Coming back sooner</h3>
                    <ul className="space-y-1.5 text-ink/70">
                      {comeBack.map((r) => (
                        <li key={r.id} className="line-clamp-2">
                          {r.missed.length ? `${r.missed.slice(0, 4).join(", ")}${r.missed.length > 4 ? "…" : ""}` : "The whole flashcard"}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            }
            actions={
              mode !== "reviewMissed" && missedNow > 0 ? (
                <Link to={classPath(set._id, "reviewMissed")} state={{ returnTo }} className={buttonClass("quiet")}>
                  Go over what you missed ({missedNow})
                </Link>
              ) : undefined
            }
          />
        ) : (
          <p className="text-center text-sm text-ink/65" role="status">
            Saving your review…
          </p>
        )}
      </ClassShell>
    );
  }

  const flashcard = flashcards[index];
  if (!flashcard) return null;
  // Every point in this class, flashcard by flashcard, for the header's track. A flashcard reviewed whole counts as one
  // point; one done before you left whose marks your progress doesn't say, as done.
  const groups: PointState[][] = flashcards.map((c, i): PointState[] => {
    const keys = byPoints(c) ? c.points.map((p) => p.key) : [c._id];
    if (i > index) return keys.map(() => "later");
    const result = i < index ? results[i] : undefined;
    if (i < index && !result) return keys.map(() => "done");
    const marked: Record<string, boolean | undefined> = result ? (byPoints(c) ? Object.fromEntries(result.points.map((p) => [p.key, p.knew])) : { [c._id]: result.knew }) : byPoints(c) ? marks : {};
    const now = keys.findIndex((k) => marked[k] === undefined);
    return keys.map((k, j) => (marked[k] === true ? "knew" : marked[k] === false ? "missed" : j === now ? "now" : "later"));
  });
  const totalPoints = flashcards.reduce((n, c) => n + sizeOf(c), 0);
  const donePoints = flashcards.slice(0, index).reduce((n, c) => n + sizeOf(c), 0) + (byPoints(flashcard) ? flashcard.points.filter((p) => marks[p.key] !== undefined).length : 0);
  const where = plan.round ? `Round ${plan.round}${plan.again ? " again" : ""} · ` : plan.picked ? "Your pick · " : "";
  const shell = { ...shellBase, progressText: `${where}Flashcard ${index + 1} of ${flashcards.length}, ${donePoints} of ${totalPoints} points`, track: <PointTrack groups={groups} /> };
  // Carried on: where you'd got, until you mark something more.
  const resumed = onRestart && index === start && Object.keys(marks).length === Object.keys(markedBefore).length && (start > 0 || Object.keys(markedBefore).length > 0);
  const notice = resumed ? <Resumed text={`Picking up where you left off: flashcard ${index + 1} of ${flashcards.length}, ${donePoints} of ${totalPoints} points done.`} onRestart={onRestart} /> : undefined;

  return byPoints(flashcard) ? (
    <PointsFlashcard key={flashcard._id} questionRef={focus.takeFocus} shell={shell} flashcard={flashcard} last={index + 1 >= flashcards.length} marks={marks} formats={formats[flashcard._id]} onMarks={(marked) => mark(flashcard, marked)} onNext={goOn} notice={notice} />
  ) : (
    <WholeFlashcard
      key={flashcard._id}
      questionRef={focus.takeFocus}
      shell={shell}
      flashcard={flashcard}
      onDone={(result) => {
        answer(flashcard, result);
        goOn();
      }}
      notice={notice}
    />
  );
}
