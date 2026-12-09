// The end of a class, for review and quiz alike: what finished, the XP it earned counting up to its total, the streak
// if this was the day's first class, the timetable's bell when this class completed it, its subject warm again when it
// had gone cold, and mastery before and after. Going back from it, the rewards follow you as toasts (cheer).
// hero: the class's big moment under the title (a round's stars, the recall ring). lines: more [label, value] rows.
import { useEffect, useState } from "react";
import type { Campus } from "@retainlearn/core";
import { useCampus } from "#features/campus/campusApi.ts";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useSignedIn } from "#app/hooks.ts";
import { buttonClass } from "#components/ui/Button.tsx";
import { toast } from "#components/ui/Toast.tsx";
import type { ToastTone } from "#components/ui/Toast.tsx";
import { pct, plural } from "#utils/format.ts";
import { prefersReducedMotion } from "#utils/motion.ts";
import { useReturnTo } from "./ClassShell.tsx";

// earned: the player cards a quiz won.
export type ClassResult = { xp: number; streak?: number; firstToday?: boolean; timetableDone?: boolean; masteryBefore?: number; masteryAfter?: number; earned?: number };

// A number counting up from 0, quickly; straight to it with reduced motion.
function CountUp({ to, ms = 900 }: { to: number; ms?: number }) {
  const [n, setN] = useState(() => (prefersReducedMotion() ? to : 0));
  useEffect(() => {
    if (prefersReducedMotion() || !to) {
      setN(to);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / ms);
      setN(Math.round(to * (1 - (1 - k) ** 3)));
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [to, ms]);
  return <>{n}</>;
}

// Whether the set's subject had gone cold when the class began (its building cools while you're away), so its end can
// say it's warm again. From the first campus seen: the one the app has as the class opens, or, for a class opened
// straight from its address, the one fetched as it opens, well before the class's saves warm the subject up.
const coldIn = (campus: Campus | undefined, category: string): boolean | null => (campus ? campus.subjects.find((s) => s.category === category)?.status === "cold" : null);
export function useWasCold(category: string): boolean {
  const signedIn = useSignedIn();
  const campus = useCampus(!signedIn);
  const [cold, setCold] = useState(() => coldIn(campus.data, category));
  useEffect(() => {
    if (cold === null && campus.data) setCold(coldIn(campus.data, category));
  }, [cold, campus.data, category]);
  return cold === true;
}

// Where "Back to…" goes, in words: the campus (the home page for a guest), a subject's page (a class started there),
// or the classroom.
function backTo(returnTo: string, signedIn: boolean): string {
  if (returnTo === "/") return signedIn ? "campus" : "the home page";
  const subject = /^\/subjects\/([^/?#]+)/.exec(returnTo)?.[1];
  if (!subject) return "classroom";
  try {
    return decodeURIComponent(subject);
  } catch {
    return "the subject";
  }
}

// Going back, the class's rewards follow you, one toast after another: the XP, the player cards a quiz won, the subject
// warm again, the streak kept. Each is on the summary too, so a toast missed loses nothing. Not a guest's: theirs come
// once they sign in.
function cheer(result: ClassResult, category: string | undefined, warmAgain: boolean): void {
  const later = (ms: number, text: string, tone?: ToastTone) => window.setTimeout(() => toast(text, tone), ms);
  if (result.xp) later(300, `+${result.xp} XP`, "bell");
  if (result.earned) later(800, `${plural(result.earned, "new card")} for your collection`, "brand");
  if (warmAgain && category) later(1300, `${category} is warm again`, "mint");
  if (result.firstToday && result.streak) later(1800, `Streak kept: ${plural(result.streak, "day")}`, "bell");
}

// category: the set's subject; back on the 3D campus, its building sparkles for the class just finished.
// headingRef: the class's focus, handed on from the keyboard (useFocusHandOff), lands on the title.
type Props = {
  setId: string;
  category?: string;
  title?: string;
  result: ClassResult | null;
  warmAgain?: boolean;
  hero?: ReactNode;
  lines: readonly (readonly [string, ReactNode])[];
  extra?: ReactNode;
  actions?: ReactNode;
  headingRef?: (el: HTMLElement | null) => void;
};

export function Summary({ setId, category, title = "Class finished", result, warmAgain = false, hero, lines, extra, actions, headingRef }: Props) {
  const signedIn = useSignedIn();
  const returnTo = useReturnTo(setId);
  const rows: (readonly [string, ReactNode])[] = [
    ...(result?.masteryBefore != null && result.masteryAfter != null ? [["Mastery of this set", `${pct(result.masteryBefore)} → ${pct(result.masteryAfter)}`] as const] : []),
    ...lines,
  ];
  return (
    <section aria-labelledby="class-summary" className="space-y-4 motion-safe:animate-[kit-rise_0.35s_cubic-bezier(0.2,0.8,0.2,1)]">
      <div className="panel bg-surface p-5">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 id="class-summary" ref={headingRef} tabIndex={-1} className="font-display text-3xl font-semibold">
              {title}
            </h2>
            {result?.firstToday && <p className="mt-1 text-sm font-semibold text-bell-ink">Streak kept: {result.streak} {result.streak === 1 ? "day" : "days"}</p>}
          </div>
          {/* A guest's XP comes once they sign in and the class is saved to their account (guestClasses.ts). */}
          {result && signedIn && (
            <p className="rounded-2xl bg-bell-wash px-4 py-2 text-right">
              <span className="block font-display text-3xl font-semibold text-bell-ink tabular-nums">
                +<CountUp to={result.xp} />
              </span>
              <span className="block text-xs font-semibold text-bell-ink/70">XP</span>
            </p>
          )}
        </div>
        {hero && <div className="mt-4">{hero}</div>}
        {rows.length > 0 && (
          <dl className="mt-4 divide-y divide-ink/[0.06] rounded-2xl border border-ink/[0.07]">
            {rows.map(([label, value]) => (
              <div key={label} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <dt className="flex-1 text-ink/65">{label}</dt>
                <dd className="font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {result?.timetableDone && <p className="mt-3 rounded-xl bg-bell-wash px-3 py-2 text-sm font-semibold text-bell-ink">Timetable done. The bell rings on your campus.</p>}
        {result && warmAgain && <p className="mt-3 rounded-xl bg-mint-wash px-3 py-2 text-sm font-semibold text-mint-ink">This subject is warm again.</p>}
      </div>
      {extra}
      <div className="flex flex-wrap justify-end gap-2">
        {!signedIn && (
          <Link to="/sign-in" state={{ returnTo }} className={buttonClass("quiet")}>
            Sign in to keep this
          </Link>
        )}
        {actions}
        <Link
          to={returnTo}
          state={result && signedIn && category && returnTo === "/" ? { celebrate: category } : undefined}
          // A plain click goes back here; one with a modifier opens another tab, and this page stays.
          onClick={(e) => {
            if (result && signedIn && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) cheer(result, category, warmAgain);
          }}
          className={buttonClass("primary")}
        >
          Back to {backTo(returnTo, signedIn)}
        </Link>
      </div>
    </section>
  );
}
