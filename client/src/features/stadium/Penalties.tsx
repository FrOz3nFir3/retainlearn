// The daily penalties (/stadium/penalties, PLAN 5.7, the prototype's Daily.jsx), full screen: today's five questions in
// a topic, the same for everyone, as a penalty shootout. Your striker waits behind the ball while you answer; a right
// answer in time scores, a wrong one (or the clock running out) is saved, wide, over the bar or off the post. Each
// penalty has its own clock, and a quicker goal scores more (60, and up to 40 for speed). The next comes by itself a few
// seconds after the call (longer after a miss, to read the answer; Why? holds it). One try a day, begun when the first
// penalty shows; leaving sends what you took (the rest are misses). Then the score, "Copy result" and today's table. A
// guest takes them in the browser: scored here, not kept. On the 3D pitch where the stadium is played in 3D (the taker
// sized by how hard the question is, the call once the ball's gone in or not), else on a flat one.
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Link, useBlocker, useNavigate, useSearchParams } from "react-router-dom";
import { answerSeconds, costOf, penaltiesShareLine, penaltyPoints } from "@retainlearn/core";
import type { AnswerPick, PenaltiesTable, PenaltyQuestion } from "@retainlearn/core";
import { problemOf } from "#api/problem.ts";
import { useSession } from "#app/session.ts";
import { Confirm } from "#components/ui/Confirm.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { RichText } from "#components/ui/RichText.tsx";
import { browserTimeZone, useCampus } from "#features/campus/campusApi.ts";
import { cx } from "#utils/cx.ts";
import { ordinal } from "#utils/format.ts";
import { penaltiesHref, stadiumHref } from "./addresses.ts";
import { FrameMessage, MatchFrame } from "./MatchSkeleton.tsx";
import { FlatPitch, NextButton, PenaltiesIntro, PenaltiesLayout, PenaltiesSkeleton, Spots, TAKE_FIRST } from "./PenaltiesSkeleton.tsx";
import type { Call } from "./PenaltiesSkeleton.tsx";
import { YOUR_COLOR } from "./Board.tsx";
import { TurnPitch } from "./Pitch3d.tsx";
import type { SceneStage } from "./scene/PitchScene.tsx";
import { useFinishPenaltiesMutation, useGetPenaltiesQuery, useStartPenaltiesMutation } from "./stadiumApi.ts";
import { LETTERS } from "./stadiumView.ts";
import { WhyDialog } from "./WhyDialog.tsx";

// The keeper you take them against (on the 3D pitch: their look comes from the name), in their kit.
const KEEPER = { name: "Keeper", color: "#0EA5A4" };
// A penalty's question as a card has it: its right answer and the wrong ones (for how hard it is, and Why?).
const contentOf = (q: PenaltyQuestion) => ({ ...q, answer: q.options.find((o) => o.pick === "answer")?.text ?? "", wrongAnswers: q.options.filter((o) => o.pick !== "answer").map((o) => o.text) });

// What's called as a penalty ends.
const CALLS: Record<Call, string> = { goal: "GOAL!", save: "Saved!", wide: "Wide!", over: "Over the bar!", post: "Off the post!" };
// A right answer in time scores; anything else misses: saved most often, otherwise wide, over or off the post (looks
// only).
const callFor = (goal: boolean): Call => {
  if (goal) return "goal";
  const r = Math.random();
  return r < 0.5 ? "save" : r < 0.7 ? "wide" : r < 0.85 ? "over" : "post";
};
// The next penalty comes by itself this many seconds after a goal, or after a miss (longer, to read the answer).
const NEXT_AFTER = { goal: 4, miss: 8 };

type Shot = { picked: AnswerPick; ms: number; goal: boolean; call: Call };
// The end: yours as the server counted it, or a guest's, scored here.
type Finished = { score: number; goals: boolean[]; xp: number; table: PenaltiesTable | null; guest: boolean };

export default function Penalties() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const tz = browserTimeZone();
  const session = useSession();
  const signedIn = session === "in";
  const extraTime = useCampus(!signedIn).data?.player.settings.extraTime ?? false;
  const subject = params.get("subject") ?? "";
  const topic = params.get("topic") ?? "";
  const view = useGetPenaltiesQuery({ tz, subject, topic }, { skip: !subject || !topic });
  const [start, starting] = useStartPenaltiesMutation();
  const [finish] = useFinishPenaltiesMutation();
  const back = stadiumHref(subject && topic ? { subject, topic } : null);

  const data = view.data;
  const questions = data?.questions ?? [];
  const [tryId, setTryId] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const [index, setIndex] = useState(0);
  const [shots, setShots] = useState<Shot[]>([]);
  const [left, setLeft] = useState(0);
  const shownAt = useRef(0);
  const [next, setNext] = useState<number | null>(null);
  const [why, setWhy] = useState(false);
  const [result, setResult] = useState<Finished | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const sending = useRef(false);
  const leaving = useRef(false); // Leave confirmed: on the way out

  const current = questions[index];
  const mine = shots[index];
  const done = data?.you?.status === "done" ? data.you : null;
  const finished = result ?? (done ? { score: done.score, goals: done.goals, xp: 0, table: data?.table ?? null, guest: false } : null);
  const playing = started && !finished;
  const cutoff = (q: PenaltyQuestion) => answerSeconds(q.seconds, extraTime);
  const limit = current ? cutoff(current) * 1000 : 0;
  // The penalty being taken, for the 3D pitch: from when its question showed, on its clock, and how it ended. landed:
  // the last one the pitch has shown the end of (counting from 1), so the call waits for the ball in 3D.
  const [stage, setStage] = useState<SceneStage | null>(null);
  const [landed, setLanded] = useState(0);
  const called = Boolean(mine) && landed > index;
  const show = (i: number, q: PenaltyQuestion) => {
    const at = performance.now();
    shownAt.current = at;
    setLeft(cutoff(q));
    setStage({ id: i + 1, by: "me", cost: costOf(contentOf(q)), level: 1, power: 1, start: at, end: at + cutoff(q) * 1000 });
  };

  // A penalty taken, or its clock run out (picked null): a goal or a miss, called once the pitch has shown it.
  const take = (picked: AnswerPick) => {
    if (!current || mine) return;
    const ms = Math.round(performance.now() - shownAt.current);
    const goal = picked === "answer" && ms <= limit;
    const shot: Shot = { picked, ms, goal, call: callFor(goal) };
    setShots((s) => (s.length > index ? s : [...s, shot]));
    setStage((st) => (st && st.id === index + 1 && !st.resolvedAt ? { ...st, result: goal ? "goal" : "stop", call: shot.call, resolvedAt: performance.now() } : st));
  };
  // A penalty's end shown on the pitch (the flat one at once; in 3D once the ball's gone in or not): the call, and
  // the next comes by itself a few seconds later.
  const land = (id: number) => {
    const shot = shots[id - 1];
    if (!shot) return;
    setLanded(id);
    setNext(shot.goal ? NEXT_AFTER.goal : NEXT_AFTER.miss);
  };

  // The penalties taken, sent: after the last, or as you leave (keepalive: as the page goes), the ones not taken counted
  // as misses. A guest's are scored here instead. Not saved: said so, and the view fetched again in case it was saved
  // after all (the answer lost on its way back), which shows it done.
  const finishTry = async (taken: Shot[], keepalive = false) => {
    if (!signedIn) {
      const score = taken.reduce((n, s, i) => n + penaltyPoints(s.goal, s.ms, questions[i]?.seconds ?? 0), 0);
      setResult({ score, goals: questions.map((_, i) => taken[i]?.goal ?? false), xp: 0, table: null, guest: true });
      return;
    }
    if (!tryId || sending.current) return;
    sending.current = true;
    setProblem(null);
    try {
      const r = await finish({ id: tryId, tz, shots: taken.map(({ picked, ms }) => ({ picked, ms })), keepalive }).unwrap();
      setResult({ score: r.score, goals: r.goals, xp: r.xp, table: r.table, guest: false });
    } catch (e) {
      sending.current = false;
      setProblem(problemOf(e, "Your penalties weren't saved. Check your connection, then try again."));
      void view.refetch();
    }
  };

  const goOn = () => {
    setNext(null);
    setWhy(false);
    const following = questions[index + 1];
    if (!following) return void finishTry(shots);
    setIndex(index + 1);
    show(index + 1, following);
  };

  const begin = async () => {
    const first = questions[0];
    if (!first || starting.isLoading) return;
    setProblem(null);
    if (signedIn) {
      try {
        setTryId((await start({ tz, subject, topic }).unwrap())._id);
      } catch (e) {
        setProblem(problemOf(e, "Today's penalties couldn't begin. Check your connection, then try again."));
        void view.refetch();
        return;
      }
    }
    setStarted(true);
    show(0, first);
  };

  // The clock while you answer, counted from when the penalty showed; out of time is a miss.
  const runOut = useEffectEvent(() => take(null));
  useEffect(() => {
    if (!playing || !limit || mine) return;
    const tick = () => {
      const gone = performance.now() - shownAt.current;
      if (gone >= limit) runOut();
      else setLeft(Math.ceil((limit - gone) / 1000));
    };
    const t = setInterval(tick, 250);
    return () => clearInterval(t);
  }, [playing, index, limit, mine]);
  // Called: the next penalty (or the result) a few seconds later, held while Why? is open.
  const goOnNow = useEffectEvent(goOn);
  useEffect(() => {
    if (next == null || why) return;
    if (next <= 0) return goOnNow();
    const t = setTimeout(() => setNext((n) => (n == null ? n : n - 1)), 1000);
    return () => clearTimeout(t);
  }, [next, why]);

  // Keys: 1 to 4 (or A to D) pick an answer; Enter, once it's called, for the next (a focused button takes its own).
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const target = e.target as Element | null;
    if (why || e.metaKey || e.ctrlKey || e.altKey || target?.closest("input, textarea, select, [contenteditable]")) return;
    if (!mine) {
      const n = /^[1-9]$/.test(e.key) ? Number(e.key) - 1 : LETTERS.indexOf(e.key.toUpperCase());
      const option = n >= 0 ? current?.options[n] : undefined;
      if (option) take(option.pick);
    } else if (e.key === "Enter" && called && !target?.closest("button, a")) goOn();
  });
  useEffect(() => {
    if (!playing) return;
    const listen = (e: KeyboardEvent) => onKey(e);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, [playing]);

  // Leaving mid-try (signed in): asked first, then what you took is sent; closing the tab sends it too, as it goes.
  const live = playing && signedIn && tryId !== null;
  const blocker = useBlocker(({ currentLocation, nextLocation }) => live && currentLocation.pathname + currentLocation.search !== nextLocation.pathname + nextLocation.search);
  const onGone = useEffectEvent(() => void finishTry(shots, true));
  useEffect(() => {
    if (!live) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    const gone = () => onGone();
    window.addEventListener("beforeunload", warn);
    window.addEventListener("pagehide", gone);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("pagehide", gone);
    };
  }, [live]);

  // ---------- The screen ----------
  if (!subject || !topic || view.isError) {
    const why = view.isError ? problemOf(view.error, "Today's penalties didn't load. Check your connection, then try again.") : "Choose a topic in the stadium first.";
    return <FrameMessage title="Daily penalties" message={why} back={back} backLabel="Back to the stadium" />;
  }
  if (session === "checking" || !data) return <PenaltiesSkeleton />;

  const backButton = (
    <Link to={back} className="ml-auto rounded-xl bg-surface px-4 py-2 text-sm font-semibold text-ink">
      Back to the stadium
    </Link>
  );
  let body: React.ReactNode;
  let footer: React.ReactNode;
  if (finished) {
    const goals = finished.goals.filter(Boolean).length;
    const share = penaltiesShareLine({ day: data.day, topic: data.topic, goals: finished.goals, score: finished.score, address: `${window.location.origin}${penaltiesHref({ subject: data.subject, topic: data.topic })}` });
    body = (
      <div className="space-y-3">
        <div className="text-center" role="status">
          <p className="text-xs text-white/55">Today's penalties</p>
          <p className="font-display text-4xl font-semibold">
            {goals} of {finished.goals.length} scored
          </p>
          <p className="mt-0.5 text-sm text-white/65">
            {finished.score} points <span aria-hidden="true">{finished.goals.map((g) => (g ? "⚽" : "❌")).join("")}</span>
          </p>
          {finished.xp > 0 && <p className="mt-1 text-sm font-semibold text-bell">+{finished.xp} XP</p>}
          <p className="mt-1 text-xs text-white/45">New penalties tomorrow.</p>
        </div>
        {finished.guest ? (
          <p className="rounded-2xl bg-white/6 p-3 text-sm text-white/75">
            Played as a guest, so this score isn't kept.{" "}
            <Link to="/sign-in" state={{ returnTo: penaltiesHref({ subject, topic }) }} className="font-semibold text-bell underline">
              Sign in
            </Link>{" "}
            to keep your score and join the table.
          </p>
        ) : (
          finished.table && <Table table={finished.table} />
        )}
      </div>
    );
    footer = (
      <div className="flex flex-wrap items-center gap-2">
        <CopyButton text={share} />
        {backButton}
      </div>
    );
  } else if (data.you?.status === "started" && !tryId) {
    // Begun here before and left without it reaching the server: the try is over all the same.
    body = <p className="py-6 text-center text-sm text-white/75">You began today's penalties and left before the end, so today's try is over. New penalties tomorrow.</p>;
    footer = <div className="flex">{backButton}</div>;
  } else if (!started || !current) {
    body = <PenaltiesIntro topic={data.topic} count={questions.length} clocks={questions.map(cutoff)} signedIn={signedIn} problem={problem} />;
    footer = <TakeFirst disabled={starting.isLoading} onTake={() => void begin()} />;
  } else {
    body = (
      <div className="motion-safe:animate-[kit-rise_0.2s_ease-out_both]">
        <div className="mb-2 flex items-center gap-2 text-xs text-white/60">
          <span className="font-semibold text-white">
            Penalty {index + 1} of {questions.length}
          </span>
          <span className="ml-auto">{mine ? (called ? CALLS[mine.call] : "Shooting…") : "Answer to take it"}</span>
        </div>
        <div className="rounded-3xl bg-surface p-4 text-ink shadow-2xl">
          <RichText html={current.question} className="text-base font-medium" />
          <div className="mt-3 grid gap-2" role="group" aria-label="Answers">
            {current.options.map((o, i) => {
              const right = Boolean(mine) && o.pick === "answer";
              const wrong = mine?.picked === o.pick && o.pick !== "answer";
              return (
                <button
                  key={String(o.pick)}
                  type="button"
                  disabled={Boolean(mine)}
                  onClick={() => take(o.pick)}
                  className={cx(
                    "flex items-start gap-2.5 rounded-2xl border px-3.5 py-2.5 text-left text-sm transition-colors",
                    right ? "border-mint/60 bg-mint-wash" : wrong ? "border-rose-400 bg-rose-wash" : mine ? "border-ink/5 opacity-50" : "border-ink/10 enabled:hover:border-brand/60",
                  )}
                >
                  <span className={cx("mt-px grid size-6 shrink-0 place-items-center rounded-md text-[11px] font-bold", right ? "bg-mint text-white" : wrong ? "bg-rose-500 text-white" : "bg-ink/6 text-ink/55")} aria-hidden="true">
                    {LETTERS[i]}
                  </span>
                  <RichText html={o.text} className="min-w-0 flex-1 text-sm" />
                  {right && <span className="sr-only">The right answer</span>}
                  {wrong && <span className="sr-only">Your answer</span>}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
    footer = !mine ? (
      <div>
        <div className="mb-1.5 h-1.5 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
          <div className={cx("h-full rounded-full transition-[width] duration-1000 ease-linear", left <= 5 ? "bg-rose-500" : left <= 10 ? "bg-bell" : "bg-mint")} style={{ width: `${(left / cutoff(current)) * 100}%` }} />
        </div>
        <p className="pb-1 text-xs text-white/55">
          {left}s: pick an answer, or press 1 to {Math.min(current.options.length, 9)}
        </p>
        <p className="sr-only" aria-live="polite">
          {left === 10 || left === 5 ? `${left} seconds left` : ""}
        </p>
      </div>
    ) : (
      <div>
        {next != null && (
          <div className="mb-2 flex items-center gap-2 text-[11px] text-white/55">
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
              <div className="h-full rounded-full bg-white/45 transition-[width] duration-1000 ease-linear" style={{ width: `${(next / (mine.goal ? NEXT_AFTER.goal : NEXT_AFTER.miss)) * 100}%` }} />
            </div>
            <span className="shrink-0 tabular-nums">{why ? "Waiting while you read" : `${questions[index + 1] ? "Next penalty" : "Your result"} in ${next}s, Why? holds it`}</span>
          </div>
        )}
        {problem && (
          <p role="alert" className="mb-2 rounded-xl bg-rose-500/20 px-3 py-2 text-sm text-rose-100">
            {problem}
          </p>
        )}
        <div className="flex items-center gap-2.5">
          {/* Kept in the page from the shot on (out of sight until the call), so the call is read out as it comes. */}
          <span role="status" className={called ? cx("truncate rounded-full px-3 py-1 text-sm font-bold", mine.goal ? "bg-mint" : "bg-rose-500") : "sr-only"}>
            {called && (mine.goal ? "Goal! Right answer" : `${CALLS[mine.call]} ${mine.picked === null ? "Out of time" : mine.picked === "answer" ? "Too late" : "Wrong answer"}`)}
          </span>
          <button type="button" className="shrink-0 rounded-lg bg-white/10 px-3 py-1.5 text-sm font-semibold hover:bg-white/20" onClick={() => setWhy(true)}>
            Why?
          </button>
          <NextButton onNext={called ? goOn : null}>{questions[index + 1] ? "Next penalty" : "See my result"}</NextButton>
        </div>
      </div>
    );
  }

  return (
    <MatchFrame>
      <PenaltiesLayout
        topic={data.topic}
        day={data.day}
        onBack={() => navigate(back)}
        spots={<Spots goals={finished ? finished.goals : shots.map((s) => s.goal)} total={Math.max(questions.length, finished?.goals.length ?? 0)} taking={playing && !mine ? index : null} />}
        pitch={
          <TurnPitch
            mode="penalty"
            stage={playing ? stage : null}
            label={`Penalty ${index + 1}`}
            flat={<FlatPitch call={playing && mine ? mine.call : null} />}
            banner={
              playing &&
              mine && (
                <div key={index} className="pointer-events-none absolute inset-x-0 top-[14%] grid place-items-center">
                  <span className={cx("rounded-2xl px-5 py-2 font-display text-3xl font-bold shadow-xl motion-safe:animate-[kit-land_0.4s_ease-out_both]", mine.goal ? "bg-mint text-white" : "bg-white text-night")}>{CALLS[mine.call]}</span>
                </div>
              )
            }
            results={finished ? finished.goals : shots.map((s) => s.goal)}
            score={(goals) => ({ left: "YOU", right: "KEEPER", me: goals.filter(Boolean).length, bot: goals.filter((g) => !g).length, sub: `DAILY PENALTIES: ${data.topic.toUpperCase()}` })}
            team={{ me: YOUR_COLOR, bot: KEEPER.color }}
            keeper={KEEPER.name}
            winner={finished && finished.goals.filter(Boolean).length * 2 >= finished.goals.length ? "me" : null}
            onLand={land}
          />
        }
        body={body}
        bodyKey={`${started}-${index}-${Boolean(finished)}`}
        footer={footer}
      />
      {why && current && mine && (
        <WhyDialog
          question={contentOf(current)}
          right={mine.goal}
          picked={mine.picked === null ? null : (current.options.find((o) => o.pick === mine.picked)?.text ?? null)}
          who="You"
          paused={next != null}
          waits="The shootout waits while you read"
          back="Back to the penalties"
          onClose={() => setWhy(false)}
          onContinue={called ? goOn : null}
        />
      )}
      {blocker.state === "blocked" && (
        <Confirm
          title="Leave the penalties?"
          body="Today's try ends here: the penalties you haven't taken count as misses."
          confirmLabel="Leave"
          tone="danger"
          onConfirm={() => {
            // Gone at once; what you took is sent on the way (counted while the stadium opens).
            leaving.current = true;
            void finishTry(shots);
            blocker.proceed();
          }}
          onClose={() => {
            if (!leaving.current) blocker.reset();
          }}
        />
      )}
    </MatchFrame>
  );
}

function TakeFirst({ disabled, onTake }: { disabled: boolean; onTake: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  return (
    <div className="flex">
      <button ref={ref} type="button" className={TAKE_FIRST} disabled={disabled} onClick={onTake}>
        <Icon name="ball" className="size-4" /> Take the first penalty
      </button>
    </div>
  );
}

// Today's table: the best ten in the topic (a tie to whoever finished first), you marked, and your place if you're not
// in it.
function Table({ table }: { table: PenaltiesTable }) {
  return (
    <div className="rounded-2xl bg-white/6 p-3">
      <div className="mb-1.5 flex items-center justify-between text-sm">
        <h2 className="font-semibold">Today's table</h2>
        <span className="text-xs text-white/50">{table.players === 1 ? "1 player today" : `${table.players.toLocaleString("en")} players today`}</span>
      </div>
      <ol className="space-y-1">
        {table.rows.map((r) => (
          <li key={`${r.rank}-${r.username}`} className={cx("flex items-center gap-3 rounded-xl px-3 py-1.5 text-sm", r.you && "bg-white/15 font-semibold")}>
            <span className="w-5 text-white/45 tabular-nums">{r.rank}</span>
            <span className="min-w-0 flex-1 truncate">{r.you ? `${r.name} (you)` : r.name}</span>
            <span className="tabular-nums">{r.score}</span>
          </li>
        ))}
      </ol>
      {table.you && !table.rows.some((r) => r.you) && (
        <p className="mt-2 text-xs text-white/60">
          You're {ordinal(table.you.rank)}, with {table.you.score} points.
        </p>
      )}
    </div>
  );
}

// "Copy result" (guide: copy-button): the line to share, copied; the status beside it says "Copied" (or that it
// couldn't be), seen and heard alike, then clears. Never disabled: copying again is harmless. Said again, it gets a
// no-break space, since VoiceOver skips a message the same as the last one.
function CopyButton({ text }: { text: string }) {
  const [said, setSaid] = useState<{ ok: boolean; message: string } | null>(null);
  const last = useRef("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const copy = async () => {
    if (timer.current) clearTimeout(timer.current);
    let ok = true;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      ok = false;
    }
    const message = ok ? "Copied" : "Copy failed";
    last.current = message === last.current ? `${message} ` : message;
    setSaid({ ok, message: last.current });
    timer.current = setTimeout(() => setSaid(null), 2000);
  };
  return (
    <span className="flex items-center gap-2">
      <button type="button" onClick={() => void copy()} className="flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-sm font-semibold text-white hover:bg-white/20">
        <Icon name={said?.ok ? "check" : "copy"} className="size-4" /> Copy result
      </button>
      <span role="status" className={cx("text-xs font-semibold", said && !said.ok ? "text-rose-300" : "text-mint")}>
        {said?.message ?? ""}
      </span>
    </span>
  );
}
