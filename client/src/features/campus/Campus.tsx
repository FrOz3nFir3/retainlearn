// The campus (/), for a signed-in player: in 3D (drawn by the app's frame, WorldHost.tsx) or as the 2D page, by your pick
// on its switch or, until you pick, what the device suits (view.ts). The 2D page (the prototype's World2D): your coach
// (Coach.tsx), today's timetable, then each subject you study as a card (how warm it is, what you missed, what's fading,
// your mastery), the stadium, skill paths, your report card, and a way to add a subject. With today's timetable done,
// the last bell rings here as on the 3D campus (bell.ts). While the session is checked or the campus loads, its
// skeleton.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { Campus as CampusData, CampusSubject, MatchPeriod } from "@retainlearn/core";
import { useMyUsername } from "#app/hooks.ts";
import { useSession } from "#app/session.ts";
import { Bar } from "#components/ui/Bar.tsx";
import { Button, buttonClass } from "#components/ui/Button.tsx";
import { cardClass, cardLinkClass } from "#components/ui/Card.tsx";
import { Chip } from "#components/ui/Chip.tsx";
import { Empty } from "#components/ui/Empty.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { Page } from "#components/ui/Page.tsx";
import { toast } from "#components/ui/Toast.tsx";
import { dayName, pct, plural } from "#utils/format.ts";
import { useBellAt } from "./bell.ts";
import { useCampus, useSaveSettingsMutation } from "./campusApi.ts";
import { CampusSkeleton, SUBJECTS_GRID, SUBJECTS_HEADING, ViewSwitch } from "./CampusSkeleton.tsx";
import { CoachCard, CoachTalk, useCoach } from "./Coach.tsx";
import { SUBJECT_STATUS, pennantOf, subjectPath } from "./subjects.ts";
import { Timetable } from "./Timetable.tsx";
import { keepView, setBroken, shows3d, useBroken, useWorld, webglWorks } from "./view.ts";


export default function Campus() {
  const session = useSession();
  const campus = useCampus(session !== "in");
  const [save] = useSaveSettingsMutation();
  // 3D that didn't start, or stopped, on this device: the 2D page until you try 3D again (view.ts).
  const broken = useBroken();
  const world = useWorld();
  const want3d = !!campus.data && shows3d(campus.data.player.settings.view3d);
  useEffect(() => {
    if (campus.data) keepView(want3d);
  }, [campus.data, want3d]);
  if (campus.isError) return <Failed retry={() => void campus.refetch()} />;
  if (!campus.data) return <CampusSkeleton />;
  // In 3D, the app's frame draws the campus (WorldHost.tsx), and this page leaves the screen to it.
  if (world.shown) return null;
  const pick = (in3d: boolean) => {
    setBroken(false);
    void save({ view3d: in3d });
  };
  return <CampusView campus={campus.data} onPick={pick} broken={broken} />;
}

function Failed({ retry }: { retry: () => void }) {
  return (
    <Page title="Your campus" back={false}>
      <Empty icon="building" title="Your campus didn't load" body="Check your connection, then try again." action={<Button tone="primary" onClick={retry}>Try again</Button>} />
    </Page>
  );
}

function CampusView({ campus, onPick, broken }: { campus: CampusData; onPick: (in3d: boolean) => void; broken: boolean }) {
  const fading = new Map(campus.fading.map((f) => [f.category, f.count]));
  const subjects = campus.subjects.toSorted((a, b) => a.plot - b.plot);
  const coach = useCoach(campus, useMyUsername());
  const todaysMatch = campus.timetable.find((p) => p.kind === "match");
  // The last bell, once a day with today's timetable done: the timetable's bell swings and a toast says it rang, as the
  // 3D campus's tower does. Not while the coach talks: a toast behind an open dialog would go unseen (guide:
  // persistent-toast-notifications), so it waits for the talk to end.
  const bellAt = useBellAt(campus.timetable.length > 0 && campus.timetable.every((p) => p.done));
  const talking = !!coach.line;
  const [ringing, setRinging] = useState(false);
  useEffect(() => {
    if (!bellAt || ringing || talking) return;
    const timer = setTimeout(() => {
      setRinging(true);
      toast("Timetable done: the bell rings", "bell");
    }, Math.max(0, bellAt - performance.now()));
    return () => clearTimeout(timer);
  }, [bellAt, ringing, talking]);
  return (
    <Page title="Your campus" eyebrow={dayName(campus.day)} back={false} actions={webglWorks() ? <ViewSwitch in3d={false} onPick={onPick} /> : undefined}>
      {broken && (
        <div role="status" className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl bg-orange-wash p-3.5 text-sm text-orange-ink">
          <p className="min-w-0 flex-1 basis-56 text-pretty">The 3D campus stopped on this device, so here it is as the 2D map.</p>
          <Button size="sm" icon="cube" onClick={() => onPick(true)}>
            Try 3D again
          </Button>
        </div>
      )}
      <CoachCard who={coach.who} news={coach.news} onTalk={coach.open} />
      {coach.line && <CoachTalk who={coach.who} line={coach.line} lines={coach.lines} onNext={coach.next} onDone={coach.done} />}
      <Timetable campus={campus} ringing={ringing} />
      <section aria-labelledby="subjects-title" className="mt-8">
        <h2 id="subjects-title" className={SUBJECTS_HEADING}>
          Your subjects
        </h2>
        {subjects.length === 0 ? (
          <Empty
            icon="building"
            title="Your campus is empty"
            body="Every subject you study becomes a building here, warming up as you learn. Start a class in any subject."
            action={
              <Link to="/subjects" className={buttonClass("primary")}>
                Find a subject
              </Link>
            }
          />
        ) : (
          <ul className={SUBJECTS_GRID}>
            {subjects.map((subject) => (
              <li key={subject.category}>
                <SubjectCard subject={subject} fading={fading.get(subject.category) ?? 0} />
              </li>
            ))}
            <li>
              <StadiumTile match={todaysMatch?.kind === "match" ? todaysMatch : null} />
            </li>
            <li>
              {/* Skill paths (the prototype's noticeboard, as a tile): and the path you follow, how far along it you are. */}
              <article className={cardClass}>
                <h3 className="flex items-center gap-2 font-display text-lg font-semibold">
                  <Icon name="path" className="size-5 shrink-0 text-brand" />
                  <Link to="/paths" data-card-link className={cardLinkClass}>
                    Paths
                  </Link>
                </h3>
                <p className="mt-1 text-xs text-ink/50">Step-by-step routes through a subject.</p>
                {campus.player.path && (
                  <div className="mt-auto pt-3">
                    <Chip tone="brand">{campus.player.path.current ? `Your path: step ${campus.player.path.current.n} of ${campus.player.path.total}` : "Your path: all done"}</Chip>
                  </div>
                )}
              </article>
            </li>
            <li>
              <article className={cardClass}>
                <h3 className="flex items-center gap-2 font-display text-lg font-semibold">
                  <Icon name="report" className="size-5 shrink-0 text-brand" />
                  <Link to="/report-card" data-card-link className={cardLinkClass}>
                    Report card
                  </Link>
                </h3>
                <p className="mt-1 text-xs text-ink/50">How you're doing overall, set by set.</p>
              </article>
            </li>
            <li>
              <Link
                to="/subjects"
                className="flex h-full min-h-24 items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-ink/15 p-4 text-sm font-semibold text-brand transition-colors hover:border-brand/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                <Icon name="plus" className="size-4" /> Add a subject
              </Link>
            </li>
          </ul>
        )}
      </section>
    </Page>
  );
}

// The stadium (the 3D campus's stadium, as a tile): matches and the daily penalties, and the day's match when the
// timetable has one (its own topic, not any: the prototype said "done" for a daily in any topic).
function StadiumTile({ match }: { match: MatchPeriod | null }) {
  const today = match && (match.mode === "match" ? `Today's match in ${match.topic}` : `Today's penalties in ${match.topic}`);
  return (
    <article className={cardClass}>
      <h3 className="flex items-center gap-2 font-display text-lg font-semibold">
        <Icon name="swords" className="size-5 shrink-0 text-brand" />
        <Link to="/stadium" data-card-link className={cardLinkClass}>
          Stadium
        </Link>
      </h3>
      <p className="mt-1 text-xs text-ink/50">Matches and the daily penalties.</p>
      {match && today && (
        <div className="mt-auto pt-3">
          <Chip tone={match.done ? "mint" : "bell"}>{match.done ? `${today}: done` : today}</Chip>
        </div>
      )}
    </article>
  );
}

// A subject: a building on the campus, as a card. Its pennant colour is the one it has everywhere.
function SubjectCard({ subject, fading }: { subject: CampusSubject; fading: number }) {
  const status = SUBJECT_STATUS[subject.status];
  return (
    <article className={cardClass}>
      <header className="flex items-center gap-2">
        <span aria-hidden="true" className="h-7 w-1.5 shrink-0 rounded-full" style={{ background: pennantOf(subject.category) }} />
        <h3 className="min-w-0 flex-1 font-display text-lg font-semibold text-balance">
          <Link to={subjectPath(subject.category)} data-card-link className={cardLinkClass}>
            {subject.category}
          </Link>
        </h3>
        {subject.missed > 0 && <Chip tone="bell">{`${subject.missed} missed`}</Chip>}
      </header>
      <p className="mt-1 text-xs text-ink/50">{`${plural(subject.started, "study set")} started`}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <Chip tone={status.tone}>{status.label}</Chip>
        {fading > 0 && <Chip tone="orange">{`${plural(fading, "player card")} fading`}</Chip>}
      </div>
      {subject.started > 0 && (
        <div className="mt-auto pt-3">
          <Bar value={subject.mastery} label={`Mastery of ${subject.category}: ${pct(subject.mastery)}`} />
        </div>
      )}
    </article>
  );
}
