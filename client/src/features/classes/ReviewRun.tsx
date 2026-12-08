// A review under way (the prototype's ReviewRun): its flashcards one at a time, point by point (PointsFlashcard) or whole
// (WholeFlashcard), with every recall point in the header's track. Each flashcard is saved as it's done (its last point
// marked, or rated whole), with the points you marked, and each point marked before that says where the class stands
// (useClassSaver), so leaving loses nothing: carried on, the class opens on the same flashcard with the same points
// marked, and the flashcards done before count in its track and at its end. The last flashcard finishes the class as
// it's done, so leaving before its end still counts it (the streak, the timetable). The end (the prototype's): the
// share of recall points you knew on a ring, the flashcards with points missed before and after, the round's panel with
// every round to jump to, the next class (after a round: its quiz, else the questions you missed in it, else what's up
// next; after your pick: the questions on it; after going over what you missed: the questions you missed), what comes
// back sooner, and the XP, streak and timetable.
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { placeQuestions, quizDone, reviewFlashcard, reviewLoad, roundState, setRounds, studySetStats, upNext } from "@retainlearn/core";
import type { FlashcardProgress, ProgressView, SavedAnswers, StudySetContent, When } from "@retainlearn/core";
import { buttonClass } from "#components/ui/Button.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { plural } from "#utils/format.ts";
import { ClassShell, Resumed, SAVE_FAILED, useReturnTo } from "./ClassShell.tsx";
import { classPath } from "./modes.ts";
import { PointsFlashcard } from "./PointsFlashcard.tsx";
import { PointTrack } from "./PointTrack.tsx";
import type { PointState } from "./PointTrack.tsx";
import { RETRY_MAX } from "./quizPlan.ts";
import { recallPoints } from "./recallPoints.ts";
import { RoundStrip } from "./RoundStrip.tsx";
import { byPoints, pointsResult } from "./reviewPlan.ts";
import type { FlashcardResult, ReviewFlashcard, ReviewPlan } from "./reviewPlan.ts";
import { Ring } from "./Ring.tsx";
import { Summary, useWasCold } from "./Summary.tsx";
import { useClassSaver, useSaveFailed } from "./useClassSaver.ts";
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
  // In a class carried on: how each flashcard done before you left went (null where your progress doesn't say), and
  // the points marked on the one you were on.
  done: readonly (FlashcardResult | null)[];
  marks: Record<string, boolean>;
  resume: { key: string; seq: number } | null;
  onRestart?: () => void;
};

export function ReviewRun({ set, progress, mode, when, plan, keyRound, done, marks: markedBefore, resume, onRestart }: Props) {
  const wasCold = useWasCold(set.category);
  const flashcards = plan.flashcards;
  const start = done.length;
  const saver = useClassSaver(set._id, mode, keyRound, resume);
  const problem = useSaveFailed(saver) ? SAVE_FAILED : null;
  const [index, setIndex] = useState(start);
  const [marks, setMarks] = useState<Record<string, boolean>>(markedBefore);
  const [results, setResults] = useState<(FlashcardResult | null)[]>(() => [...done]); // by each flashcard's place
  const [mine, setMine] = useState<Record<string, FlashcardProgress>>(() => ({ ...(progress?.flashcards ?? {}) }));
  // The class's last batch answered (what the server said of the streak and the timetable, if it said), and whether
  // you've gone on to the end.
  const [saved, setSaved] = useState<{ xp: number; finished?: SavedAnswers["finished"] } | null>(null);
  const [atEnd, setAtEnd] = useState(false);
  const xp = useRef(0);
  const shownAt = useRef(performance.now());
  const returnTo = useReturnTo(set._id);

  useEffect(() => {
    saver.onSaved = (reply) => {
      xp.current += reply.xp;
    };
  }, [saver]);

  // A flashcard done: saved, with where the class now stands. The last one finishes the class there and then.
  const answer = (flashcard: ReviewFlashcard, result: FlashcardResult) => {
    if (results[index]) return;
    setMine((m) => ({ ...m, [flashcard._id]: reviewFlashcard(m[flashcard._id], result.knew, { at: new Date(), timeZone: when.timeZone, points: result.points }) }));
    const ms = Math.min(MAX_MS, Math.round(performance.now() - shownAt.current));
    saver.record({ kind: "flashcard", itemId: flashcard._id, knew: result.knew, points: result.points, ms }, { ids: flashcards.map((c) => c._id), index: index + 1 });
    setResults((r) => [...r.slice(0, index), result]);
    if (index + 1 < flashcards.length) return;
    void saver
      .finish()
      .catch(() => null)
      .then((reply) => setSaved({ xp: xp.current, finished: reply?.finished }));
  };

  // A point marked. The flashcard's last one does it; one before says where the class stands, so a class left now
  // carries on with it marked.
  const mark = (flashcard: ReviewFlashcard, key: string, knew: boolean) => {
    const now = { ...marks, [key]: knew };
    setMarks(now);
    if (flashcard.points.every((p) => now[p.key] !== undefined)) answer(flashcard, pointsResult(flashcard, now));
    else saver.standAt({ ids: flashcards.map((c) => c._id), index, marks: Object.entries(now).map(([k, v]) => ({ key: k, knew: v })) });
  };

  // On to the next flashcard, or the class's end.
  const goOn = () => {
    if (index + 1 >= flashcards.length) {
      setAtEnd(true);
      return;
    }
    setIndex(index + 1);
    setMarks({});
    shownAt.current = performance.now();
  };

  const shellBase = { set, mode, problem };
  if (atEnd) {
    // The flashcards whose outcome is known: all of them, but for one done before you left that your progress doesn't say.
    const all = results.filter((r): r is FlashcardResult => r !== null);
    const known = all.reduce((n, r) => n + r.known, 0);
    const total = all.reduce((n, r) => n + r.weight, 0);
    const share = total ? known / total : 0;
    const comeBack = all.filter((r) => !r.knew);
    const missedNow = Object.values(mine).filter((f) => f.missedOn != null).length;
    const missedBefore = Object.values(progress?.flashcards ?? {}).filter((f) => f.missedOn != null).length;
    const missedQuestions = Object.values(progress?.questions ?? {}).filter((q) => q.missedOn != null).length;
    // The quiz on these flashcards: the questions linked to them, and those linked to none that they're closest to.
    const { byFlashcard } = placeQuestions(set);
    const quizIds = plan.flashcards.flatMap((c) => byFlashcard.get(c._id) ?? []).map((q) => q._id);
    // The set's rounds as they stand now, for the round's panel and what's next.
    const after = { setId: set._id, order: progress?.order ?? null, flashcards: mine, questions: progress?.questions ?? {}, quiz: progress?.quiz ?? { started: 0, finished: 0 }, classInProgress: null, lastAt: null };
    const rounds = setRounds(set, progress?.order, (f) => reviewLoad(recallPoints(f).length));
    const states = rounds.map((r) => roundState(r, after, when));
    const at = plan.round ? rounds.findIndex((r) => r.n === plan.round) : -1;
    const round = rounds[at];
    const here = states[at];
    const missedInRound = round ? round.questions.filter((q) => progress?.questions[q._id]?.missedOn != null).map((q) => q._id) : [];
    const onward = round && here ? (round.questions.length && !quizDone(here) ? { round, mode: "quiz" as const } : missedInRound.length ? null : upNext(rounds, states)) : null;
    // A path's step offers nothing next: the path says what comes after it.
    const next =
      mode === "reviewMissed"
        ? missedQuestions > 0 && {
            to: classPath(set._id, "retryMissed"),
            title: `Next: retry ${plural(Math.min(RETRY_MAX, missedQuestions), "quiz question")} you missed`,
            body: "The quiz questions you got wrong, now that you've gone over them.",
          }
        : round
          ? missedInRound.length && here && quizDone(here)
            ? { to: `${classPath(set._id, "retryMissed")}?ids=${missedInRound.join(",")}`, title: `Next: retry ${plural(missedInRound.length, "quiz question")} you missed`, body: "The ones in this round, now that you've gone over it." }
            : onward && {
                to: `${classPath(set._id, onward.mode)}?round=${onward.round.n}`,
                title: `Next: ${onward.mode === "review" ? "review" : "quiz"} round ${onward.round.n}`,
                body:
                  onward.mode === "quiz"
                    ? `${plural(onward.round.questions.length, "quiz question")}${onward.round.n === plan.round ? " on what you just reviewed, while it's fresh" : ""}. Each one you get right becomes a player card.`
                    : `${plural(onward.round.flashcards.length, "flashcard")}, about ${onward.round.load} recall points.`,
              }
          : plan.picked &&
            quizIds.length > 0 && {
              to: `${classPath(set._id, "quiz")}?ids=${quizIds.join(",")}`,
              title: `Next: ${plural(quizIds.length, "quiz question")} on these flashcards`,
              body: "On what you just reviewed, while it's fresh. Each one you get right becomes a player card.",
            };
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
            setId={set._id}
            category={set.category}
            warmAgain={wasCold}
            title={mode === "reviewMissed" ? "Gone over" : plan.round ? `Round ${plan.round} reviewed` : "Review done"}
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
                  <p className="text-ink/60">
                    {all.length} flashcard{all.length === 1 ? "" : "s"}: {all.length - comeBack.length} solid{comeBack.length ? `, ${comeBack.length} to revisit` : ""}
                  </p>
                </div>
              </div>
            }
            lines={missedBefore || missedNow ? [["Flashcards with points you missed", `${missedBefore} → ${missedNow}`]] : []}
            extra={
              <>
                {round && here && (
                  <div className="panel bg-surface p-4">
                    <p className="font-semibold">
                      Round {round.n} of {rounds.filter((r) => r.flashcards.length).length}: {here.reviewed} of {here.flashcards} flashcards reviewed
                    </p>
                    <p className="text-sm text-ink/55">{here.weak ? `${here.weak === 1 ? "1 has" : `${here.weak} have`} points you missed: they wait in “Go over what you missed”.` : "Nothing missed in this round."}</p>
                    <RoundStrip setId={set._id} rounds={rounds} states={states} current={round.n} kind="review" returnTo={returnTo} />
                  </div>
                )}
                {next && (
                  <div className="panel flex items-center gap-3 bg-surface p-4">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand">
                      <Icon name={next.to.includes("/retry-missed") ? "focus" : next.to.includes("/review") ? "review" : "quiz"} className="size-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{next.title}</p>
                      <p className="text-sm text-ink/55">{next.body}</p>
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
          <p className="text-center text-sm text-ink/60" role="status">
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
    <PointsFlashcard key={flashcard._id} shell={shell} flashcard={flashcard} last={index + 1 >= flashcards.length} marks={marks} onMark={(key, knew) => mark(flashcard, key, knew)} onNext={goOn} notice={notice} />
  ) : (
    <WholeFlashcard
      key={flashcard._id}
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
