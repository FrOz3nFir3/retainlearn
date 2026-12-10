// The daily penalties (/stadium/penalties, PLAN 5.7), full screen: today's five questions in a topic, the same for
// everyone, as a penalty shootout. Your striker waits behind the ball while you answer; a right answer in time scores, a
// wrong one (or the clock running out) is saved, wide, over the bar or off the post. Each penalty has its own clock, and
// a quicker goal scores more (60, and up to 40 for speed). The next comes by itself a few seconds after the call (longer
// after a miss, to read the answer; Why? holds it). One try a day, begun when the first penalty shows; leaving sends
// what you took (the rest are misses). Then the score, "Copy result" and today's table. A guest takes them in the
// browser: scored here, not kept. On the 3D pitch where the stadium is played in 3D (the taker sized by how hard the
// question is, the call once the ball's gone in or not), else on a flat one.
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Link, useBlocker, useNavigate, useSearchParams } from "react-router-dom";
import { answerSeconds, costOf, penaltiesShareLine, penaltyPoints } from "@retainlearn/core";
import type { AnswerPick, PenaltiesTable, PenaltyQuestion } from "@retainlearn/core";
import { problemOf } from "#api/problem.ts";
import { useSession } from "#app/session.ts";
import { Button, buttonClass } from "#components/ui/Button.tsx";
import { Confirm } from "#components/ui/Confirm.tsx";
import { RichText } from "#components/ui/RichText.tsx";
import { useCampus } from "#features/campus/campusApi.ts";
import { cx } from "#utils/cx.ts";
import { browserTimeZone, ordinal } from "#utils/format.ts";
import { penaltiesHref, stadiumHref } from "./addresses.ts";
import { FrameMessage, MatchFrame } from "./MatchSkeleton.tsx";
import { FlatPitch, PenaltiesIntro, PenaltiesLayout, PenaltiesSkeleton, Spots } from "./PenaltiesSkeleton.tsx";
import type { Call } from "./PenaltiesSkeleton.tsx";
import { YOUR_COLOR } from "./Board.tsx";
import { TurnPitch } from "./Pitch3d.tsx";
import type { SceneStage } from "./scene/PitchScene.tsx";
import { useFinishPenaltiesMutation, useGetPenaltiesQuery, useStartPenaltiesMutation } from "./stadiumApi.ts";
import { focusOnMount } from "./stadiumView.ts";
import { NEXT_AFTER, NextBar, TurnAnswers, TurnFooter, useTurnKeys } from "./Turn.tsx";
import { useCountdown } from "./useCountdown.ts";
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
  const shownAt = useRef(0);
  const [why, setWhy] = useState(false);
  const [result, setResult] = useState<Finished | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const sending = useRef(false);
  const leaving = useRef(false); // Leave confirmed: on the way out
  const sentAsHidden = useRef(false); // what you took, sent as the page was hidden (closed, or kept for Back)

  const current = questions[index];
  const mine = shots[index];
  const done = data?.you?.status === "done" ? data.you : null;
  const finished = result ?? (done ? { score: done.score, goals: done.goals, xp: 0, table: data?.table ?? null, guest: false } : null);
  const playing = started && !finished;
  const cutoff = (q: PenaltyQuestion) => answerSeconds(q.seconds, extraTime);
  const limit = current ? cutoff(current) * 1000 : 0;
  // The clock while you answer, counted from when the penalty showed; out of time is a miss. Called: the next penalty
  // (or the result) a few seconds later, held while Why? is open.
  const clock = useCountdown(() => {
    if (playing) take(null);
  });
  const nextClock = useCountdown(() => goOn(), why);
  // The penalty being taken, for the 3D pitch: from when its question showed, on its clock, and how it ended. landed:
  // the last one the pitch has shown the end of (counting from 1), so the call waits for the ball in 3D.
  const [stage, setStage] = useState<SceneStage | null>(null);
  const [landed, setLanded] = useState(0);
  const called = Boolean(mine) && landed > index;
  const show = (i: number, q: PenaltyQuestion) => {
    const at = performance.now();
    shownAt.current = at;
    clock.start(cutoff(q), at);
    setStage({ id: i + 1, by: "me", cost: costOf(contentOf(q)), level: 1, power: 1, start: at, end: at + cutoff(q) * 1000 });
  };

  // A penalty taken, or its clock run out (picked null): a goal or a miss, called once the pitch has shown it.
  const take = (picked: AnswerPick) => {
    if (!current || mine) return;
    clock.stop();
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
    nextClock.start(shot.goal ? NEXT_AFTER.right : NEXT_AFTER.miss);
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
    nextClock.stop();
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

  useTurnKeys(playing && !why, {
    answered: Boolean(mine),
    count: current?.options.length ?? 0,
    onPick: (i) => {
      const option = current?.options[i];
      if (option) take(option.pick);
    },
    onNext: called ? goOn : null,
  });

  // Leaving mid-try (signed in): asked first, then what you took is sent; closing the tab sends it too, as it goes. If
  // the browser kept the page (for Back) and shows it again after that, the try it shows is over: it loads afresh.
  const live = playing && signedIn && tryId !== null;
  const blocker = useBlocker(({ currentLocation, nextLocation }) => live && currentLocation.pathname + currentLocation.search !== nextLocation.pathname + nextLocation.search);
  const onGone = useEffectEvent(() => {
    sentAsHidden.current = true;
    void finishTry(shots, true);
  });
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
  useEffect(() => {
    const shown = (e: PageTransitionEvent) => {
      if (e.persisted && sentAsHidden.current) window.location.reload();
    };
    window.addEventListener("pageshow", shown);
    return () => window.removeEventListener("pageshow", shown);
  }, []);

  // ---------- The screen ----------
  if (!subject || !topic || view.isError) {
    const why = view.isError ? problemOf(view.error, "Today's penalties didn't load. Check your connection, then try again.") : "Choose a topic in the stadium first.";
    return <FrameMessage title="Daily penalties" message={why} back={back} backLabel="Back to the stadium" />;
  }
  if (session === "checking" || !data) return <PenaltiesSkeleton />;

  const backButton = (
    <Link to={back} className={cx(buttonClass("surface"), "ml-auto")}>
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
    footer = (
      <div className="flex">
        <Button ref={focusOnMount} tone="amber" icon="ball" className="ml-auto" disabled={starting.isLoading} onClick={() => void begin()}>
          Take the first penalty
        </Button>
      </div>
    );
  } else {
    const total = clock.total || cutoff(current);
    const left = clock.left ?? total;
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
          <TurnAnswers options={current.options.map((o) => ({ pick: o.pick, html: o.text }))} answer={mine?.picked} onPick={(o) => take(o.pick)} />
        </div>
      </div>
    );
    footer = (
      <TurnFooter
        answered={Boolean(mine)}
        before={
          <div>
            <div className="mb-1.5 h-1.5 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
              <div className={cx("h-full rounded-full transition-[width] duration-1000 ease-linear", left <= 5 ? "bg-rose-500" : left <= 10 ? "bg-bell" : "bg-mint")} style={{ width: `${(left / total) * 100}%` }} />
            </div>
            <p className="pb-1 text-xs text-white/55">
              {left}s: pick an answer, or press 1 to {current.options.length}
            </p>
            <p className="sr-only" aria-live="polite">
              {left === 10 || left === 5 ? `${left} seconds left` : ""}
            </p>
          </div>
        }
        next={
          nextClock.left != null && (
            <NextBar left={nextClock.left} total={nextClock.total}>
              {why ? "Waiting while you read" : `${questions[index + 1] ? "Next penalty" : "Your result"} in ${nextClock.left}s, Why? holds it`}
            </NextBar>
          )
        }
        problem={problem}
        call={called && mine ? { text: mine.goal ? "Goal! Right answer" : `${CALLS[mine.call]} ${mine.picked === null ? "Out of time" : mine.picked === "answer" ? "Too late" : "Wrong answer"}`, good: mine.goal } : null}
        nextLabel={questions[index + 1] ? "Next penalty" : "See my result"}
        onWhy={() => setWhy(true)}
        onNext={called ? goOn : null}
      />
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
          paused={nextClock.left != null}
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
    last.current = message === last.current ? `${message} ` : message;
    setSaid({ ok, message: last.current });
    timer.current = setTimeout(() => setSaid(null), 2000);
  };
  return (
    <span className="flex items-center gap-2">
      <Button tone="dark" icon={said?.ok ? "check" : "copy"} onClick={() => void copy()}>
        Copy result
      </Button>
      <span role="status" className={cx("text-xs font-semibold", said && !said.ok ? "text-rose-300" : "text-mint")}>
        {said?.message ?? ""}
      </span>
    </span>
  );
}
