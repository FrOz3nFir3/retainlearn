// The path's editors (decision 2, as a study set's reviewers): its author always, and those any editor adds by their
// username. They change it directly and decide on suggestions; only its author deletes it or changes who sees it.
import { useState } from "react";
import type { PathView } from "@retainlearn/core";
import { problemOf } from "#api/problem.ts";
import { Avatar } from "#components/ui/Avatar.tsx";
import { Button } from "#components/ui/Button.tsx";
import { Chip } from "#components/ui/Chip.tsx";
import { Field, inputClass } from "#components/ui/Field.tsx";
import { cx } from "#utils/cx.ts";
import { useAddPathEditorMutation, useRemovePathEditorMutation } from "./pathsApi.ts";

export function PathEditors({ view }: { view: PathView }) {
  const [add, adding] = useAddPathEditorMutation();
  const [take, taking] = useRemovePathEditorMutation();
  const [username, setUsername] = useState("");
  const [note, setNote] = useState<{ text: string; tone: "done" | "failed" } | null>(null);
  const addIt = async () => {
    const name = username.trim().replace(/^@/, "");
    if (!name) return;
    try {
      await add({ id: view._id, username: name }).unwrap();
      setNote({ text: `@${name} is an editor now: their changes apply at once, and they decide on suggestions.`, tone: "done" });
      setUsername("");
    } catch (error) {
      setNote({ text: problemOf(error, "That didn't go through. Check your connection and try again."), tone: "failed" });
    }
  };
  const takeOff = async (person: { _id: string; username: string }) => {
    try {
      await take({ id: view._id, userId: person._id }).unwrap();
      setNote({ text: `@${person.username} is no longer an editor.`, tone: "done" });
    } catch (error) {
      setNote({ text: problemOf(error, "That didn't go through. Check your connection and try again."), tone: "failed" });
    }
  };
  return (
    <section aria-labelledby="path-editors" className="space-y-2">
      <h2 id="path-editors" className="font-display text-lg font-semibold">
        Editors
      </h2>
      <p className="text-xs text-pretty text-ink/55">They change the path directly, and accept or decline what others suggest. Only its author can delete it or change who sees it.</p>
      <ul className="divide-y divide-ink/6 rounded-2xl border border-ink/[0.07] bg-surface">
        {view.author && (
          <li className="flex items-center gap-3 px-3 py-2.5">
            <Avatar name={view.author.name} className="size-8" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{view.author.name}</p>
              <p className="truncate text-xs text-ink/50">{`@${view.author.username}`}</p>
            </div>
            <Chip tone="mint">Author</Chip>
          </li>
        )}
        {view.editors.map((e) => (
          <li key={e._id} className="flex items-center gap-3 px-3 py-2.5">
            <Avatar name={e.name} className="size-8" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{e.name}</p>
              <p className="truncate text-xs text-ink/50">{`@${e.username}`}</p>
            </div>
            <Button size="sm" disabled={taking.isLoading} onClick={() => void takeOff(e)}>
              Take off
            </Button>
          </li>
        ))}
      </ul>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void addIt();
        }}
      >
        <Field label="Add an editor" hint="Their username, as on their profile.">
          {({ id, describedBy }) => (
            <div className="flex flex-wrap gap-2">
              <input id={id} aria-describedby={describedBy} value={username} onChange={(e) => setUsername(e.target.value)} maxLength={31} autoComplete="off" placeholder="username" className={cx(inputClass, "h-10 min-w-0 flex-1 basis-48")} />
              <Button type="submit" disabled={adding.isLoading || !username.trim()}>
                {adding.isLoading ? "Adding…" : "Add"}
              </Button>
            </div>
          )}
        </Field>
      </form>
      <p role="status" className="empty:hidden">
        {note && <span className={cx("block rounded-2xl px-3.5 py-2.5 text-sm", note.tone === "done" ? "bg-mint-wash text-mint-ink" : "bg-rose-wash text-rose-ink")}>{note.text}</span>}
      </p>
    </section>
  );
}
