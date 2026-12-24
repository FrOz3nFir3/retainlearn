// The subjects: every subject with its counts, a page at a time, one subject's study sets, and what in a subject has
// the words searched for. Public, like their pages: what you've done in them comes from your campus and your report
// card, which the pages already have.
import type { Request, Response } from "express";
import { SUBJECTS_PER_PAGE, SubjectParams, SubjectSearchQuery, SubjectsQuery } from "@retainlearn/core";
import type { Subject, SubjectSearch, SubjectsPage } from "@retainlearn/core";
import { inputOf } from "#middleware/validate.ts";
import { searchSubject, subjectSets, subjectsPage } from "#models/studySets/studySets.model.ts";

export const subjectsInput = { query: SubjectsQuery };
export const subjectInput = { params: SubjectParams };
export const searchInput = { params: SubjectParams, query: SubjectSearchQuery };

// GET /api/subjects?search=…&page=…
export async function getSubjects(req: Request, res: Response) {
  const { query } = inputOf<typeof subjectsInput>(res);
  const { subjects, total, sets, setsTotal } = await subjectsPage(query.search, query.page);
  res.json({ subjects, total, page: query.page, pages: Math.ceil(total / SUBJECTS_PER_PAGE), sets, setsTotal } satisfies SubjectsPage);
}

// GET /api/subjects/:name
export async function getSubject(req: Request, res: Response) {
  const { params } = inputOf<typeof subjectInput>(res);
  res.json({ name: params.name, sets: await subjectSets(params.name) } satisfies Subject);
}

// GET /api/subjects/:name/search?q=…&topic=…
export async function getSubjectSearch(req: Request, res: Response) {
  const { params, query } = inputOf<typeof searchInput>(res);
  res.json((await searchSubject(params.name, query.q, query.topic)) satisfies SubjectSearch);
}
