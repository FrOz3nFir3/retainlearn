// The stadium (Phase 4): its page, your player cards, matches, the daily penalties and training (/api/stadium). A match,
// the penalties or training changes your campus (XP, the streak, the timetable's match period), your report card and
// your progress in the sets whose questions you answered, so each marks those out of date when it counts. A training
// session's cards hold still while it's on (fixed when it starts), so saving its answers doesn't fetch them again; nor
// the campus, which the session reads (to play in 3D or not): training marks it out of date once, as you leave
// (Training.tsx), not after every answer.
import type {
  MatchFinishBody,
  MatchKickoffBody,
  MatchResult,
  MatchStart,
  NewMatchBody,
  PenaltiesFinishBody,
  PenaltiesResult,
  PenaltiesTry,
  PenaltiesView,
  PlayerCardsPage,
  SaveTrainingBody,
  SavedTraining,
  StadiumHub,
  StadiumScopeBody,
  TrainingView,
} from "@retainlearn/core";
import { apiSlice } from "#api/apiSlice.ts";
import type { StadiumPlace } from "./addresses.ts";

const scope = ({ subject, topic, set, path }: StadiumPlace) => ({ subject, topic, ...(set ? { set } : {}), ...(path ? { path } : {}) });
// A match or the penalties, sent; keepalive: the browser finishes the request even if the page is closed meanwhile
// (sent as you leave, when the page is hidden).
type Finishing = { id: string; tz: string; keepalive?: boolean };
const counted = ["Stadium", "PlayerCards", "Campus", "ReportCard", "Progress"] as const;

export const stadiumApi = apiSlice.enhanceEndpoints({ addTagTypes: ["Stadium", "PlayerCards", "Penalties", "Training", "Campus", "ReportCard", "Progress"] }).injectEndpoints({
  endpoints: (build) => ({
    getStadium: build.query<StadiumHub, { tz: string; subject?: string | null; topic?: string | null }>({
      query: ({ tz, subject, topic }) => ({ url: "/stadium", params: { tz, ...(subject && topic ? { subject, topic } : {}) } }),
      providesTags: ["Stadium"],
    }),
    saveStadiumChoice: build.mutation<{ ok: true }, StadiumScopeBody & { tz: string }>({
      query: ({ tz, ...body }) => ({ url: "/stadium/choice", method: "PUT", params: { tz }, body }),
      invalidatesTags: (_saved, error) => (error ? [] : ["Stadium"]),
    }),
    getPlayerCards: build.query<PlayerCardsPage, StadiumPlace & { tz: string; search: string; show: string; page: number }>({
      query: ({ tz, search, show, page, ...place }) => ({
        url: "/stadium/cards",
        params: { tz, ...scope(place), ...(search ? { search } : {}), ...(show !== "all" ? { show } : {}), ...(page > 1 ? { page } : {}) },
      }),
      providesTags: ["PlayerCards"],
    }),
    startMatch: build.mutation<MatchStart, NewMatchBody & { tz: string }>({
      query: ({ tz, ...body }) => ({ url: "/stadium/matches", method: "POST", params: { tz }, body }),
      // A match still playing was left to start this one: your trophies moved.
      invalidatesTags: (started, error) => (error || !started?.left ? [] : ["Stadium"]),
    }),
    kickOffMatch: build.mutation<{ relaxed: boolean }, MatchKickoffBody & { id: string; tz: string }>({
      query: ({ id, tz, ...body }) => ({ url: `/stadium/matches/${id}/kickoff`, method: "POST", params: { tz }, body }),
    }),
    finishMatch: build.mutation<MatchResult, MatchFinishBody & Finishing>({
      query: ({ id, tz, keepalive = false, ...body }) => ({ url: `/stadium/matches/${id}/finish`, method: "POST", params: { tz }, body, keepalive }),
      invalidatesTags: (_result, error) => (error ? [] : [...counted, "Training"]),
    }),
    getPenalties: build.query<PenaltiesView, { tz: string; subject: string; topic: string }>({
      query: ({ tz, subject, topic }) => ({ url: "/stadium/penalties", params: { tz, subject, topic } }),
      providesTags: ["Penalties"],
    }),
    startPenalties: build.mutation<PenaltiesTry, { tz: string; subject: string; topic: string }>({
      query: ({ tz, subject, topic }) => ({ url: "/stadium/penalties", method: "POST", params: { tz }, body: { subject, topic } }),
    }),
    finishPenalties: build.mutation<PenaltiesResult, PenaltiesFinishBody & Finishing>({
      query: ({ id, tz, keepalive = false, ...body }) => ({ url: `/stadium/penalties/${id}/finish`, method: "POST", params: { tz }, body, keepalive }),
      invalidatesTags: (_result, error) => (error ? [] : ["Penalties", "Stadium", "Campus", "ReportCard"]),
    }),
    getTraining: build.query<TrainingView, StadiumPlace & { tz: string }>({
      query: ({ tz, ...place }) => ({ url: "/stadium/training", params: { tz, ...scope(place) } }),
      providesTags: ["Training"],
    }),
    saveTraining: build.mutation<SavedTraining, SaveTrainingBody & { tz: string }>({
      query: ({ tz, ...body }) => ({ url: "/stadium/training", method: "POST", params: { tz }, body }),
      invalidatesTags: (_saved, error) => (error ? [] : counted.filter((tag) => tag !== "Campus")),
    }),
  }),
});

export const {
  useGetStadiumQuery,
  useSaveStadiumChoiceMutation,
  useGetPlayerCardsQuery,
  useStartMatchMutation,
  useKickOffMatchMutation,
  useFinishMatchMutation,
  useGetPenaltiesQuery,
  useStartPenaltiesMutation,
  useFinishPenaltiesMutation,
  useGetTrainingQuery,
  useSaveTrainingMutation,
} = stadiumApi;
