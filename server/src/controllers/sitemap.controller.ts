// The sitemap (/api/sitemap.xml): the site's public pages for search engines, each with when it last changed where
// that's known. The home page and the two lists, every listed study set worth finding (core's worthFinding: five
// flashcards and questions or more), every subject with one, and every listed public path. Listed only: a new
// account's sets and paths join once it's trusted, and reported ones leave; an empty set joins once it's filled. A
// set's date is when its content last changed (contentAt), not any save. Caches keep it for an hour.
// One sitemap holds 50,000 addresses (or 50 MB) at most: near that, this becomes a sitemap index pointing to pages of
// them (/api/sitemap-index.xml, then /api/sitemap/sets.xml?page=1, ...).
import type { Request, Response } from "express";
import { subjectName } from "@retainlearn/core";
import env from "#config/env.js";
import StudySet from "#models/studySets/studySets.mongo.ts";
import { findableFilter, listedFilter } from "#models/studySets/studySets.model.ts";
import Path from "#models/paths/paths.mongo.ts";

const XML_ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };
const escapeXml = (text: string) => text.replace(/[&<>"']/g, (c) => XML_ESCAPES[c] ?? c);

// One page's entry: its address on the site, how often it changes, its priority among the site's pages, and when it
// last changed.
const entry = (path: string, changefreq: "weekly" | "monthly", priority: number, lastmod?: Date | null) =>
  `  <url>\n    <loc>${escapeXml(env.BASE_URL + path)}</loc>\n` +
  (lastmod ? `    <lastmod>${lastmod.toISOString()}</lastmod>\n` : "") +
  `    <changefreq>${changefreq}</changefreq>\n    <priority>${priority}</priority>\n  </url>\n`;

export async function generateSitemap(_req: Request, res: Response) {
  try {
    const listed = listedFilter();
    const findable = { $and: [listed, findableFilter()] };
    const [subjects, sets, paths] = await Promise.all([
      // Sorted: a group's order is the database's choice, and could change from one call to the next.
      StudySet.aggregate<{ _id: string | null; lastMod: Date | null }>([{ $match: findable }, { $group: { _id: "$category", lastMod: { $max: "$contentAt" } } }, { $sort: { _id: 1 } }]),
      StudySet.find(findable, "_id contentAt").lean(),
      Path.find({ visibility: "public", deletedAt: null, ...listed }, "_id contentAt").lean(),
    ]);
    const xml = [
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`,
      entry("/", "weekly", 1.0),
      entry("/subjects", "weekly", 0.8),
      entry("/paths", "weekly", 0.7),
      // A subject's page at the address the app gives it: its name as sets keep their subject (core's subjectName).
      ...subjects.flatMap((subject) => (subject._id ? [entry(`/subjects/${encodeURIComponent(subjectName(subject._id))}`, "weekly", 0.7, subject.lastMod)] : [])),
      ...sets.map((set) => entry(`/study-sets/${set._id}`, "monthly", 0.6, set.contentAt)),
      ...paths.map((path) => entry(`/paths/${path._id}`, "weekly", 0.6, path.contentAt)),
      `</urlset>`,
    ].join("");
    res.header("Content-Type", "application/xml");
    res.set("Cache-Control", "public, max-age=3600");
    res.status(200).send(xml);
  } catch (error) {
    console.error("Error generating sitemap:", error);
    res.status(500).send("Error generating sitemap");
  }
}
