// The stadium's full-screen frame (a match, the daily penalties; in its evening colours), and a match's skeleton (PLAN
// 14.15), loaded with the app so /stadium/match shows it the moment it's opened and while the match is dealt. The
// skeleton is the screen itself before kick-off: the header, the board, and the intro beside it (under it on a phone),
// with the bot met in the stadium (its level and seed are in the address, and the server meets the same one); only
// what the deal decides waits (what it will ask, the clocks, who goes first).
import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ANSWER_TIME, BOTS, BOT_LEVELS, MATCH, TEMPERAMENTS, answerSeconds, examinerBot, meetBots, reasonsOf } from "@retainlearn/core";
import type { Bot, BotLevel, MatchStart, OpponentReason } from "@retainlearn/core";
import { buttonClass } from "#components/ui/Button.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { Loading, SkeletonBlock, SkeletonText } from "#components/ui/Skeleton.tsx";
import { browserTimeZone, campusApi } from "#features/campus/campusApi.ts";
import { useMedia } from "#hooks/useMedia.ts";
import { cx } from "#utils/cx.ts";
import type { StadiumPlace } from "./addresses.ts";
import { Board } from "./Board.tsx";
import { REASONS } from "./stadiumView.ts";

// The panel goes beside the pitch from here (Tailwind's md), under it below.
export const WIDE = "(min-width: 768px)";

export function MatchFrame({ children }: { children: ReactNode }) {
  return <div className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[radial-gradient(ellipse_at_top,#2B2766_0%,#1E1B4B_55%,#15123A_100%)] text-white">{children}</div>;
}

// A stadium screen that can't be played (signed out where it takes an account, nothing chosen, or it didn't load): what
// it is (the h1), why, and the way back; signIn: where to come back to after signing in, when that's the way on.
export function FrameMessage({ title, message, back, backLabel, signIn }: { title: string; message: string; back: string; backLabel: string; signIn?: string | null }) {
  return (
    <MatchFrame>
      <div className="grid flex-1 place-items-center p-6 text-center">
        <div className="max-w-sm">
          <h1 className="text-xs text-white/50">{title}</h1>
          <p className="mt-1 font-semibold">{message}</p>
          <div className="mt-3 flex justify-center gap-2">
            {signIn && (
              <Link to="/sign-in" state={{ returnTo: signIn }} className={cx(buttonClass("primary"), "bg-bell! text-night!")}>
                Sign in
              </Link>
            )}
            <Link to={back} className={cx(buttonClass("quiet"), "bg-surface! text-ink!")}>
              {backLabel}
            </Link>
          </div>
        </div>
      </div>
    </MatchFrame>
  );
}

// A skeleton in the frame: hidden from screen readers, which hear what's loading; dark, so its shapes show on the
// evening colours.
export function FrameSkeleton({ label, children }: { label: string; children: ReactNode }) {
  return (
    <MatchFrame>
      <Loading fill label={label} className="[color-scheme:dark]">
        {children}
      </Loading>
    </MatchFrame>
  );
}

// The header: back (none in a skeleton), what's on (the h1: what it's in, over who or when), then what the screen keeps
// there (the turn, the five penalties).
export function StadiumHeader({ backLabel, onBack, eyebrow, title, children }: { backLabel: string; onBack?: () => void; eyebrow: ReactNode; title: ReactNode; children?: ReactNode }) {
  const x = <Icon name="x" className="size-5" />;
  return (
    <header className="flex shrink-0 items-center gap-3 px-4 py-2.5">
      {onBack ? (
        <button type="button" className={BACK} aria-label={backLabel} onClick={onBack}>
          {x}
        </button>
      ) : (
        <span className={BACK}>{x}</span>
      )}
      <h1 className="min-w-0 flex-1">
        <span className="block truncate text-xs text-white/50">{eyebrow}</span>
        <span className="block truncate text-sm font-semibold">{title}</span>
      </h1>
      {children}
    </header>
  );
}
const BACK = "grid size-10 shrink-0 place-items-center rounded-xl text-white/70 hover:bg-white/10";

// A match's turn, at the header's end: after the golden goal's or the doubled goals' badge, when there is one.
export function TurnLabel({ badge, children }: { badge?: ReactNode; children: string }) {
  return (
    <div className="flex flex-col items-end gap-1 text-xs sm:flex-row sm:items-center sm:gap-2">
      {badge}
      <span className="text-white/60 tabular-nums">{children}</span>
    </div>
  );
}

// The panel: beside the pitch on a wide screen, under it on a phone; its body scrolls above the footer's buttons. A new
// bodyKey starts the body afresh, at its top.
export function StadiumPanel({ label, wide, bodyKey, body, footer }: { label: string; wide: boolean; bodyKey?: string; body: ReactNode; footer?: ReactNode }) {
  return (
    <aside
      aria-label={label}
      className={
        wide
          ? "flex h-full w-[min(440px,44vw)] shrink-0 flex-col border-l border-white/10 bg-[#1B1843]"
          : "flex max-h-[calc(76dvh-3.5rem)] min-h-0 shrink flex-col rounded-t-3xl border-t border-white/10 bg-[#1B1843] shadow-[0_-12px_30px_rgba(0,0,0,0.35)]"
      }
    >
      <div key={bodyKey} className="kit-scroll min-h-0 flex-1 overflow-y-auto p-4">
        {body}
      </div>
      {footer && <div className="border-t border-white/10 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</div>}
    </aside>
  );
}

// Below the header, for the screens without a hand (the penalties, training): the pitch, and the panel beside it (a
// wide screen) or under it (a phone).
export function PitchAndPanel({ pitch, label, bodyKey, body, footer }: { pitch: ReactNode; label: string; bodyKey?: string; body: ReactNode; footer?: ReactNode }) {
  const wide = useMedia(WIDE);
  return (
    <div className={cx("flex min-h-0 flex-1", wide ? "flex-row" : "flex-col")}>
      <section aria-label="The pitch" className="relative min-h-[24dvh] flex-1 overflow-hidden">
        {pitch}
      </section>
      <StadiumPanel label={label} wide={wide} bodyKey={bodyKey} body={body} footer={footer} />
    </div>
  );
}

// What a match's address asks for: a path's final exam, or a topic (or one of its study sets or paths) against the bot
// the stadium showed, by its level and the seed it was met with.
export function matchAsked(params: URLSearchParams): { exam: string | null; level: BotLevel; seed: string; place: StadiumPlace } {
  const level = params.get("bot") ?? "";
  const seed = params.get("seed") ?? "";
  return {
    exam: params.get("exam"),
    level: (BOT_LEVELS as readonly string[]).includes(level) ? (level as BotLevel) : "rookie",
    seed: /^[a-z0-9]{1,16}$/.test(seed) ? seed : "a",
    place: { subject: params.get("subject") ?? "", topic: params.get("topic") ?? "", set: params.get("set"), path: params.get("path") },
  };
}

// Before kick-off: who you're playing, what they'll ask (by reason), the rules, and the clock (timed or relaxed; extra
// time remembered). on: what it's on (the topic, or its study set or path). deal: none yet in the skeleton.
export function MatchIntro({
  bot,
  on,
  deal,
  relaxed,
  extraTime,
  onRelaxed,
  onExtraTime,
}: {
  bot: Bot;
  on: string;
  deal: Pick<MatchStart, "theirs"> | null;
  relaxed: boolean;
  extraTime: boolean;
  onRelaxed?: (relaxed: boolean) => void;
  onExtraTime?: (extraTime: boolean) => void;
}) {
  const counts = deal ? (Object.entries(reasonsOf(deal.theirs)).filter(([, n]) => n > 0) as [OpponentReason, number][]) : [];
  const times = deal ? deal.theirs.map((c) => answerSeconds(c.seconds, extraTime)) : [];
  const doubleFrom = MATCH.turns - MATCH.doubleFrom + 1;
  const chip = "rounded-full bg-white/10 px-2.5 py-1 text-xs font-semibold";
  return (
    <div>
      <div className="flex items-center gap-3">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl" style={{ background: bot.color }}>
          <Icon name="bot" className="size-6" />
        </span>
        <div className="min-w-0">
          <p className="text-xs text-white/55">{bot.examiner ? "Your examiner, a bot" : `${BOTS[bot.level].name} bot, ${bot.temperament}`}</p>
          <p className="font-display text-2xl leading-tight font-semibold">{bot.name}</p>
        </div>
      </div>
      <p className="mt-2 text-sm text-pretty text-white/70">
        {BOTS[bot.level].blurb} {TEMPERAMENTS[bot.temperament].blurb}
      </p>

      <section className="mt-4">
        <h3 className="text-xs font-semibold text-white/50">What {bot.name} will ask you</h3>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {deal
            ? counts.map(([r, n]) => (
                <span key={r} className={chip}>
                  {n} {REASONS[r].label.toLowerCase()}
                </span>
              ))
            : ["w-24", "w-16", "w-22"].map((w) => (
                <span key={w} className={chip}>
                  <SkeletonText className={w} />
                </span>
              ))}
        </div>
        {deal ? (
          <p className="mt-1.5 text-xs leading-relaxed text-white/60">
            {deal.theirs.length} questions from {on}: ones you missed, ones fading, then the ones you've answered least.{" "}
            {deal.theirs.length < MATCH.deck + 4 ? "With so few here, some may be your own cards." : "Your own cards are left out."}
          </p>
        ) : (
          <div className="mt-1.5 text-xs leading-relaxed">
            <SkeletonText className="w-full" />
            <SkeletonText className="w-full" />
            <SkeletonText className="w-1/4" />
          </div>
        )}
      </section>

      <ul className="mt-4 space-y-2.5 text-sm text-white/80">
        <li className="flex gap-2.5">
          <Icon name="cards" className="mt-0.5 size-4 shrink-0 text-bell" />
          <span>
            <strong className="text-white">Your turn:</strong> play a card. {bot.name} must answer it; a miss is a goal for you, worth the card's points. First to {MATCH.points} wins. Your {MATCH.deck} cards are dealt fresh each match,
            from your cards in {on} first.
          </span>
        </li>
        <li className="flex gap-2.5">
          <Icon name="quiz" className="mt-0.5 size-4 shrink-0 text-bell" />
          <span>
            <strong className="text-white">Their turn:</strong> you answer. A miss goes on what you missed, so your timetable brings it back.
          </span>
        </li>
        <li className="flex gap-2.5">
          <Icon name="clock" className="mt-0.5 size-4 shrink-0 text-bell" />
          <span>
            <strong className="text-white">{MATCH.turns} turns, about 5 minutes.</strong> The last {doubleFrom} count double; a tie goes to a golden goal.
          </span>
        </li>
      </ul>

      <section className="mt-4">
        <h3 className="text-xs font-semibold text-white/50">Clock</h3>
        {bot.examiner ? (
          <p className="mt-1 text-xs text-white/60">A final exam is always timed.</p>
        ) : (
          <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-xl bg-white/6 p-1 text-sm" role="group" aria-label="Clock">
            {(
              [
                [false, "Timed", "Trophies count"],
                [true, "Relaxed", "No clock, no trophies"],
              ] as const
            ).map(([value, label, note]) => (
              <button
                key={label}
                type="button"
                aria-pressed={relaxed === value}
                onClick={() => onRelaxed?.(value)}
                className={cx("rounded-lg px-3 py-1.5 font-semibold", relaxed === value ? "bg-surface text-ink" : "text-white/75 hover:bg-white/10")}
              >
                {label}
                <span className="block text-[11px] font-normal opacity-70">{note}</span>
              </button>
            ))}
          </div>
        )}
        {!relaxed && (!deal || times.length > 0) && (
          <>
            <p className="mt-2 text-xs leading-relaxed text-white/60">
              {deal ? `${Math.min(...times)} to ${Math.max(...times)}` : <span className="kit-skeleton inline-block h-[0.6lh] w-[8ch] rounded-full align-middle" />} s per question here: more for harder ones and code to
              trace. One time-out (+{ANSWER_TIME.timeOut} s) a match.
            </p>
            <label className="mt-2 flex items-center gap-2 text-xs text-white/80">
              <input type="checkbox" checked={extraTime} onChange={(e) => onExtraTime?.(e.target.checked)} className="size-4 accent-amber-400" />
              Extra time (×{ANSWER_TIME.extra}), remembered for next time
            </label>
          </>
        )}
      </section>
    </div>
  );
}

// "Kick off": its look, and its place in the skeleton.
export const KICK_OFF = "ml-auto rounded-xl bg-bell px-4 py-2 text-sm font-semibold text-night hover:bg-amber-400 disabled:opacity-60";

export function MatchSkeleton() {
  const [params] = useSearchParams();
  const wide = useMedia(WIDE);
  const asked = matchAsked(params);
  const bot = asked.exam ? examinerBot() : meetBots(asked.seed)[asked.level];
  // Your extra time, if the campus has it already (nothing fetched for it).
  const extraTime = campusApi.endpoints.getCampus.useQueryState(browserTimeZone()).data?.player.settings.extraTime ?? false;
  const panel = (
    <StadiumPanel
      label="Match panel"
      wide={wide}
      body={<MatchIntro bot={bot} on={asked.place.topic || "this topic"} deal={null} relaxed={false} extraTime={extraTime} />}
      footer={
        <div className="flex items-center gap-3">
          <span className="text-xs">
            <SkeletonText className="w-28" />
          </span>
          <SkeletonBlock className="ml-auto h-9 w-22 rounded-xl" />
        </div>
      }
    />
  );
  return (
    <FrameSkeleton label={asked.exam ? "Dealing your final exam" : "Dealing the match"}>
      <StadiumHeader
        backLabel="Leave the match"
        eyebrow={asked.exam ? <SkeletonText className="w-40" /> : `Match: ${asked.place.topic}`}
        title={
          <>
            You vs {bot.name}
            <span className="ml-1.5 rounded bg-white/15 px-1.5 py-px align-[1px] text-[10px] font-semibold text-white/80">Bot</span>
          </>
        }
      >
        <TurnLabel>{`Turn 1 of ${MATCH.turns}`}</TurnLabel>
      </StadiumHeader>
      <div className={cx("flex min-h-0 flex-1", wide ? "flex-row" : "flex-col")}>
        <div className="flex min-h-0 flex-1 flex-col">
          <section aria-label="The pitch" className="relative min-h-[24dvh] flex-1 overflow-hidden">
            <Board
              skeleton
              turn={1}
              phase="choose"
              active={null}
              doubled={false}
              goldenGoal={false}
              points={{ me: 0, bot: 0 }}
              energy={{ me: MATCH.startEnergy, bot: MATCH.startEnergy }}
              answering={null}
              bot={{ name: bot.name, color: bot.color }}
              stage={null}
              pop={null}
              say={{ me: null, bot: null }}
              streak={0}
              winner={null}
              bowl
            />
          </section>
          {!wide && panel}
        </div>
        {wide && panel}
      </div>
    </FrameSkeleton>
  );
}
