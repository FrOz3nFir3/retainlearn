// The one next thing to do in a study set, as a big button (the prototype's UpNext), the same in the classroom, on the
// subject page ("Up next here") and on your path: an icon, what it is and why, or, for a round in Both, its review and
// its quiz side by side (the done one ticked, the one it starts lit). eyebrow: what it's for ("Up next", "Up next here ·
// Fundamentals Part 2"). Its skeleton is the same frame, for a page still finding out which class it is. Loaded with the
// app, as the classroom's skeleton shows it.
import { Link } from "react-router-dom";
import type { NextStep } from "@retainlearn/core";
import { buttonClass } from "#components/ui/Button.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import type { IconName } from "#components/ui/Icon.tsx";
import { SkeletonText } from "#components/ui/Skeleton.tsx";
import { cx } from "#utils/cx.ts";

// to: where it goes (a class, the stadium, Training).
export type UpNextView = { to: string; icon: IconName; label: string; note: string; steps?: NextStep["steps"] };

const FRAME = cx(buttonClass("primary"), "w-full justify-start! gap-3 px-4! py-3! text-left");
const ICON = "grid size-9 shrink-0 place-items-center rounded-xl bg-white/15";
const EYEBROW = "block truncate text-[11px] font-semibold text-white/70";
const LABEL = "block text-[15px] leading-tight";

// returnTo: the page the class comes back to.
export function UpNext({ next, eyebrow = "Up next", returnTo }: { next: UpNextView; eyebrow?: string; returnTo: string }) {
  const steps = next.steps;
  return (
    <Link
      to={next.to}
      state={{ returnTo }}
      className={FRAME}
      aria-label={`${eyebrow}: ${next.label}, ${steps ? steps.map((s) => `${s.text} ${s.state === "done" ? "done" : s.state === "now" ? "now" : "after"}`).join(", ") : next.note}`}
    >
      <span className={ICON}>
        <Icon name={next.icon} className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={EYEBROW}>{eyebrow}</span>
        <span className={LABEL}>{next.label}</span>
        {steps ? (
          <span className="mt-1 flex flex-wrap items-center gap-1 text-[11px] font-semibold">
            {steps.map((s, i) => (
              <span key={s.text} className="flex items-center gap-1">
                <span className={cx("flex items-center gap-1 rounded-full px-2 py-0.5", s.state === "now" ? "bg-white text-brand" : s.state === "done" ? "bg-white/15 text-white/85" : "bg-white/10 text-white/60")}>
                  {s.state === "done" && <Icon name="check" className="size-3" />}
                  {s.text}
                </span>
                {/* After the step, so a wrapped line reads "Review ›" then "Quiz". */}
                {i < steps.length - 1 && <Icon name="chevronRight" className="size-3 text-white/50" />}
              </span>
            ))}
          </span>
        ) : (
          <span className="block text-xs font-medium text-white/75">{next.note}</span>
        )}
      </span>
      <Icon name="chevronRight" className="size-5 shrink-0" />
    </Link>
  );
}

// The same frame, its eyebrow written and the rest to come. Put in Loading where it stands alone on a page.
export function UpNextSkeleton({ eyebrow = "Up next" }: { eyebrow?: string }) {
  return (
    <div className={FRAME}>
      <span className={ICON} />
      <span className="min-w-0 flex-1">
        <span className={EYEBROW}>{eyebrow}</span>
        <span className={LABEL}>
          <SkeletonText className="w-48" />
        </span>
        <span className="block text-xs">
          <SkeletonText className="w-56" />
        </span>
      </span>
      <Icon name="chevronRight" className="size-5 shrink-0" />
    </div>
  );
}
