// The subjects: every subject a page at a time, one subject's study sets, what in a subject has the words searched for,
// a new study set, and a subject put on your campus, its topics changed, or taken off. The lists and the search are
// public and change only when a set is made (or edited), so they're kept five minutes after their last use, and a new
// set marks its subject, the lists and its author's profile out of date. Putting a subject on your campus, or changing
// the topics you study there, marks the campus and the report card (its count of subjects) out of date.
import { subjectName } from "@retainlearn/core";
import type { AddSubjectBody, AddedSubject, NewStudySetBody, StudySetMade, Subject, SubjectSearch, SubjectsPage } from "@retainlearn/core";
import { apiSlice } from "#api/apiSlice.ts";

export const subjectsApi = apiSlice.enhanceEndpoints({ addTagTypes: ["Subjects", "Subject", "Campus", "ReportCard", "Profile", "AuthoredSets"] }).injectEndpoints({
  endpoints: (build) => ({
    getSubjects: build.query<SubjectsPage, { search: string; page: number }>({
      query: ({ search, page }) => ({ url: "/subjects", params: search ? { search, page } : { page } }),
      providesTags: ["Subjects"],
      keepUnusedDataFor: 300,
    }),
    // By the name in the address; tagged with the name as it's kept, which a new set in it gives.
    getSubject: build.query<Subject, string>({
      query: (name) => `/subjects/${encodeURIComponent(name)}`,
      providesTags: (subject, _error, name) => [{ type: "Subject", id: subject?.name ?? name }],
      keepUnusedDataFor: 300,
    }),
    // What in a subject has every word of q (in one topic's sets, when one is picked); out of date with the subject.
    searchSubject: build.query<SubjectSearch, { name: string; q: string; topic: string | null }>({
      query: ({ name, q, topic }) => ({ url: `/subjects/${encodeURIComponent(name)}/search`, params: topic ? { q, topic } : { q } }),
      providesTags: (_found, _error, { name }) => [{ type: "Subject", id: subjectName(name) }],
      keepUnusedDataFor: 300,
    }),
    createStudySet: build.mutation<StudySetMade, NewStudySetBody>({
      query: (body) => ({ url: "/study-sets", method: "POST", body }),
      invalidatesTags: (_set, error, body) => (error ? [] : ["Subjects", { type: "Subject", id: subjectName(body.category) }, "Profile", "AuthoredSets"]),
    }),
    // topics: the ones you'll study there (left out: all of them).
    addSubject: build.mutation<AddedSubject, AddSubjectBody & { tz: string }>({
      query: ({ tz, ...body }) => ({ url: "/campus/subjects", method: "POST", params: { tz }, body }),
      invalidatesTags: (_added, error) => (error ? [] : ["Campus", "ReportCard"]),
    }),
    // The topics you study in a subject on your campus (null: all of them).
    studyTopics: build.mutation<AddedSubject, { name: string; topics: string[] | null; tz: string }>({
      query: ({ name, topics, tz }) => ({ url: `/campus/subjects/${encodeURIComponent(name)}`, method: "PATCH", params: { tz }, body: { topics } }),
      invalidatesTags: (_changed, error) => (error ? [] : ["Campus", "ReportCard"]),
    }),
    removeSubject: build.mutation<void, string>({
      query: (name) => ({ url: `/campus/subjects/${encodeURIComponent(name)}`, method: "DELETE" }),
      invalidatesTags: (_removed, error) => (error ? [] : ["Campus", "ReportCard"]),
    }),
  }),
});

export const { useGetSubjectsQuery, useGetSubjectQuery, useSearchSubjectQuery, useCreateStudySetMutation, useAddSubjectMutation, useStudyTopicsMutation, useRemoveSubjectMutation } = subjectsApi;
