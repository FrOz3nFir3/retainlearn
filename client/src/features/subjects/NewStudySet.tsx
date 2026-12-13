// "New study set" in a subject: its topic and the part of it the set covers, checked as you leave each field and on
// submit, by the rules the server checks them with. The topic field suggests the subject's topics as you type (a
// <datalist>, guide: forms), so "JS" doesn't start a topic of its own beside "JavaScript", and starts with the topic
// picked on the page. Created, its editor opens, to add its flashcards, and its subject goes on your campus if it
// isn't there yet (your sets live in your buildings): with that topic alone, when it's one of two or more already.
import { useId, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { NewStudySet as NewStudySetBody, STUDY_SET_SUBTOPIC_MAX, STUDY_SET_TOPIC_MAX, sameTopic } from "@retainlearn/core";
import { Button } from "#components/ui/Button.tsx";
import { Dialog } from "#components/ui/Dialog.tsx";
import { Field, inputClass, schemaRule, useFieldErrors } from "#components/ui/Field.tsx";
import { setPath } from "#features/classes/modes.ts";
import { problemOf } from "#api/problem.ts";
import { browserTimeZone } from "#utils/format.ts";
import { useAddSubjectMutation, useCreateStudySetMutation } from "./subjectsApi.ts";

const FORM = "new-study-set";

// topics: the subject's topics; topic: the one picked on its page (null: All).
type Props = { subject: string; onCampus: boolean; topics: readonly string[]; topic: string | null; onClose: () => void };
export function NewStudySet({ subject, onCampus, topics, topic, onClose }: Props) {
  const navigate = useNavigate();
  const suggestions = useId();
  const [createStudySet, { isLoading }] = useCreateStudySetMutation();
  const [addSubject] = useAddSubjectMutation();
  const form = useFieldErrors({ topic: schemaRule(NewStudySetBody.shape.topic), subtopic: schemaRule(NewStudySetBody.shape.subtopic) });
  const [failed, setFailed] = useState<string | null>(null);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFailed(null);
    if (!form.check(e.currentTarget)) return;
    const data = new FormData(e.currentTarget);
    try {
      const named = String(data.get("topic"));
      const set = await createStudySet({ topic: named, subtopic: String(data.get("subtopic")), category: subject }).unwrap();
      const one = topics.length >= 2 ? topics.find((t) => sameTopic(t, named)) : undefined;
      if (!onCampus) void addSubject({ name: subject, tz: browserTimeZone(), ...(one ? { topics: [one] } : {}) });
      navigate(`${setPath(set._id)}/edit`);
    } catch (error) {
      const duplicate = (error as { status?: unknown }).status === 409;
      setFailed(duplicate ? `${subject} has a study set with this topic and subtopic already. Open it, or name this one differently.` : problemOf(error, "The study set wasn't created. Check your connection, then try again."));
    }
  };

  return (
    <Dialog
      title="New study set"
      eyebrow={`In ${subject}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" form={FORM} tone="primary" disabled={isLoading}>
            {isLoading ? "Creating…" : "Create study set"}
          </Button>
        </>
      }
    >
      <form id={FORM} noValidate onSubmit={(e) => void submit(e)} className="space-y-4">
        <Field label="Topic" hint="What it's about. For example: JavaScript" error={form.errors.topic}>
          {({ id, describedBy }) => (
            <>
              <input
                id={id}
                aria-describedby={describedBy}
                {...form.field("topic")}
                defaultValue={topic ?? ""}
                list={topics.length ? suggestions : undefined}
                required
                maxLength={STUDY_SET_TOPIC_MAX}
                autoComplete="off"
                enterKeyHint="next"
                className={inputClass}
              />
              {topics.length > 0 && (
                <datalist id={suggestions}>
                  {topics.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
              )}
            </>
          )}
        </Field>
        <Field label="Subtopic" hint="The part of it this set covers, short and specific. For example: Closures" error={form.errors.subtopic}>
          {({ id, describedBy }) => (
            <input id={id} aria-describedby={describedBy} {...form.field("subtopic")} data-autofocus={topic ? true : undefined} required maxLength={STUDY_SET_SUBTOPIC_MAX} autoComplete="off" enterKeyHint="done" className={inputClass} />
          )}
        </Field>
        <div role="alert" className="empty:hidden">
          {failed && <p className="rounded-2xl bg-rose-wash px-3.5 py-2.5 text-sm text-rose-ink">{failed}</p>}
        </div>
      </form>
    </Dialog>
  );
}
