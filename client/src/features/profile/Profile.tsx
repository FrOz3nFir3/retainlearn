// Your profile (/profile): who you are and a link to how others see you, your details to change (checked like signing
// up: the shared rules), how the app looks (the campus in 3D or 2D, the theme, the sky), your coach (who, which days,
// a break), your Google account (linked from a token Google gives this app, which the server checks with Google), the
// study sets you made, and your data and privacy. Your details come with the session; only the sets you made are
// fetched (and your campus, which the top bar reads anyway). Signed out, the way to sign in, and back here after.
import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { GoogleOAuthProvider, useGoogleLogin } from "@react-oauth/google";
import { AccountName, Email, Username, dayAfter } from "@retainlearn/core";
import type { Campus, Day, SessionUser } from "@retainlearn/core";
import { setColorScheme, useColorScheme } from "#app/colorScheme.ts";
import type { SchemeChoice } from "#app/colorScheme.ts";
import { useAppDispatch, useAppSelector } from "#app/hooks.ts";
import { useSession } from "#app/session.ts";
import { problemOf } from "#api/problem.ts";
import { Button, buttonClass } from "#components/ui/Button.tsx";
import { Chip } from "#components/ui/Chip.tsx";
import { Empty } from "#components/ui/Empty.tsx";
import { Field, inputClass, schemaRule, useFieldErrors } from "#components/ui/Field.tsx";
import { Page } from "#components/ui/Page.tsx";
import { Pager } from "#components/ui/Pager.tsx";
import { Segmented } from "#components/ui/Segmented.tsx";
import { selectCurrentUser, updateUserProfile } from "#app/authSlice.ts";
import { useCampus, useSaveCoachMutation, useSaveSettingsMutation } from "#features/campus/campusApi.ts";
import { ViewSwitch } from "#features/campus/CampusSkeleton.tsx";
import { CoachFace } from "#features/campus/Coach.tsx";
import { backOn, coachChoices, coachFor } from "#features/campus/coach.ts";
import { BREAKS, CoachChoices, CoachChoicesSkeleton, DaysPicker, DaysPickerSkeleton, EVERY_DAY } from "#features/campus/CoachPlans.tsx";
import { PHASES } from "#features/campus/daytime.ts";
import type { Phase } from "#features/campus/daytime.ts";
import { shows3d, useBroken, usePickView } from "#features/campus/view.ts";
import { GOOGLE_CLIENT_ID } from "#features/sign-in/GoogleSignIn.tsx";
import { useLogout } from "#hooks/useLogout.ts";
import { dayName } from "#utils/format.ts";
import {
  AuthoredSetCard,
  AuthoredSetsSkeleton,
  BreakChoicesSkeleton,
  CoachRows,
  DisplayChoiceSkeleton,
  DisplayRows,
  IdentityCard,
  ProfileSkeleton,
  SECTION,
  SECTION_TITLE,
  SETS_GRID,
  SKY_CHOICES,
  SkyChoicesSkeleton,
  StudyDaysChoice,
} from "./ProfileSkeleton.tsx";
import { useGetAuthoredSetsQuery, useUpdateProfileMutation } from "./profileApi.ts";
import { ProfileSkills } from "#features/paths/Skills.tsx";
import { ProfileTrophies } from "#features/stadium/ProfileTrophies.tsx";

// "joined November 2026", from when the account was made.
const joined = (at: string | undefined) => (at && !Number.isNaN(Date.parse(at)) ? `, joined ${new Date(at).toLocaleDateString("en-GB", { month: "long", year: "numeric" })}` : "");
type Notice = { tone: "done" | "failed"; text: string };
const THEMES: { value: SchemeChoice; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export default function Profile() {
  const session = useSession();
  const user = useAppSelector(selectCurrentUser);
  if (session === "out") {
    return (
      <Page title="Your profile" back={false}>
        <Empty
          icon="user"
          title="Sign in to see your profile"
          body="Your details, your study sets and your settings live here. Sign in and you'll come straight back."
          action={
            <Link to="/sign-in" state={{ returnTo: "/profile" }} className={buttonClass("primary")}>
              Sign in
            </Link>
          }
        />
      </Page>
    );
  }
  if (!user) return <ProfileSkeleton />;
  return <ProfileView user={user} />;
}

function ProfileView({ user }: { user: SessionUser }) {
  const signOut = useLogout();
  return (
    <Page
      title={user.name}
      eyebrow="Your profile"
      back={false}
      noindex
      actions={
        <Button size="sm" icon="logout" onClick={() => void signOut()}>
          <span className="max-sm:sr-only">Sign out</span>
        </Button>
      }
    >
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <IdentityCard
            name={user.name}
            username={`@${user.username}`}
            detail={`${user.email}${joined(user.joinedAt)}`}
            action={
              <Link to={`/profile/${encodeURIComponent(user.username)}`} className={buttonClass("quiet", "sm")}>
                Public view
              </Link>
            }
          />
          <EditDetails user={user} />
          <Display />
          <YourCoach username={user.username} />
          <ProfileSkills />
          <ProfileTrophies />
        </div>
        <div className="space-y-4">
          <ConnectedAccounts linked={Boolean(user.googleId)} />
          <DataAndPrivacy />
          {/* Last: its length is the one thing on the page that isn't known while it loads. */}
          <SetsYouMade username={user.username} />
        </div>
      </div>
    </Page>
  );
}

// Your name, username and email: only what changed is sent. A new username changes your public profile's address.
function EditDetails({ user }: { user: SessionUser }) {
  const dispatch = useAppDispatch();
  const [update, { isLoading }] = useUpdateProfileMutation();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [formKey, setFormKey] = useState(0);
  const form = useFieldErrors({ name: schemaRule(AccountName), username: schemaRule(Username), email: schemaRule(Email) });
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setNotice(null);
    if (!form.check(e.currentTarget)) return;
    const data = new FormData(e.currentTarget);
    const next = { name: String(data.get("name")).trim(), username: String(data.get("username")).trim(), email: String(data.get("email")).trim() };
    const changed = Object.fromEntries(Object.entries(next).filter(([key, value]) => value !== user[key as keyof typeof next]));
    if (!Object.keys(changed).length) return setNotice({ tone: "done", text: "Nothing to save: that's how it is already." });
    try {
      const { user: stored } = await update(changed).unwrap();
      dispatch(updateUserProfile(stored));
      setNotice({ tone: "done", text: "Saved." });
    } catch (error) {
      setNotice({ tone: "failed", text: problemOf(error, "Your details weren't saved. Check your connection, then try again.") });
    }
  };
  return (
    <form key={formKey} noValidate onSubmit={(e) => void submit(e)} className={`${SECTION} space-y-4`} aria-labelledby="details-title">
      <h2 id="details-title" className={SECTION_TITLE}>
        Your details
      </h2>
      <Field label="Name" error={form.errors.name}>
        {({ id, describedBy }) => <input id={id} aria-describedby={describedBy} {...form.field("name")} defaultValue={user.name} required maxLength={100} autoComplete="name" className={`${inputClass} h-11`} />}
      </Field>
      <Field label="Username" hint="Shown on the study sets you make, and in your public profile's address." error={form.errors.username}>
        {({ id, describedBy }) => (
          <input
            id={id}
            aria-describedby={describedBy}
            {...form.field("username")}
            defaultValue={user.username}
            required
            minLength={3}
            maxLength={30}
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className={`${inputClass} h-11`}
          />
        )}
      </Field>
      <Field label="Email" hint="Only you see it." error={form.errors.email}>
        {({ id, describedBy }) => (
          <input id={id} aria-describedby={describedBy} {...form.field("email")} defaultValue={user.email} type="email" required autoComplete="email" autoCapitalize="none" spellCheck={false} className={`${inputClass} h-11`} />
        )}
      </Field>
      <div role="status" className="empty:hidden">
        {notice && <p className={notice.tone === "done" ? "rounded-2xl bg-mint-wash px-3.5 py-2.5 text-sm text-mint-ink" : "rounded-2xl bg-rose-wash px-3.5 py-2.5 text-sm text-rose-ink"}>{notice.text}</p>}
      </div>
      <div className="flex justify-end gap-2">
        <Button
          onClick={() => {
            setFormKey((k) => k + 1);
            form.reset();
            setNotice(null);
          }}
        >
          Undo changes
        </Button>
        <Button type="submit" tone="primary" disabled={isLoading}>
          {isLoading ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}

// How the app looks, each a setting on your account: the campus in 3D or as the 2D map (as its switch on the campus:
// picking 3D tries it again where it broke), the theme (as the account menu's), and the 3D campus's sky (as the top
// bar's clock there). The campus's two wait for your campus's settings, in their shape.
function Display() {
  const { choice } = useColorScheme();
  const campus = useCampus();
  const [save] = useSaveSettingsMutation();
  const broken = useBroken();
  const settings = campus.data?.player.settings;
  const pickView = usePickView();
  const pickTheme = (pick: SchemeChoice) => {
    setColorScheme(pick);
    void save({ theme: pick });
  };
  // Your campus's settings that didn't load: said in place of their choices, rather than shapes that never fill.
  const unloaded = campus.isError && <p className="text-xs text-ink/65">It didn't load. Check your connection, then reload the page.</p>;
  return (
    <section aria-labelledby="display-title" className={SECTION}>
      <h2 id="display-title" className={SECTION_TITLE}>
        Display
      </h2>
      <DisplayRows
        campus={
          settings ? (
            <div className="max-w-xs">
              <ViewSwitch in3d={shows3d(settings.view3d) && !broken} onPick={pickView} />
            </div>
          ) : (
            unloaded || <DisplayChoiceSkeleton />
          )
        }
        theme={<Segmented label="Theme" items={THEMES} value={choice} onChange={pickTheme} className="max-w-xs" />}
        sky={
          settings ? (
            <Segmented label="Sky" items={SKY_CHOICES} value={settings.sky in PHASES ? (settings.sky as Phase) : "auto"} onChange={(sky) => void save({ sky })} variant="wrap" />
          ) : (
            unloaded || <SkyChoicesSkeleton />
          )
        }
      />
    </section>
  );
}

// Your coach, as you'd tell them in their talk on the campus (Change plans): who they are, the days they walk over, and
// a break. Each is kept as you pick it, as Display's are. They wait for your campus, in their shape.
function YourCoach({ username }: { username: string }) {
  const campus = useCampus();
  const unloaded = campus.isError && <p className="text-xs text-ink/65">It didn't load. Check your connection, then reload the page.</p>;
  return (
    <section aria-labelledby="coach-title" className={SECTION}>
      <h2 id="coach-title" className={SECTION_TITLE}>
        Your coach
      </h2>
      {campus.data ? (
        <CoachPlanRows username={username} coach={campus.data.player.coach} day={campus.data.day} />
      ) : (
        <CoachRows coach={unloaded || <CoachChoicesSkeleton />} days={unloaded || <DaysPickerSkeleton />} away={unloaded || <BreakChoicesSkeleton />} />
      )}
    </section>
  );
}

// The coaches to choose from start with yours, so a tap back on them undoes a change; the others are new each visit.
function CoachPlanRows({ username, coach, day }: { username: string; coach: Campus["player"]["coach"]; day: Day }) {
  const [save] = useSaveCoachMutation();
  // Each change is kept as it's picked; one that isn't (offline, say) is undone, and said until the next one is kept.
  const [problem, setProblem] = useState<string | null>(null);
  const keep = (change: Parameters<typeof save>[0]) =>
    void save(change)
      .unwrap()
      .then(
        () => setProblem(null),
        (error: unknown) => setProblem(problemOf(error, "Your change wasn't saved. Check your connection, then try again.")),
      );
  const who = coachFor(username, coach.pick);
  const [tiles] = useState(() => [{ name: who.name, look: who.variant, top: who.top }, ...coachChoices(who, Math.random).slice(0, 3)]);
  const away = coach.awayUntil && coach.awayUntil > day ? coach.awayUntil : null;
  const back = away && backOn(away, coach.days ?? null);
  const awayId = useId();
  // Starting or ending a break replaces the button pressed: focus goes to the one in its place ("I'm back" says when
  // the break ends), only when it was lost, so a change made elsewhere doesn't move it.
  const breakRow = useRef<HTMLDivElement>(null);
  const was = useRef(away);
  useEffect(() => {
    if (was.current === away) return;
    was.current = away;
    if (document.activeElement === document.body) breakRow.current?.querySelector("button")?.focus();
  }, [away]);
  return (
    <>
      <CoachRows
        coach={<CoachChoices legend="Coach" choices={tiles} value={who.name} onChange={(pick) => keep({ pick })} face={(pick) => <CoachFace who={pick} />} />}
        days={<DaysPicker legend="Days they come over" legendClass="sr-only" value={coach.days ?? EVERY_DAY} onChange={(days) => keep({ days })} />}
        away={
          <div ref={breakRow}>
            {away ? (
              <div className="flex flex-wrap items-center gap-3">
                <p id={awayId} className="text-sm">
                  {back ? `Back on ${dayName(back)}` : `On a break until ${dayName(away)}`}
                </p>
                <Button size="sm" aria-describedby={awayId} onClick={() => keep({ awayUntil: null })}>
                  I'm back
                </Button>
              </div>
            ) : (
              <div role="group" aria-label="A break" className="flex flex-wrap gap-2">
                {BREAKS.map(([n, label]) => (
                  <Button key={n} size="sm" onClick={() => keep({ awayUntil: dayAfter(day, n) })}>
                    {label}
                  </Button>
                ))}
              </div>
            )}
          </div>
        }
      />
      <div role="status" className="mt-3 empty:hidden">
        {problem && <p className="rounded-2xl bg-rose-wash px-3.5 py-2.5 text-sm text-rose-ink">{problem}</p>}
      </div>
    </>
  );
}

// Google: linked, or a button to link it (Google asks you to pick the account, then the server checks it with Google).
function ConnectedAccounts({ linked }: { linked: boolean }) {
  return (
    <section aria-labelledby="accounts-title" className={SECTION}>
      <h2 id="accounts-title" className={SECTION_TITLE}>
        Connected accounts
      </h2>
      <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-ink/[0.03] px-3 py-2.5">
        <span aria-hidden="true" className="grid size-8 place-items-center rounded-full bg-surface text-sm font-bold text-[#4285F4] ring-1 ring-ink/10">
          G
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Google</p>
          <p className="text-xs text-ink/65">{linked ? "Sign in with Google any time." : "Link it to sign in with Google too."}</p>
        </div>
        {linked ? (
          <Chip tone="mint">Connected</Chip>
        ) : (
          <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
            <LinkGoogle />
          </GoogleOAuthProvider>
        )}
      </div>
    </section>
  );
}

function LinkGoogle() {
  const dispatch = useAppDispatch();
  const [update, { isLoading }] = useUpdateProfileMutation();
  const [problem, setProblem] = useState<string | null>(null);
  const link = useGoogleLogin({
    onSuccess: async (token) => {
      setProblem(null);
      try {
        const { user: stored } = await update({ googleAccessToken: token.access_token }).unwrap();
        dispatch(updateUserProfile(stored));
      } catch (error) {
        setProblem(problemOf(error, "Google wasn't linked. Check your connection, then try again."));
      }
    },
    onError: () => setProblem("Google didn't finish. Try again."),
  });
  return (
    <>
      <Button size="sm" disabled={isLoading} onClick={() => link()}>
        {isLoading ? "Linking…" : "Link Google"}
      </Button>
      <p role="alert" className="w-full text-xs text-rose-ink empty:hidden">
        {problem}
      </p>
    </>
  );
}

// The study sets you made, newest first, a page at a time (the page in the address).
function SetsYouMade({ username }: { username: string }) {
  const [params] = useSearchParams();
  const page = Math.max(1, Math.floor(Number(params.get("page"))) || 1);
  const sets = useGetAuthoredSetsQuery({ username, page });
  return (
    <section aria-labelledby="made-title" className={SECTION}>
      <h2 id="made-title" className={SECTION_TITLE}>
        Study sets you made
      </h2>
      <div className="mt-3">
        {sets.isError ? (
          <p className="text-sm text-ink/65">They didn't load. Check your connection, then reload the page.</p>
        ) : !sets.data ? (
          <AuthoredSetsSkeleton count={2} />
        ) : sets.data.sets.length === 0 ? (
          <p className="text-sm text-ink/65">
            You haven't made one yet. Open any subject and use "New study set".{" "}
            <Link to="/subjects" className="font-semibold text-brand-ink hover:underline">
              Browse subjects
            </Link>
          </p>
        ) : (
          <ul className={SETS_GRID.replace("lg:grid-cols-3", "lg:grid-cols-1 xl:grid-cols-2")}>
            {sets.data.sets.map((set) => (
              <li key={set._id}>
                <AuthoredSetCard set={set} />
              </li>
            ))}
          </ul>
        )}
      </div>
      {sets.data && <Pager page={page} pages={sets.data.pages} href={(p) => (p > 1 ? `/profile?page=${p}` : "/profile")} label="Pages of the study sets you made" />}
    </section>
  );
}

// What we keep and your rights over it (the Privacy Policy's), how to ask for a copy or to delete your account, and
// whether your public profile shows the days you studied (off unless you turn it on; it waits for your campus's
// settings).
function DataAndPrivacy() {
  const campus = useCampus();
  const [save] = useSaveSettingsMutation();
  const settings = campus.data?.player.settings;
  return (
    <section aria-labelledby="data-title" className={SECTION}>
      <h2 id="data-title" className={SECTION_TITLE}>
        Data and privacy
      </h2>
      <p className="mt-1 text-sm text-pretty text-ink/65">
        For a copy of everything we keep about you, or to delete your account, email <strong className="font-semibold text-ink">hello@retainlearn.com</strong> from your
        account's address.
      </p>
      <StudyDaysChoice checked={settings?.showStudyDays ?? false} disabled={!settings} onChange={(showStudyDays) => void save({ showStudyDays })} />
      <p className="mt-3 text-xs text-ink/65">
        Read the{" "}
        <Link to="/privacy" className="font-medium text-brand-ink hover:underline">
          Privacy Policy
        </Link>{" "}
        and the{" "}
        <Link to="/terms" className="font-medium text-brand-ink hover:underline">
          Terms of Service
        </Link>
        .
      </p>
    </section>
  );
}
