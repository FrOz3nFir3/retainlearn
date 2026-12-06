// The editor's calls (PLAN 14.14 point 7): the set comes from GET /api/study-sets/:id (the classroom's call); the rest
// is under /api/study-sets/:id:
// - changes: one of its editors' saves (its reviewers, the author among them), applied as one write;
// - suggestions: everyone else's one open suggestion (suggestions/mine, sent or withdrawn), and a reviewer's decision
//   on one, change by change;
// - history, and undoing a save from it; reviewers, and the people search to add one.
// A save, an accepted suggestion or an undo changes the set: it, its history and the pages that count or show its
// items (subjects, the campus, the report card, profiles, the stadium, paths) are out of date.
import type {
  ReviewerSearchResult,
  ReviewersAddBody,
  StudySetHistoryPage,
  StudySetReviewers,
  StudySetSaveBody,
  StudySetSaved,
  StudySetSuggestBody,
  StudySetSuggestions,
  SuggestionReviewBody,
  SuggestionReviewed,
  SuggestionSent,
  SuggestionView,
} from "@retainlearn/core";
import { classroomApi } from "#features/classroom/classroomApi.ts";

export type Reviewer = StudySetReviewers["reviewers"][number];

const CONTENT_TAGS = ["Subjects", "Subject", "Campus", "ReportCard", "AuthoredSets", "Profile", "Stadium", "PlayerCards", "Path", "Paths"] as const;
const changed = (setId: string) => [{ type: "StudySet" as const, id: setId }, { type: "History" as const, id: setId }, ...CONTENT_TAGS];

export const editorApi = classroomApi.enhanceEndpoints({ addTagTypes: ["Suggestions", "Reviewers", "History", ...CONTENT_TAGS] }).injectEndpoints({
  endpoints: (build) => ({
    // Every open suggestion for the set's reviewers; your own (open, or decided until it goes) for anyone else.
    getSuggestions: build.query<SuggestionView[], string>({
      query: (setId) => `/study-sets/${setId}/suggestions`,
      transformResponse: (body: StudySetSuggestions) => body.suggestions,
      providesTags: (_list, _error, setId) => [{ type: "Suggestions", id: setId }],
    }),
    // Only the set's reviewers may see the list (anyone else is refused): the editor asks for it only when your progress
    // says you review the set.
    getReviewers: build.query<Reviewer[], string>({
      query: (setId) => `/study-sets/${setId}/reviewers`,
      transformResponse: (body: StudySetReviewers) => body.reviewers,
      providesTags: (_list, _error, setId) => [{ type: "Reviewers", id: setId }],
    }),
    findPeople: build.query<ReviewerSearchResult, { setId: string; search: string }>({
      query: ({ setId, search }) => ({ url: `/study-sets/${setId}/reviewers/search`, params: { search, page: 1 } }),
    }),
    // Newest first, a page at a time: each page asks for the entries before the last one it has.
    getHistory: build.infiniteQuery<StudySetHistoryPage, { setId: string; search: string }, string | null>({
      infiniteQueryOptions: {
        initialPageParam: null,
        getNextPageParam: (last) => (last.more ? (last.entries.at(-1)?.at ?? undefined) : undefined),
      },
      query: ({ queryArg, pageParam }) => ({ url: `/study-sets/${queryArg.setId}/history`, params: { search: queryArg.search, ...(pageParam ? { before: pageParam } : {}) } }),
      providesTags: (_pages, _error, { setId }) => [{ type: "History", id: setId }],
    }),

    saveChanges: build.mutation<StudySetSaved, StudySetSaveBody & { setId: string }>({
      query: ({ setId, ...body }) => ({ url: `/study-sets/${setId}/changes`, method: "POST", body }),
      // The editor reads the set again itself after a save (useDraft), so it isn't invalidated here: one read, not two.
      invalidatesTags: (saved, error, { setId }) => (error || !saved?.applied ? [] : changed(setId).filter((tag) => typeof tag === "string" || tag.type !== "StudySet")),
    }),
    sendSuggestion: build.mutation<SuggestionSent, StudySetSuggestBody & { setId: string }>({
      query: ({ setId, ...body }) => ({ url: `/study-sets/${setId}/suggestions/mine`, method: "PUT", body }),
      invalidatesTags: (_sent, error, { setId }) => (error ? [] : [{ type: "Suggestions", id: setId }]),
    }),
    withdrawSuggestion: build.mutation<void, string>({
      query: (setId) => ({ url: `/study-sets/${setId}/suggestions/mine`, method: "DELETE" }),
      invalidatesTags: (_done, error, setId) => (error ? [] : [{ type: "Suggestions", id: setId }]),
    }),
    reviewSuggestion: build.mutation<SuggestionReviewed, SuggestionReviewBody & { setId: string; suggestionId: string }>({
      query: ({ setId, suggestionId, ...body }) => ({ url: `/study-sets/${setId}/suggestions/${suggestionId}/review`, method: "POST", body }),
      invalidatesTags: (reviewed, error, { setId }) => (error ? [] : [{ type: "Suggestions", id: setId }, ...(reviewed?.applied ? changed(setId) : [])]),
    }),
    undoSave: build.mutation<StudySetSaved, { setId: string; entryId: string }>({
      query: ({ setId, entryId }) => ({ url: `/study-sets/${setId}/history/${entryId}/undo`, method: "POST" }),
      // An undo that clashed with every change applies nothing, but the entry counts as undone.
      invalidatesTags: (undone, error, { setId }) => (error ? [] : undone?.applied ? changed(setId) : [{ type: "History", id: setId }]),
    }),

    addReviewer: build.mutation<Reviewer[], { setId: string; username: string }>({
      query: ({ setId, username }) => ({ url: `/study-sets/${setId}/reviewers`, method: "POST", body: { usernames: [username] } satisfies ReviewersAddBody }),
      transformResponse: (body: StudySetReviewers) => body.reviewers,
      // Who reviews the set changed: its count (the set's content) and whether you do (your progress) too.
      invalidatesTags: (_list, error, { setId }) => (error ? [] : [{ type: "Reviewers", id: setId }, { type: "Progress", id: setId }, { type: "StudySet", id: setId }]),
    }),
    removeReviewer: build.mutation<Reviewer[], { setId: string; username: string }>({
      query: ({ setId, username }) => ({ url: `/study-sets/${setId}/reviewers/${encodeURIComponent(username)}`, method: "DELETE" }),
      transformResponse: (body: StudySetReviewers) => body.reviewers,
      invalidatesTags: (_list, error, { setId }) => (error ? [] : [{ type: "Reviewers", id: setId }, { type: "Progress", id: setId }, { type: "StudySet", id: setId }]),
    }),
  }),
});

export const {
  useGetSuggestionsQuery,
  useGetReviewersQuery,
  useFindPeopleQuery,
  useGetHistoryInfiniteQuery,
  useSaveChangesMutation,
  useSendSuggestionMutation,
  useWithdrawSuggestionMutation,
  useReviewSuggestionMutation,
  useUndoSaveMutation,
  useAddReviewerMutation,
  useRemoveReviewerMutation,
} = editorApi;
