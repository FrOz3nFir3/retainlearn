// What the new study endpoints accept and return, shared with the client so both sides agree on every field.
// What they accept is a Zod schema, which the server checks every request against; its type is inferred
// from it. What they return is a plain type: it comes from our own server, so nothing checks it while the app runs.
import { ObjectIdHex, SubjectName, TimeZone, z } from "./schemas.ts";
import { MAX_RECALL_POINTS, POINT_FORMATS, QUESTION_FORMATS } from "./answers.ts";
import { PATH_LIMITS, PATH_VISIBILITIES, TEST_OUT } from "./paths.ts";
import type { PathVisibility, StepCheck, StepSet } from "./paths.ts";
import { STUDY_VIEWS } from "./next.ts";
import { CLASS_MODES } from "./timetable.ts";
import { Changes, EDITING, SetSubtopic, SetTopic } from "./studySetChanges.ts";
import type { Change, Clash, Flashcard, Question } from "./studySetChanges.ts";
import type { Difficulty } from "./answerTime.ts";
import type { ClassMode, Period } from "./timetable.ts";
import { BOT_LEVELS, BotSeed } from "./bots.ts";
import type { Bot, BotLevel } from "./bots.ts";
import { MATCH } from "./match.ts";
import type { MatchCard, Outcome, Side } from "./match.ts";
import type { PlayerCardStats } from "./answerTime.ts";
import { PENALTIES } from "./penalties.ts";
import { TRAINING } from "./training.ts";
import { COACH_LOOKS, COACH_NAMES, COACH_TOPS } from "./coaches.ts";
import type { CoachPick } from "./coaches.ts";
import type { SubjectStatus, TopicFading } from "./progress.ts";
import type { TopicCount } from "./topics.ts";
import type { Day, FlashcardProgress, QuestionProgress } from "./types.ts";

// /api/study-sets/:id
export const SetParams = z.object({ id: ObjectIdHex });

// GET /api/campus?tz=Asia/Kolkata: the browser says where it is, so "today" is the player's day.
export const CampusQuery = z.object({ tz: TimeZone });

// PUT /api/study-sets/:id/order: your own order of a set's flashcards (each one's quiz questions move with it, so the
// rounds follow it), or null for the author's. Kept with your progress in the set; flashcards added later go at the end.
export const STUDY_SET_ORDER_MAX = 5000;
export const StudySetOrder = z.object({
  order: z
    .array(ObjectIdHex)
    .max(STUDY_SET_ORDER_MAX)
    .refine((ids) => new Set(ids).size === ids.length, "Name each flashcard once.")
    .nullable(),
});

// PATCH /api/campus/settings?tz=…: some of your settings, the ones sent: what the classroom shows of each round (its
// review and its quiz, or one of them: STUDY_VIEWS, in next.ts), and the colour scheme (as your device has it, or
// light or dark).
export const THEMES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
// view3d: the campus in 3D (true), as the 2D map (false), or as the device suits (null: 2D without WebGL or with
// reduced motion).
// sky: the campus sky as your time has it ("auto"), or always one part of the day.
export const SKIES = ["auto", "morning", "afternoon", "evening", "night"] as const;
export type Sky = (typeof SKIES)[number];
// extraTime: x1.5 on every answer clock in the stadium (the daily penalties still score speed against the standard time).
// showStudyDays: the days you studied on your public profile (off unless you turn it on).
export const SettingsPatch = z.object({
  studyView: z.enum(STUDY_VIEWS).optional(),
  theme: z.enum(THEMES).optional(),
  view3d: z.boolean().nullable().optional(),
  sky: z.enum(SKIES).optional(),
  extraTime: z.boolean().optional(),
  showStudyDays: z.boolean().optional(),
});
export type SettingsPatchBody = z.input<typeof SettingsPatch>;

// PATCH /api/campus/coach?tz=…: what the coach has told you, kept so it isn't told twice, and what you've told them.
// heard: the day and the line you were told ("2026-11-27|period:0:…"); quiet: a day you said "Later" (no walking up
// again that day); toured: the first-visit tour was given. days: the weekdays they walk over (Sunday 0 to Saturday 6;
// none: never); awayUntil: the day a break ends (null: back now; the server checks it's 1 to BREAK_MAX_DAYS away);
// pick: the coach you chose, from the roster (coaches.ts).
const DayKey = z.iso.date(); // a day on the calendar, "2026-12-22" (not "2026-12-32")
export const CoachPatch = z.object({
  heard: z.string().min(1).max(160).optional(),
  quiet: DayKey.optional(),
  toured: z.literal(true).optional(),
  days: z
    .array(z.number().int().min(0).max(6))
    .max(7)
    .refine((days) => new Set(days).size === days.length, "Each day once.")
    .optional(),
  awayUntil: DayKey.nullable().optional(),
  pick: z
    .strictObject({
      name: z.enum(COACH_NAMES),
      look: z.number().refine((look) => (COACH_LOOKS as readonly number[]).includes(look), "A coach's look."),
      top: z.enum(COACH_TOPS),
    })
    .optional(),
});
export type CoachPatchBody = z.input<typeof CoachPatch>;

const ms = z.number().int().min(0).max(3_600_000); // how long it took to answer, up to an hour
// A recall point's key comes from the answer's text (its section and first words), under 150 characters. format: how
// a class asked it, when not the usual way (answers.ts), on a question and on each recall point. A flashcard's keys:
// all its points as they are now, so marks for points edited away are dropped.
const RecallPoint = z.object({ key: z.string().min(1).max(160), knew: z.boolean(), format: z.enum(POINT_FORMATS).optional() });
export const ClassAnswer = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("question"), itemId: ObjectIdHex, correct: z.boolean(), ms, format: z.enum(QUESTION_FORMATS).optional() }),
  z.object({ kind: z.literal("flashcard"), itemId: ObjectIdHex, knew: z.boolean(), points: z.array(RecallPoint).max(MAX_RECALL_POINTS).default([]), keys: z.array(z.string().min(1).max(160)).max(MAX_RECALL_POINTS).optional(), ms }),
]);

// POST /api/study-sets/:id/answers: a class's answers, sent a few at a time as the class goes, so leaving halfway
// loses nothing. classKey names one sitting of a class, new each time a class starts (its kind, round and start time,
// say), and kept when it carries on. seq numbers that sitting's batches: a batch whose number was already saved
// changes nothing, so a batch sent twice (a retry, a flaky connection) counts once. resume is where the class stands,
// so it can carry on from another device: its items (ids) and how many are done (index); in a review, the recall
// points marked so far on the flashcard it's on (marks); in a quiz, what you picked for each question answered
// (picks: the wrong answer's place among the question's, -1 for the right one, null when it isn't known), so a miss
// carried on still shows your answer. finished marks the class's last batch, which carries its last answer. A batch
// with no answers only says where the class stands (the points marked on a flashcard, as you leave it halfway).
export const SaveAnswers = z
  .object({
    timeZone: TimeZone,
    classKey: z.string().min(1).max(120),
    mode: z.enum(CLASS_MODES),
    seq: z.number().int().min(1).max(100_000),
    answers: z.array(ClassAnswer).max(25),
    resume: z
      .object({
        ids: z.array(ObjectIdHex).max(200),
        index: z.number().int().min(0).max(200),
        marks: z.array(RecallPoint).max(MAX_RECALL_POINTS).optional(),
        picks: z.array(z.number().int().min(-1).max(99).nullable()).max(200).optional(),
      })
      .optional(),
    finished: z.boolean().default(false),
  })
  .refine((batch) => batch.answers.length > 0 || (batch.resume !== undefined && !batch.finished), {
    path: ["answers"],
    message: "Send at least one answer: only a batch that says where the class stands, and doesn't finish it, has none.",
  });
export type SaveAnswers = z.infer<typeof SaveAnswers>;
// What the client sends: the same, before the defaults are filled in (finished, and a flashcard's points, may be left out).
export type SaveAnswersBody = z.input<typeof SaveAnswers>;

// GET /api/study-sets/:id: a study set's content, in the new names. answer is the right answer to a question, and
// wrongAnswers the others offered with it; difficulty (null: Auto) and explanation ("" for none) are its editors';
// a flashcard's recall: how its answer is reviewed, when someone changed what was worked out (null: as worked out).
// version: the content's, changed by a save, an accepted suggestion or an undo. author and updatedBy:
// their public names (null when the account is gone); reviewers: how many review its changes (who they are is for them).
export type PersonShown = { username: string; name: string };
export type StudySetContent = {
  _id: string;
  category: string;
  topic: string;
  subtopic: string;
  description: string;
  listed: boolean;
  version: number;
  author: PersonShown | null;
  updatedBy: PersonShown | null;
  createdAt: string | null;
  updatedAt: string | null;
  reviewers: number;
  flashcards: Flashcard[];
  questions: Question[];
};

// A class left halfway, so it can carry on (from progress.classInProgress): its sitting, and where it stood (the
// resume its newest batch sent).
export type ClassInProgress = { key: string; mode: ClassMode; day: Day; seq: number } & Partial<NonNullable<SaveAnswers["resume"]>>;

// GET /api/study-sets/:id/progress: your progress in the set, maps keyed by item id. Empty for a set you haven't started.
// reviewer: whether you review the set's changes (its author does), so the classroom can say what your edits do.
export type ProgressView = {
  setId: string;
  flashcards: Record<string, FlashcardProgress>;
  questions: Record<string, QuestionProgress>;
  order: string[] | null;
  quiz: { started: number; finished: number };
  classInProgress: ClassInProgress | null;
  lastAt: string | null;
  reviewer?: boolean;
};

// What saving a batch of answers gives back. saved: false when the batch had been saved already (nothing changed).
// flashcards and questions: the items the batch changed, as they are now. earned: player cards earned. xp: what the
// batch earned (with the timetable's bonus, on the class that completes it). finished: for a class's last batch.
export type SavedAnswers = {
  saved: boolean;
  flashcards: Record<string, FlashcardProgress>;
  questions: Record<string, QuestionProgress>;
  earned: number;
  xp: number;
  finished?: { streak: number; firstToday: boolean; timetableDone: boolean };
};

// DELETE /api/study-sets/:id/progress/quiz?tz=…: the set's quizzes afresh, from the report card. What you missed, your
// record of answers (right and wrong) and the quizzes counted are cleared; your player cards and flashcards stay. It
// returns your progress in the set (ProgressView), as it is now.
export const ResetQuizQuery = CampusQuery;

// GET /api/report-card?tz=…: your progress in every set you've started (its copied titles and counts, so no set is
// read), and your player's totals, for the report card. The browser's time zone decides the streak's "today".
export const ReportCardQuery = CampusQuery;
export type ReportCardSet = {
  setId: string;
  category: string;
  topic: string;
  subtopic: string;
  flashcardCount: number;
  questionCount: number;
  flashcards: Record<string, Pick<FlashcardProgress, "seenAt" | "missedOn">>; // without the recall-point marks, which it doesn't read
  fadingFlashcards: number; // the flashcards with a point due back (recallGaps.ts), counted from those marks
  questions: Record<string, QuestionProgress>;
  quiz: { started: number; finished: number };
  lastAt: string | null;
};
// A day you studied: the answers you saved that day (in classes, matches, the daily penalties and training), on your
// own calendar (the day as your time zone had it).
export type StudyDay = { day: Day; answers: number };
// How far back the report card's days go: 53 weeks, so a year's grid of weeks fills whatever day of the week today is.
export const STUDY_DAYS = 53 * 7;
// skills: the paths' skills you've earned, each with its path's title as it was, the earliest first.
// trophies: from timed matches against bots, in every topic of the stadium.
// days: the days you studied in the last STUDY_DAYS (today the last of them), the oldest first.
// years: each year before this one that you studied in (from your first day), the newest first, for the days in it
// (StudyDaysQuery).
export type ReportCard = {
  xp: number;
  level: number;
  streak: { count: number; freezes: number };
  subjects: number;
  trophies: number;
  sets: ReportCardSet[];
  skills: { pathId: string; title: string; at: string }[];
  days: StudyDay[];
  years: number[];
};

// GET /api/report-card/days?year=2025: the days you studied in a year (1 January to 31 December, on your own calendar
// as each day was saved), the oldest first, for the report card's earlier years.
export const StudyDaysQuery = z.object({ year: z.coerce.number().int().min(2000).max(2100) });
export type StudyDaysReply = { days: StudyDay[] };

// GET /api/users/:username/days: the days someone studied in the last STUDY_DAYS, on their public profile, when they
// show them (showStudyDays), with their today (their own calendar); days null when they don't. Which days and how many
// answers, never what was studied.
export type PublicStudyDays = { days: null } | { days: StudyDay[]; today: Day };

// GET /api/previews?path=…: what a public page is called (a study set's, a subject's or a path's), as a signed-out
// visitor sees it, for link previews and crawlers that don't run the app: its tab title (with the site's name), its
// description and whether search engines may list it (pageHeads). 404 for any other page, or one a visitor can't see.
export const PreviewQuery = z.object({ path: z.string().max(300) });
export type Preview = { title: string; description: string; noindex: boolean };

// GET /api/subjects?search=…&page=…: every subject with a listed study set, 12 a page, the most recently updated
// first. search finds the subjects with a word in their name, or in one of their topics, that starts with it, in any
// case ("dev" finds "Web Development", "py" finds Programming by its Python). A page past the last has no subjects.
// Public, like the subjects' pages. topics: the subject's topics with their sets, in the order they were added; found: the first topic the search matched, in a subject with two or more topics, so its card opens on it.
// sets: with the first page of a search, the listed study sets with a word in their name that starts with it, each with
// its subject, the most recently updated first, up to SETS_FOUND_MAX; setsTotal: how many there are in all.
export const SUBJECTS_PER_PAGE = 12;
export const SETS_FOUND_MAX = 6;
export const SubjectsQuery = z.object({
  search: z.string().trim().max(100).default(""),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type SubjectListing = { name: string; sets: number; flashcards: number; questions: number; updatedAt: string | null; topics: TopicCount[]; found: string | null };
export type FoundStudySet = SubjectSet & { subject: string };
export type SubjectsPage = { subjects: SubjectListing[]; total: number; page: number; pages: number; sets: FoundStudySet[]; setsTotal: number };

// GET /api/subjects/:name: a subject's listed study sets with their counts, in the order they were added (its
// building's floors). name comes back as it's kept (SubjectName). A subject with no sets yet (made a moment ago, or
// never) has none: its page invites the first.
export const SubjectParams = z.object({ name: SubjectName });
export type SubjectSet = { _id: string; topic: string; subtopic: string; flashcards: number; questions: number };
export type Subject = { name: string; sets: SubjectSet[] };

// GET /api/subjects/:name/search?q=…&topic=…: what in a subject has every word of q, in any case: its
// study sets by name, its flashcards by question or answer, and its quiz questions by question alone (a question's
// answer stays unseen until you've tried it). The editor's HTML is dropped first, so only the text is matched. topic:
// that topic's sets only. Up to SEARCH_FOUND_MAX of each, in the sets' order, with how many there are in all. Public,
// from the listed sets, like the subject's page.
export const SEARCH_FOUND_MAX = 50;
export const SubjectSearchQuery = z.object({
  q: z.string().trim().min(1, "Type a word to search for.").max(100, "Keep the search to 100 characters."),
  topic: SetTopic.optional(),
});
// A flashcard or quiz question found: its set, the question as text (cut short past 200 characters), and for a
// flashcard found by its answer, the part of the answer with the first word found (else null).
export type FoundItem = { setId: string; topic: string; subtopic: string; itemId: string; text: string; answer: string | null };
export type SubjectSearch = { sets: SubjectSet[]; flashcards: FoundItem[]; questions: FoundItem[]; total: { sets: number; flashcards: number; questions: number } };

// POST /api/study-sets: a new study set in a subject, from the subject's page, by its topic, subtopic and subject (the
// rules a rename follows too). It answers 201 with the new set's _id; its editor opens next. 409 when the subject has a
// set by that name; 429 past the day's limit (fewer for a new account, whose sets start unlisted).
export const NewStudySet = z.object({ topic: SetTopic, subtopic: SetSubtopic, category: SubjectName });
export type NewStudySetBody = z.input<typeof NewStudySet>;
export type StudySetMade = { _id: string };

// GET /api/users/:username/cards: the study sets someone made, on their profile, AUTHORED_PER_PAGE at a time. Today's
// address and answer (profileApi.ts reads it into the new names) until the account's endpoints are renamed together.
export const AUTHORED_PER_PAGE = 9;
export const AuthoredSetsQuery = z.object({ page: z.coerce.number().int().min(1).max(10_000).default(1) });

// POST /api/study-sets/:id/report: "Report this set", with a reason and an optional note. The reasons are the
// ones the reports collection keeps (studySetReports.mongo.js).
export const REPORT_REASONS = ["spam", "offensive", "wrong", "other"] as const;
export const REPORT_NOTE_MAX = 500;
export const StudySetReport = z.object({
  reason: z.enum(REPORT_REASONS, { error: "Choose a reason." }),
  note: z.string().trim().max(REPORT_NOTE_MAX, `Keep the note to ${REPORT_NOTE_MAX} characters.`).default(""),
});
export type StudySetReportBody = z.input<typeof StudySetReport>;

// ---------- Editing a study set (the rules in studySetChanges.ts) ----------
// version: the content's version the editor started from (StudySetContent.version).

// POST /api/study-sets/:id/changes: a save by one of the set's editors (its reviewers, its author among them), applied
// as one write. Answers with the new version, how many changes applied, and the clashes: the changes whose item someone
// else changed meanwhile, not applied, each with the item as it is now. 400 with the problems when the result would be
// wrong (an empty question, a wrong answer that's the right one), with nothing saved.
export const StudySetSave = z.object({ version: z.number().int().min(0), changes: Changes });
export type StudySetSaveBody = z.input<typeof StudySetSave>;
export type StudySetSaved = { version: number; applied: number; clashes: Clash[] };

// PUT /api/study-sets/:id/suggestions/mine: anyone else's changes, as their one open suggestion for the set: made, or
// replaced (and sent back to the start of review), with a note for its reviewers. DELETE: withdrawn.
const Note = z.string().trim().max(EDITING.note, `Keep the note to ${EDITING.note} characters.`).default("");
export const StudySetSuggest = z.object({ version: z.number().int().min(0), changes: Changes, note: Note });
export type StudySetSuggestBody = z.input<typeof StudySetSuggest>;

// GET /api/study-sets/:id/suggestions: the open suggestions, the latest sent first: every one for the set's reviewers
// (with who sent it), only your own for anyone else. Each change with its status and the changes it needs accepted
// with it (by _id). legacy: one sent with the old editor before the editing API, as it was: it can only be declined,
// and it lapses after 15 days like the rest. review: a decided one's reviewer, when, and their note to whoever sent it.
export type SuggestionStatus = "open" | "legacy" | "accepted" | "partly" | "declined";
export type SuggestedChange = { _id: string; change: Change; status: "open" | "accepted" | "declined" | "clashed"; needs: string[] };
export type SuggestionView = {
  _id: string;
  by: PersonShown | null;
  mine: boolean;
  at: string;
  sentAt: string;
  expiresAt: string | null;
  version: number;
  note: string;
  status: SuggestionStatus;
  changes: SuggestedChange[];
  legacy: { summary: string } | null;
  review: { by: PersonShown | null; at: string; note: string } | null;
};
export type StudySetSuggestions = { suggestions: SuggestionView[] };
// What sending one answers: the suggestion as it's kept, and the changes that clash with the set as it is now (kept in
// it, for its reviewers to see).
export type SuggestionSent = { suggestion: SuggestionView; clashes: Clash[] };

// POST /api/study-sets/:id/suggestions/:suggestionId/review: a reviewer's decision, change by change: the changes to
// accept (by _id; the rest are declined) and a note for whoever sent it. The accepted are applied as one save, credited
// to both of them; the suggestion closes as accepted, partly or declined. 400 when an accepted change needs one that
// isn't (a question linked to a new flashcard needs the flashcard).
export const SuggestionParams = z.object({ id: ObjectIdHex, suggestionId: ObjectIdHex });
export const SuggestionReview = z.object({ accept: z.array(ObjectIdHex).max(EDITING.changes), note: Note });
export type SuggestionReviewBody = z.input<typeof SuggestionReview>;
export type SuggestionReviewed = StudySetSaved & { status: SuggestionStatus };

// GET /api/study-sets/:id/history: what was done to the set, the newest first, a page at a time (before: the time of the
// last entry of the page before), searchable by what each says. v 1: entries from before the editing API, as they were
// written (changes in their old shapes); v 2: one per save, accepted suggestion or undo, each change with its before.
export const HISTORY_PER_PAGE = 10;
export const StudySetHistoryQuery = z.object({ before: z.iso.datetime().optional(), search: z.string().trim().max(100).default("") });
export type HistoryKind = "created" | "updated" | "deleted" | "saved" | "accepted" | "undo";
export type HistoryEntryView = {
  _id: string;
  at: string;
  by: PersonShown | null;
  kind: HistoryKind;
  summary: string;
  v: 1 | 2;
  changes: Change[] | unknown[];
  suggestion: { _id: string; by: PersonShown | null } | null;
  undoes: string | null;
  undone: { by: PersonShown | null; at: string } | null;
};
export type StudySetHistoryPage = { entries: HistoryEntryView[]; more: boolean };

// POST /api/study-sets/:id/history/:entryId/undo: one of the set's editors undoes a save (or an accepted suggestion, or
// an undo): each of its changes' opposite, saved as a new save. Clashes: the items someone changed since, left as they
// are. 409 when the entry was undone already, or can't be (one from before the editing API).
export const HistoryEntryParams = z.object({ id: ObjectIdHex, entryId: ObjectIdHex });

// Signing in and signing up (POST /api/user/login and /api/user/register: the account's endpoints keep their names
// until they're renamed together), and your profile's details (PATCH /api/user). The forms check with these, the same
// rules the server applies: a username of 3 to 30 letters, numbers and underscores, a name up to 100 characters, and a
// password of at least 10 characters with an uppercase and a lowercase letter, a number and one of ! @ # $ % ^ & *.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PASSWORD_HINT = "At least 10 characters, with an uppercase and a lowercase letter, a number and one of ! @ # $ % ^ & *.";
export const AccountName = z.string().trim().min(1, "Enter your name.").max(100, "Keep your name to 100 characters.");
export const Username = z
  .string()
  .trim()
  .min(3, "Use at least 3 characters.")
  .max(30, "Keep it to 30 characters.")
  .regex(/^[a-zA-Z0-9_]+$/, "Use letters, numbers and underscores only.");
export const Email = z.string().trim().regex(EMAIL, "Enter an email address like name@example.com.");

// GET /api/study-sets/:id/reviewers: who reviews the set's changes, for them only (names are theirs to see). POST: more,
// by username. DELETE /api/study-sets/:id/reviewers/:username: one removed (never the author).
export const ReviewersAdd = z.object({ usernames: z.array(Username).min(1).max(20) });
export type ReviewersAddBody = z.input<typeof ReviewersAdd>;
export const ReviewerParams = z.object({ id: ObjectIdHex, username: Username });
export type StudySetReviewers = { reviewers: (PersonShown & { author: boolean })[] };
// GET /api/study-sets/:id/reviewers/search: people to add, by any part of their name or username (or their whole email
// address, which is never shown), REVIEWER_SEARCH_PER_PAGE at a time; for the set's reviewers only.
export const REVIEWER_SEARCH_PER_PAGE = 10;
export const ReviewerSearchQuery = z.object({
  search: z.string().trim().min(2, "Type at least 2 characters.").max(100),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type ReviewerSearchResult = { people: PersonShown[]; more: boolean };

export const NewPassword = z
  .string()
  .min(10, "Use at least 10 characters.")
  .regex(/[A-Z]/, "Add an uppercase letter.")
  .regex(/[a-z]/, "Add a lowercase letter.")
  .regex(/[0-9]/, "Add a number.")
  .regex(/[!@#$%^&*]/, "Add one of ! @ # $ % ^ & *.");
export const SignInBody = z.object({
  loginIdentifier: z.string().trim().min(1, "Enter your email or username."),
  password: z.string().min(1, "Enter your password."),
});
export const SignUpBody = z
  .object({ name: AccountName, username: Username, email: Email, password: NewPassword, confirmPassword: z.string() })
  .refine((body) => body.password === body.confirmPassword, { message: "The two passwords don't match.", path: ["confirmPassword"] });
export type SignInBody = z.input<typeof SignInBody>;
export type SignUpBody = z.input<typeof SignUpBody>;
// Who's signed in, as the session check (POST /api/user/authed), signing in and signing up answer, with a fresh CSRF
// token for the changes you ask for (the session itself is in the cookies). joinedAt: when the account was made.
export type SessionUser = { name: string; username: string; email: string; googleId?: string | null; joinedAt?: string };
export type SessionAnswer = { user?: SessionUser | null; csrfToken?: string | null };

// The topics you study in a subject on your campus: some of its topics, or null for all of them, the ones
// added later too. Kept as the subject names them, each once; choosing every topic keeps null.
export const STUDIED_TOPICS_MAX = 100;
export const StudiedTopics = z.array(SetTopic).min(1, "Choose at least one topic.").max(STUDIED_TOPICS_MAX, `Choose up to ${STUDIED_TOPICS_MAX} topics, or all of them.`).nullable();

// POST /api/campus/subjects?tz=…: a subject's building on your campus, on the first free plot, before you study it
// (a class in a subject puts it there too), with the topics you study there (left out: all). It gives back the name
// and the topics as they're kept; a subject that was there already keeps its topics. DELETE
// /api/campus/subjects/:name takes one away again, while you haven't started it in any topic; your progress in it would
// stay either way.
export const AddSubject = z.object({ name: SubjectName, topics: StudiedTopics.optional() });
export type AddSubjectBody = z.input<typeof AddSubject>;
export type AddedSubject = { name: string; topics: string[] | null };

// PATCH /api/campus/subjects/:name?tz=…: the topics you study in a subject on your campus, changed. Your progress in
// the others stays, and shows again when you study them again; today's timetable is drawn up again, unless a period
// of it is done. Answers with the name and the topics as they're kept (AddedSubject); 404 when the subject isn't on
// your campus, 400 when none of the topics is the subject's.
export const SubjectTopicsPatch = z.object({ topics: StudiedTopics });
export type SubjectTopicsPatchBody = z.input<typeof SubjectTopicsPatch>;

// GET /api/campus: everything the campus shows, in one call.
export type CampusSubject = {
  category: string;
  plot: number;
  started: number;
  mastery: number;
  missed: number;
  lastAt: string | null;
  status: SubjectStatus;
  sets: number; // its listed study sets in the topics you study: the size of its building on the 3D campus
  topics: string[] | null; // the topics you study there (null: all of them)
  topicCount: number; // how many topics its listed sets have: a set is called "Topic · Set" in one with two or more
};
export type Campus = {
  day: Day;
  player: {
    settings: { view3d: boolean | null; look: string; sky: string; theme: string; studyView: string; extraTime: boolean; showStudyDays: boolean; timeZone: string };
    coach: { heard: string | null; quiet: string | null; toured: boolean; days: number[] | null; awayUntil: Day | null; pick: CoachPick | null };
    xp: number;
    level: number;
    streak: { count: number; freezes: number; keptToday: boolean }; // keptToday: a class finished today already
    unlocks: string[];
    // A class left halfway, with what the coach says of it: its set's subtopic, and how far it got (index of of).
    classLeft: { setId: string; key: string; day: Day; mode?: ClassMode; category?: string | null; subtopic?: string | null; index?: number; of?: number } | null;
    // Back after days without a class: how many, the streak that ended meanwhile (0: none ended, or a freeze kept it),
    // and how many of your player cards started fading meanwhile (faded). null when your last class was today or
    // yesterday.
    away: { days: number; endedStreak: number; faded: number } | null;
    // The path you follow, while you can see it: how far along it you are, and its current step (null once
    // every step is done), for the campus's trail and tile, the coach and the report card.
    path: CampusPath | null;
  };
  subjects: CampusSubject[];
  timetable: (Period & { set: { topic: string; subtopic: string; category: string } | null })[];
  // Your fading player cards in each topic that has some (topic "": counted before topics were kept, on today's first
  // load before this release).
  fading: TopicFading[];
  today: { xp: number; answers: number };
};

// ---------- Paths: /api/paths ----------

// What a path may hold (its limits and the rules that use them are in paths.ts).
const tidy = (text: string): string => text.replace(/\s+/g, " ");

// A step's id: its own, made by the editor that added it and kept as the path changes, so a test out and a suggestion
// follow the step, not its place.
export const StepId = z.string().regex(/^[A-Za-z0-9_-]{1,24}$/, "must be a step id");

// A step: a whole study set (flashcardIds null), or flashcards picked from it, under a name of its own ("" for the
// set's).
export const PathStepInput = z.object({
  id: StepId,
  setId: ObjectIdHex,
  flashcardIds: z
    .array(ObjectIdHex)
    .min(1, "Pick at least one flashcard, or take the whole set.")
    .max(PATH_LIMITS.picked, `Pick up to ${PATH_LIMITS.picked} flashcards.`)
    .nullable(),
  title: z.string().trim().max(PATH_LIMITS.stepTitle, `Keep the step's name to ${PATH_LIMITS.stepTitle} characters.`).transform(tidy),
});
export type PathStep = z.infer<typeof PathStepInput>;

// A path as its editors save it: its title, its subject, a description, who can see it, whether a final exam ends it,
// and its steps in order, each step's id once and each picked flashcard once. Whether each step's set is in the path's
// subject and still has something in it is the server's to check (it has the sets: checkStep).
export const PathContent = z
  .object({
    title: z.string().trim().min(1, "Give the path a title.").max(PATH_LIMITS.title, `Keep the title to ${PATH_LIMITS.title} characters.`).transform(tidy),
    category: SubjectName,
    description: z.string().trim().max(PATH_LIMITS.description, `Keep the description to ${PATH_LIMITS.description} characters.`),
    visibility: z.enum(PATH_VISIBILITIES),
    exam: z.boolean(),
    steps: z.array(PathStepInput).min(1, "Add at least one step.").max(PATH_LIMITS.steps, `A path has up to ${PATH_LIMITS.steps} steps.`),
  })
  .superRefine((path, ctx) => {
    const ids = new Set<string>();
    path.steps.forEach((step, i) => {
      if (ids.has(step.id)) ctx.addIssue({ code: "custom", path: ["steps", i, "id"], message: "Each step needs its own id." });
      ids.add(step.id);
      if (step.flashcardIds && new Set(step.flashcardIds).size !== step.flashcardIds.length) {
        ctx.addIssue({ code: "custom", path: ["steps", i, "flashcardIds"], message: "Pick each flashcard once." });
      }
    });
  });
export type PathVersion = z.infer<typeof PathContent>;

// Someone named on a path: its author, an editor, someone who suggested a change.
export type PathPerson = { _id: string; username: string; name: string };

// GET /api/paths?search=…&subject=…&mine=1&page=…: listed public paths, 12 a page, the most recently changed first.
// search: those with a word in their title that starts with it, in any case (as subjects); subject: one subject's.
// mine=1 (signed in): the paths you can edit instead, public or private, listed or not. A page past the last has none.
// Each with its steps you can study (steps) and their flashcards; you (signed in): whether you follow it and can edit
// it, how many of its steps you've done, and for its editors how many suggestions wait for them.
export const PATHS_PER_PAGE = 12;
export const PathsQuery = z.object({
  search: z.string().trim().max(100).default(""),
  subject: SubjectName.optional(),
  mine: z.literal("1").optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type PathListing = {
  _id: string;
  title: string;
  category: string;
  description: string;
  steps: number;
  exam: boolean;
  visibility: PathVisibility;
  listed: boolean;
  author: PathPerson | null;
  updatedAt: string;
  flashcards: number;
  you: { following: boolean; canEdit: boolean; isAuthor: boolean; done: number; toReview: number } | null;
};
export type PathsPage = { paths: PathListing[]; total: number; page: number; pages: number };

// GET /api/paths/:id: a path, for everyone when it's public (listed or not: a link still opens it), for its editors
// when it's private, and for nobody once deleted (404 for both). Each step comes with its study set (null: deleted)
// and whether it can be studied (checkStep). version: when the path last changed, sent back with an edit or a
// suggestion, so one made against an older version is refused rather than undoing what came since. you (signed in):
// whether you can edit it (and delete it: its author), whether you follow it, the steps you tested out of, your
// progress in its steps' sets, your suggestion (open, or decided and still kept) and its skill, if it's yours.
export const PathParams = z.object({ id: ObjectIdHex });
export type PathStepView = PathStep & { set: StepSet | null; check: StepCheck };
export type PathStepProgress = { flashcards: Record<string, FlashcardProgress>; questions: Record<string, QuestionProgress>; lastAt: string | null };
export type PathView = Omit<PathVersion, "steps"> & {
  _id: string;
  steps: PathStepView[];
  author: PathPerson | null;
  editors: PathPerson[];
  copiedFrom: string | null;
  listed: boolean;
  version: string;
  you: {
    canEdit: boolean;
    isAuthor: boolean;
    following: boolean;
    testedOut: string[];
    progress: Record<string, PathStepProgress>;
    suggestion: PathSuggestion | null;
    skill: { at: string } | null;
  } | null;
};

// POST /api/paths  PathContent: a new path, yours, answered with its id (201). As with study sets, a new
// account makes fewer a day, and its public paths are unlisted (out of the lists, open by link) for its first days.
export type NewPath = { _id: string };

// PUT /api/paths/:id  { path, version }: the path saved by one of its editors, if it's still the version they started
// from (409 otherwise). Every step's set must be in the path's subject with something in it; picked flashcards no
// longer in their set are dropped. Who can see it is its author's call. Answers with the path as GET does.
export const PathEdit = z.object({ path: PathContent, version: z.iso.datetime() });

// DELETE /api/paths/:id: taken down by its author. Hidden from everyone, its history kept; whoever follows it finds
// it gone, and a skill earned on it keeps its title.
// POST /api/paths/:id/copy: a private copy, yours, titled "… (copy)" (201, its id). Its steps and their ids come too.
// PUT /api/paths/:id/follow?tz=… (CampusQuery): the path you follow (one at a time), its subject put on your campus
// if it isn't there. DELETE /api/paths/:id/follow: no longer.

// POST /api/paths/:id/editors  { username }: an editor added, by one of its editors (as a set's reviewers are).
// DELETE /api/paths/:id/editors/:userId: one taken off, never its author. Both answer with the editors.
export const PathEditorAdd = z.object({ username: Username });
export const PathEditorParams = z.object({ id: ObjectIdHex, userId: ObjectIdHex });

// Suggestions: someone signed in who can't edit a path can suggest a change, one at a time per path (sending another
// replaces it: PUT …/suggestions/mine, DELETE to withdraw it). Its editors accept it, which applies its own changes to
// the path as it is now (mergeSuggestion), or decline it with a note. Each lasts 15 days, then goes; until then its
// suggester sees what happened to it. Who can see the path isn't something a suggestion can change.
// GET /api/paths/:id/suggestions: the open ones, for its editors; yours, for anyone else.
// POST /api/paths/:id/suggestions/:suggestionId/accept, and …/decline  { note }.
export const PATH_SUGGESTION_DAYS = 15;
export const PathSuggest = z.object({ path: PathContent, version: z.iso.datetime() });
export const PathSuggestionParams = z.object({ id: ObjectIdHex, suggestionId: ObjectIdHex });
export const PATH_NOTE_MAX = 500;
export const PathDecline = z.object({ note: z.string().trim().max(PATH_NOTE_MAX, `Keep the note to ${PATH_NOTE_MAX} characters.`).default("") });
export type PathSuggestionStatus = "open" | "accepted" | "declined";
export type PathSuggestion = {
  _id: string;
  by: PathPerson | null;
  at: string;
  expiresAt: string;
  status: PathSuggestionStatus;
  summary: string[];
  note: string;
  after: PathVersion;
  stale: boolean; // the path changed since it was made: accepting applies only its own changes
};

// GET /api/paths/:id/history?page=…: what changed and who changed it, newest first, 20 a page (for whoever can see the
// path). from: whose suggestion it was, when an editor accepted one.
export const PATH_HISTORY_PER_PAGE = 20;
export const PathHistoryQuery = z.object({ page: z.coerce.number().int().min(1).max(10_000).default(1) });
export type PathHistoryKind = "created" | "edited" | "suggestion" | "deleted";
export type PathHistoryEntry = { _id: string; at: string; kind: PathHistoryKind; by: PathPerson | null; from: PathPerson | null; summary: string[] };
export type PathHistoryPage = { entries: PathHistoryEntry[]; total: number; page: number; pages: number };

// POST /api/paths/:id/steps/:stepId/test-out?tz=…  { answers }: a test out of a step, as the browser marked it (the
// answers themselves are saved as any class's are). Checked here (checkTestOut): when it passed, the step is done for
// you. Answers { passed }; 400 when they aren't the step's questions.
export const PathStepParams = z.object({ id: ObjectIdHex, stepId: StepId });
export const TestOut = z.object({ answers: z.array(z.object({ questionId: ObjectIdHex, right: z.boolean() })).min(1).max(TEST_OUT.questions) });
export type TestOutResult = { passed: boolean };

// POST /api/paths/:id/skill?tz=…: the path's skill, yours once every step is done (checked here, from your progress and
// test outs; 409 until then). Kept for good, with the path's title as it was.
export type PathSkill = { pathId: string; title: string; at: string };

// POST /api/paths/:id/report  { reason, note }: "Report this path", as a set is reported (StudySetReport): enough
// people reporting it take it out of the lists until it's checked.

// The path you follow, on your campus (Campus["player"]["path"]): its current step's number, set, name and subject,
// and for a picked step the step its class keeps to (?step=).
export type CampusPath = {
  _id: string;
  title: string;
  category: string;
  done: number;
  total: number;
  current: { n: number; stepId: string; setId: string; name: string; category: string; step: string | null } | null;
  setIds: string[]; // its steps' study sets, in its order (a classroom's banner, and its skeleton, know whether to show)
};

// ---------- The stadium (Phase 4): /api/stadium ----------
// Matches against bots, the daily penalties and training, in a topic: a subject's main topic, as its study sets name it.
// Its questions are the topic's listed study sets', plus your own and the ones you've studied (the daily penalties:
// listed sets only, since everyone takes the same).

export const ArenaTopic = z.string().trim().min(1, "Choose a topic.").max(60);
// What a match, a session of training or your cards are on: a topic, or one of its study sets or paths.
const scopeShape = { subject: SubjectName, topic: ArenaTopic, set: ObjectIdHex.optional(), path: ObjectIdHex.optional() };
const oneScope = (s: { set?: string; path?: string }) => !(s.set && s.path);
const ONE_SCOPE = "Choose a study set or a path, not both.";
export const StadiumScope = z.object(scopeShape).refine(oneScope, ONE_SCOPE);
export type StadiumScopeBody = z.input<typeof StadiumScope>;
export type StadiumChoice = { subject: string; topic: string; set: string | null; path: string | null };
// What a match or a session of training is on, by name: the topic, and its study set or path if it's one of those.
export type ScopeOn = { subject: string; topic: string; set: { _id: string; title: string } | null; path: { _id: string; title: string } | null };

// A question as the stadium shows it: its set, and its topic line (the short topic of the flashcard it's linked to,
// else the set's subtopic). difficulty (null: Auto) is its editors', the one its clock and cost come from on both
// sides of a match (answerTime.ts); explanation ("" for none) shows first under "Why?".
export type StadiumQuestion = {
  _id: string;
  setId: string;
  subtopic: string;
  topic: string;
  question: string;
  answer: string;
  wrongAnswers: string[];
  flashcardId: string | null;
  difficulty: Difficulty | null;
  explanation: string;
};

// Today's daily penalties in a topic, done: the score and each penalty's goal or miss.
export type PenaltiesDone = { score: number; goals: boolean[] };

// GET /api/stadium?tz=…&subject=…&topic=…: the stadium, for everyone (signed out: its topics and their questions).
// Every topic with its study sets and its paths (each step in the topic), for the "Questions from" picker, which
// searches and opens them all.
export const StadiumQuery = z.object({ tz: TimeZone, subject: SubjectName.optional(), topic: ArenaTopic.optional() });
// A topic, or one of its study sets or paths: its questions, your player cards there, how many are fading, and how many
// of its questions you've answered.
export type StadiumScopeView = { _id: string; title: string; questions: number; cards: number; fading: number; answered: number };
export type StadiumArena = Omit<StadiumScopeView, "_id" | "title"> & {
  key: string;
  subject: string;
  topic: string;
  listed: number; // questions in its listed sets: what the daily penalties draw on
  trophies: number;
  beaten: BotLevel[];
  penalties: PenaltiesDone | null; // today's, yours
  sets: (StadiumScopeView & { listed: boolean })[];
  paths: (StadiumScopeView & { steps: { setId: string; title: string }[] })[];
};
export type StadiumHub = {
  day: Day;
  arenas: StadiumArena[]; // ready ones first, then your subjects', then by your cards, then by questions
  last: StadiumChoice | null;
  extraTime: boolean;
  chosen: string | null; // the topic asked for, else the last you chose, else the first (its key)
};

// PUT /api/stadium/choice  StadiumScope: what you chose to play on, remembered for next time and your other devices.

// GET /api/stadium/cards?tz=…&subject=…&topic=…[&set=…|&path=…]&search=…&show=…&page=…: your player cards there, 24 a
// page, the fading first, then by level. search: in the question and its answer. show: all, fading, or one cost.
export const CARDS_PER_PAGE = 24;
export const CARD_FILTERS = ["all", "fading", "cost1", "cost2", "cost3", "cost4"] as const;
export const PlayerCardsQuery = z
  .object({
    ...scopeShape,
    tz: TimeZone,
    search: z.string().trim().max(100).default(""),
    show: z.enum(CARD_FILTERS).default("all"),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
  })
  .refine(oneScope, ONE_SCOPE);
export type PlayerCardView = StadiumQuestion & PlayerCardStats;
export type PlayerCardsPage = { cards: PlayerCardView[]; total: number; page: number; pages: number; counts: { all: number; fading: number; cost: number[] } };

// POST /api/stadium/matches?tz=…  NewMatch: a match against one of the bots the stadium showed (its level and the
// seed it was met with), or a path's final exam, dealt here and kept: its intro shows what was dealt. A match of yours
// dealt and never kicked off is dropped (nothing counts); one still playing is left first (a loss, unless relaxed).
export const NewMatch = z
  .object({
    scope: StadiumScope.optional(),
    exam: ObjectIdHex.optional(),
    level: z.enum(BOT_LEVELS).default("rookie"),
    seed: z.string().regex(BotSeed, "must be a seed"),
  })
  .refine((m) => Boolean(m.scope) !== Boolean(m.exam), "Choose what to play on, or a path's exam.");
// POST /api/stadium/matches/:id/kickoff?tz=…  { relaxed }: the match begins, timed or relaxed (no clock, no trophies;
// never a final exam). From here, leaving it is a loss, and its answers' times are checked against how long it lasts.
// extraTime: as the intro left it (it saves the setting too): the answer clocks the match is checked against.
export const MatchKickoff = z.object({ relaxed: z.boolean().default(false), extraTime: z.boolean().optional() });
export type MatchKickoffBody = z.input<typeof MatchKickoff>;
export type NewMatchBody = z.input<typeof NewMatch>;
// fading: one of your cards that's fading (it plays a level lower: its level is the one it plays at).
export type MatchQuestion = StadiumQuestion & MatchCard & { fading?: boolean };
export type MatchStart = {
  _id: string;
  bot: Bot;
  seed: string;
  relaxed: boolean;
  extraTime: boolean;
  exam: { pathId: string; title: string } | null;
  scope: ScopeOn;
  first: Side;
  mine: MatchQuestion[]; // in the order dealt: the first 4 held
  theirs: MatchQuestion[];
  misses: string[]; // which of theirs you'd missed before, as a Master bot aims (MatchSetup.yourMisses)
  left: { outcome: Outcome; trophies: number } | null; // a match of yours still playing, left to start this one: what it moved your trophies by
};

// POST /api/stadium/matches/:id/finish?tz=…  MatchFinish: what you did (MatchAction, in order), replayed and checked
// here before it counts. left: you left before the final whistle (what you'd answered still counts for your cards).
export const MatchParams = z.object({ id: ObjectIdHex });
const PickInput = z.union([z.literal("answer"), z.number().int().min(0).max(50)]).nullable();
export const MatchActionInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("play"), card: ObjectIdHex }),
  z.object({ kind: z.literal("pass") }),
  z.object({ kind: z.literal("answer"), picked: PickInput, ms, timeOut: z.boolean().default(false) }),
]);
export const MatchFinish = z.object({ actions: z.array(MatchActionInput).max(MATCH.turns + MATCH.goldenGoalTurns), left: z.boolean().default(false) });
export type MatchFinishBody = z.input<typeof MatchFinish>;
export type MatchResult = {
  outcome: Outcome;
  finished: boolean;
  points: { me: number; bot: number };
  goldenGoal: boolean;
  trophies: { change: number; total: number } | null; // null: a relaxed match or an exam
  xp: number;
  unlocked: BotLevel | null; // the bot this win opened
  skill: { pathId: string; title: string; at: string } | null; // a final exam won
  questions: Record<string, QuestionProgress>; // the bot's questions you answered, as your progress has them now
  earned: number; // player cards won
  streak: { count: number; firstToday: boolean };
  timetableDone: boolean;
};

// GET /api/stadium/penalties?tz=…&subject=…&topic=…: today's five in a topic, for everyone (a guest takes them in the
// browser and nothing is kept), each answer marked by its pick, in today's order. Signed in: your try and the table.
export const PenaltiesQuery = z.object({ tz: TimeZone, subject: SubjectName, topic: ArenaTopic });
export type PenaltyQuestion = Omit<StadiumQuestion, "answer" | "wrongAnswers"> & { options: { pick: "answer" | number; text: string }[]; seconds: number };
export type PenaltiesTable = { rows: { rank: number; username: string; name: string; score: number; goals: number; you: boolean }[]; you: { rank: number; score: number } | null; players: number };
export type PenaltiesTry = { _id: string; status: "started" | "done"; score: number; goals: boolean[] };
export type PenaltiesView = { day: Day; subject: string; topic: string; questions: PenaltyQuestion[]; you: PenaltiesTry | null; table: PenaltiesTable | null };

// POST /api/stadium/penalties?tz=…  PenaltiesStart: today's one try, begun (the first penalty is on screen). Again the
// same day: 409, with the try.
export const PenaltiesStart = z.object({ subject: SubjectName, topic: ArenaTopic });
// POST /api/stadium/penalties/:id/finish?tz=…  PenaltiesFinish: the penalties taken, in order (picked, how long each
// took). Sent when the last is taken, or when you leave (the rest count as misses). Once only.
export const PenaltiesFinish = z.object({ shots: z.array(z.object({ picked: PickInput, ms })).max(PENALTIES.count) });
export type PenaltiesFinishBody = z.input<typeof PenaltiesFinish>;
export type PenaltiesResult = PenaltiesDone & { xp: number; table: PenaltiesTable; streak: { count: number; firstToday: boolean }; timetableDone: boolean };

// GET /api/stadium/training?tz=…&subject=…&topic=…[&set=…|&path=…]: a session's cards (your fading ones there, up to 10,
// the longest-forgotten first), how many are fading in all, and what it's on.
export const TrainingQuery = z.object({ ...scopeShape, tz: TimeZone }).refine(oneScope, ONE_SCOPE);
export type TrainingView = { cards: PlayerCardView[]; fading: number; scope: ScopeOn };
// POST /api/stadium/training?tz=…  SaveTraining: a session's answers, a few at a time as it goes (like a class's), so
// leaving halfway loses nothing. session names one session, new each time it starts; seq numbers its batches, and a
// batch sent twice counts once. Each answer must be to one of your player cards.
export const SaveTraining = z.object({
  session: z.string().min(1).max(80),
  seq: z.number().int().min(1).max(1000),
  answers: z.array(z.object({ setId: ObjectIdHex, questionId: ObjectIdHex, correct: z.boolean(), ms })).min(1).max(TRAINING.cards),
});
export type SaveTrainingBody = z.input<typeof SaveTraining>;
export type SavedTraining = { saved: boolean; questions: Record<string, QuestionProgress>; xp: number };
