// Your profile's skeleton, and the parts of a profile's frame both profiles use: the card with who you are, a
// section's box, and a study set someone made; and your Display and coach sections' rows. Loaded with the app, so
// /profile shows it the moment it's opened; your details come with the session, so the page itself only waits for the
// sets you made (their list's placeholder is here too) and your campus (Display's campus and sky, and your coach).
import { useId } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Sky } from "@retainlearn/core";
import { useAppSelector } from "#app/hooks.ts";
import { Avatar } from "#components/ui/Avatar.tsx";
import { buttonClass } from "#components/ui/Button.tsx";
import { cardClass, cardLinkClass } from "#components/ui/Card.tsx";
import { Chip } from "#components/ui/Chip.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import type { IconName } from "#components/ui/Icon.tsx";
import { Page, PageSkeleton } from "#components/ui/Page.tsx";
import { Loading, SkeletonBlock, SkeletonText } from "#components/ui/Skeleton.tsx";
import { selectCurrentUser } from "#app/authSlice.ts";
import { BREAKS, CoachChoicesSkeleton, DaysPickerSkeleton } from "#features/campus/CoachPlans.tsx";
import { PHASES } from "#features/campus/daytime.ts";
import type { Phase } from "#features/campus/daytime.ts";
import { webglWorks } from "#features/campus/view.ts";
import { setPath } from "#features/classes/modes.ts";
import { cx } from "#utils/cx.ts";
import { plural } from "#utils/format.ts";
import type { AuthoredSet } from "./profileApi.ts";

export const SECTION = "rounded-2xl border border-ink/[0.07] bg-surface p-4";
export const SECTION_TITLE = "font-semibold";
export const SETS_GRID = "grid gap-3 sm:grid-cols-2 lg:grid-cols-3";

// A setting's row: what it is, what it does and where else it's found, then its choice.
const row = (title: string, hint: string, choice: ReactNode) => (
  <div className="space-y-2 border-t border-ink/6 py-3 last:pb-0">
    <div>
      <p className="text-sm font-semibold">{title}</p>
      <p className="text-xs text-ink/65">{hint}</p>
    </div>
    {choice}
  </div>
);

// Showing the days you studied on your public profile (Data and privacy): a checkbox (guide: switch, without the switch
// attribute most browsers don't have yet), saved as it's ticked. The skeleton's is unticked, and can't be used.
export function StudyDaysChoice({ checked, disabled = false, onChange }: { checked: boolean; disabled?: boolean; onChange?: (on: boolean) => void }) {
  const id = useId();
  return (
    <div className="mt-3 flex items-start gap-3">
      <input id={id} type="checkbox" aria-describedby={`${id}-hint`} className="mt-0.5 size-4 shrink-0 accent-brand" checked={checked} disabled={disabled} onChange={(e) => onChange?.(e.target.checked)} />
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-semibold">
          Show the days I studied on my public profile
        </label>
        <p id={`${id}-hint`} className="text-xs text-pretty text-ink/65">
          Shows which days you studied in the last year and how many answers, not what you studied.
        </p>
      </div>
    </div>
  );
}

// Display's rows: the campus in 3D or as the 2D map, the theme, and the 3D campus's sky. Where WebGL doesn't run, the
// campus is the 2D map, with no switch on it and no sky, so only the theme's row shows.
export function DisplayRows({ campus, theme, sky }: { campus: ReactNode; theme: ReactNode; sky: ReactNode }) {
  const in3d = webglWorks();
  return (
    <div className="mt-3">
      {in3d && row("Campus", "The 2D map is lighter on older phones, and calmer. Also on the campus itself.", campus)}
      {row("Theme", "System follows your device. Also in the menu under your initials.", theme)}
      {in3d && row("Sky", "The 3D campus follows your time of day, or stays as you choose. Also in the top bar: tap the clock.", sky)}
    </div>
  );
}
// The sky's choices: your time, or always one part of the day.
export const SKY_CHOICES: { value: Sky; label: string; icon: IconName }[] = [
  { value: "auto", label: "My time", icon: "clock" },
  ...(Object.keys(PHASES) as Phase[]).map((phase) => ({ value: phase, label: PHASES[phase].label, icon: PHASES[phase].icon })),
];
// The campus's switch (or the theme's choice) while it isn't known: its shape.
export const DisplayChoiceSkeleton = () => <SkeletonBlock className="h-8 max-w-xs rounded-xl" />;
// The sky's choices while your campus loads: each pill's shape (Segmented's, wrapping), as wide as its words.
export function SkyChoicesSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-wrap gap-1.5">
      {SKY_CHOICES.map((choice) => (
        <span key={choice.value} className="kit-skeleton flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-transparent">
          <Icon name={choice.icon} className="size-3.5" />
          {choice.label}
        </span>
      ))}
    </div>
  );
}

// Your coach's rows: who they are, the days they walk over, and a break (as in their talk on the campus).
export function CoachRows({ coach, days, away }: { coach: ReactNode; days: ReactNode; away: ReactNode }) {
  return (
    <div className="mt-3">
      {row("Coach", "Who walks over to you on the campus. Also in their talk there: Change plans.", coach)}
      {row("Days they come over", "With news, on these days. On the others they're at their office: tap them there any time.", days)}
      {row("A break", "They stay at their office until it ends. Your cards still fade a little.", away)}
    </div>
  );
}
// A break's buttons while your campus loads: the same buttons, as words in their shape.
export function BreakChoicesSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-wrap gap-2">
      {BREAKS.map(([n, label]) => (
        <span key={n} className={buttonClass("quiet", "sm")}>
          {label}
        </span>
      ))}
    </div>
  );
}

// Who someone is: their initials, name, username, a line under them, and what to do here.
export function IdentityCard({ name, username, detail, action }: { name: ReactNode; username: ReactNode; detail?: ReactNode; action?: ReactNode }) {
  return (
    <section aria-label="Who" className={cx(SECTION, "flex flex-wrap items-center gap-4")}>
      {typeof name === "string" ? <Avatar name={name} className="size-14 text-lg" /> : <SkeletonBlock className="size-14 shrink-0 rounded-full" />}
      <div className="min-w-0 flex-1">
        <p className="font-display text-xl font-semibold break-words">{name}</p>
        <p className="text-sm break-words text-ink/65">{username}</p>
        {detail && <p className="text-xs text-ink/65">{detail}</p>}
      </div>
      {action}
    </section>
  );
}

// The study sets someone made while they load: cards in a set's shape.
export function AuthoredSetsSkeleton({ count = 3 }: { count?: number }) {
  return (
    <Loading label="Loading the study sets" className={SETS_GRID}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={cardClass}>
          <p className="text-xs">
            <SkeletonText className="w-32" />
          </p>
          <p className="mt-0.5 font-semibold">
            <SkeletonText className="w-40" />
          </p>
          <div className="mt-auto flex flex-wrap gap-1.5 pt-3">
            <Chip>
              <SkeletonText className="w-20" />
            </Chip>
          </div>
        </div>
      ))}
    </Loading>
  );
}

export function ProfileSkeleton() {
  const user = useAppSelector(selectCurrentUser);
  const field = (label: string, hint?: string) => (
    <div className="space-y-1.5">
      <p className="text-sm font-semibold">{label}</p>
      <SkeletonBlock className="h-11 rounded-xl" />
      {hint && <p className="text-xs text-ink/65">{hint}</p>}
    </div>
  );
  const body = (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="space-y-4">
        <IdentityCard
          name={user?.name ?? <SkeletonText className="w-40" />}
          username={user?.username ? `@${user.username}` : <SkeletonText className="w-24" />}
          detail={user?.email ?? <SkeletonText className="w-48" />}
          action={<span className={buttonClass("quiet", "sm")}>Public view</span>}
        />
        <div className={cx(SECTION, "space-y-4")}>
          <p className={SECTION_TITLE}>Your details</p>
          {field("Name")}
          {field("Username", "Shown on the study sets you make, and in your public profile's address.")}
          {field("Email", "Only you see it.")}
          <div className="flex justify-end gap-2">
            <span className={buttonClass("quiet")}>Undo changes</span>
            <span className={buttonClass("primary")}>Save changes</span>
          </div>
        </div>
        <div className={SECTION}>
          <p className={SECTION_TITLE}>Display</p>
          <DisplayRows campus={<DisplayChoiceSkeleton />} theme={<DisplayChoiceSkeleton />} sky={<SkyChoicesSkeleton />} />
        </div>
        <div className={SECTION}>
          <p className={SECTION_TITLE}>Your coach</p>
          <CoachRows coach={<CoachChoicesSkeleton />} days={<DaysPickerSkeleton />} away={<BreakChoicesSkeleton />} />
        </div>
        {/* Skills earned (paths/Skills.tsx): a chip's placeholder, as the section shows while your report card loads. */}
        <div className={SECTION}>
          <p className={SECTION_TITLE}>Skills earned</p>
          <SkeletonBlock className="mt-3 h-7 w-40 rounded-full" />
        </div>
        {/* Trophies (stadium/ProfileTrophies.tsx): the same, while the stadium's numbers load. */}
        <div className={SECTION}>
          <p className={SECTION_TITLE}>Trophies</p>
          <SkeletonBlock className="mt-3 h-7 w-40 rounded-full" />
        </div>
      </div>
      <div className="space-y-4">
        <div className={SECTION}>
          <p className={SECTION_TITLE}>Connected accounts</p>
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-ink/[0.03] px-3 py-2.5">
            <SkeletonBlock className="size-8 rounded-full" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">Google</p>
              <p className="text-xs">
                <SkeletonText className="w-40" />
              </p>
            </div>
            <Chip>
              <SkeletonText className="w-16" />
            </Chip>
          </div>
        </div>
        <div className={SECTION}>
          <p className={SECTION_TITLE}>Data and privacy</p>
          <p className="mt-1 text-sm">
            <SkeletonText className="w-full" />
            <SkeletonText className="w-2/3" />
          </p>
          <StudyDaysChoice checked={false} disabled />
          <p className="mt-3 text-xs">
            <SkeletonText className="w-56" />
          </p>
        </div>
        <div className={SECTION}>
          <p className={SECTION_TITLE}>Study sets you made</p>
          <div className="mt-3">
            <AuthoredSetsSkeleton count={2} />
          </div>
        </div>
      </div>
    </div>
  );
  return user?.name ? (
    <Page title={user.name} eyebrow="Your profile" back={false} actions={<span className={buttonClass("quiet", "sm")}><SkeletonText className="w-14" /></span>}>
      <Loading label="Loading your profile">{body}</Loading>
    </Page>
  ) : (
    <PageSkeleton label="Loading your profile" back={false} actions={<span className={buttonClass("quiet", "sm")}><SkeletonText className="w-14" /></span>}>
      {body}
    </PageSkeleton>
  );
}


// A study set someone made (guide: card): its subtopic links to its classroom, over the whole card.
export function AuthoredSetCard({ set }: { set: AuthoredSet }) {
  const empty = set.flashcards + set.questions === 0;
  return (
    <article className={cardClass}>
      <p className="text-xs text-ink/65">
        {set.category}, {set.topic}
      </p>
      <h3 className="mt-0.5 font-semibold text-balance">
        <Link to={setPath(set._id)} data-card-link className={cardLinkClass}>
          {set.subtopic}
        </Link>
      </h3>
      <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-3">
        {empty ? (
          <Chip tone="orange">No flashcards yet</Chip>
        ) : (
          <>
            <Chip>{plural(set.flashcards, "flashcard")}</Chip>
            <Chip>{plural(set.questions, "question")}</Chip>
          </>
        )}
      </div>
    </article>
  );
}
