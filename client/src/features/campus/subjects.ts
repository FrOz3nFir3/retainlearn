// A subject, wherever it shows: its pennant colour, worked out from its name so it's the same everywhere, its status
// in words (how warm it is), its page, and its sets' names away from their topic.
import { setTitle } from "@retainlearn/core";
import type { Campus, StudySetStatus, SubjectStatus } from "@retainlearn/core";
import type { ChipTone } from "#components/ui/Chip.tsx";

const PENNANTS = ["#4F46E5", "#0EA5A4", "#E8604C", "#34B27D", "#9B6BDF", "#D97706", "#2563EB", "#DB2777", "#0891B2", "#65A30D"] as const;
export const pennantOf = (name: string): string => PENNANTS[[...name].reduce((n, ch) => n + ch.charCodeAt(0), 0) % PENNANTS.length] ?? PENNANTS[0];

export const SUBJECT_STATUS: Record<SubjectStatus, { label: string; tone: ChipTone }> = {
  warm: { label: "Studied recently", tone: "mint" },
  cooling: { label: "Cooling down", tone: "bell" },
  cold: { label: "Going cold", tone: "cold" },
  new: { label: "Not started", tone: "brand" },
  empty: { label: "Needs content", tone: "orange" },
};

// A subject's page: its name as it's kept, in the address (the name as typed reaches the same page).
export const subjectPath = (name: string): string => `/subjects/${encodeURIComponent(name)}`;
// "Add a subject" (the 2D campus's tile, the 3D campus's free plot): the subjects page with its New subject form open
// and focused (?add=1: Subjects.tsx opens it, then takes the flag out of the address).
export const ADD_SUBJECT_HREF = "/subjects?add=1";

// A set named where its topic isn't said (the timetable, the coach, a class): "Python · Basics" when its subject on
// your campus has two or more topics (core's setTitle), else its subtopic, as before topics were shown.
export const setTitleOn = (set: { topic: string; subtopic: string; category: string }, campus: Pick<Campus, "subjects"> | null | undefined): string =>
  setTitle(set, campus?.subjects.find((s) => s.category === set.category)?.topicCount ?? 1);

// A study set's one status as a chip (core's studySetStatus), the same on the report card and the subject's page.
export const SET_STATUS_TONE: Record<StudySetStatus["key"], ChipTone> = { empty: "neutral", new: "neutral", missed: "rose", fading: "orange", mastered: "mint", inProgress: "brand" };
