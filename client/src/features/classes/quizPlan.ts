// What a quiz asks, in a shuffled order:
// - a round: the questions on a few flashcards in a row (packages/core rounds), the next one by default, or ?round=n;
// - mixed (?mix=1): up to 5 questions you already hold, from across the set, the fading ones first (mixedQuestions);
//   also what a quiz asks by default once every round has three stars, so a set with questions always has a quiz;
// - your pick (?ids=…): the questions you chose in the classroom;
// - a retry (the retryMissed class): up to 8 of the questions you've missed, or those of them you picked;
// - a path's step of picked flashcards (?step=): a round's worth of its questions, the ones you don't hold yet first
//   (leaving out the ones you missed, which wait for a retry), then the ones held longest ago; or, testing out of a
//   step (?testout=1), up to 10 of its questions, one from each of its rounds first (core's testOutPick). A retry keeps
//   to the step's questions.
// And a quiz's end (quizEnd): where the set stands after it, and the ways on. Plain functions with the shuffle passed
// in, so they're tested without a browser (quizPlan.test.ts).
import { ROUND, cardTopic, isPlayerCard, mixedQuestions, nextRound, placeQuestions, playerCardStats, reviewLoad, roundState, setRounds, shuffled, studySetStats, testOutPick, upNext } from "@retainlearn/core";
import type { ProgressView, QuestionProgress, StudySetContent, When } from "@retainlearn/core";
import { recallPoints } from "./recallPoints.ts";

export type QuizQuestion = StudySetContent["questions"][number];
// mix: a mixed quiz (asked for, or a quiz with no round left to ask), so the class is kept as one ("mix" in its key).
export type QuizPlan = { title: string | null; questions: QuizQuestion[]; round: number | null; mix?: true };
// A path's step: its flashcards and questions (core's stepItems), and whether this is a test out of it.
export type StepChoice = { flashcards: ReadonlySet<string>; questions: ReadonlySet<string>; testOut: boolean };
export type QuizChoice = { round?: number | null; mix?: boolean; picked?: ReadonlySet<string> | null; step?: StepChoice | null };
export type AnswerOption = { html: string; correct: boolean };
// What an answer did to the question's player card: won (new), levelled up, kept, slipped, or none to begin with.
export type Reward = { kind: "new" | "level" | "kept" | "slip" | "none"; from: number; to: number };
// A question answered in this sitting. picked: the answer you chose; for one given before you left, the wrong one you
// picked, when the class said (else null).
export type QuizAnswer = { id: string; correct: boolean; picked: string | null; reward: Reward };

export const RETRY_MAX = 8;
export const MAX_OPTIONS = 4;


export function planQuiz(
  set: StudySetContent,
  progress: ProgressView | null | undefined,
  retry: boolean,
  when: When,
  choice: QuizChoice,
  loadOf: (flashcard: StudySetContent["flashcards"][number]) => number,
  random: () => number = Math.random,
): QuizPlan {
  if (retry) {
    const within = choice.step?.questions ?? choice.picked;
    const missed = set.questions.filter((q) => progress?.questions[q._id]?.missedOn != null && (!within || within.has(q._id)));
    return { title: "Retry", questions: shuffled(missed, random).slice(0, RETRY_MAX), round: null };
  }
  if (choice.step) {
    const step = choice.step;
    const questions = set.questions.filter((q) => step.questions.has(q._id));
    if (step.testOut) {
      const rounds = setRounds({ flashcards: set.flashcards.filter((f) => step.flashcards.has(f._id)), questions }, progress?.order, loadOf);
      return { title: "Skip test", questions: testOutPick(rounds, random), round: null };
    }
    const held = (q: QuizQuestion) => isPlayerCard(progress?.questions[q._id]);
    const refreshed = (q: QuizQuestion) => Date.parse(String(progress?.questions[q._id]?.refreshedAt ?? "")) || 0;
    // One you missed and don't hold waits for a retry, not the step's quiz.
    const fresh = questions.filter((q) => !held(q) && progress?.questions[q._id]?.missedOn == null);
    const ahead = [...shuffled(fresh, random), ...questions.filter(held).sort((a, b) => refreshed(a) - refreshed(b))];
    return { title: "Quiz", questions: shuffled(ahead.slice(0, ROUND), random), round: null };
  }
  if (choice.picked) return { title: "Your pick", questions: shuffled(set.questions.filter((q) => choice.picked?.has(q._id)), random), round: null };
  const rounds = setRounds(set, progress?.order, loadOf);
  const mixed = (): QuizPlan => ({ title: "Mixed quiz", questions: shuffled(mixedQuestions(rounds, progress, when, undefined, random), random), round: null, mix: true });
  if (choice.mix) return mixed();
  const ofRound = (round: (typeof rounds)[number]) => ({ title: `Round ${round.n} of ${rounds.length}`, questions: shuffled(round.questions, random), round: round.n });
  // The round asked for, while it has questions (an old address can name one the set no longer has), else the next one.
  const asked = choice.round ? rounds[choice.round - 1] : undefined;
  const round = asked?.questions.length ? asked : nextRound(rounds, rounds.map((r) => roundState(r, progress, when)), true);
  if (round) return ofRound(round);
  // Three stars everywhere (every question held): a quiz opened from outside the classroom (a timetable's period, the
  // coach) still has something to ask: your fading cards and the ones held longest, else the first round again. Only a
  // set without questions has none.
  const plan = mixed();
  if (plan.questions.length) return plan;
  const first = rounds.find((r) => r.questions.length > 0);
  return first ? ofRound(first) : { title: null, questions: [], round: null };
}

// A question's options: its answer and up to three of its wrong answers, shuffled. The answer is always one of them.
export function answerOptions(question: QuizQuestion, random: () => number = Math.random): AnswerOption[] {
  const wrong = shuffled(question.wrongAnswers, random).slice(0, MAX_OPTIONS - 1);
  return shuffled([{ html: question.answer, correct: true }, ...wrong.map((html) => ({ html, correct: false }))], random);
}

// A question as its player card, as it stands (the stadium's card): its stats, the topic it plays for, its question.
export const questionCard = (set: StudySetContent, question: QuizQuestion, now: QuestionProgress, when: When) => ({
  ...playerCardStats(question, now, when),
  topic: cardTopic(question.flashcardId ? set.flashcards.find((f) => f._id === question.flashcardId)?.question : undefined, set.subtopic),
  question: question.question,
});

// A quiz's end (QuizEnd.tsx shows it). mine: your questions' progress after it. round: the round it was (none for a
// retry, your pick or a step). quizOnly: you study by quizzes alone (or the set has no flashcards), so the way on is
// the next round's quiz; otherwise what's up next in the order you study (the classroom's Up next). It gives the set's
// rounds as they stand now and this round's state, the player cards won (new or levelled up), the questions now
// missed, the flashcards behind this sitting's misses (each missed question's own or, linked to none, the closest),
// and the set's mastery before and after.
export function quizEnd(input: {
  set: StudySetContent;
  progress: ProgressView | null;
  mine: Record<string, QuestionProgress>;
  when: When;
  round: number | null;
  quizOnly: boolean;
  answers: readonly Pick<QuizAnswer, "id" | "correct" | "reward">[];
}) {
  const { set, progress, mine, when, round, quizOnly, answers } = input;
  const after: ProgressView = { setId: set._id, order: progress?.order ?? null, flashcards: progress?.flashcards ?? {}, questions: mine, quiz: progress?.quiz ?? { started: 0, finished: 0 }, classInProgress: null, lastAt: null };
  const rounds = setRounds(set, progress?.order, (f) => reviewLoad(recallPoints(f).length));
  const states = rounds.map((r) => roundState(r, after, when));
  const here = round ? states[rounds.findIndex((r) => r.n === round)] : undefined;
  const nextQuiz = quizOnly ? nextRound(rounds, states) : null;
  const onward = !round ? null : quizOnly ? (nextQuiz ? { round: nextQuiz, mode: "quiz" as const } : null) : upNext(rounds, states);
  const won = answers.filter((a) => a.reward.kind === "new" || a.reward.kind === "level");
  const { flashcardOf } = placeQuestions(set);
  return {
    rounds,
    states,
    here,
    onward,
    won,
    fresh: won.filter((a) => a.reward.kind === "new").length,
    missedNow: Object.values(mine).filter((q) => q.missedOn != null).length,
    behind: [...new Set(answers.filter((a) => !a.correct).map((a) => flashcardOf.get(a.id)).filter((id): id is string => !!id))],
    mastery: { before: studySetStats(set, progress, when).mastery, after: studySetStats(set, { ...progress, questions: mine }, when).mastery },
  };
}
