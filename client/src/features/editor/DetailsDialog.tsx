// The set's details in your changes: its topic, subtopic and subject (checked by the rules a new set is checked with,
// NewStudySet in core, which also tidies their spaces) and its description. Only what you change goes into your
// changes, saved with the rest; moving the set to another subject moves it to that subject's building once it's saved.
// Opened by the editor's Details button, or by a link to the editor with ?details=open (the classroom's "Edit details").
import { useState } from "react";
import type { FormEvent } from "react";
import { DetailsFields, NewStudySet, STUDY_SET_SUBTOPIC_MAX, STUDY_SET_TOPIC_MAX, SUBJECT_NAME_MAX } from "@retainlearn/core";
import type { Details, z } from "@retainlearn/core";
import { Button } from "#components/ui/Button.tsx";
import { Dialog } from "#components/ui/Dialog.tsx";
import { Field, inputClass, schemaRule, useFieldErrors } from "#components/ui/Field.tsx";
import { RichField } from "#components/ui/RichEditor.tsx";
import { isBlank } from "./shared.ts";

const FORM = "study-set-details";

type Props = {
  // As they are in your changes.
  details: Details;
  eyebrow: string;
  onClose: () => void;
  // The fields you changed.
  onDone: (fields: Partial<Details>) => void;
};

export function DetailsDialog({ details, eyebrow, onClose, onDone }: Props) {
  const form = useFieldErrors({
    topic: schemaRule(NewStudySet.shape.topic),
    subtopic: schemaRule(NewStudySet.shape.subtopic),
    subject: schemaRule(NewStudySet.shape.category),
  });
  const [topic, setTopic] = useState(details.topic);
  const [subtopic, setSubtopic] = useState(details.subtopic);
  const [subject, setSubject] = useState(details.category);
  const [description, setDescription] = useState({ html: details.description, changed: false });
  const [leaving, setLeaving] = useState(false);
  const descriptionHtml = description.changed ? (isBlank(description.html) ? "" : description.html) : details.description;
  const descriptionError = DetailsFields.shape.description.safeParse(descriptionHtml).error?.issues[0]?.message;

  // What you changed, as it will be kept (the names tidied); a field that doesn't pass yet counts as changed.
  const fieldsOf = (): Partial<Details> => {
    const kept = (schema: z.ZodType<string>, value: string) => {
      const out = schema.safeParse(value);
      return out.success ? out.data : value;
    };
    const next = { topic: kept(NewStudySet.shape.topic, topic), subtopic: kept(NewStudySet.shape.subtopic, subtopic), category: kept(NewStudySet.shape.category, subject), description: descriptionHtml };
    return Object.fromEntries((Object.keys(next) as (keyof Details)[]).filter((k) => next[k] !== details[k]).map((k) => [k, next[k]]));
  };
  const changed = Object.keys(fieldsOf()).length > 0;

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!form.check(e.currentTarget) || descriptionError) return;
    const fields = fieldsOf();
    if (Object.keys(fields).length) onDone(fields);
    onClose();
  };

  const footer = leaving ? (
    <>
      <span className="mr-auto self-center text-sm font-semibold text-bell-ink">Close without keeping your edits?</span>
      <Button data-autofocus onClick={() => setLeaving(false)}>
        Keep editing
      </Button>
      <Button tone="danger" onClick={onClose}>
        Discard edits
      </Button>
    </>
  ) : (
    <>
      {!changed && <span className="mr-auto self-center text-xs text-ink/50">No changes yet</span>}
      <Button onClick={onClose}>Cancel</Button>
      <Button type="submit" form={FORM} tone="primary" disabled={!changed}>
        Update details
      </Button>
    </>
  );

  return (
    <Dialog
      title="The set's details"
      eyebrow={eyebrow}
      onClose={onClose}
      onCloseRequest={() => {
        if (!changed) return true;
        setLeaving(true);
        return false;
      }}
      wide
      footer={footer}
    >
      <form id={FORM} noValidate onSubmit={submit} className="space-y-4">
        <Field label="Topic" hint="What it's about. For example: JavaScript" error={form.errors.topic}>
          {({ id, describedBy }) => (
            <input
              id={id}
              aria-describedby={describedBy}
              {...form.field("topic")}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              required
              maxLength={STUDY_SET_TOPIC_MAX}
              autoComplete="off"
              className={inputClass}
            />
          )}
        </Field>
        <Field label="Subtopic" hint="The part of it this set covers. For example: Closures" error={form.errors.subtopic}>
          {({ id, describedBy }) => (
            <input
              id={id}
              aria-describedby={describedBy}
              {...form.field("subtopic")}
              value={subtopic}
              onChange={(e) => setSubtopic(e.target.value)}
              required
              maxLength={STUDY_SET_SUBTOPIC_MAX}
              autoComplete="off"
              className={inputClass}
            />
          )}
        </Field>
        <Field label="Subject" hint="The subject it belongs to, and so its building on the campus. For example: Programming" error={form.errors.subject}>
          {({ id, describedBy }) => (
            <input
              id={id}
              aria-describedby={describedBy}
              {...form.field("subject")}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              required
              maxLength={SUBJECT_NAME_MAX}
              autoComplete="off"
              className={inputClass}
            />
          )}
        </Field>
        <RichField
          label="Description"
          value={details.description}
          onChange={(html, edited) => setDescription({ html, changed: edited })}
          hint="Optional: a line or two on what the set covers, shown on its classroom."
          error={descriptionError}
          placeholder="What the set covers"
          compact
          className="min-h-16"
        />
      </form>
    </Dialog>
  );
}
