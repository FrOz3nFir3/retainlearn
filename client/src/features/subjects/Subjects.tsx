// Every subject (/subjects): search, 12 a page, each subject's counts and topics, and a new subject (opened at once
// from the campus's "Add a subject": ?add=1). A signed-in player also sees which are on their campus, and can put one
// there. The search finds a subject by a topic too ("python" finds Programming): its card opens on that topic, and puts
// the subject on your campus with it. The search and the page are in the address, so a search can be shared and the
// back button comes back to it. With its first page, a search lists the study sets it finds by name too, each opening its classroom.
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { SUBJECT_NAME_MAX, SubjectName, daysSince, largestFirst } from "@retainlearn/core";
import type { FoundStudySet, SubjectListing, When } from "@retainlearn/core";
import { useSession } from "#app/session.ts";
import { Button, buttonClass } from "#components/ui/Button.tsx";
import { cardClass, cardLinkClass } from "#components/ui/Card.tsx";
import { Chip } from "#components/ui/Chip.tsx";
import { Empty } from "#components/ui/Empty.tsx";
import { Field, inputClass, schemaRule, useFieldErrors } from "#components/ui/Field.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { Page } from "#components/ui/Page.tsx";
import { Pager, usePageHeading } from "#components/ui/Pager.tsx";
import { SearchInput } from "#components/ui/SearchInput.tsx";
import { useCampus, useToday } from "#features/campus/campusApi.ts";
import { pennantOf, subjectPath } from "#features/campus/subjects.ts";
import { setPath } from "#features/classes/modes.ts";
import { useAddressSearch } from "#hooks/useAddressSearch.ts";
import { cx } from "#utils/cx.ts";
import { browserTimeZone, daysAgoInWords, plural } from "#utils/format.ts";
import { problemOf } from "#api/problem.ts";
import { useWorld } from "#features/campus/view.ts";
import { useAddSubjectMutation, useGetSubjectsQuery } from "./subjectsApi.ts";
import { DirectoryTabs } from "./DirectoryTabs.tsx";
import { TopicChip } from "./TopicChip.tsx";
import { DIRECTORY_DESCRIPTION, DIRECTORY_TITLE, DirectorySkeleton, LIST_HEADING, NEW_SUBJECT_FORM, SEARCH_BOX, SUBJECTS_GRID, TOOLBAR } from "./SubjectsSkeleton.tsx";

const NEW_SUBJECT = "new-subject";

// The directory's address for a search and a page: no search and page 1 are left out.
function directoryParams(search: string, page: number): URLSearchParams {
  const params = new URLSearchParams();
  if (search) params.set("search", search);
  if (page > 1) params.set("page", String(page));
  return params;
}
const directoryHref = (search: string, page: number): string => {
  const query = directoryParams(search, page).toString();
  return query ? `/subjects?${query}` : "/subjects";
};

type Notice = { tone: "done" | "failed"; text: string };

export default function Subjects() {
  const [params, setParams] = useSearchParams();
  const search = (params.get("search") ?? "").trim();
  const page = Math.min(10_000, Math.max(1, Math.floor(Number(params.get("page"))) || 1));
  const list = useGetSubjectsQuery({ search, page });
  const session = useSession();
  const signedIn = session === "in";
  // In 3D, the subjects list is a panel over the campus.
  const world = useWorld();
  const overWorld = world.shown && world.view.kind === "directory";
  const campus = useCampus(!signedIn);
  const when = useToday();
  const [addSubject] = useAddSubjectMutation();
  const [adding, setAdding] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  // The campus's "Add a subject" (?add=1) opens the page with the New subject form open, its name to type; the flag
  // then leaves the address, so going back to the page, or reloading it, doesn't open the form again.
  const addAsked = params.get("add") === "1";
  const [newOpen, setNewOpen] = useState(addAsked);
  const [newName, setNewName] = useState("");
  useEffect(() => {
    if (!addAsked) return;
    setNewOpen(true);
    setParams(
      (now) => {
        const next = new URLSearchParams(now);
        next.delete("add");
        return next;
      },
      { replace: true },
    );
  }, [addAsked, setParams]);
  const heading = usePageHeading(page);

  const [typed, setTyped] = useAddressSearch(search, (text) => setParams(directoryParams(text, 1), { replace: true }));

  const onCampus = signedIn && campus.data ? new Set(campus.data.subjects.map((s) => s.category)) : null;
  // topic: the one the search found, studied alone there; else all of them.
  const add = async (name: string, topic: string | null) => {
    setAdding(name);
    setNotice(null);
    try {
      const added = await addSubject({ name, tz: browserTimeZone(), ...(topic ? { topics: [topic] } : {}) }).unwrap();
      setNotice({ tone: "done", text: topic ? `${added.name} is on your campus now: you study ${topic} there.` : `${added.name} is on your campus now.` });
    } catch (error) {
      setNotice({ tone: "failed", text: problemOf(error, `${name} wasn't added. Check your connection, then try again.`) });
    } finally {
      setAdding(null);
    }
  };
  const openNew = (name = "") => {
    setNewName(name);
    setNewOpen(true);
  };

  const data = list.data;
  return (
    <Page title={DIRECTORY_TITLE.title} eyebrow={DIRECTORY_TITLE.eyebrow} back={overWorld ? "/" : false} description={DIRECTORY_DESCRIPTION} panel={overWorld ? "side" : undefined}>
      <DirectoryTabs />
      <div className={TOOLBAR}>
        <search className={SEARCH_BOX}>
          <form
            action="/subjects"
            method="get"
            onSubmit={(e) => {
              e.preventDefault();
              setParams(directoryParams(typed.trim(), 1), { replace: true });
              (e.currentTarget.elements.namedItem("search") as HTMLInputElement | null)?.blur(); // the phone's keyboard goes
            }}
          >
            <SearchInput name="search" label="Search subjects and study sets" placeholder="Subjects and study sets" value={typed} onChange={setTyped} maxLength={100} />
          </form>
        </search>
        <Button tone="primary" icon="plus" aria-expanded={newOpen} aria-controls={NEW_SUBJECT} onClick={() => (newOpen ? setNewOpen(false) : openNew())}>
          New subject
        </Button>
      </div>
      {newOpen && <NewSubject key={newName} id={NEW_SUBJECT} initial={newName} signedIn={signedIn} />}
      <div role="status" className="mt-3 empty:hidden">
        {notice && <p className={notice.tone === "done" ? "rounded-2xl bg-mint-wash px-3.5 py-2.5 text-sm text-mint-ink" : "rounded-2xl bg-rose-wash px-3.5 py-2.5 text-sm text-rose-ink"}>{notice.text}</p>}
      </div>

      {list.isError && !data ? (
        <div className="mt-6">
          <Empty icon="layers" title="The subjects didn't load" body="Check your connection, then try again." action={<Button tone="primary" onClick={() => void list.refetch()}>Try again</Button>} />
        </div>
      ) : !data ? (
        <DirectorySkeleton />
      ) : (
        <>
          <section aria-labelledby="subjects-list" className="mt-6">
            <h2 id="subjects-list" ref={heading} tabIndex={-1} className={LIST_HEADING}>
              {search ? `Subjects matching “${search}”` : "All subjects"}
              {!list.isFetching && <span className="text-sm font-normal text-ink/65 tabular-nums">{data.total.toLocaleString("en")}</span>}
            </h2>
            <p role="status" className="sr-only">
              {search && !list.isFetching ? `${plural(data.total, "subject")}${data.setsTotal ? ` and ${plural(data.setsTotal, "study set")}` : ""} found` : ""}
            </p>
            {data.subjects.length > 0 ? (
              <ul aria-busy={list.isFetching} className={cx(SUBJECTS_GRID, "transition-opacity", list.isFetching && "opacity-60")}>
                {data.subjects.map((subject) => (
                  <li key={subject.name}>
                    <SubjectCard
                      subject={subject}
                      when={when}
                      onCampus={onCampus ? onCampus.has(subject.name) : null}
                      adding={adding === subject.name}
                      onAdd={() => void add(subject.name, subject.found)}
                    />
                  </li>
                ))}
              </ul>
            ) : search && data.sets.length ? (
              <p className="text-sm text-ink/65">{`No subject matches “${search}”.`}</p>
            ) : search ? (
              <Empty
                icon="search"
                title={`Nothing matches “${search}”`}
                body="Check the spelling, or start it as a new subject."
                action={
                  <Button tone="primary" icon="plus" onClick={() => openNew(search)}>
                    {`New subject “${search}”`}
                  </Button>
                }
              />
            ) : data.total > 0 ? (
              <Empty icon="layers" title="This page is past the end" body={`There are ${plural(data.pages, "page")} of subjects.`} action={<Link to={directoryHref(search, data.pages)} className={buttonClass("primary")}>Go to the last page</Link>} />
            ) : (
              <Empty icon="building" title="No subjects yet" body="Start the first: it becomes a building on your campus, with study sets inside." action={<Button tone="primary" icon="plus" onClick={() => openNew()}>New subject</Button>} />
            )}
            <Pager page={page} pages={data.pages} href={(p) => directoryHref(search, p)} label="Pages of subjects" />
          </section>
          {data.sets.length > 0 && <FoundSets search={search} sets={data.sets} total={data.setsTotal} busy={list.isFetching} />}
        </>
      )}
    </Page>
  );
}

// The study sets a search finds by name (with its first page): the ones updated most recently, each linking to its
// classroom, with its subject and topic and what it holds, and how many there are in all.
function FoundSets({ search, sets, total, busy }: { search: string; sets: FoundStudySet[]; total: number; busy: boolean }) {
  return (
    <section aria-labelledby="sets-found" className="mt-8">
      <h2 id="sets-found" className={LIST_HEADING}>
        {`Study sets matching “${search}”`}
        <span className="text-sm font-normal text-ink/65 tabular-nums">{total.toLocaleString("en")}</span>
      </h2>
      <ul aria-busy={busy} className={cx("panel divide-y divide-ink/7 bg-surface p-1 transition-opacity", busy && "opacity-60")}>
        {sets.map((set) => (
          <li key={set._id}>
            <Link to={setPath(set._id)} className="flex items-center gap-2.5 rounded-xl px-2 py-2 hover:bg-ink/3 focus-visible:outline-2 focus-visible:outline-brand-ink">
              <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-brand/8 text-brand-ink">
                <Icon name="layers" className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-medium text-pretty">{set.subtopic}</span>
                <span className="mt-0.5 block truncate text-[11px] text-ink/65">{`${set.subject} · ${set.topic} · ${plural(set.flashcards, "flashcard")}, ${plural(set.questions, "question")}`}</span>
              </span>
              <Icon name="chevronRight" className="size-4 shrink-0 text-ink/30" />
            </Link>
          </li>
        ))}
      </ul>
      {total > sets.length && <p className="mt-2 text-xs text-ink/65">{`The ${sets.length} updated most recently of ${total.toLocaleString("en")}: add a word to narrow it down.`}</p>}
    </section>
  );
}

// A subject (guide: card): its name links to its page, over the whole card (on the topic the search found, when it
// found one); its pennant colour is the one it has on the campus. With two or more topics, links to the biggest few
// with their sets (the one found first, marked), and how many more there are: a subject can have any number of them.
// onCampus: whether it's on your campus, or null when signed out.
const CARD_TOPICS = 4;
function SubjectCard({ subject, when, onCampus, adding, onAdd }: { subject: SubjectListing; when: When; onCampus: boolean | null; adding: boolean; onAdd: () => void }) {
  const empty = subject.flashcards === 0 && subject.questions === 0;
  const onTopic = (topic: string) => `${subjectPath(subject.name)}?topic=${encodeURIComponent(topic)}`;
  const found = subject.topics.find((t) => t.name === subject.found);
  const chips = [...(found ? [found] : []), ...largestFirst(subject.topics).filter((t) => t !== found)].slice(0, CARD_TOPICS);
  const more = subject.topics.length - chips.length;
  return (
    <article className={cardClass}>
      <header className="flex items-center gap-2">
        <span aria-hidden="true" className="h-7 w-1.5 shrink-0 rounded-full" style={{ background: pennantOf(subject.name) }} />
        <h3 className="min-w-0 flex-1 font-display text-lg font-semibold text-balance">
          <Link to={subject.found ? onTopic(subject.found) : subjectPath(subject.name)} data-card-link className={cardLinkClass}>
            {subject.name}
          </Link>
        </h3>
      </header>
      <p className="mt-1 text-xs text-ink/65">{`${plural(subject.sets, "study set")}, ${plural(subject.flashcards, "flashcard")}, ${plural(subject.questions, "question")}`}</p>
      {subject.updatedAt && <p className="text-xs text-ink/65">{`Updated ${daysAgoInWords(daysSince(subject.updatedAt, when))}`}</p>}
      {subject.topics.length >= 2 && (
        <ul aria-label={`Topics in ${subject.name}`} className="mt-2 flex flex-wrap items-center gap-1.5">
          {chips.map((t) => (
            <li key={t.name}>
              <TopicChip topic={t} to={onTopic(t.name)} found={t === found} className="relative z-1" />
            </li>
          ))}
          {more > 0 && <li className="text-[11px] text-ink/65">{`+${more} more`}</li>}
        </ul>
      )}
      {(empty || onCampus != null) && (
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-3">
          {empty && <Chip tone="orange">Needs content</Chip>}
          {onCampus === true && (
            <Chip tone="mint">
              <Icon name="check" className="size-3" /> On your campus
            </Chip>
          )}
          {onCampus === false && (
            <Button size="sm" icon="plus" className="relative z-1" disabled={adding} onClick={onAdd}>
              {adding ? "Adding…" : subject.found ? `Add ${subject.found}` : "Add to campus"}
            </Button>
          )}
        </div>
      )}
    </article>
  );
}

// "New subject": its name, checked as you leave the field and on submit by the same rule the server uses. Created, it
// goes on your campus and its page opens, ready for its first study set. Signed out, the way to sign in instead.
function NewSubject({ id, initial, signedIn }: { id: string; initial: string; signedIn: boolean }) {
  const navigate = useNavigate();
  const [addSubject, { isLoading }] = useAddSubjectMutation();
  const form = useFieldErrors({ name: schemaRule(SubjectName) });
  if (!signedIn) {
    return (
      <div id={id} className={NEW_SUBJECT_FORM.signInBox}>
        <p className={NEW_SUBJECT_FORM.signInText}>{NEW_SUBJECT_FORM.signIn}</p>
        <Link to="/sign-in" state={{ returnTo: "/subjects" }} className={buttonClass("primary", "sm")}>
          Sign in
        </Link>
      </div>
    );
  }
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formElement = e.currentTarget;
    if (!form.check(formElement)) return;
    const name = String(new FormData(formElement).get("name") ?? "");
    try {
      const added = await addSubject({ name, tz: browserTimeZone() }).unwrap();
      navigate(subjectPath(added.name));
    } catch (error) {
      form.setError("name", problemOf(error, "The subject wasn't created. Check your connection, then try again."));
      (formElement.elements.namedItem("name") as HTMLInputElement | null)?.focus();
    }
  };
  return (
    <form id={id} noValidate onSubmit={(e) => void submit(e)} className={NEW_SUBJECT_FORM.box}>
      <Field label={NEW_SUBJECT_FORM.label} hint={NEW_SUBJECT_FORM.hint} error={form.errors.name}>
        {({ id: inputId, describedBy }) => (
          <div className={NEW_SUBJECT_FORM.row}>
            <input
              id={inputId}
              aria-describedby={describedBy}
              {...form.field("name")}
              defaultValue={initial}
              required
              maxLength={SUBJECT_NAME_MAX}
              autoComplete="off"
              enterKeyHint="go"
              placeholder={NEW_SUBJECT_FORM.example}
              // Opened by "New subject" (or the campus's "Add a subject"), to type its name straight away.
              autoFocus
              className={cx(inputClass, NEW_SUBJECT_FORM.input)}
            />
            <Button type="submit" tone="primary" disabled={isLoading}>
              {isLoading ? "Creating…" : "Create subject"}
            </Button>
          </div>
        )}
      </Field>
    </form>
  );
}
