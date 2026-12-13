// A subject page's skeleton (PLAN 14.15): loaded with the app, so the route shows it the moment a subject is opened,
// before the page's own code arrives, and the page shows it while the subject loads. Built from the page's real frame:
// the subject's name (from the address, as it's kept), its counts to come, on a phone "Add to my campus" (signed in,
// unless your campus is loaded and has the subject), its topics when what's loaded says it has two or more, Up next
// (signed in, or being checked), and the study sets' heading over cards in a set's shape. In 3D it's a panel over the
// world, as the page is: the lobby's for a subject on your campus, the list's (the same content, a wider panel) for one
// off it or for a topic you don't study there.
import type { ReactNode } from "react";
import { useSelector } from "react-redux";
import { useParams, useSearchParams } from "react-router-dom";
import { groupsTopics, largestFirst, sameTopic, studiesTopic, subjectName } from "@retainlearn/core";
import type { CampusSubject, TopicCount } from "@retainlearn/core";
import { useSession } from "#app/session.ts";
import { useCampus } from "#features/campus/campusApi.ts";
import { keptSubjects, plays3d, useBroken, useWorld } from "#features/campus/view.ts";
import { cx } from "#utils/cx.ts";
import { buttonClass } from "#components/ui/Button.tsx";
import { cardClass } from "#components/ui/Card.tsx";
import { Chip } from "#components/ui/Chip.tsx";
import { inputClass } from "#components/ui/Field.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { Page } from "#components/ui/Page.tsx";
import { Segmented, pillClass } from "#components/ui/Segmented.tsx";
import { Loading, SkeletonBlock, SkeletonText } from "#components/ui/Skeleton.tsx";
import { UpNextSkeleton } from "#features/classroom/UpNext.tsx";
import { subjectsApi } from "./subjectsApi.ts";

export const SETS_HEADING = "flex items-baseline gap-2 font-display text-xl font-semibold outline-none";
export const SETS_GRID = "grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3";
// The orders of the sets' list; with the path you follow here, the building's order is the path's.
export const ORDERS = [
  { value: "building", label: "Building order" },
  { value: "attention", label: "Needs attention" },
] as const;
export const PATH_ORDERS = [
  { value: "building", label: "Path order" },
  { value: "attention", label: "Needs attention" },
] as const;
// Sets grouped by topic: each topic's heading over its sets, with how many it has.
export const GROUP_HEADING = "mb-2 flex items-baseline gap-1.5 text-sm font-semibold";
export const GROUP_COUNT = "text-xs font-normal text-ink/50 tabular-nums";
// "Add to my campus" on a phone: the whole width, under the title (beside it on wider screens).
export const ADD_ON_PHONE = "w-full sm:hidden";
// In 3D, the note on a subject off your campus: it has no building, so its page is the list.
// The page and its skeleton both show it.
export function OffCampusNote() {
  return <p className="text-xs text-pretty text-ink/50">This subject isn't on your campus yet, so it shows as a list. Add it to see its building.</p>;
}

// A subject's topics, when it has two or more (Subject.tsx): what you study there, said under its title with Change
// beside it, the topics named while they're a few. The page and its skeleton both show it.
const inWords = new Intl.ListFormat("en", { type: "conjunction" });
export const studiedInWords = (studied: readonly string[] | null, total: number): string =>
  !studied ? "You study all its topics here" : studied.length <= 3 ? `You study ${inWords.format(studied)} here` : `You study ${studied.length} of its ${total} topics here`;
export const TOPICS_LINE = "flex flex-wrap items-baseline gap-x-2 text-sm text-ink/60";

// The store as the subjects' endpoints see it: the app's store types the API without the endpoints injected later.
type SubjectsState = Parameters<ReturnType<typeof subjectsApi.endpoints.getSubjects.select>>[0];
// What's loaded already says of a subject's topics: the subjects' lists (each topic's name and sets), else your campus
// (how many), else a topic in the address (two at least). Opened straight from its address, off your campus and with no
// topic in it, nothing says: its topic bar comes with the page. picked: the topic shown, as the page picks it
// (pickedTopic): the one in the address, else the one you study there when it's one. From the subjects' lists too (else
// null): how many cards it has, and how many sets its list shows (the picked topic's, else all of them).
type KnownTopics = { count: number; listed: readonly TopicCount[] | null; picked: string | null; cards: number | null; sets: number | null };
function useKnownTopics(name: string, mine: CampusSubject | undefined): KnownTopics {
  const asked = useSearchParams()[0].get("topic");
  const listing = useSelector((state: SubjectsState) => {
    for (const arg of subjectsApi.util.selectCachedArgsForQuery(state, "getSubjects")) {
      const listed = subjectsApi.endpoints.getSubjects.select(arg)(state).data?.subjects.find((s) => s.name === name);
      if (listed) return listed;
    }
    return null;
  });
  const listed = listing?.topics ?? null;
  const count = listed?.length ?? mine?.topicCount ?? (asked ? 2 : 0);
  const studied = mine?.topics ?? null;
  const picked = count < 2 ? null : asked != null ? (listed ? (listed.find((t) => sameTopic(t.name, asked))?.name ?? null) : asked || null) : studied?.length === 1 ? (studied[0] ?? null) : null;
  const cards = listing ? listing.flashcards + listing.questions : null;
  const sets = !listing ? null : picked ? (listed?.find((t) => sameTopic(t.name, picked))?.sets ?? 0) : listing.sets;
  return { count, listed, picked, cards, sets };
}

// The topics' section as it loads: on your campus, what you study there (a placeholder until your campus says) with
// Change; the topic bar (in your building's lobby, the topics you study) on its one row, the biggest first, its pills
// named when the subjects' list says; in the lobby "Also here:" for the others; and "Study X here too" for a topic
// picked that you don't study.
type TopicsProps = { known: KnownTopics; onCampus: boolean; mine: CampusSubject | undefined; lobby: boolean };
function TopicsSkeleton({ known, onCampus, mine, lobby }: TopicsProps) {
  const studied = mine?.topics ?? null;
  const inBar = known.listed?.filter((t) => !lobby || studiesTopic(studied, t.name)) ?? null;
  const barCount = inBar?.length ?? (lobby && studied ? studied.length : known.count);
  const pills = inBar ? [`All ${inBar.reduce((n, t) => n + t.sets, 0)}`, ...largestFirst(inBar).map((t) => `${t.name} ${t.sets}`)] : Array.from({ length: barCount + 1 }, () => null);
  return (
    <div className="space-y-2">
      {onCampus && (
        <p className={TOPICS_LINE}>
          {mine ? <span>{studiedInWords(studied, known.count)}</span> : <SkeletonText className="w-48" />}
          <span className={cx(buttonClass("link"), "text-sm")}>Change</span>
        </p>
      )}
      {barCount >= 2 && (
        <div className="kit-tabs flex min-w-0 gap-1.5">
          {pills.map((label, i) => (
            <span key={i} className={pillClass(false, true)}>
              {label ?? <SkeletonText className="w-14" />}
            </span>
          ))}
        </div>
      )}
      {lobby && known.count > barCount && (
        <p className="text-xs">
          <SkeletonText className="w-48" />
        </p>
      )}
      {mine && known.picked && !studiesTopic(studied, known.picked) && (
        <span className={buttonClass("quiet", "sm")}>
          <Icon name="plus" className="size-4 shrink-0" />
          {`Study ${known.picked} here too`}
        </span>
      )}
    </div>
  );
}

// The path you follow, when it's this subject's (paths/PathsHere.tsx): its card's frame, and its placeholder here.
export const FOLLOWED_CARD = "block rounded-2xl border border-ink/8 bg-surface p-3";
function FollowedHereSkeleton() {
  return (
    <div className={FOLLOWED_CARD}>
      <p className="text-sm">
        <SkeletonText className="w-40" />
      </p>
      <p className="text-xs">
        <SkeletonText className="w-48" />
      </p>
      <SkeletonBlock className="mt-2 h-1.5 w-full rounded-full" />
    </div>
  );
}

export function SubjectSkeleton() {
  const name = subjectName(useParams().name ?? "");
  const session = useSession();
  const signedIn = session !== "out";
  const campus = useCampus(session !== "in");
  // Before your campus loads (a page opened straight from its address), this browser's copy of its subjects says.
  const mine = campus.data?.subjects.find((s) => s.category === name);
  const onCampus = campus.data ? !!mine : keptSubjects().includes(name);
  const known = useKnownTopics(name, mine);
  const topics = known.count >= 2;
  const [params] = useSearchParams();
  const world = useWorld();
  const overWorld = world.shown && world.view.kind === "building";
  const broken = useBroken();
  // Following a path here (your campus says): its card comes after Up next.
  const followedHere = signedIn && campus.data?.player.path?.category === name;
  // A topic you don't study there isn't in your building: its panel is the list.
  const lobby = overWorld && onCampus && !(mine && known.picked && !studiesTopic(mine.topics, known.picked));
  if (lobby) return <LobbySkeleton name={name} followed={followedHere} topics={topics && <TopicsSkeleton known={known} onCampus mine={mine} lobby />} />;
  // The list as the page lays it out: the search box in a subject with cards (where nothing says, most have), the order
  // once there are two sets for a player, and under All of a few topics, its sets grouped by topic.
  const search = (params.get("search") ?? "").trim();
  const order = signedIn && params.get("order") === "attention" ? "attention" : "building";
  const searchable = !!search || (known.cards ?? 1) > 0;
  const orderable = signedIn && (known.sets ?? 2) > 1;
  const grouped = order === "building" && !followedHere && !search && !known.picked && groupsTopics(known.count);
  return (
    <Page title={name} eyebrow={<SkeletonText className="w-56" />} back="/subjects" panel={overWorld ? "list" : undefined}>
      <Loading label={`Loading ${name}`} className="space-y-5">
        {signedIn && !onCampus && plays3d(campus.data) && !broken && <OffCampusNote />}
        {signedIn && !onCampus && (
          <span className={cx(buttonClass("primary"), ADD_ON_PHONE)}>
            <Icon name="plus" className="size-4 shrink-0" />
            {known.picked ? `Add ${known.picked} to my campus` : "Add to my campus"}
          </span>
        )}
        {topics && <TopicsSkeleton known={known} onCampus={onCampus} mine={mine} lobby={false} />}
        {signedIn && <UpNextSkeleton eyebrow="Up next here" />}
        {followedHere && <FollowedHereSkeleton />}
        <div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <p className={SETS_HEADING}>
              {search ? `Study sets matching “${search}”` : "Study sets"}
              <span className="text-sm font-normal">
                <SkeletonText className="w-4" />
              </span>
            </p>
            <span className={buttonClass("quiet")}>
              {signedIn && <Icon name="plus" className="size-4 shrink-0" />}
              {signedIn ? "New study set" : "Sign in to add a study set"}
            </span>
          </div>
          {(searchable || orderable) && (
            <div className="mb-3 flex flex-wrap items-center gap-3">
              {searchable && (
                <div className="min-w-0 flex-1 basis-56">
                  <div className={cx(inputClass, "relative flex h-10 items-center pl-9", search ? "text-ink" : "text-ink/40")}>
                    <Icon name="search" className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink/40" />
                    {search || (topics ? "Find a topic, set or card" : "Find a set or card")}
                  </div>
                </div>
              )}
              {orderable && <Segmented label="Order of the study sets" items={followedHere ? PATH_ORDERS : ORDERS} value={order} onChange={() => {}} />}
            </div>
          )}
          {grouped && (
            <p className={GROUP_HEADING}>
              <SkeletonText className="w-20" />
              <span className={GROUP_COUNT}>
                <SkeletonText className="w-16" />
              </span>
            </p>
          )}
          <div className={SETS_GRID}>
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i} className={cardClass}>
                {!grouped && (
                  <p className="text-xs">
                    <SkeletonText className="w-20" />
                  </p>
                )}
                <p className="font-semibold">
                  <SkeletonText className="w-36" />
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Chip>
                    <SkeletonText className="w-16" />
                  </Chip>
                </div>
                {/* Signed in, each set's next class, one tap away. */}
                {signedIn && (
                  <div className="mt-auto pt-3">
                    <span className={cx(buttonClass("quiet", "sm"), "w-full justify-start!")}>
                      <SkeletonText className="w-20" />
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </Loading>
    </Page>
  );
}

// In 3D, the page is its building's lobby (Subject.tsx): the panel's frame, its topics, Up next here and the study
// sets' heading with the lift's line, as placeholders in their places.
function LobbySkeleton({ name, followed, topics }: { name: string; followed: boolean; topics: ReactNode }) {
  return (
    <Page title={name} eyebrow={<SkeletonText className="w-48" />} back="/" panel="lobby">
      <Loading label={`Loading ${name}`} className="space-y-5">
        {topics}
        <UpNextSkeleton eyebrow="Up next here" />
        {followed && <FollowedHereSkeleton />}
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="flex items-baseline gap-1.5 text-sm font-semibold">
              Study sets
              <span className="text-xs font-normal">
                <SkeletonText className="w-4" />
              </span>
            </p>
          </div>
          <p className="mt-1.5 text-[11px]">
            <SkeletonText className="w-36" />
          </p>
        </div>
      </Loading>
    </Page>
  );
}
