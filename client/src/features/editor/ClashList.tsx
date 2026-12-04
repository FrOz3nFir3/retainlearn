// Your changes that clash with someone else's (PLAN 14.14, point 4): someone saved changes to the same things after you
// made yours, so yours wait at the top of the editor until you settle each one: keep theirs (yours is dropped), or use
// yours (made in your changes over theirs, live when you save). Each shows both sides: theirs, live now, and yours.
import { useId } from "react";
import type { Change, Clash, EditableSet, Flashcard, Question } from "@retainlearn/core";
import { Button } from "#components/ui/Button.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { plural } from "#utils/format.ts";
import { describeChange } from "./changeText.ts";
import { ChangeView, QuestionPreview } from "./ChangeView.tsx";
import { canUseMine, clashKey } from "./draft.ts";
import type { Draft } from "./useDraft.ts";

type Role = "editor" | "contributor";

export function ClashList({ draft, role }: { draft: Draft; role: Role }) {
  const title = useId();
  const n = draft.clashes.length;
  if (!n) return null;
  return (
    <section aria-labelledby={title} className="rounded-2xl bg-orange-wash px-4 py-3 text-sm">
      <h2 id={title} className="flex items-center gap-2 font-semibold text-orange-ink">
        <Icon name="users" className="size-5 shrink-0" />
        {plural(n, "change")} of yours {n === 1 ? "clashes" : "clash"} with someone else's
      </h2>
      <p className="mt-1 text-ink/70">
        Someone saved changes to the same things after you made yours. For each one, keep theirs, or use yours over theirs {role === "editor" ? "when you save" : "in your suggestion"}.
      </p>
      <ul className="mt-3 space-y-2">
        {draft.clashes.map((clash) => (
          <ClashRow key={clashKey(clash)} clash={clash} draft={draft} />
        ))}
      </ul>
    </section>
  );
}

function ClashRow({ clash, draft }: { clash: Clash; draft: Draft }) {
  const line = describeChange(clash.change, draft.draft);
  const { what, mine } = reasonOf(clash, draft.draft);
  const usable = canUseMine(clash);
  const both = bothSides(clash, draft.draft);
  return (
    <li className="rounded-xl bg-surface p-3">
      <p className="font-semibold">{line.what}</p>
      {line.about && <p className="mt-0.5 line-clamp-2 text-xs text-ink/60">{line.about}</p>}
      <p className="mt-1.5 text-ink/75">
        {what}
        {usable && ` ${mine}`}
      </p>
      {both && <div className="mt-2">{both}</div>}
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        {usable ? (
          <>
            <Button size="sm" onClick={() => draft.settle(clash, false)}>
              Keep theirs
            </Button>
            <Button size="sm" tone="primary" onClick={() => draft.settle(clash, true)}>
              Use mine
            </Button>
          </>
        ) : (
          <Button size="sm" onClick={() => draft.settle(clash, false)}>
            OK
          </Button>
        )}
      </div>
    </li>
  );
}

const flashcardKinds = new Set<Change["kind"]>(["addFlashcard", "editFlashcard", "deleteFlashcard", "orderFlashcards"]);

// What happened, said plainly, and what "Use mine" does.
function reasonOf(clash: Clash, set: EditableSet): { what: string; mine: string } {
  const c = clash.change;
  const item = flashcardKinds.has(c.kind) ? "flashcard" : "quiz question";
  switch (clash.reason) {
    case "gone":
      return { what: `Someone deleted this ${item} after you changed it, so your changes to it can't be used.`, mine: "" };
    case "taken":
      return { what: `This ${item} couldn't be added. Add it again if you still want it.`, mine: "" };
    case "linked": {
      const id = "id" in c ? c.id : "";
      const n = set.questions.filter((q) => q.flashcardId === id).length;
      return {
        what: `Someone linked ${plural(n, "quiz question")} to this flashcard after you deleted it.`,
        mine: `Use mine to delete it, and ${n === 1 ? "that question" : "those questions"} with it.`,
      };
    }
    case "unlinked":
      return c.kind === "addQuestion"
        ? { what: "Someone deleted the flashcard your new quiz question links to.", mine: "Use mine to add it without a link: then link another flashcard, or write an explanation." }
        : { what: "Someone deleted the flashcard you linked this quiz question to.", mine: "Use mine to keep your other changes to it, with its link as it is now." };
    case "changed":
      if (c.kind === "editDetails") return { what: "Someone changed the set's details after you did.", mine: "Use mine to put yours over theirs." };
      if (c.kind === "orderFlashcards" || c.kind === "orderQuestions") return { what: `Someone put the ${item}s in a new order after you did.`, mine: `Use mine to put the ${item}s you moved where you put them.` };
      if (c.kind === "deleteFlashcard" || c.kind === "deleteQuestion") return { what: `Someone changed this ${item} after you deleted it.`, mine: "Use mine to delete it anyway." };
      return { what: `Someone changed this ${item} after you did.`, mine: "Use mine to put your changes over theirs." };
  }
}

// The fields of an item (or the details) named by another object's keys, as the item has them.
const pick = (item: object, keys: object): Record<string, unknown> => Object.fromEntries(Object.keys(keys).map((k) => [k, (item as Record<string, unknown>)[k]]));
// The fields that differ between two versions of an item.
const differing = (a: Record<string, unknown>, b: object): Record<string, unknown> =>
  Object.fromEntries(Object.entries(a).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify((b as Record<string, unknown>)[k])));

// Both sides of a clash: theirs (as it's live now) and yours, field by field; for a delete, what they changed in what
// you deleted; for a new question whose flashcard is gone, the question.
function bothSides(clash: Clash, set: EditableSet) {
  const c = clash.change;
  const now = clash.now;
  const sides: [string, string] = ["Theirs, live now", "Yours"];
  switch (c.kind) {
    case "editFlashcard":
    case "editQuestion":
    case "editDetails":
      if (!now || Array.isArray(now)) return null;
      return <ChangeView change={{ ...c, before: pick(now, c.after) } as Change} set={set} labels={sides} />;
    case "orderFlashcards":
    case "orderQuestions":
      return Array.isArray(now) ? <ChangeView change={{ ...c, before: now }} set={set} labels={sides} /> : null;
    case "deleteFlashcard":
    case "deleteQuestion": {
      if (!now || Array.isArray(now) || clash.reason !== "changed") return null;
      const before = differing(c.before, now);
      const edit = { kind: c.kind === "deleteFlashcard" ? "editFlashcard" : "editQuestion", id: c.id, before, after: pick(now as Flashcard | Question, before) } as Change;
      return <ChangeView change={edit} set={set} labels={["When you deleted it", "Theirs, live now"]} />;
    }
    case "addQuestion":
      return clash.reason === "unlinked" ? <QuestionPreview question={{ _id: c.id, ...c.question, flashcardId: null }} set={set} /> : null;
    case "addFlashcard":
      return null;
  }
}
