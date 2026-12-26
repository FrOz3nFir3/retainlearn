// A public page's link preview (/api/previews?path=…): what a study set's, a subject's or a path's page is called, as a
// signed-out visitor sees it, for link previews and crawlers that don't run the app (the site's edge worker writes it
// into the page). The same wording as the pages themselves (core's pageHeads). Kept by caches for an hour: a renamed
// set's preview catches up within it. 404 for any other page, an unknown one, a private path, or a set or path not
// listed yet: a new account's waits a while before it is (against spam), and till then its link shows the site's own
// preview, not its title under the site's name. Likewise a set too thin to be found (core's worthFinding), and a
// subject with no set that isn't.
import type { Request, Response } from "express";
import { PreviewQuery, SubjectName, pathHead, plainText, setHead, subjectHead, tabTitle, worthFinding } from "@retainlearn/core";
import type { PageHead, Preview } from "@retainlearn/core";
import { inputOf } from "#middleware/validate.ts";
import { setForHead, subjectSets } from "#models/studySets/studySets.model.ts";
import { canSee, listedNow, pathById } from "#models/paths/paths.model.ts";

export const previewInput = { query: PreviewQuery };

const SET = /^\/study-sets\/([0-9a-f]{24})\/?$/;
const SUBJECT = /^\/subjects\/([^/]+)\/?$/;
const PATH = /^\/paths\/([0-9a-f]{24})\/?$/;

// A subject's name from its link ("Computer%20Science"), as it's kept; null for one that can't be a subject's.
function subjectOf(segment: string): string | null {
  try {
    const name = SubjectName.safeParse(decodeURIComponent(segment));
    return name.success ? name.data : null;
  } catch {
    return null; // a broken %-escape
  }
}

async function headOf(path: string): Promise<PageHead | null> {
  const set = SET.exec(path);
  if (set) {
    const found = await setForHead(set[1]!);
    return found && setHead({ ...found, description: plainText(found.description) });
  }
  const subject = SUBJECT.exec(path);
  if (subject) {
    const name = subjectOf(subject[1]!);
    const sets = name ? await subjectSets(name) : [];
    if (!name || sets.length === 0) return null;
    const sum = (pick: (s: (typeof sets)[number]) => number) => sets.reduce((n, s) => n + pick(s), 0);
    return subjectHead({ name, sets: sets.length, flashcards: sum((s) => s.flashcards), questions: sum((s) => s.questions), findable: sets.filter(worthFinding).length });
  }
  const route = PATH.exec(path);
  if (route) {
    const found = await pathById(route[1]!);
    if (!found || !canSee(found, null)) return null;
    return pathHead({ title: found.title, category: found.category, description: found.description ?? "", steps: found.steps.length, visible: true, listed: listedNow(found) });
  }
  return null;
}

// GET /api/previews?path=/study-sets/…
export async function getPreview(_req: Request, res: Response) {
  const { query } = inputOf<typeof previewInput>(res);
  const head = await headOf(query.path);
  if (!head || head.noindex) return res.status(404).json({ error: "There's no preview for that page" });
  res.set("Cache-Control", "public, max-age=3600");
  res.json({ title: tabTitle(head.title), description: head.description } satisfies Preview);
}
