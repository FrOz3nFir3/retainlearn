// A subject's page (/subjects/:name): its study sets, how you stand in it, what's up next there, and a new study set. A
// signed-in player can put the subject on their campus (beside the title, or under it on a phone, where beside it would
// squeeze the counts onto two lines), or take it off while they haven't started it, which takes them home. Your
// progress comes from your report card and your campus, which the app keeps already, so the page asks for the subject's
// sets, and for one set's content and your progress in it: Up next here's, to show its next class as its classroom
// does. The search, the order and the page are in the address.
// A subject with two or more topics (JavaScript and Python in Programming) has a bar to pick one (?topic=, in the
// address too), on one row that scrolls sideways however many there are, its sets grouped by topic under All while
// they're a few, and, on your campus, the topics you study there: what your building, Up next and your timetable hold,
// changed in a dialog. The search finds topics by name, and cards too (SubjectSearch.tsx). With many topics, a button
// after the row lists them all, with a box to find one (TopicList).
import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { largestFirst, sameTopic, setTitle, studiesTopic, subjectHead, topicsOf, worthFinding } from "@retainlearn/core";
import type { CampusSubject, ReportCard, Subject as SubjectData } from "@retainlearn/core";
import { useSession } from "#app/session.ts";
import { Bar } from "#components/ui/Bar.tsx";
import { Button, buttonClass } from "#components/ui/Button.tsx";
import { cardClass, cardLinkClass } from "#components/ui/Card.tsx";
import { Chip } from "#components/ui/Chip.tsx";
import { Empty } from "#components/ui/Empty.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { IconButton } from "#components/ui/IconButton.tsx";
import type { IconName } from "#components/ui/Icon.tsx";
import { Page } from "#components/ui/Page.tsx";
import { Pager, usePageHeading } from "#components/ui/Pager.tsx";
import { SearchInput } from "#components/ui/SearchInput.tsx";
import { Segmented } from "#components/ui/Segmented.tsx";
import { Loading } from "#components/ui/Skeleton.tsx";
import { toast } from "#components/ui/Toast.tsx";
import { useCampus, useToday } from "#features/campus/campusApi.ts";
import { classFloors } from "#features/campus/scene/layout.ts";
import { SET_STATUS_TONE, subjectPath } from "#features/campus/subjects.ts";
import { plays3d, useBroken, useWorld } from "#features/campus/view.ts";
import { setPath } from "#features/classes/modes.ts";
import { UpNext, UpNextSkeleton } from "#features/classroom/UpNext.tsx";
import type { UpNextView } from "#features/classroom/UpNext.tsx";
import { useNextClass, useUpNext } from "#features/classroom/useNextClass.ts";
import { trainingHref } from "#features/stadium/addresses.ts";
import { useAddressSearch } from "#hooks/useAddressSearch.ts";
import { cx } from "#utils/cx.ts";
import { browserTimeZone, daysAgoInWords, pct, plural } from "#utils/format.ts";
import { useReportCard } from "#features/report-card/reportCardApi.ts";
import { NewStudySet } from "./NewStudySet.tsx";
import { FLOORS_PER_PAGE, SETS_PER_PAGE, alsoNeedsAttention, buildingRooms, holdsTopics, inBuilding, inTopic, matchesSearch, ordered, pickedTopic, roomsPage, subjectProgress, topicsMatching, upNextHere } from "./subjectProgress.ts";
import type { Order, Room } from "./subjectProgress.ts";
import { problemOf } from "#api/problem.ts";
import { useAddSubjectMutation, useGetSubjectQuery, useRemoveSubjectMutation, useStudyTopicsMutation } from "./subjectsApi.ts";
import { FoundCards } from "./SubjectSearch.tsx";
import { MANY_TOPICS, TopicList, TopicsDialog } from "./SubjectTopics.tsx";
import { TopicChip } from "./TopicChip.tsx";
import { ADD_ON_PHONE, GROUP_COUNT, GROUP_HEADING, ORDERS, OffCampusNote, PATH_ORDERS, SETS_GRID, SETS_HEADING, SubjectSkeleton, TOPICS_LINE, studiedInWords } from "./SubjectSkeleton.tsx";
import { skipToken } from "@reduxjs/toolkit/query";
import type { PathView } from "@retainlearn/core";
import { along as alongPath, inPathOrder, pickedClass, stepBadges } from "#features/paths/pathView.ts";
import type { StepBadgeInfo } from "#features/paths/pathView.ts";
import { StepBadge } from "#features/paths/StepBadge.tsx";
import { useGetPathQuery } from "#features/paths/pathsApi.ts";
import { FollowedHere, PathsHereLinks } from "#features/paths/PathsHere.tsx";

// Under the search, the topics it names, up to this many; in the lobby, the topics you don't study, named up to this many.
const TOPICS_FOUND_SHOWN = 6;
const OTHERS_SHOWN = 4;

export default function Subject() {
  const { name = "" } = useParams();
  const subject = useGetSubjectQuery(name);
  const session = useSession();
  const signedIn = session === "in";
  const campus = useCampus(!signedIn);
  const card = useReportCard(!signedIn);
  const world = useWorld();
  const overWorld = world.shown && world.view.kind === "building";
  const broken = useBroken();
  // The path you follow, when it's this subject's: its order, its step badges and its card.
  const followed = campus.data?.player.path;
  const followedHere = signedIn && followed && followed.category === (subject.data?.name ?? name) ? followed._id : null;
  const path = useGetPathQuery(followedHere ?? skipToken);
  if (subject.isError) {
    const badName = (subject.error as { status?: unknown }).status === 400;
    return badName ? <NotASubject /> : <Failed retry={() => void subject.refetch()} />;
  }
  // Signed in, the page waits for your progress too (or for it to fail), so the sets' statuses don't pop in late.
  const waiting = session === "checking" || (signedIn && ((!card.data && !card.isError) || (!campus.data && !campus.isError) || (!!followedHere && !path.data && !path.isError)));
  if (!subject.data || waiting) return <SubjectSkeleton />;
  const onCampus = signedIn && campus.data ? (campus.data.subjects.find((s) => s.category === subject.data?.name) ?? false) : null;
  return (
    <SubjectView
      subject={subject.data}
      card={signedIn ? (card.data ?? null) : null}
      onCampus={onCampus}
      signedIn={signedIn}
      overWorld={overWorld}
      in3d={signedIn && plays3d(campus.data) && !broken}
      path={followedHere ? (path.data ?? null) : null}
    />
  );
}

function NotASubject() {
  return (
    <Page title="Not a subject" back="/subjects" noindex>
      <Empty icon="x" title="This isn't a subject's address" body="A subject's name can't have / ? # % or \ in it. Find it among the subjects." action={<Link to="/subjects" className={buttonClass("primary")}>Browse subjects</Link>} />
    </Page>
  );
}

function Failed({ retry }: { retry: () => void }) {
  return (
    <Page title="Subject" back="/subjects" noindex>
      <Empty icon="layers" title="This subject didn't load" body="Check your connection, then try again." action={<Button tone="primary" onClick={retry}>Try again</Button>} />
    </Page>
  );
}

type Notice = { tone: "done" | "failed"; text: string };

// onCampus: the subject on your campus, false when it isn't there, null when signed out (or the campus didn't load).
// overWorld: in 3D, the page is a panel over the world. For a subject on your campus, its building's lobby, the
// building opened up behind it: no cards, as the floors are the list; the lift instead of pages. For one off your
// campus (no building), the list: the 2D page's content in a wider panel over the campus.
// path: the path you follow, when it's this subject's: rooms in its order, Up next its current step, its card, and each
// room's step badge.
type ViewProps = { subject: SubjectData; card: ReportCard | null; onCampus: CampusSubject | false | null; signedIn: boolean; overWorld: boolean; in3d: boolean; path: PathView | null };
function SubjectView({ subject, card, onCampus, signedIn, overWorld, in3d, path }: ViewProps) {
  const when = useToday();
  const [params, setParams] = useSearchParams();
  const search = (params.get("search") ?? "").trim();
  const { rooms, stats } = useMemo(() => subjectProgress(subject, card, when), [subject, card, when]);
  // Its topics, when it has two or more: the one picked in the address, else the one you study here; what you study
  // here (null: all of them, as for a subject off your campus); and the rooms that are yours, for Up next: your
  // building's, or for a subject off your campus the picked topic's.
  const topics = useMemo(() => topicsOf(subject.sets), [subject.sets]);
  const studied = onCampus ? onCampus.topics : null;
  const topic = pickedTopic(topics, params.get("topic"), studied);
  const notStudied = !!onCampus && topic !== null && !studiesTopic(studied, topic);
  const yours = useMemo(() => (onCampus ? inBuilding(rooms, studied) : inTopic(rooms, topic)), [rooms, onCampus, studied, topic]);
  // Over the world, the lobby of your building; a topic you don't study isn't in it, so its panel lists that topic.
  const lobby = overWorld && !!onCampus && !notStudied;
  // The lobby keeps the building's order: the floors don't reshuffle, so rooms stay where you left them.
  const order: Order = signedIn && !lobby && params.get("order") === "attention" ? "attention" : "building";
  const followed = useMemo(() => (path ? alongPath(path, when) : null), [path, when]);
  const badges = useMemo(() => stepBadges(followed), [followed]);
  const step = followed?.current ?? null;
  const stepRoom = step ? rooms.find((r) => r.set._id === step.set._id) : undefined;
  // Up next here: your path's current step when it's here, else this subject's most pressing set. What it starts, as
  // the classroom's Up next button: a picked step's own class, Training for a set whose player cards are fading, else
  // the class its classroom would start (for flashcards fading, the short class that keeps them fresh), worked out from
  // its content and your progress, fetched as the page opens (useUpNext: its skeleton until then).
  const nextRoom = signedIn ? (stepRoom ?? upNextHere(yours)) : null;
  const stepClass = path && step && stepRoom && step.step.flashcardIds != null ? pickedClass(path._id, step) : null;
  const own: UpNextView | null = !nextRoom ? null : stepClass ? { to: stepClass.href, icon: stepClass.icon, label: stepClass.label, note: stepClass.note } : nextRoom.fading > 0 ? trainingFor(subject.name, nextRoom) : null;
  const upNext = useUpNext(nextRoom && !own ? nextRoom.set._id : null);
  const upNextButton = own ?? upNext.next;
  const attention = signedIn ? alsoNeedsAttention(yours, nextRoom) : [];
  const classes = useNextClass();
  const here = useLocation();
  const returnTo = `${here.pathname}${here.search}`; // where a class started here comes back to
  const navigate = useNavigate();
  // The rooms listed: your building's in its lobby (alike in 3D: Campus3D.tsx), else the picked topic's or all of them,
  // grouped by topic in the building's order when they hold two or more.
  const listed = useMemo(() => (lobby ? buildingRooms(rooms, studied, topic) : inTopic(rooms, topic)), [lobby, rooms, studied, topic]);
  const found = useMemo(() => (followed && order === "building" ? inPathOrder(listed, followed) : ordered(listed, order)).filter((r) => matchesSearch(r.set, search)), [listed, followed, order, search]);
  const grouped = order === "building" && !followed && holdsTopics(found);
  // The search finds cards as well as sets: in any subject with cards (or more sets than a page).
  const searchable = stats.flashcards + stats.questions > 0 || rooms.length > SETS_PER_PAGE;
  const { items: shown, slots, page, pages, newRoom } = roomsPage(found, { page: Number(params.get("page")) || null, search, grouped });
  const heading = usePageHeading(page);
  const [newOpen, setNewOpen] = useState(false);
  // The building's "+ New study set" room links here with ?new=1: the form opens, and the address loses the flag.
  useEffect(() => {
    if (!params.has("new")) return;
    if (signedIn) setNewOpen(true);
    const rest = new URLSearchParams(params);
    rest.delete("new");
    setParams(rest, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the flag arrives
  }, [params.has("new")]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [addSubject, adding] = useAddSubjectMutation();
  const [studyTopics, changing] = useStudyTopicsMutation();
  const [removeSubject, removing] = useRemoveSubjectMutation();
  const [choosing, setChoosing] = useState(false);
  const home = subjectPath(subject.name);
  // The topic bar: in your building's lobby the topics you study (the others are named under it, as a list each), else
  // every topic; with All first.
  const barTopics = lobby ? topics.filter((t) => studiesTopic(studied, t.name)) : topics;
  const barTopic = topic !== null && barTopics.some((t) => t.name === topic) ? topic : null; // the row's pick, null for All
  const [listing, setListing] = useState(false); // the list of every topic, open
  const others = lobby ? topics.filter((t) => !studiesTopic(studied, t.name)) : [];
  const startedTopics = (card?.sets ?? []).filter((s) => s.category === subject.name).map((s) => s.topic);
  // The topic as the address keeps it: left out when it's the one shown anyway, empty for All when it isn't.
  const fallback = pickedTopic(topics, null, studied);

  // The address for a change of topic, search, order or page (page 1, the building order and no search are left out).
  const paramsWith = (change: { topic?: string | null; search?: string; order?: Order; page?: number }) => {
    const query = new URLSearchParams();
    const t = change.topic !== undefined ? change.topic : topic;
    if (t !== fallback) query.set("topic", t ?? "");
    const s = change.search ?? search;
    const o = change.order ?? order;
    const p = change.page ?? page;
    if (s) query.set("search", s);
    if (o === "attention") query.set("order", o);
    if (p > 1) query.set("page", String(p));
    return query;
  };
  // The search box leads while you type, and what's typed goes in the address once you pause, or at once with Enter, as
  // on Subjects: a box tied to the address itself lost a fast typist's letters while the address caught up.
  const [typed, setTyped] = useAddressSearch(search, (text) => setParams(paramsWith({ search: text, page: 1 }), { replace: true }));
  const settleSearch = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setParams(paramsWith({ search: typed.trim(), page: 1 }), { replace: true });
    (e.currentTarget.elements.namedItem("search") as HTMLInputElement | null)?.blur(); // the phone's keyboard goes
  };
  const searchBox = (className: string) => (
    <search className={className}>
      <form action={home} method="get" onSubmit={settleSearch}>
        <SearchInput
          name="search"
          label={`Search ${subject.name}'s ${topics.length >= 2 ? "topics, study sets and cards" : "study sets and cards"}`}
          placeholder={topics.length >= 2 ? "Find a topic, set or card" : "Find a set or card"}
          value={typed}
          onChange={setTyped}
          maxLength={100}
        />
      </form>
    </search>
  );
  // The topics the search names (not the one shown): the way to any of them, however many there are, as the bar shows a
  // few at a time.
  const topicsFound = topicsMatching(topics, search).filter((t) => t.name !== topic);
  const topicsLine = (className: string) =>
    topicsFound.length > 0 && (
      <p className={cx("flex flex-wrap items-center gap-1.5 text-xs text-ink/65", className)}>
        {topicsFound.length === 1 ? "Topic:" : "Topics:"}
        {topicsFound.slice(0, TOPICS_FOUND_SHOWN).map((t) => (
          <TopicChip key={t.name} topic={t} to={`${home}?${paramsWith({ topic: t.name, search: "", page: 1 }).toString()}`} />
        ))}
        {topicsFound.length > TOPICS_FOUND_SHOWN && `and ${topicsFound.length - TOPICS_FOUND_SHOWN} more: type more of the name`}
      </p>
    );
  const foundSaid = search ? `${plural(found.length, "study set")}${topicsFound.length ? ` and ${plural(topicsFound.length, "topic")}` : ""} found` : "";
  const hrefFor = (p: number) => {
    const query = paramsWith({ page: p }).toString();
    return query ? `${home}?${query}` : home;
  };

  const run = async (action: () => Promise<unknown>, done: string, failed: string) => {
    setNotice(null);
    try {
      await action();
      setNotice({ tone: "done", text: done });
    } catch (error) {
      setNotice({ tone: "failed", text: problemOf(error, failed) });
    }
  };
  // From a topic, the subject goes on your campus with that topic alone; from All, with all of them.
  const addToCampus = () =>
    void run(
      () => addSubject({ name: subject.name, tz: browserTimeZone(), ...(topic ? { topics: [topic] } : {}) }).unwrap(),
      topic ? `${subject.name} is on your campus now: you study ${topic} there.` : `${subject.name} is on your campus now.`,
      `${subject.name} wasn't added. Check your connection, then try again.`,
    );
  const addLabel = topic ? `Add ${topic} to my campus` : "Add to my campus";
  // A topic you don't study here, studied too: in your building from now on.
  const studyToo = (also: string) =>
    void run(() => studyTopics({ name: subject.name, topics: [...(studied ?? []), also], tz: browserTimeZone() }).unwrap(), `You study ${also} here too now.`, `${also} wasn't added. Check your connection, then try again.`);
  // Taken off, the subject has no building on your campus any more: you're taken home, and a toast says so.
  const takeOff = async () => {
    setNotice(null);
    try {
      await removeSubject(subject.name).unwrap();
      toast(`${subject.name} is off your campus. Add it again any time.`);
      navigate("/");
    } catch (error) {
      setNotice({ tone: "failed", text: problemOf(error, `${subject.name} wasn't taken off. Check your connection, then try again.`) });
    }
  };

  const counts = `${plural(subject.sets.length, "study set")}, ${plural(stats.flashcards, "flashcard")}, ${plural(stats.questions, "question")}`;
  const head = subjectHead({ name: subject.name, sets: subject.sets.length, flashcards: stats.flashcards, questions: stats.questions, findable: subject.sets.filter(worthFinding).length });
  return (
    <Page
      title={subject.name}
      eyebrow={counts}
      back={lobby ? "/" : "/subjects"}
      panel={overWorld ? (lobby ? "lobby" : "list") : undefined}
      description={head.description}
      noindex={head.noindex}
      actions={
        onCampus === false && (
          <Button tone="primary" size="sm" icon="plus" disabled={adding.isLoading} onClick={addToCampus} className="max-sm:hidden">
            {addLabel}
          </Button>
        )
      }
    >
      <div className="space-y-5">
        {onCampus === false && in3d && <OffCampusNote />}
        {onCampus === false && (
          <Button tone="primary" icon="plus" disabled={adding.isLoading} onClick={addToCampus} className={ADD_ON_PHONE}>
            {addLabel}
          </Button>
        )}
        <div role="status" className="empty:hidden">
          {notice && <p className={notice.tone === "done" ? "rounded-2xl bg-mint-wash px-3.5 py-2.5 text-sm text-mint-ink" : "rounded-2xl bg-rose-wash px-3.5 py-2.5 text-sm text-rose-ink"}>{notice.text}</p>}
        </div>

        {topics.length >= 2 && (
          <section aria-label={`Topics in ${subject.name}`} className="space-y-2">
            {onCampus && (
              <p className={TOPICS_LINE}>
                <span>{studiedInWords(studied, topics.length)}</span>
                <Button tone="link" className="text-sm" onClick={() => setChoosing(true)}>
                  Change
                </Button>
              </p>
            )}
            {barTopics.length >= 2 && (
              <div className="flex items-center gap-1.5">
                <Segmented
                  variant="row"
                  label={`Topics in ${subject.name}`}
                  items={[{ value: "", label: `All ${barTopics.reduce((n, t) => n + t.sets, 0)}` }, ...largestFirst(barTopics).map((t) => ({ value: t.name, label: `${t.name} ${t.sets}` }))]}
                  value={barTopic ?? ""}
                  onChange={(value) => setParams(paramsWith({ topic: value || null, page: 1 }), { replace: true })}
                  className="flex-1"
                />
                {barTopics.length >= MANY_TOPICS && <IconButton icon="more" size="sm" label={`List all ${barTopics.length} topics`} onClick={() => setListing(true)} className="ring-1 ring-ink/10" />}
              </div>
            )}
            {listing && <TopicList subject={subject.name} topics={barTopics} picked={barTopic} hrefOf={(t) => `${home}?${paramsWith({ topic: t, page: 1 }).toString()}`} onClose={() => setListing(false)} />}
            {others.length > 0 && (
              <p className="text-xs text-ink/65">
                {"Also here: "}
                {largestFirst(others)
                  .slice(0, OTHERS_SHOWN)
                  .map((t, i) => (
                    <span key={t.name}>
                      {i > 0 && ", "}
                      <Link to={`${home}?${paramsWith({ topic: t.name, search: "", page: 1 }).toString()}`} className={buttonClass("link")}>
                        {t.name}
                      </Link>
                      {` (${plural(t.sets, "set")})`}
                    </span>
                  ))}
                {others.length > OTHERS_SHOWN && ` and ${plural(others.length - OTHERS_SHOWN, "other topic")} (the search finds them)`}
              </p>
            )}
            {notStudied && topic && (
              <Button size="sm" icon="plus" disabled={changing.isLoading} onClick={() => studyToo(topic)}>
                {`Study ${topic} here too`}
              </Button>
            )}
          </section>
        )}

        {signedIn && stats.started > 0 && (
          // Over the world, the page is a panel already: no card in it (and in the lobby, short on a phone, not there).
          <section aria-label={`How you stand in ${subject.name}`} className={overWorld ? (lobby ? "max-sm:hidden" : undefined) : "panel bg-surface p-4"}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-display text-3xl font-semibold tabular-nums">{pct(stats.mastery)}</span>
              <span className="text-xs text-ink/65">{`mastery, ${plural(stats.started, "set")} started`}</span>
            </div>
            <Bar value={stats.mastery} label={`Mastery of ${subject.name}`} className="mt-1.5 h-2" />
            {stats.missed > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {stats.missedFlashcards > 0 && <Chip tone="bell">{`Points missed on ${plural(stats.missedFlashcards, "flashcard")}`}</Chip>}
                {stats.missedQuestions > 0 && <Chip tone="rose">{`${plural(stats.missedQuestions, "question")} missed`}</Chip>}
              </div>
            )}
          </section>
        )}

        {nextRoom ? (
          <section aria-label="Up next here" className="space-y-3">
            {upNextButton ? (
              <UpNext next={upNextButton} eyebrow={`Up next here · ${setTitle(nextRoom.set, topics.length)}`} returnTo={returnTo} />
            ) : (
              <Loading label={`Loading your next class in ${setTitle(nextRoom.set, topics.length)}`}>
                <UpNextSkeleton eyebrow={`Up next here · ${setTitle(nextRoom.set, topics.length)}`} />
              </Loading>
            )}
            {attention.length > 0 && (
              <div className={cx("hidden sm:block", !overWorld && "panel bg-surface p-3")}>
                <h3 className="mb-1 text-[11px] font-semibold text-ink/65">Also needs attention</h3>
                <ul>
                  {attention.map((r) => (
                    <li key={r.set._id}>
                      <AttentionRow room={r} title={setTitle(r.set, topics.length)} subject={subject.name} classes={classes} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        ) : (
          signedIn &&
          stats.started > 0 && (
            <section aria-label="Up next here" className="rounded-2xl bg-mint-wash p-4 text-mint-ink">
              <p className="font-semibold">All caught up here</p>
              <p className="text-sm">Nothing missed, nothing fading and nothing new. A quiz keeps it that way.</p>
            </section>
          )
        )}

        {path && followed && <FollowedHere path={path} along={followed} />}

        {lobby ? (
          // The lobby: no cards (the floors are the list), the search once there's more than a page, and the lift.
          <section aria-labelledby="sets-title">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 id="sets-title" ref={heading} tabIndex={-1} className="flex items-baseline gap-1.5 text-sm font-semibold outline-none">
                {search ? `Study sets matching “${search}”` : "Study sets"}
                <span className="text-xs font-normal text-ink/65 tabular-nums">{found.length.toLocaleString("en")}</span>
              </h2>
              {/* Not while the building has its own "+ New study set" room on show. */}
              {!newRoom && (
                <Button size="sm" icon="plus" onClick={() => setNewOpen(true)}>
                  New study set
                </Button>
              )}
            </div>
            {(searchable || search) && (
              <div className="flex items-center gap-2">
                {searchBox("min-w-0 flex-1")}
                {pages > 1 && (
                  <div role="group" aria-label="Lift" className="flex shrink-0 items-center rounded-xl border border-ink/10 bg-surface">
                    <IconButton icon="chevronUp" size="sm" label="Up a page of floors" disabled={page >= pages} onClick={() => setParams(paramsWith({ page: page + 1 }))} />
                    <IconButton icon="chevronDown" size="sm" label="Down a page of floors" disabled={page <= 1} onClick={() => setParams(paramsWith({ page: page - 1 }))} />
                  </div>
                )}
              </div>
            )}
            {topicsLine("mt-2")}
            <p role="status" className="sr-only">
              {foundSaid}
            </p>
            <p className="mt-1.5 text-[11px] text-ink/65">
              {pages > 1 ? `Floors ${(page - 1) * FLOORS_PER_PAGE + 1}–${(page - 1) * FLOORS_PER_PAGE + classFloors(slots.length + (newRoom ? 1 : 0))}. The lift shows the next floors.` : "Tap a classroom to open it."}
            </p>
            <FoundCards subject={subject.name} search={search} topic={topic} topicCount={topics.length} card={card} when={when} returnTo={returnTo} />
            <PathsHereLinks subject={subject.name} followedId={path?._id ?? null} />
          </section>
        ) : (
          <section aria-labelledby="sets-title">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 id="sets-title" ref={heading} tabIndex={-1} className={SETS_HEADING}>
                {search ? `Study sets matching “${search}”` : "Study sets"}
                <span className="text-sm font-normal text-ink/65 tabular-nums">{found.length.toLocaleString("en")}</span>
              </h2>
              {signedIn ? (
                <Button icon="plus" onClick={() => setNewOpen(true)}>
                  New study set
                </Button>
              ) : (
                <Link to="/sign-in" state={{ returnTo: home }} className={buttonClass("quiet")}>
                  Sign in to add a study set
                </Link>
              )}
            </div>
            {(searchable || search || (signedIn && listed.length > 1)) && (
              <div className="mb-3 flex flex-wrap items-center gap-3">
                {(searchable || search) && searchBox("min-w-0 flex-1 basis-56")}
                {signedIn && listed.length > 1 && (
                  <Segmented label="Order of the study sets" items={followed ? PATH_ORDERS : ORDERS} value={order} onChange={(value) => setParams(paramsWith({ order: value, page: 1 }), { replace: true })} />
                )}
              </div>
            )}
            {topicsLine("mb-3")}
            <p role="status" className="sr-only">
              {foundSaid}
            </p>

            {rooms.length === 0 ? (
              <Empty
                icon="layers"
                title={`No study sets in ${subject.name} yet`}
                body="Make the first: give it a topic and the part of it it covers, then add its flashcards."
                action={
                  signedIn ? (
                    <Button tone="primary" icon="plus" onClick={() => setNewOpen(true)}>
                      New study set
                    </Button>
                  ) : (
                    <Link to="/sign-in" state={{ returnTo: home }} className={buttonClass("primary")}>
                      Sign in to make one
                    </Link>
                  )
                }
              />
            ) : shown.length === 0 ? (
              search ? (
                <p className="text-sm text-ink/65">{`No study set's name has “${search}”.`}</p>
              ) : (
                <Empty icon="layers" title={`No study sets in ${topic ?? subject.name} yet`} body="Make the first: give it a topic and the part of it it covers, then add its flashcards." />
              )
            ) : grouped ? (
              // Under All, each topic's sets under its name, as each starts a floor of its own in the building.
              groupsOf(shown).map((group) => (
                <section key={group.topic} aria-label={group.topic} className="mb-5 last:mb-0">
                  <h3 className={GROUP_HEADING}>
                    {topics.find((t) => sameTopic(t.name, group.topic))?.name ?? group.topic}
                    <span className={GROUP_COUNT}>{plural(found.filter((r) => sameTopic(r.set.topic, group.topic)).length, "study set")}</span>
                  </h3>
                  <ul className={SETS_GRID}>
                    {group.rooms.map((room) => (
                      <li key={room.set._id}>
                        <RoomCard room={room} subject={subject.name} signedIn={signedIn} classes={classes} badge={badges.get(room.set._id)} grouped />
                      </li>
                    ))}
                  </ul>
                </section>
              ))
            ) : (
              <ul className={SETS_GRID}>
                {shown.map((room) => (
                  <li key={room.set._id}>
                    <RoomCard room={room} subject={subject.name} signedIn={signedIn} classes={classes} badge={badges.get(room.set._id)} />
                  </li>
                ))}
              </ul>
            )}
            <Pager page={page} pages={pages} href={hrefFor} label={`Pages of ${subject.name}'s study sets`} />
            <FoundCards subject={subject.name} search={search} topic={topic} topicCount={topics.length} card={card} when={when} returnTo={returnTo} />
            <PathsHereLinks subject={subject.name} followedId={path?._id ?? null} />
          </section>
        )}

        {onCampus && onCampus.started === 0 && !startedTopics.length && (
          <div className="flex justify-center border-t border-ink/7 pt-5">
            <Button size="sm" disabled={removing.isLoading} onClick={() => void takeOff()}>
              Take it off my campus
            </Button>
          </div>
        )}
      </div>
      {newOpen && <NewStudySet subject={subject.name} onCampus={Boolean(onCampus)} topics={topics.map((t) => t.name)} topic={topic} onClose={() => setNewOpen(false)} />}
      {choosing && onCampus && (
        <TopicsDialog subject={subject.name} topics={topics} studied={studied} started={startedTopics} onClose={() => setChoosing(false)} onSaved={(said) => setNotice({ tone: "done", text: said })} />
      )}
    </Page>
  );
}

// Rooms grouped by topic (in order already: subjectProgress.ts byTopic), as runs of one topic each.
function groupsOf(rooms: readonly Room[]): { topic: string; rooms: Room[] }[] {
  const groups: { topic: string; rooms: Room[] }[] = [];
  for (const room of rooms) {
    const last = groups.at(-1);
    if (last && sameTopic(last.topic, room.set.topic)) last.rooms.push(room);
    else groups.push({ topic: room.set.topic, rooms: [room] });
  }
  return groups;
}

// What a set's status looks like as an icon: missed, fading, or a class to do.
const statusIcon = (room: Room): IconName => (room.status.key === "missed" ? "focus" : room.status.key === "fading" ? "clock" : room.status.key === "mastered" ? "check" : "review");

// Training for a set whose player cards are fading: in the stadium, those cards back to full strength. What a fading
// set offers here, in place of its next class.
const trainingFor = (subject: string, room: Room): UpNextView => ({
  to: trainingHref({ subject, topic: room.set.topic, set: room.set._id }),
  icon: "clock",
  label: "Training",
  note: `${plural(room.fading, "fading card")}: train ${room.fading === 1 ? "it" : "them"} back to full strength`,
});

// A set in "Also needs attention", as a row that does what it says: Training for fading cards, else its next class in
// one tap (fetched ahead on hover or focus).
const ROW = "flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2 py-1.5 text-left hover:bg-ink/3 focus-visible:outline-2 focus-visible:outline-brand-ink disabled:cursor-default";
function AttentionRow({ room, title, subject, classes }: { room: Room; title: string; subject: string; classes: ReturnType<typeof useNextClass> }) {
  const { set, status } = room;
  const training = room.fading > 0; // player cards fading (flashcards fading only: its next class keeps them fresh)
  const inside = (
    <>
      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-brand/8 text-brand-ink">
        <Icon name={statusIcon(room)} className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-semibold">{title}</span>
        <span className="block truncate text-[11px] text-ink/65">{training ? "Training" : classes.opening === set._id ? "Opening…" : "Next class"}</span>
      </span>
      <Chip tone={SET_STATUS_TONE[status.key]} className="shrink-0">
        {status.label}
      </Chip>
      <Icon name="chevronRight" className="size-4 shrink-0 text-ink/30" />
    </>
  );
  return training ? (
    <Link to={trainingFor(subject, room).to} aria-label={`Training for ${title}: ${status.label}`} className={ROW}>
      {inside}
    </Link>
  ) : (
    <button
      type="button"
      aria-label={`Next class in ${title}: ${status.label}`}
      disabled={classes.opening !== null}
      onClick={() => void classes.open(set._id)}
      onPointerEnter={() => classes.prefetch(set._id)}
      onFocus={() => classes.prefetch(set._id)}
      className={ROW}
    >
      {inside}
    </button>
  );
}

// A study set in the subject (guide: card): its subtopic links to its classroom, over the whole card. Signed in, its
// one status, your mastery, and what to do in it one tap away (above the card's link): Training for fading cards, else
// its next class. Signed out, a set with nothing in it yet still says so. grouped: under its topic's heading, so its
// title is a level below that and it doesn't name the topic again.
type RoomProps = { room: Room; subject: string; signedIn: boolean; classes: ReturnType<typeof useNextClass>; badge: StepBadgeInfo | undefined; grouped?: boolean };
function RoomCard({ room, subject, signedIn, classes, badge, grouped = false }: RoomProps) {
  const { set, stats, status } = room;
  const Title = grouped ? "h4" : "h3";
  return (
    <article className={cardClass}>
      {!grouped && <p className="text-xs text-ink/65">{set.topic}</p>}
      <Title className="font-semibold text-balance">
        <Link to={setPath(set._id)} data-card-link className={cardLinkClass}>
          {set.subtopic}
        </Link>
      </Title>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {badge && <StepBadge badge={badge} />}
        {(signedIn || stats.empty) && <Chip tone={SET_STATUS_TONE[status.key]}>{status.label}</Chip>}
        {!stats.empty && <span className="text-[11px] text-ink/65">{`${plural(set.flashcards, "flashcard")}, ${plural(set.questions, "question")}`}</span>}
      </div>
      {signedIn && stats.started && !stats.empty && (
        <div className="mt-auto pt-3">
          <Bar value={stats.mastery} label={`Mastery of ${set.subtopic}: ${pct(stats.mastery)}`} />
          <p className="mt-1 flex justify-between gap-2 text-[11px] text-ink/65">
            <span>{`${pct(stats.mastery)} mastered`}</span>
            {stats.daysAgo != null && <span>{`Studied ${daysAgoInWords(stats.daysAgo)}`}</span>}
          </p>
        </div>
      )}
      {signedIn && !stats.empty && (
        <div className={cx("pt-3", !stats.started && "mt-auto")}>
          {room.fading > 0 ? (
            <Link to={trainingFor(subject, room).to} aria-label={`Training for ${set.subtopic}: ${status.label}`} className={cx(buttonClass("quiet", "sm"), "relative z-1 w-full justify-start!")}>
              <Icon name="clock" className="size-4 shrink-0" />
              Training
            </Link>
          ) : (
            <Button
              size="sm"
              icon={statusIcon(room)}
              disabled={classes.opening !== null}
              aria-label={`${stats.started ? "Next class" : "Start"} in ${set.subtopic}`}
              onClick={() => void classes.open(set._id)}
              onPointerEnter={() => classes.prefetch(set._id)}
              onFocus={() => classes.prefetch(set._id)}
              className="relative z-1 w-full justify-start!"
            >
              {classes.opening === set._id ? "Opening…" : stats.started ? "Next class" : "Start"}
            </Button>
          )}
        </div>
      )}
    </article>
  );
}
