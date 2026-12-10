// A match (/stadium/match, PLAN 5.4), full screen: the board always in view, a panel beside it (wide screens) or under
// it (phones) with the intro, a card of yours read, the card in play or the result, and the dock with your hand. Dealt
// by the server when the page opens (against the bot the stadium showed: ?bot=&seed=, on ?subject=&topic= with &set=
// or &path=; or a path's final exam: ?exam=), kicked off from its intro (timed or relaxed, with extra time or not),
// played here on core's rules (the bot choosing and answering from the match's seed), and sent at the final whistle, to
// be replayed and checked before it counts. Leaving after kick-off asks first and counts as a loss; closing the tab
// sends what you'd done, so your answers still count.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useBlocker, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ANSWER_TIME, BOTS, BOT_LEVELS, MATCH, advance, affordable, answerCard, answerSeconds, arenaKey, botMove, botReply, botThinkMs, isDoubled, isUnlocked, meetBots, nextCard, passTurn, plainText, playCard, startMatch, takeTimeOut } from "@retainlearn/core";
import type { AnswerPick, MatchAction, MatchQuestion, MatchResult, MatchStart, MatchState, Side } from "@retainlearn/core";
import { problemOf } from "#api/problem.ts";
import { useSession } from "#app/session.ts";
import { Button, buttonClass } from "#components/ui/Button.tsx";
import { Confirm } from "#components/ui/Confirm.tsx";
import { toast } from "#components/ui/Toast.tsx";
import { useSaveSettingsMutation } from "#features/campus/campusApi.ts";
import { useMedia } from "#hooks/useMedia.ts";
import { cx } from "#utils/cx.ts";
import { browserTimeZone } from "#utils/format.ts";
import { matchHref, stadiumHref } from "./addresses.ts";
import type { StadiumPlace } from "./addresses.ts";
import { Board } from "./Board.tsx";
import type { Pop, Said, Stage } from "./Board.tsx";
import { botLine } from "./botLines.ts";
import type { BotMoment } from "./botLines.ts";
import { EmoteMenu, Hand, Idle, Preview, PreviewActions, Question, QuestionFooter, Result } from "./MatchPanels.tsx";
import type { Entry } from "./MatchPanels.tsx";
import { CardDialog, clip } from "./PlayerCard.tsx";
import { COST_COLOR, LETTERS, focusOnMount, shuffledAnswers } from "./stadiumView.ts";
import type { Shown } from "./stadiumView.ts";
import { cardView } from "./MatchPanels.tsx";
import { useFinishMatchMutation, useGetStadiumQuery, useKickOffMatchMutation, useStartMatchMutation } from "./stadiumApi.ts";
import { useCountdown } from "./useCountdown.ts";
import { WhyDialog } from "./WhyDialog.tsx";
import { FrameMessage, MatchFrame, MatchIntro, MatchSkeleton, StadiumHeader, StadiumPanel, TurnLabel, WIDE, matchAsked } from "./MatchSkeleton.tsx";

const wait = (min: number, max: number) => min + Math.random() * (max - min);

// A new address (the next bot, after a win) deals a new match.
export default function Match() {
  const [params] = useSearchParams();
  return <MatchScreen key={params.toString()} />;
}

function MatchScreen() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const session = useSession();
  const tz = browserTimeZone();
  const wide = useMedia(WIDE);
  const [dealMatch] = useStartMatchMutation();
  const [kickOff, kicking] = useKickOffMatchMutation();
  const [finishMatch] = useFinishMatchMutation();
  const [saveSettings] = useSaveSettingsMutation();

  const { exam, level, seed, place: asked } = matchAsked(params);

  // ---------- The deal ----------
  const [match, setMatch] = useState<MatchStart | null>(null);
  const [dealError, setDealError] = useState<string | null>(null);
  const [round, setRound] = useState(0); // a rematch deals again
  const dealing = useRef(-1);
  useEffect(() => {
    if (dealing.current === round || session === "out") return; // once a round (React's development double run included); signed out, none
    dealing.current = round;
    const body = exam
      ? { exam, level: "master" as const, seed: "exam" }
      : { scope: { subject: asked.subject, topic: asked.topic, ...(asked.set ? { set: asked.set } : {}), ...(asked.path ? { path: asked.path } : {}) }, level, seed };
    dealMatch({ tz, ...body })
      .unwrap()
      .then((dealt) => {
        setMatch(dealt);
        setExtraTime(dealt.extraTime);
        if (dealt.left) toast(`Your last match was left unfinished: a loss${dealt.left.trophies ? `, ${dealt.left.trophies} trophies` : ""}`, "bell");
      })
      .catch((e: unknown) => setDealError(problemOf(e, "The match couldn't be dealt. Check your connection, then try again.")));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dealt once a round
  }, [round]);

  const cards = useMemo(() => new Map((match ? [...match.mine, ...match.theirs] : []).map((c) => [c.id, c])), [match]);
  const misses = useMemo(() => new Set(match?.misses ?? []), [match]);
  const place: StadiumPlace = match ? { subject: match.scope.subject, topic: match.scope.topic, set: match.scope.set?._id ?? null, path: match.scope.path?._id ?? null } : asked;
  const backTo = exam ? `/paths/${exam}` : stadiumHref(place);

  // ---------- The match ----------
  const [relaxed, setRelaxed] = useState(false);
  const [extraTime, setExtraTime] = useState(false);
  const [s, setS] = useState<MatchState | null>(null);
  // The match as it is now, for what acts on it from a timer or a key (the bot's moves, a clock running out, your
  // answer): each acts only on this one, so one that comes late, after the match has moved on, does nothing rather than
  // add a second move to a turn (the server refuses a match with one).
  const latest = useRef<MatchState | null>(null);
  const move = (next: MatchState | null) => {
    latest.current = next;
    setS(next);
  };
  const actions = useRef<MatchAction[]>([]);
  const [log, setLog] = useState<Entry[]>([]);
  const [shown, setShown] = useState<Shown[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [peek, setPeek] = useState(false);
  const answerSince = useRef(0);
  const timeOutUsed = useRef(false);
  const [looking, setLooking] = useState<Exclude<AnswerPick, null> | null>(null);
  const [thinkingSince, setThinkingSince] = useState<number | null>(null);
  const [whyOpen, setWhyOpen] = useState(false);
  const [readCard, setReadCard] = useState<MatchQuestion | null>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [pop, setPop] = useState<Pop | null>(null);
  const [say, setSay] = useState<Record<Side, Said>>({ me: null, bot: null });
  const [muted, setMuted] = useState(false);
  const mutedNow = useRef(false); // read when a line is due, so muting also silences what the bot was about to say
  const [result, setResult] = useState<MatchResult | null>(null);
  const [finishError, setFinishError] = useState<string | null>(null);
  const leaving = useRef(false); // Leave confirmed: on the way out
  const seq = useRef(0);
  const started = s !== null;
  const over = s?.phase === "over";
  const bot = match?.bot;

  const speak = useCallback((side: Side, text: string | null, delay = 0) => {
    if (!text) return;
    setTimeout(() => {
      if (side === "bot" && mutedNow.current) return;
      setSay((now) => ({ ...now, [side]: { text, key: Date.now() } }));
    }, delay);
  }, []);
  useEffect(() => {
    if (!say.me && !say.bot) return;
    const t = setTimeout(() => setSay({ me: null, bot: null }), 2800);
    return () => clearTimeout(t);
  }, [say]);
  const botSays = (moment: BotMoment, delay = 900) => speak("bot", botLine(moment), delay);
  const mute = () => {
    mutedNow.current = !mutedNow.current;
    setMuted(mutedNow.current);
    if (mutedNow.current) setSay((now) => ({ ...now, bot: null }));
  };

  // A card on its way: the dot crosses on its clock (null: no clock, a relaxed match).
  const send = (by: Side, card: MatchQuestion, ms: number | null) => {
    const at = performance.now();
    setStage({ id: ++seq.current, by, cost: card.cost, level: card.level, power: card.power * (s && isDoubled(s) ? 2 : 1), start: at, end: ms == null ? null : at + ms });
  };

  // Your answer clock (none in a relaxed match): running out is a miss.
  const answerClock = useCountdown(() => {
    const from = latest.current;
    if (from?.phase === "answer" && from.play?.by === "bot") resolve(from, null);
  });

  // The card in play answered (picked: an answer, or null when time ran out): what came of it, on the board and in the
  // story. Your answer to the bot's card is recorded with how long it took; given after your clock ran out (a busy or
  // hidden tab can be late to say so), it counts as none, as the server counts it.
  const resolve = (from: MatchState, picked: AnswerPick) => {
    const play = from.play;
    if (from !== latest.current || !play?.card) return;
    const card = cards.get(play.card.id);
    if (!card) return;
    const ms = Math.round(performance.now() - answerSince.current);
    const late = play.by === "bot" && !relaxed && ms > (answerSeconds(card.seconds, extraTime) + (timeOutUsed.current ? ANSWER_TIME.timeOut : 0)) * 1000;
    const pick = late ? null : picked;
    const next = answerCard(from, pick);
    if (!next?.play) return;
    if (play.by === "bot") actions.current.push({ kind: "answer", picked: pick, ms, timeOut: timeOutUsed.current });
    const result = next.play.result === "goal" ? "goal" : "stop";
    const defender: Side = play.by === "me" ? "bot" : "me";
    setLog((l) => [...l, { turn: from.turn, by: play.by, card, picked: pick, result, points: next.play?.points ?? 0, shown }]);
    setPop({ key: `${seq.current}-${Date.now()}`, kind: result, side: defender, points: next.play.points });
    setStage((st) => (st && !st.resolvedAt ? { ...st, result, resolvedAt: performance.now() } : st));
    answerClock.stop();
    setLooking(null);
    botSays(play.by === "me" ? (result === "goal" ? "hitBy" : "blocked") : result === "goal" ? "hits" : "youBlock", 1100);
    move(next);
  };
  const pass = (from: MatchState) => {
    if (from !== latest.current) return;
    const next = passTurn(from);
    if (!next) return;
    if (from.active === "me") actions.current.push({ kind: "pass" });
    setLog((l) => [...l, { turn: from.turn, by: from.active, card: null, picked: null, result: "pass", points: 0, shown: [] }]);
    setPop({ key: `${++seq.current}-${Date.now()}`, kind: "pass", side: from.active, points: 0 });
    setStage({ id: seq.current, by: from.active, cost: 0, level: 0, power: 0, start: performance.now(), end: null, pass: true, resolvedAt: performance.now() });
    move(next);
  };
  const play = (cardId: string) => {
    const from = latest.current;
    const next = from && playCard(from, cardId);
    const card = cards.get(cardId);
    if (!next || !card) return;
    actions.current.push({ kind: "play", card: cardId });
    setSelected(null);
    setPeek(false);
    setShown(shuffledAnswers(card));
    move(next);
  };

  // The bot's turn: a moment to choose, like a person, then a card (its clock starts yours) or a pass.
  useEffect(() => {
    if (!s || !bot || !match || s.phase !== "choose" || s.active !== "bot") return;
    const from = s;
    const t = setTimeout(() => {
      if (from !== latest.current) return;
      const card = botMove(from, bot, match.seed, misses);
      if (!card) return pass(from);
      const question = cards.get(card.id);
      const next = playCard(from, card.id);
      if (!question || !next) return;
      const limit = answerSeconds(card.seconds, extraTime);
      setShown(shuffledAnswers(question));
      answerSince.current = performance.now();
      timeOutUsed.current = false;
      if (!relaxed) answerClock.start(limit, answerSince.current);
      send("bot", question, relaxed ? null : limit * 1000);
      move(next);
    }, wait(1600, 3200));
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once each time the bot's turn comes
  }, [s?.phase, s?.active, s?.turn]);

  // The bot answering your card, as a person would: it reads, looks over an answer or two, settles on one (4 to 18 s,
  // quicker when sure), and the reveal shows its pick. Meanwhile you can look at your own card's answer.
  useEffect(() => {
    if (!s || !bot || !match || s.phase !== "answer" || s.play?.by !== "me" || !s.play.card) return;
    const card = cards.get(s.play.card.id);
    if (!card) return;
    const reply = botReply(s, bot, match.seed);
    const total = botThinkMs(reply, card.seconds);
    send("me", card, total);
    setThinkingSince(performance.now());
    const looks = shown.toSorted(() => Math.random() - 0.5).slice(0, 2).map((o) => o.pick); // looks only
    const route = reply.picked === null ? looks : [...looks.filter((p) => p !== reply.picked), reply.picked];
    const timers = route.map((p, i) => setTimeout(() => setLooking(p), (total * (i + 0.4)) / route.length));
    const from = s;
    timers.push(setTimeout(() => resolve(from, reply.picked), total));
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per card you play
  }, [s?.phase, s?.play?.by, s?.turn]);

  // After each answer the match moves on by itself: a countdown you can see, longer after your own miss (the moment to
  // learn). It waits while Why? or one of your cards is open. Relaxed matches wait for you.
  const nextTurn = useCountdown(() => onContinue(), whyOpen || Boolean(readCard));
  const onContinue = () => {
    const from = latest.current;
    if (from?.phase !== "reveal") return;
    setWhyOpen(false);
    setPop(null);
    const next = advance(from);
    if (next) move(next);
  };
  useEffect(() => {
    if (!s || s.phase !== "reveal" || relaxed) return nextTurn.stop();
    const last = s.play;
    nextTurn.start(!last?.card ? 5 : last.by === "bot" && last.result === "goal" ? 25 : last.result === "goal" ? 12 : 10);
  }, [s?.phase, s?.turn, relaxed]); // eslint-disable-line react-hooks/exhaustive-deps

  // Your turn has a clock too, so a match can't stall: 30 s (45 with extra time) to send a card, then one is sent for
  // you (the one you're reading if you can afford it, else your cheapest), or you pass with none affordable.
  const myTurn = started && s?.phase === "choose" && s.active === "me";
  const playable = useMemo(() => new Set(myTurn && s ? affordable(s.me).map((c) => c.id) : []), [myTurn, s]);
  const pickSeconds = answerSeconds(MATCH.pickSeconds, extraTime);
  const pickClock = useCountdown(() => {
    const from = latest.current;
    if (from?.phase !== "choose" || from.active !== "me") return;
    const chosen = selected && playable.has(selected) ? selected : (affordable(from.me).toSorted((a, b) => a.cost - b.cost)[0]?.id ?? null);
    const card = chosen ? cards.get(chosen) : undefined;
    if (chosen) {
      toast(`Time's up: your ${card ? cardView(card).role : "card"} was sent`, "bell");
      play(chosen);
    } else {
      toast("Time's up: you passed", "bell");
      pass(from);
    }
  });
  useEffect(() => (myTurn && !relaxed ? pickClock.start(pickSeconds) : pickClock.stop()), [myTurn, s?.turn, relaxed, pickSeconds]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickLeft = myTurn ? pickClock.left : null;
  // Out of cards (a small scope): nothing to send, so you pass, as the bot does.
  useEffect(() => {
    if (!myTurn || !s || s.me.hand.length) return;
    const t = setTimeout(() => {
      toast("No cards left: you pass", "bell");
      pass(s);
    }, 1200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myTurn, s?.me.hand.length]);

  // The final whistle: sent to be replayed and checked; then a final exam won earns its skill, and the bot says GG.
  const sent = useRef(false);
  useEffect(() => {
    if (!over || !match || sent.current) return;
    sent.current = true;
    finishMatch({ id: match._id, tz, actions: actions.current })
      .unwrap()
      .then((r) => {
        setResult(r);
        if (r.skill) toast(`Skill earned: ${r.skill.title}`, "bell");
        if (r.outcome !== "draw") botSays(r.outcome === "loss" ? "wins" : "loses", 1200);
      })
      .catch((e: unknown) => setFinishError(problemOf(e, "The result couldn't be saved. Check your connection.")));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, at the final whistle
  }, [over]);
  // A relaxed win opens no bot, so the next one is offered only if it was open already: the ladder here, asked for once
  // the result's in (the stadium page shares it, on the way back).
  const relaxedWin = relaxed && !exam && s?.winner === "me" && result !== null;
  const ladder = useGetStadiumQuery({ tz, subject: place.subject, topic: place.topic }, { skip: !relaxedWin });

  // Leaving after kick-off: asked first (a loss), then what you'd done is sent, so your answers count. Closing the tab
  // sends it too, as it goes (a request kept alive past the page). If the browser kept the page (for Back) and shows it
  // again after that, the match it shows is over: it loads afresh.
  const live = started && !over;
  const sentLeft = useRef(false);
  const leaveNow = useCallback(
    async (keepalive = false) => {
      if (!match || sent.current) return;
      sent.current = true;
      sentLeft.current = true;
      try {
        await finishMatch({ id: match._id, tz, actions: actions.current, left: true, keepalive }).unwrap();
      } catch {
        // Not sent: the next match dealt counts it as left.
      }
    },
    [match, tz, finishMatch],
  );
  const blocker = useBlocker(({ currentLocation, nextLocation }) => live && currentLocation.pathname + currentLocation.search !== nextLocation.pathname + nextLocation.search);
  useEffect(() => {
    if (!live || !match) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    const gone = () => void leaveNow(true);
    window.addEventListener("beforeunload", warn);
    window.addEventListener("pagehide", gone);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("pagehide", gone);
    };
  }, [live, match, leaveNow]);
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted && sentLeft.current) window.location.reload();
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);
  const leave = () => navigate(backTo);

  const rematch = () => {
    sent.current = false;
    actions.current = [];
    move(null);
    setMatch(null);
    setLog([]);
    setResult(null);
    setFinishError(null);
    setStage(null);
    setPop(null);
    setRound((r) => r + 1);
  };

  // Keys: 1 to 4 pick up a card on your turn (again: send it); 1 to 8 or A to H answer; Escape puts a card back.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!s || whyOpen || readCard || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable='true'], dialog")) return;
      const k = e.key.toLowerCase();
      const n = /^[1-8]$/.test(k) ? Number(k) - 1 : k.length === 1 ? LETTERS.toLowerCase().indexOf(k) : -1;
      const option = shown[n];
      if (s.phase === "answer" && s.play?.by === "bot" && option) resolve(s, option.pick);
      else if (myTurn && /^[1-4]$/.test(k) && s.me.hand[n]) tap(s.me.hand[n].id);
      else if (e.key === "Escape" && selected) setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  // First tap reads a card; tapping it again (or Play) sends it.
  const tap = (id: string) => {
    if (selected === id && playable.has(id)) return play(id);
    setSelected(selected === id ? null : id);
    setPeek(false);
  };

  // ---------- The screen ----------
  const title = exam ? "Final exam" : "Match";
  const backLabel = exam ? "Back to the path" : "Back to the stadium";
  if (session === "out") {
    const why = exam ? "A path's final exam, won, earns you its skill: sign in to take it." : "Matches are played with your own player cards: sign in to play.";
    return <FrameMessage title={title} message={why} back={backTo} backLabel={backLabel} signIn={`${location.pathname}${location.search}`} />;
  }
  if (dealError) return <FrameMessage title={title} message={dealError} back={backTo} backLabel={backLabel} />;
  if (!match || !bot) return <MatchSkeleton />;
  const scopeName = match.scope.set?.title ?? match.scope.path?.title ?? null;

  const kickOffNow = async () => {
    try {
      await kickOff({ id: match._id, tz, relaxed: exam ? false : relaxed, extraTime }).unwrap();
    } catch (e) {
      toast(problemOf(e, "The match couldn't kick off. Check your connection, then try again."), "bell");
      return;
    }
    if (extraTime !== match.extraTime) void saveSettings({ extraTime });
    move(startMatch(match.mine, match.theirs, match.first));
  };

  const current = s?.play?.card ? cards.get(s.play.card.id) : null;
  const entry: Entry | null = s?.play
    ? { turn: s.turn, by: s.play.by, card: current ?? null, picked: s.play.picked ?? null, result: s.play.result ?? "pass", points: s.play.points, shown }
    : null;
  const questionUp = Boolean(started && s && entry && (s.phase === "answer" || s.phase === "reveal"));
  const selectedCard = started && s?.phase === "choose" && selected ? (cards.get(selected) ?? null) : null;
  const doubled = s ? isDoubled(s) : false;
  const nextUp = s ? nextCard(s.me) : null;
  const upNext = nextUp ? cards.get(nextUp.id) : null;
  // Your stops in a row (a hot streak shows on your badge).
  let streak = 0;
  for (const l of log.toReversed()) {
    if (l.by !== "bot" || !l.card) continue;
    if (l.result !== "stop") break;
    streak++;
  }
  const hint = myTurn
    ? !s?.me.hand.length
      ? "No cards left"
      : playable.size
        ? selectedCard
          ? "Tap it again, or Play, to send it"
          : "Your turn: tap a card to read it"
        : "Not enough energy for any card: pass for +1"
    : s?.phase === "choose"
      ? `${bot.name} is choosing a card… Your turn next: tap a card to read it`
      : s?.phase === "answer" && s.play?.by === "bot"
        ? "Answer first: your hand is waiting"
        : "Tap a card in your hand to read it";

  // What the panel shows. On a phone, a plain turn needs no panel: the hand says it.
  let view: { key: string; body: React.ReactNode; footer?: React.ReactNode } | null = null;
  if (!started) {
    view = {
      key: "intro",
      body: <MatchIntro bot={bot} on={scopeName ?? match.scope.topic} deal={match} relaxed={relaxed} extraTime={extraTime} onRelaxed={setRelaxed} onExtraTime={setExtraTime} />,
      footer: (
        <div className="flex items-center gap-3">
          <span className="text-xs text-white/55">{match.first === "me" ? "You go first." : `${bot.name} goes first.`}</span>
          <Button ref={focusOnMount} tone="amber" disabled={kicking.isLoading} className="ml-auto" onClick={() => void kickOffNow()}>
            Kick off
          </Button>
        </div>
      ),
    };
  } else if (over && s) {
    const won = s.winner === "me";
    const nextLevel = BOT_LEVELS[BOT_LEVELS.indexOf(bot.level) + 1];
    const nextBot = nextLevel ? meetBots(seed)[nextLevel] : null;
    const beaten = ladder.data?.arenas.find((a) => a.key === arenaKey(place.subject, place.topic))?.beaten ?? [];
    view = {
      key: "over",
      body: <Result log={log} winner={s.winner} goldenGoal={s.goldenGoal} points={{ me: s.me.points, bot: s.bot.points }} bot={bot} result={result} error={finishError} exam={match.exam} />,
      footer: (
        <div className="flex flex-wrap justify-end gap-2">
          <Link to={backTo} className={buttonClass("dark")}>
            {exam ? "Back to the path" : "Back to the stadium"}
          </Link>
          {/* A new deal waits for this match's result too: dealing sooner would leave this one before it counts. */}
          <Button tone="dark" disabled={!result && !finishError} className="disabled:cursor-wait!" onClick={rematch}>
            Rematch
          </Button>
          {/* The next bot once the result's in, for the same reason: the one this win opened, or one already open. */}
          {won && result && nextBot && nextLevel && !exam && (!relaxed || isUnlocked(nextLevel, beaten)) && (
            <Link to={matchHref(place, { level: nextLevel, seed })} replace className={buttonClass("amber")}>
              {result.unlocked ? `${BOTS[nextLevel].name} bot unlocked: play ${nextBot.name}` : `Play ${nextBot.name} (${BOTS[nextLevel].name})`}
            </Link>
          )}
        </div>
      ),
    };
  } else if (selectedCard && s) {
    const canPlay = playable.has(selectedCard.id);
    view = {
      key: `card-${selectedCard.id}`,
      body: <Preview card={selectedCard} doubled={doubled} peek={peek} myTurn={myTurn} canPlay={canPlay} energy={s.me.energy} />,
      footer: <PreviewActions card={selectedCard} myTurn={myTurn} canPlay={canPlay} peek={peek} onPeek={() => setPeek(!peek)} onPlay={() => play(selectedCard.id)} onPutBack={() => setSelected(null)} />,
    };
  } else if (questionUp && s && entry) {
    const phase = s.phase === "reveal" ? "reveal" : "answer";
    view = {
      key: `q-${s.turn}`,
      body: <Question entry={entry} phase={phase} botName={bot.name} doubled={doubled} relaxed={relaxed} looking={looking} onAnswer={(p) => resolve(s, p)} onWhy={() => setWhyOpen(true)} />,
      footer: (
        <QuestionFooter
          entry={entry}
          phase={phase}
          botName={bot.name}
          clock={answerClock.left != null ? { limit: answerClock.total, left: answerClock.left } : null}
          timeOuts={s.me.timeOuts}
          thinkingSince={thinkingSince}
          revealLeft={nextTurn.left}
          revealTotal={nextTurn.total}
          onTimeOut={() => {
            const from = latest.current;
            const next = from && takeTimeOut(from);
            if (!next) return;
            timeOutUsed.current = true;
            move(next);
            answerClock.add(ANSWER_TIME.timeOut);
            setStage((st) => (st?.end ? { ...st, end: st.end + ANSWER_TIME.timeOut * 1000 } : st));
          }}
          onWhy={() => setWhyOpen(true)}
          onContinue={onContinue}
        />
      ),
    };
  } else if (wide && s) {
    view = { key: `idle-${s.turn}`, body: <Idle log={log} botName={bot.name} myTurn={myTurn} /> };
  }

  const panel = view && <StadiumPanel label="Match panel" wide={wide} bodyKey={view.key} body={view.body} footer={view.footer} />;
  const showDock = started && !over && (wide || !questionUp);
  const turnLabel = s?.goldenGoal ? `Extra turn ${Math.min(s.turn - MATCH.turns, MATCH.goldenGoalTurns)} of ${MATCH.goldenGoalTurns}` : `Turn ${Math.min(s?.turn ?? 1, MATCH.turns)} of ${MATCH.turns}`;
  const answering: Side | null = s?.phase === "answer" ? (s.play?.by === "me" ? "bot" : "me") : null;

  return (
    <MatchFrame>
      <StadiumHeader
        backLabel="Leave the match"
        onBack={leave}
        eyebrow={`${match.exam ? "Final exam" : relaxed && started ? "Relaxed match" : "Match"}: ${match.scope.topic}${scopeName ? ` › ${scopeName}` : ""}`}
        title={
          <>
            You vs {bot.name}
            <span className="ml-1.5 rounded bg-white/15 px-1.5 py-px align-[1px] text-[10px] font-semibold text-white/80">Bot</span>
          </>
        }
      >
        <TurnLabel
          badge={
            s?.goldenGoal && !over ? (
              <span className="rounded-full bg-rose-500 px-2 py-0.5 font-bold">Golden goal: next goal wins</span>
            ) : (
              doubled && !over && <span className="rounded-full bg-bell px-2 py-0.5 font-bold text-night">Goals count double now</span>
            )
          }
        >
          {turnLabel}
        </TurnLabel>
        {started && (
          <EmoteMenu
            muted={muted}
            onEmote={(text) => {
              speak("me", text);
              botSays("reply", 1400);
            }}
            onMute={mute}
          />
        )}
      </StadiumHeader>

      <div className={cx("flex min-h-0 flex-1", wide ? "flex-row" : "flex-col")}>
        <div className="flex min-h-0 flex-1 flex-col">
          <section aria-label="The pitch" className="relative min-h-[24dvh] flex-1 overflow-hidden">
            <Board
              turn={s?.turn ?? 1}
              phase={s?.phase ?? "choose"}
              active={s?.active ?? match.first}
              doubled={doubled}
              goldenGoal={s?.goldenGoal ?? false}
              points={{ me: s?.me.points ?? 0, bot: s?.bot.points ?? 0 }}
              energy={{ me: s?.me.energy ?? MATCH.startEnergy, bot: s?.bot.energy ?? MATCH.startEnergy }}
              answering={answering}
              bot={{ name: bot.name, color: bot.color }}
              stage={stage}
              pop={pop}
              say={say}
              streak={streak}
              winner={over && s ? s.winner : null}
              bowl={!started || over}
            />
          </section>
          {!wide && panel}
          {showDock && s && (
            <footer className="shrink-0 border-t border-white/10 bg-[#15123A]/70 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              {pickLeft != null && (
                <div className="mx-auto mb-1 h-1 max-w-2xl overflow-hidden rounded-full bg-white/10" aria-hidden="true">
                  <div
                    className={cx("h-full rounded-full transition-[width] duration-1000 ease-linear", pickLeft <= 5 ? "bg-rose-500" : pickLeft <= 10 ? "bg-bell" : "bg-mint")}
                    style={{ width: `${(pickLeft / pickClock.total) * 100}%` }}
                  />
                </div>
              )}
              <Hand
                hand={s.me.hand.map((c) => cards.get(c.id)).filter((c): c is MatchQuestion => Boolean(c))}
                compact={s.phase !== "choose"}
                inPlay={s.play?.by === "me" ? (s.play.card?.id ?? null) : null}
                selected={selectedCard?.id ?? null}
                myTurn={myTurn}
                playable={playable}
                locked={s.phase === "answer" && s.play?.by === "bot"}
                onTap={(c) => tap(c.id)}
                onRead={setReadCard}
              />
              <div className="mx-auto mt-2 flex max-w-2xl items-center gap-2 px-4 text-xs text-white/60">
                <span className="min-w-0 flex-1 truncate">
                  {hint}
                  {pickLeft != null && <strong className={cx("ml-1.5 tabular-nums", pickLeft <= 10 ? "text-bell" : "text-white/80")}>{pickLeft <= 10 ? `, sent for you in ${pickLeft}s` : `, ${pickLeft}s`}</strong>}
                </span>
                {/* The card you'll draw next: more of its question on hover (title), as it's cut short here. */}
                {upNext && (
                  <span className="flex min-w-0 shrink items-center gap-1.5" title={`Next card: ${clip(plainText(upNext.question), 120)}`}>
                    <span className="text-white/45">Next</span>
                    <span className="grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-bold text-white" style={{ background: COST_COLOR[upNext.cost] }}>
                      {upNext.cost}
                    </span>
                    <span className="hidden max-w-44 truncate text-white/70 sm:inline">{clip(plainText(upNext.question), 60)}</span>
                  </span>
                )}
                {myTurn && (
                  <Button tone="dark" size="sm" className="shrink-0" onClick={() => pass(s)}>
                    Pass (+1 energy)
                  </Button>
                )}
              </div>
              <p className="sr-only" aria-live="polite">
                {pickLeft === 10 || pickLeft === 5 ? `${pickLeft} seconds to send a card` : ""}
              </p>
            </footer>
          )}
        </div>
        {wide && panel}
      </div>

      {readCard && (
        <CardDialog
          card={cardView(readCard)}
          onClose={() => setReadCard(null)}
          actions={nextTurn.left != null ? <span className="text-xs text-ink/50">The match waits while you read</span> : undefined}
        />
      )}
      {whyOpen && entry?.card && (
        <WhyDialog
          question={entry.card}
          right={entry.result === "stop"}
          picked={entry.picked === null ? null : (entry.shown.find((o) => o.pick === entry.picked)?.html ?? null)}
          who={entry.by === "me" ? bot.name : "You"}
          paused={nextTurn.left != null}
          onClose={() => setWhyOpen(false)}
          onContinue={s?.phase === "reveal" ? onContinue : null}
        />
      )}
      {blocker.state === "blocked" && (
        <Confirm
          title="Leave the match?"
          body="It counts as a loss. What you've answered so far still counts for your cards."
          confirmLabel="Leave"
          tone="danger"
          onConfirm={() => {
            // Gone at once; what you'd done is sent on the way (counted while the next page opens).
            leaving.current = true;
            void leaveNow();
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
