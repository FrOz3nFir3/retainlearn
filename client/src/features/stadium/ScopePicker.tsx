// "Questions from" (the prototype's BattleOnPicker): the one place to choose what a match asks, drilled down like the
// subjects pages, two levels deep: a topic opens to all of it, its paths and its study sets; a path to all of it or one
// of its steps (the ones with too few questions say why). Nothing deeper: a flashcard has 1 to 3 questions, and a match
// needs 12 or more. At the top, a search and a filter by type with counts. With no search, "All" shows a few topics
// (yours first) and paths (the one you follow first); "See all" switches the filter to that type, which lists all of it
// grouped (topics by subject, study sets by topic), so there's one way to see more. A search lists what matches by
// type, a few of each with "See all". It opens where you are, in your topic or your path, with Back one level up.
import { useMemo, useRef, useState } from "react";
import { MATCH, READY } from "@retainlearn/core";
import type { StadiumArena } from "@retainlearn/core";
import { useSession } from "#app/session.ts";
import { Chip } from "#components/ui/Chip.tsx";
import { Dialog } from "#components/ui/Dialog.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import type { IconName } from "#components/ui/Icon.tsx";
import { SearchInput } from "#components/ui/SearchInput.tsx";
import { Segmented } from "#components/ui/Segmented.tsx";
import { useCampus } from "#features/campus/campusApi.ts";
import { cx } from "#utils/cx.ts";
import type { StadiumPlace } from "./addresses.ts";
import { initials } from "./stadiumView.ts";
import type { Scope } from "./stadiumView.ts";

const FEW_TOPICS = 6;
const FEW_PATHS = 3;
const FEW_FOUND = 5;
const TYPES = { all: "All", topics: "Topics", paths: "Paths", sets: "Study sets" } as const;
type Type = keyof typeof TYPES;
type View = { kind: "topic"; key: string } | { kind: "path"; id: string };
type PathIn = { path: StadiumArena["paths"][number]; arena: StadiumArena };
type SetIn = { set: StadiumArena["sets"][number]; arena: StadiumArena };
type Row = { key: string; icon?: IconName; mark?: string; label: string; note: string; on?: boolean; off?: boolean; trophies?: number; drill?: () => void; pick?: () => void };

const plural = (n: number, word: string) => `${n.toLocaleString("en")} ${word}${n === 1 ? "" : "s"}`;
const ready = (a: StadiumArena) => a.questions >= READY.arena && a.cards >= READY.cards;
const status = (a: StadiumArena) =>
  ready(a) ? plural(a.cards, "player card") : a.questions < READY.arena ? `${a.questions} of ${READY.arena} questions so far` : `${a.cards} of ${MATCH.deck} cards to play`;

export function ScopePicker({ arenas, scope, onPick, onClose }: { arenas: StadiumArena[]; scope: Scope; onPick: (place: StadiumPlace) => void; onClose: () => void }) {
  const signedIn = useSession() === "in";
  const followed = useCampus(!signedIn).data?.player.path?._id ?? null;
  const here = scope.arena;
  const [stack, setStack] = useState<View[]>(() => [scope.path ? { kind: "path", id: scope.path._id } : { kind: "topic", key: here.key }]);
  const [query, setQuery] = useState("");
  const [type, setType] = useState<Type>("all");
  const opened = useRef<HTMLHeadingElement>(null);
  const needle = query.trim().toLowerCase();
  const hit = (text: string) => !needle || text.toLowerCase().includes(needle);
  const go = (next: View[]) => {
    setStack(next);
    setQuery("");
    requestAnimationFrame(() => opened.current?.focus()); // to the level opened, for keyboards and screen readers
  };
  const open = (view: View) => go([...stack, view]);
  const back = () => go(stack.slice(0, -1));
  const place = (a: StadiumArena, more: { set?: string; path?: string } = {}): StadiumPlace => ({ subject: a.subject, topic: a.topic, set: more.set ?? null, path: more.path ?? null });

  // Everything, sorted once. Topics: yours first, then in the stadium's order. Paths: the one you follow, then the ones
  // in your topic, then in topics you hold cards in. Study sets: the ones you can play on, then the ones you hold most
  // cards in.
  const { topics, allPaths, allSets } = useMemo(() => {
    const allPaths: PathIn[] = arenas.flatMap((arena) => arena.paths.filter((p) => p.questions >= READY.scope).map((path) => ({ path, arena })));
    const allSets: SetIn[] = arenas.flatMap((arena) => arena.sets.map((set) => ({ set, arena })));
    allPaths.sort(
      (x, y) =>
        Number(y.path._id === followed) - Number(x.path._id === followed) ||
        Number(y.arena.key === here.key) - Number(x.arena.key === here.key) ||
        Number(y.arena.cards > 0) - Number(x.arena.cards > 0) ||
        x.path.title.localeCompare(y.path.title),
    );
    allSets.sort((x, y) => Number(y.set.questions >= READY.scope) - Number(x.set.questions >= READY.scope) || y.set.cards - x.set.cards || y.set.questions - x.set.questions);
    return { topics: [here, ...arenas.filter((a) => a.key !== here.key)], allPaths, allSets };
  }, [arenas, followed, here]);

  // Rows: each note says what it is, as well as the group it's in.
  const topicRow = (a: StadiumArena): Row => ({ key: `t:${a.key}`, mark: initials(a.topic), label: a.topic, note: `Topic in ${a.subject}, ${status(a)}`, trophies: a.trophies, drill: () => open({ kind: "topic", key: a.key }) });
  const pathRow = ({ path, arena }: PathIn, inside = false): Row => ({
    key: `p:${path._id}`,
    icon: "path",
    label: path.title,
    note: `${inside ? "Path" : `Path in ${arena.topic}`}, ${plural(path.steps.length, "step")}, ${plural(path.questions, "quiz question")}`,
    on: scope.path?._id === path._id,
    drill: () => open({ kind: "path", id: path._id }),
  });
  const setRow = ({ set, arena }: SetIn, { inside = false, label }: { inside?: boolean; label?: string } = {}): Row => ({
    key: `s:${arena.key}:${set._id}`,
    icon: "review",
    label: label ?? set.title,
    note: `${inside ? "" : `Study set in ${arena.topic}, `}${set.questions >= READY.scope ? `${plural(set.questions, "quiz question")}, ${set.cards} of your cards` : `${plural(set.questions, "quiz question")}: it needs ${READY.scope} for matches on its own`}`,
    on: arena.key === here.key && scope.set?._id === set._id,
    off: set.questions < READY.scope,
    pick: () => onPick(place(arena, { set: set._id })),
  });

  const view = stack.at(-1);
  const parent = stack.at(-2);
  const nameOf = (v: View) => (v.kind === "topic" ? arenas.find((a) => a.key === v.key)?.topic : allPaths.find((p) => p.path._id === v.id)?.path.title);
  let body;
  if (view?.kind === "topic") {
    const a = arenas.find((x) => x.key === view.key) ?? here;
    const pathsHere = allPaths.filter((p) => p.arena.key === a.key && hit(p.path.title));
    const setsHere = allSets.filter((s) => s.arena.key === a.key && hit(s.set.title));
    const all: Row = {
      key: `${a.key}:all`,
      icon: "layers",
      label: `All of ${a.topic}`,
      note: `${plural(a.questions, "quiz question")}, ${a.cards} of your cards`,
      on: a.key === here.key && !scope.set && !scope.path,
      pick: () => onPick(place(a)),
    };
    body = (
      <>
        <Opened headingRef={opened} mark={initials(a.topic)} title={a.topic} note={`Topic in ${a.subject}, ${status(a)}`} trophies={a.trophies} query={query} setQuery={setQuery} searchLabel={`Search ${a.topic}`} />
        {hit(all.label) && <Rows rows={[all]} className="mt-3" />}
        {pathsHere.length > 0 && <Group title="Paths" count={pathsHere.length} rows={pathsHere.map((p) => pathRow(p, true))} />}
        {setsHere.length > 0 && <Group title="Study sets" count={setsHere.length} rows={setsHere.map((s) => setRow(s, { inside: true }))} />}
        {!hit(all.label) && !pathsHere.length && !setsHere.length && <Nothing query={query} />}
      </>
    );
  } else if (view?.kind === "path") {
    const p = allPaths.find((x) => x.path._id === view.id);
    const all: Row | null = p
      ? { key: `${p.path._id}:all`, icon: "path", label: `All of ${p.path.title}`, note: `${plural(p.path.questions, "quiz question")}, from every step`, on: scope.path?._id === p.path._id, pick: () => onPick(place(p.arena, { path: p.path._id })) }
      : null;
    const steps = p
      ? p.path.steps.flatMap((step, i) => {
          const s = allSets.find((x) => x.arena.key === p.arena.key && x.set._id === step.setId);
          const label = `Step ${i + 1}: ${step.title}`;
          return s && hit(label) ? [setRow(s, { inside: true, label })] : [];
        })
      : [];
    body = p && all && (
      <>
        <Opened headingRef={opened} icon="path" title={p.path.title} note={`Path in ${p.arena.topic}, ${plural(p.path.steps.length, "step")}`} query={query} setQuery={setQuery} searchLabel={`Search ${p.path.title}`} />
        {hit(all.label) && <Rows rows={[all]} className="mt-3" />}
        {steps.length > 0 && <Group title="Steps" count={steps.length} rows={steps} />}
        {!hit(all.label) && !steps.length && <Nothing query={query} />}
      </>
    );
  } else {
    // The top: what matches the search (everything, with none), by type.
    const found = {
      topics: topics.filter((a) => hit(`${a.topic} ${a.subject}`)),
      paths: allPaths.filter((p) => hit(p.path.title)),
      sets: allSets.filter((s) => hit(s.set.title)),
    };
    const total = found.topics.length + found.paths.length + found.sets.length;
    const seeAll = (t: Type) => () => setType(t);
    let list;
    if (type === "all" && !needle) {
      list = (
        <>
          <Group title="Topics" count={topics.length} more={topics.length > FEW_TOPICS ? `See all ${topics.length}` : null} onMore={seeAll("topics")}>
            <TopicGrid topics={topics.slice(0, FEW_TOPICS)} here={here} onOpen={(a) => open({ kind: "topic", key: a.key })} />
          </Group>
          {allPaths.length > 0 && <Group title="Paths" count={allPaths.length} rows={allPaths.slice(0, FEW_PATHS).map((p) => pathRow(p))} more={allPaths.length > FEW_PATHS ? `See all ${allPaths.length}` : null} onMore={seeAll("paths")} />}
        </>
      );
    } else if (type === "all") {
      list = total ? (
        <>
          {found.topics.length > 0 && <Group title="Topics" count={found.topics.length} rows={found.topics.slice(0, FEW_FOUND).map(topicRow)} more={found.topics.length > FEW_FOUND ? `See all ${found.topics.length}` : null} onMore={seeAll("topics")} />}
          {found.paths.length > 0 && <Group title="Paths" count={found.paths.length} rows={found.paths.slice(0, FEW_FOUND).map((p) => pathRow(p))} more={found.paths.length > FEW_FOUND ? `See all ${found.paths.length}` : null} onMore={seeAll("paths")} />}
          {found.sets.length > 0 && <Group title="Study sets" count={found.sets.length} rows={found.sets.slice(0, FEW_FOUND).map((s) => setRow(s))} more={found.sets.length > FEW_FOUND ? `See all ${found.sets.length}` : null} onMore={seeAll("sets")} />}
        </>
      ) : (
        <Nothing query={query} />
      );
    } else if (!found[type].length) {
      list = needle ? <Nothing query={query} /> : <p className="py-6 text-center text-sm text-ink/50">No {TYPES[type].toLowerCase()} yet.</p>;
    } else if (type === "topics") {
      // Grouped by subject, yours first.
      const subjects = [...new Set(found.topics.map((a) => a.subject))].sort((x, y) => Number(y === here.subject) - Number(x === here.subject) || x.localeCompare(y));
      list = subjects.map((subject) => (
        <Group key={subject} title={subject} count={found.topics.filter((a) => a.subject === subject).length}>
          <TopicGrid topics={found.topics.filter((a) => a.subject === subject)} here={here} onOpen={(a) => open({ kind: "topic", key: a.key })} />
        </Group>
      ));
    } else if (type === "paths") {
      list = <Group title="Paths" count={found.paths.length} rows={found.paths.map((p) => pathRow(p))} />;
    } else {
      // Grouped by topic, in the topics' order.
      list = topics
        .filter((a) => found.sets.some((s) => s.arena.key === a.key))
        .map((a) => {
          const inTopic = found.sets.filter((s) => s.arena.key === a.key);
          return <Group key={a.key} title={`In ${a.topic}`} count={inTopic.length} rows={inTopic.map((s) => setRow(s, { inside: true }))} />;
        });
    }
    body = (
      <>
        <h3 ref={opened} tabIndex={-1} className="sr-only">
          All topics and paths
        </h3>
        <SearchInput label="Search topics, paths and study sets" value={query} onChange={setQuery} />
        <Segmented
          label="Show"
          wrap
          className="mt-2"
          items={(Object.keys(TYPES) as Type[]).map((t) => ({ value: t, label: t === "all" ? (needle ? `All ${total}` : TYPES.all) : `${TYPES[t]} ${found[t].length}` }))}
          value={type}
          onChange={setType}
        />
        {list}
      </>
    );
  }

  return (
    <Dialog title="Questions from" eyebrow="What your opponents ask you in a match" onClose={onClose} wide>
      {view && (
        <button type="button" className="mb-3 flex items-center gap-1 text-sm font-semibold text-brand hover:underline" onClick={back}>
          <Icon name="chevronLeft" className="size-4" /> {parent ? nameOf(parent) : "All topics and paths"}
        </button>
      )}
      {body}
    </Dialog>
  );
}

// A topic or a path, opened: what it is, and a search inside it.
function Opened({
  headingRef,
  mark,
  icon,
  title,
  note,
  trophies,
  query,
  setQuery,
  searchLabel,
}: {
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  mark?: string;
  icon?: IconName;
  title: string;
  note: string;
  trophies?: number;
  query: string;
  setQuery: (q: string) => void;
  searchLabel: string;
}) {
  return (
    <>
      <div className="mb-3 flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand/10 font-display font-semibold text-brand" aria-hidden="true">
          {mark ?? (icon && <Icon name={icon} className="size-5" />)}
        </span>
        <div className="min-w-0 flex-1">
          <h3 ref={headingRef} tabIndex={-1} className="truncate font-semibold outline-none">
            {title}
          </h3>
          <p className="text-xs text-ink/55">{note}</p>
        </div>
        {(trophies ?? 0) > 0 && (
          <Chip tone="bell">
            <Icon name="trophy" className="size-3" /> {trophies}
          </Chip>
        )}
      </div>
      <SearchInput label={searchLabel} value={query} onChange={setQuery} />
    </>
  );
}

// A heading with its count (and "See all" when there's more), then rows or cards.
function Group({ title, count, rows, more, onMore, children }: { title: string; count: number; rows?: Row[]; more?: string | null; onMore?: () => void; children?: React.ReactNode }) {
  return (
    <section className="mt-4">
      <h4 className="mb-1.5 flex items-center justify-between gap-2 text-xs font-semibold text-ink/50">
        <span>{`${title}, ${count}`}</span>
        {more && (
          <button type="button" className="font-semibold text-brand hover:underline" onClick={onMore}>
            {more}
          </button>
        )}
      </h4>
      {children ?? <Rows rows={rows ?? []} />}
    </section>
  );
}

function Rows({ rows, className }: { rows: Row[]; className?: string }) {
  return (
    <ul className={cx("space-y-1.5", className)}>
      {rows.map((r) => (
        <li key={r.key}>
          <button
            type="button"
            onClick={r.drill ?? r.pick}
            disabled={r.off}
            aria-pressed={r.drill ? undefined : Boolean(r.on)}
            className={cx(
              "flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50",
              r.on ? "border-brand bg-brand/5" : "border-ink/10 enabled:hover:border-brand/40",
            )}
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand/10 text-xs font-bold text-brand" aria-hidden="true">
              {r.mark ?? (r.icon && <Icon name={r.icon} className="size-4" />)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{r.label}</span>
              <span className="block text-xs text-ink/55">{r.note}</span>
            </span>
            {(r.trophies ?? 0) > 0 && (
              <Chip tone="bell">
                <Icon name="trophy" className="size-3" /> {r.trophies}
              </Chip>
            )}
            {r.on && <Icon name="check" className="size-4 shrink-0 text-brand" />}
            {r.drill && <Icon name="chevronRight" className="size-4 shrink-0 text-ink/35" />}
          </button>
        </li>
      ))}
    </ul>
  );
}

const Nothing = ({ query }: { query: string }) => <p className="py-6 text-center text-sm text-ink/50">{`Nothing matches “${query}”.`}</p>;

function TopicGrid({ topics, here, onOpen }: { topics: StadiumArena[]; here: StadiumArena; onOpen: (a: StadiumArena) => void }) {
  return (
    <ul className="grid grid-cols-2 gap-2">
      {topics.map((a) => (
        <li key={a.key}>
          <button
            type="button"
            onClick={() => onOpen(a)}
            className={cx("flex h-full w-full flex-col gap-2 rounded-2xl border p-3 text-left transition-colors hover:border-brand/40", a.key === here.key ? "border-brand bg-brand/5" : "border-ink/10 bg-surface")}
          >
            <span className="flex items-center justify-between gap-2">
              <span className="grid size-9 place-items-center rounded-xl bg-brand/10 font-display font-semibold text-brand" aria-hidden="true">
                {initials(a.topic)}
              </span>
              {a.key === here.key ? (
                <span className="rounded-full bg-brand/10 px-1.5 py-0.5 text-[10px] font-bold text-brand">Now</span>
              ) : (
                a.trophies > 0 && (
                  <Chip tone="bell">
                    <Icon name="trophy" className="size-3" /> {a.trophies}
                  </Chip>
                )
              )}
            </span>
            <span className="min-w-0">
              <span className="block truncate font-semibold">{a.topic}</span>
              <span className="block text-xs text-ink/55">{a.subject}</span>
            </span>
            <span className="mt-auto flex items-center justify-between gap-1 text-xs text-ink/55">
              <span className="min-w-0 truncate">{status(a)}</span>
              <Icon name="chevronRight" className="size-4 shrink-0 text-ink/35" />
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
