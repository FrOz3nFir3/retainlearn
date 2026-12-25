// What a public page is called, in the browser's tab, in search results and in link previews: a study set's, a
// subject's and a path's. One wording for the app's pages and for the server, which answers it for link previews
// (they don't run the app). The title is without the site's name (tabTitle adds it); the description is plain text
// (an HTML description is made plain by whoever has it); noindex keeps a page out of search results.
export type PageHead = { title: string; description: string; noindex: boolean };

// How many, as the app writes it: "1 study set", "1,001 flashcards".
const count = (n: number, one: string): string => `${n.toLocaleString("en")} ${n === 1 ? one : `${one}s`}`;

export const tabTitle = (title: string): string => `${title} - RetainLearn`;

// A study set's page: its topic and subtopic; an unlisted set (a new account's, till it's trusted) stays out of search.
export function setHead(set: { topic: string; subtopic: string; category: string; description: string; listed: boolean }): PageHead {
  const name = `${set.topic}: ${set.subtopic}`;
  return { title: name, description: set.description || `Study ${name}, in ${set.category}, with flashcards and quizzes.`, noindex: !set.listed };
}

// A subject's page: its name and what's in it; one with no study sets stays out of search.
export function subjectHead(subject: { name: string; sets: number; flashcards: number; questions: number }): PageHead {
  const counts = `${count(subject.sets, "study set")}, ${count(subject.flashcards, "flashcard")}, ${count(subject.questions, "question")}`;
  return { title: subject.name, description: `Study ${subject.name} on RetainLearn: ${counts}, reviewed and quizzed until they stick.`, noindex: subject.sets === 0 };
}

// A skill path's page: its title; a private one (visible: false) or an unlisted one stays out of search.
export function pathHead(path: { title: string; category: string; description: string; steps: number; visible: boolean; listed: boolean }): PageHead {
  return {
    title: path.title,
    description: path.description || `A skill path in ${path.category} on RetainLearn: ${count(path.steps, "step")}, in order.`,
    noindex: !path.visible || !path.listed,
  };
}
