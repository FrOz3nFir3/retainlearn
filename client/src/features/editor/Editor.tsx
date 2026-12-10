// A study set's editor (/study-sets/:id/edit; PLAN 14.14): its flashcards, its quiz questions, suggestions, its
// reviewers and its history, as tabs (?view=), with the set's details behind a button (?details=open opens them: the
// classroom's "Edit details" links here). What you change waits on this device, marked, until the bar at the bottom
// saves it (the set's reviewers, its author among them) or sends it as your one suggestion (anyone else signed in); a
// guest can look. Someone else's save meanwhile is applied under your changes, and what clashes waits at the top. While
// the set, who you are and your suggestion load, its skeleton.
import { useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import type { StudySetContent, SuggestionView } from "@retainlearn/core";
import { useMyUsername } from "#app/hooks.ts";
import { useSession } from "#app/session.ts";
import { Button, buttonClass } from "#components/ui/Button.tsx";
import { Confirm } from "#components/ui/Confirm.tsx";
import { Empty } from "#components/ui/Empty.tsx";
import { Page } from "#components/ui/Page.tsx";
import { TabPanel, Tabs, useTabsId } from "#components/ui/Tabs.tsx";
import type { TabItem } from "#components/ui/Tabs.tsx";
import { useGetProgressQuery, useGetStudySetQuery } from "#features/classroom/classroomApi.ts";
import { setPath } from "#features/classes/modes.ts";
import { plural } from "#utils/format.ts";
import { ChangesBar, ChangesDialog, DiscardConfirm, ReturnNote, SuggestDialog, WaitingNote, WithdrawConfirm } from "./Changes.tsx";
import { ClashList } from "./ClashList.tsx";
import { DetailsDialog } from "./DetailsDialog.tsx";
import { detailsOf, editDetails } from "./draft.ts";
import { EditorSkeleton, GuestNote, RoleNote } from "./EditorSkeleton.tsx";
import { FlashcardsTab } from "./FlashcardsTab.tsx";
import { HistoryTab } from "./HistoryTab.tsx";
import { QuestionsTab } from "./QuestionsTab.tsx";
import { ReviewersTab } from "./ReviewersTab.tsx";
import { SuggestionsTab } from "./SuggestionsTab.tsx";
import { useGetReviewersQuery, useGetSuggestionsQuery } from "./editorApi.ts";
import type { Reviewer } from "./editorApi.ts";
import { clip } from "./shared.ts";
import type { Access } from "./shared.ts";
import { useDraft } from "./useDraft.ts";

type View = "flashcards" | "questions" | "suggestions" | "reviewers" | "history";
type Open = "changes" | "suggest" | "discard" | "withdraw" | null;
const waiting = (s: SuggestionView) => s.status === "open" || s.status === "legacy";

export default function Editor() {
  const { id = "" } = useParams();
  const session = useSession();
  const signedIn = session === "in";
  // Read again when you come back to the tab: someone may have saved meanwhile (your changes are applied to it again).
  const set = useGetStudySetQuery(id, { refetchOnFocus: true });
  // Whether you're one of the set's reviewers, as your progress in it says; only they fetch the list (anyone else is
  // refused it).
  const progress = useGetProgressQuery(id, { skip: !signedIn });
  const reviewer = progress.data ? progress.data.reviewer === true : progress.isError ? false : null;
  const reviewers = useGetReviewersQuery(id, { skip: reviewer !== true });
  const access: Access | null =
    session === "out" ? "guest" : !signedIn || reviewer === null ? null : !reviewer ? "contributor" : reviewers.isSuccess ? "editor" : reviewers.isError ? "contributor" : null;
  const suggestions = useGetSuggestionsQuery(id, { skip: !access || access === "guest", refetchOnFocus: true });
  // Your open suggestion (anyone else's editor), which your changes start from: undefined until it's known.
  const mine = access !== "contributor" ? null : suggestions.data ? (suggestions.data.find((s) => s.mine && s.status === "open") ?? null) : suggestions.isError ? null : undefined;

  if (set.isError) {
    return (
      <Page title="Not found" back="/subjects">
        <Empty icon="x" title="This study set isn't here" body="It may have been deleted, or the link is wrong." action={<Link to="/subjects" className={buttonClass("primary")}>Find a set</Link>} />
      </Page>
    );
  }
  if (!set.data || !access || mine === undefined) return <EditorSkeleton />;
  return (
    <EditorView
      set={set.data}
      access={access}
      reviewers={reviewers.data ?? []}
      mine={mine}
      suggestions={suggestions.data}
      suggestionsFailed={suggestions.isError}
      retrySuggestions={() => void suggestions.refetch()}
      refetch={() => set.refetch().unwrap()}
    />
  );
}

type Props = {
  set: StudySetContent;
  access: Access;
  reviewers: Reviewer[];
  mine: SuggestionView | null;
  suggestions: SuggestionView[] | undefined;
  suggestionsFailed: boolean;
  retrySuggestions: () => void;
  refetch: () => Promise<StudySetContent>;
};

function EditorView({ set, access, reviewers, mine, suggestions, suggestionsFailed, retrySuggestions, refetch }: Props) {
  const location = useLocation();
  const navigate = useNavigate();
  const username = useMyUsername();
  const [params, setParams] = useSearchParams();
  const tabsId = useTabsId();
  const [open, setOpen] = useState<Open>(null);
  const leaving = useRef(false);
  const draft = useDraft({ set, access, username, mine, refetch });
  const role = access === "editor" ? "editor" : "contributor";
  const editor = access === "editor";

  // How many changes others' open suggestions make to each item, marked in the lists (the set's reviewers see them).
  const pending = useMemo(() => {
    const counts = new Map<string, number>();
    if (!editor) return counts;
    for (const s of suggestions ?? []) {
      if (s.mine || s.status !== "open") continue;
      for (const c of s.changes) if (c.status === "open" && "id" in c.change) counts.set(c.change.id, (counts.get(c.change.id) ?? 0) + 1);
    }
    return counts;
  }, [editor, suggestions]);
  const waitingCount = (suggestions ?? []).filter((s) => (editor ? !s.mine : s.mine) && waiting(s)).length;

  const tabs: TabItem<View>[] = [
    { value: "flashcards", label: "Flashcards", count: draft.draft.flashcards.length },
    { value: "questions", label: "Quiz questions", count: draft.draft.questions.length },
    ...(access !== "guest" ? [{ value: "suggestions" as const, label: "Suggestions", count: waitingCount }] : []),
    ...(editor ? [{ value: "reviewers" as const, label: "Reviewers", count: reviewers.length }] : []),
    { value: "history", label: "History" },
  ];
  const asked = params.get("view");
  const view = tabs.find((t) => t.value === asked)?.value ?? "flashcards";
  const pick = (next: View) =>
    setParams(
      (p) => {
        const out = new URLSearchParams(p);
        out.set("view", next);
        out.delete("flashcard"); // the questions' filter belongs to the link that set it, not the tab
        return out;
      },
      { replace: true },
    );
  // The details' dialog is in the address, so the classroom can link to it and Back closes it. Opened here, it's a step
  // of its own in the history, which closing goes back over: replacing it would leave this page in the history twice,
  // and Back would then seem to do nothing. Opened from a link, closing it replaces the address.
  const detailsOpen = access !== "guest" && params.get("details") === "open";
  const openedHere = (location.state as { details?: "here" } | null)?.details === "here";
  const showDetails = (show: boolean) => {
    if (!show && openedHere) return void navigate(-1);
    setParams(
      (p) => {
        const out = new URLSearchParams(p);
        if (show) out.set("details", "open");
        else out.delete("details");
        return out;
      },
      show ? { state: { details: "here" } } : { replace: true },
    );
  };

  return (
    <Page
      title={`Edit: ${clip(set.subtopic, 60)}`}
      eyebrow={`${set.topic} in ${set.category}`}
      headTitle={`Edit ${set.topic}: ${set.subtopic}`}
      back={setPath(set._id)}
      noindex
      width="max-w-4xl"
      actions={
        access !== "guest" && (
          <Button size="sm" icon="edit" onClick={() => showDetails(true)}>
            Details
            {draft.marks.details.length > 0 && (
              <>
                <span aria-hidden="true" className="size-2 rounded-full bg-bell" />
                <span className="sr-only">, changed</span>
              </>
            )}
          </Button>
        )
      }
    >
      <div className="space-y-4">
        {access === "guest" ? (
          <GuestNote>
            <Link to="/sign-in" state={{ returnTo: `${location.pathname}${location.search}` }} className={buttonClass("primary", "sm")}>
              Sign in
            </Link>
          </GuestNote>
        ) : (
          <RoleNote access={access} />
        )}
        {access !== "guest" && <ReturnNote draft={draft} role={role} onReview={() => setOpen("changes")} onDiscard={() => setOpen("discard")} />}
        {mine && <WaitingNote suggestion={mine} onView={() => pick("suggestions")} onWithdraw={() => setOpen("withdraw")} />}
        {access !== "guest" && <ClashList draft={draft} role={role} />}

        <Tabs label="Parts of the study set" tabs={tabs} value={view} onChange={pick} idBase={tabsId} />
        <TabPanel idBase={tabsId} value={view}>
          {view === "flashcards" && <FlashcardsTab draft={draft} access={access} eyebrow={set.subtopic} pending={pending} />}
          {view === "questions" && <QuestionsTab draft={draft} access={access} eyebrow={set.subtopic} pending={pending} />}
          {view === "suggestions" && access !== "guest" && (
            <SuggestionsTab
              setId={set._id}
              access={access}
              base={draft.base}
              suggestions={suggestions}
              failed={suggestionsFailed}
              onRetry={retrySuggestions}
              onWithdraw={() => setOpen("withdraw")}
            />
          )}
          {view === "reviewers" && <ReviewersTab setId={set._id} reviewers={reviewers} />}
          {view === "history" && <HistoryTab setId={set._id} editor={editor} base={draft.base} unsaved={draft.unsent.length} />}
        </TabPanel>

        {access !== "guest" && <ChangesBar draft={draft} role={role} suggestion={mine} onReview={() => setOpen("changes")} onDiscard={() => setOpen("discard")} onSuggest={() => setOpen("suggest")} />}
      </div>

      {detailsOpen && <DetailsDialog details={detailsOf(draft.draft)} eyebrow={set.subtopic} onClose={() => showDetails(false)} onDone={(fields) => draft.edit((d) => editDetails(d, fields))} />}
      {open === "changes" && <ChangesDialog draft={draft} role={role} onClose={() => setOpen(null)} />}
      {open === "suggest" && <SuggestDialog draft={draft} suggestion={mine} onClose={() => setOpen(null)} />}
      {open === "discard" && <DiscardConfirm draft={draft} role={role} suggestion={mine} onClose={() => setOpen(null)} />}
      {open === "withdraw" && mine && <WithdrawConfirm draft={draft} suggestion={mine} onClose={() => setOpen(null)} />}
      {draft.blocker.state === "blocked" && (
        <Confirm
          title="Leave without your changes?"
          tone="danger"
          confirmLabel="Leave"
          onConfirm={() => {
            leaving.current = true;
            draft.blocker.proceed?.();
          }}
          onClose={() => {
            // Confirm closes after Leave too: the way out mustn't be called off then.
            if (!leaving.current) draft.blocker.reset?.();
            leaving.current = false;
          }}
          body={
            <p>
              This browser can't keep your {plural(draft.unsent.length, "change")}, so leaving loses {draft.unsent.length === 1 ? "it" : "them"}. Stay to {editor ? "save them" : "send them as your suggestion"}{" "}
              first.
            </p>
          }
        />
      )}
    </Page>
  );
}
