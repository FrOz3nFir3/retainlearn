// The campus in 3D, in the app's frame (WorldHost.tsx), for a signed-in player in 3D (view.ts decides): the world
// (scene/World.tsx, its own chunk, loaded from here) fills the screen under the bars, and stays alive behind the pages
// that open over it. On the campus itself, a HUD over it: the 3D / 2D switch and the map buttons top
// right, today's timetable as a slim bar, and the coach, who walks over with news and whose talk comes up from the
// bottom as on the 2D campus. A period's Start walks you to its building (the match's, to the stadium), then opens
// it; back from a finished class, its building sparkles. The clock tower says where the bell stands (a toast). While
// the world's code and models load, its loading screen. If the world can't start or the GPU gives it up (onBroken),
// the 2D campus takes over, offering 3D again.
import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { Helmet } from "@dr.pogodin/react-helmet";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { skipToken } from "@reduxjs/toolkit/query";
import { XP, topicsOf } from "@retainlearn/core";
import type { Campus } from "@retainlearn/core";
import { useMyUsername } from "#app/hooks.ts";
import { Loading } from "#components/ui/Skeleton.tsx";
import { toast } from "#components/ui/Toast.tsx";
import { CAMPUS_TITLE, HUD_CONTROLS, HUD_LAYER, MapButtons, ViewSwitch, WORLD_LAYER, WorldBackdrop } from "./CampusSkeleton.tsx";
import { CoachTalk, useCoach } from "./Coach.tsx";
import type { CoachAct } from "./coach.ts";
import { skyHour, useLocalHour } from "./daytime.ts";
import { setPath } from "#features/classes/modes.ts";
import { useReportCard } from "#features/report-card/reportCardApi.ts";
import { buildingRooms, holdsTopics, matchesSearch, pickedTopic, roomsPage, subjectProgress } from "#features/subjects/subjectProgress.ts";
import { useGetSubjectQuery } from "#features/subjects/subjectsApi.ts";
import { useToday } from "./campusApi.ts";
import { ADD_SUBJECT_HREF, subjectPath } from "./subjects.ts";
import { Timetable } from "./Timetable.tsx";
import { SceneBoundary } from "./view.ts";
import type { MapCommand, WorldView } from "./view.ts";
import type { Inside } from "./scene/Interior.tsx";
import type { ClassWalk } from "./scene/World.tsx";
import { along as alongPath, inPathOrder, stepBadges } from "#features/paths/pathView.ts";
import { useGetPathQuery } from "#features/paths/pathsApi.ts";

const World = lazy(() => import("./scene/World.tsx"));

// view: what the world stands behind (view.ts); category: the building of a room.
type Props = { campus: Campus; view: WorldView; category: string | null; onPick: (in3d: boolean) => void; onBroken: () => void };

export default function Campus3D({ campus, view, category, onPick, onBroken }: Props) {
  const onCampus = view.kind === "campus";
  const navigate = useNavigate();
  const coach = useCoach(campus, useMyUsername(), { walksUp: true });
  const hour = skyHour(campus.player.settings.sky, useLocalHour());
  // A class from a period's Start or the coach's button: you walk to its subject's building, then the class opens (and
  // comes back here after). One at a time.
  const [walk, setWalk] = useState<ClassWalk | null>(null);
  const walkToClass = (category: string, to: string) => setWalk((w) => w ?? { category, then: () => navigate(to, { state: { returnTo: "/" } }), n: performance.now() });
  // The day's match period walks you to the stadium instead.
  const walkToStadium = (to: string) => setWalk((w) => w ?? { category: "", place: "stadium", then: () => navigate(to, { state: { returnTo: "/" } }), n: performance.now() });
  const startClass = (period: Campus["timetable"][number], to: string) => (period.kind === "match" ? walkToStadium(to) : walkToClass(period.set?.category ?? "", to));
  // A walk that hasn't arrived in 20 s (a route that can't be walked, say): the class opens anyway, so Start is never
  // left waiting. The longest walk, across a big campus at a run, takes about 12 s.
  useEffect(() => {
    if (!walk) return;
    const timer = setTimeout(walk.then, 20_000);
    return () => clearTimeout(timer);
  }, [walk]);
  // Off the campus (the stadium's page, where the match's walk ends, or a page opened on the way) the walk is over: back
  // here, Start works again, and nothing opens later on its own.
  useEffect(() => {
    if (!onCampus) setWalk(null);
  }, [onCampus]);
  // The coach's buttons that open a class, or training, walk you there too; their other pages open at once.
  const coachGo = (act: CoachAct) => {
    if (act.place === "stadium") walkToStadium(act.to);
    else if (act.category) walkToClass(act.category, act.to);
    else return false;
    return true;
  };
  // Back from a finished class (the class's end says which subject): its building sparkles, once; the address's state is
  // cleared, so coming back to this page later doesn't play it again.
  const location = useLocation();
  const [celebrate] = useState(() => (location.state as { celebrate?: string } | null)?.celebrate ?? null);
  useEffect(() => {
    if (celebrate) navigate(location.pathname, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the campus opens
  }, []);
  // Inside a building (its subject's page, or one of its classrooms, open over the world): its rooms, worked out by the
  // same rules as the subject's page (subjectProgress.ts), the page of them on show (the page's address, or the one a
  // classroom's set is on), and what a room does: a tap opens its classroom; the "+ New study set" room, the form. Only
  // a subject on your campus has a building: another's page, and its classrooms, stand over the campus itself.
  const [params] = useSearchParams();
  const pageSubject = view.kind === "building" ? view.category : view.kind === "room" ? category : null;
  const insideOf = pageSubject && campus.subjects.some((s) => s.category === pageSubject) ? pageSubject : null;
  // The path you follow, when this is its subject's building: its rooms in its order, with their step badges.
  const followedHere = insideOf && campus.player.path?.category === insideOf ? campus.player.path._id : null;
  const followed = useGetPathQuery(followedHere ?? skipToken);
  const subject = useGetSubjectQuery(insideOf ?? skipToken);
  const card = useReportCard(!insideOf);
  const when = useToday();
  // The building holds the topics you study there; its page's ?topic= shows one of them, as its lobby's panel does.
  const studied = insideOf ? (campus.subjects.find((s) => s.category === insideOf)?.topics ?? null) : null;
  const inside = useMemo((): Inside | null => {
    if (!insideOf || !subject.data || subject.data.name !== insideOf) return null;
    const along = followed.data ? alongPath(followed.data, when) : null;
    const topic = view.kind === "building" ? pickedTopic(topicsOf(subject.data.sets), params.get("topic"), studied) : null;
    const rooms = inPathOrder(buildingRooms(subjectProgress(subject.data, card.data ?? null, when).rooms, studied, topic), along);
    const search = view.kind === "building" ? (params.get("search") ?? "").trim() : "";
    const found = rooms.filter((r) => matchesSearch(r.set, search));
    const asked = view.kind === "building" ? Number(params.get("page")) || null : null;
    const page = roomsPage(found, { page: asked, roomId: view.kind === "room" ? view.setId : null, search, grouped: !along && holdsTopics(found) });
    const newHref = `${subjectPath(insideOf)}?new=1${topic ? `&topic=${encodeURIComponent(topic)}` : ""}`;
    return { page, roomId: view.kind === "room" ? view.setId : null, onOpen: (id) => navigate(setPath(id), { state: { building: insideOf } }), onNew: () => navigate(newHref), newHref, badges: stepBadges(along) };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- navigate is stable
  }, [insideOf, subject.data, card.data, when, view, params, followed.data, studied]);
  const [command, setCommand] = useState<MapCommand | null>(null);
  const send = (kind: MapCommand["kind"], value: number) => setCommand((c) => ({ kind, value, n: (c?.n ?? 0) + 1 }));
  const rung = campus.timetable.length > 0 && campus.timetable.every((p) => p.done);
  const tower = () => toast(rung ? "The bell's rung: today's timetable is done" : `Finish today's timetable and the bell rings: ${XP.timetableDone} bonus XP`, rung ? "bell" : "night");
  // The bell ringing (once a day, the first time you see today's timetable done): said once the coach has finished
  // talking, as a toast behind an open dialog would go unseen (guide: persistent-toast-notifications).
  const [ringing, setRinging] = useState(false);
  const talking = !!coach.line;
  useEffect(() => {
    if (!ringing || talking) return;
    toast("Timetable done: the bell rings", "bell");
    setRinging(false);
  }, [ringing, talking]);

  return (
    <div className={WORLD_LAYER}>
      {onCampus && (
        <>
          <Helmet>
            <title>{CAMPUS_TITLE}</title>
          </Helmet>
          <h1 className="sr-only">Your campus</h1>
          {/* The HUD first, so the keyboard reaches today's timetable before every place's label (it's drawn on top). */}
          <div className={HUD_LAYER}>
            <div className={HUD_CONTROLS}>
              <div className="panel pointer-events-auto rounded-2xl p-1">
                <ViewSwitch in3d onPick={onPick} />
              </div>
              <MapButtons onCommand={send} />
            </div>
            {/* It steps aside while the coach talks, in its place. */}
            {!talking && <Timetable campus={campus} look="slim" onStart={startClass} busy={!!walk} />}
          </div>
        </>
      )}
      <SceneBoundary name="The 3D campus" onError={onBroken}>
        <Suspense
          fallback={
            <Loading label="Opening your campus">
              <WorldBackdrop />
            </Loading>
          }
        >
          <World
            campus={campus}
            view={view}
            category={category}
            inside={inside}
            coach={{ who: coach.who, news: coach.news, comes: onCampus && coach.comes, talking: talking, onTalk: coach.open }}
            hour={hour}
            command={command}
            walk={walk}
            celebrate={celebrate}
            onEnter={(b) => navigate(subjectPath(b.name))}
            onAddSubject={() => navigate(ADD_SUBJECT_HREF)}
            onReportCard={() => navigate("/report-card")}
            onPaths={() => navigate("/paths")}
            onStadium={() => navigate("/stadium")}
            onTower={tower}
            onRing={() => setRinging(true)}
            onLost={onBroken}
          />
        </Suspense>
      </SceneBoundary>
      {onCampus && coach.line && <CoachTalk who={coach.who} line={coach.line} lines={coach.lines} onNext={coach.next} onDone={coach.done} onGo={coachGo} plans={coach.plans} />}
    </div>
  );
}
