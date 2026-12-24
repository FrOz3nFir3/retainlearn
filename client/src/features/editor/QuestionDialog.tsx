// A quiz question in a dialog, new or changed: the question, its correct answer, the wrong options (one to seven; a
// class shows the answer with up to three of them, shuffled), its difficulty (Auto, worked out from its content, or
// picked) with the time it gives in matches and the player card's cost, and why the answer is right: the flashcard that
// teaches it (suggested from the set's words) and an explanation. A new question needs one of the two. How a quiz can
// ask it another way once it's held (think first, true or false), or the usual way only. What's done here
// goes into your changes (the bar saves or suggests them). A guest sees it, with a way to sign in.
import { useId, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { DIFFICULTIES, DIFFICULTY, EDITING, closestFlashcards, costOf, difficultyOf, timeParts } from "@retainlearn/core";
import type { Difficulty, Flashcard, Question, QuestionFields } from "@retainlearn/core";
import { Button, buttonClass } from "#components/ui/Button.tsx";
import { Chip } from "#components/ui/Chip.tsx";
import { Dialog } from "#components/ui/Dialog.tsx";
import { Field } from "#components/ui/Field.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { IconButton } from "#components/ui/IconButton.tsx";
import { PickList } from "#components/ui/PickList.tsx";
import { RichEditor, RichField } from "#components/ui/RichEditor.tsx";
import { RichText } from "#components/ui/RichText.tsx";
import { fitsTrueFalse, leansOnOthers } from "#features/classes/formats.ts";
import { cx } from "#utils/cx.ts";
import { plural } from "#utils/format.ts";
import { textOf } from "#utils/safeHtml.ts";
import { DifficultyChip, LinkPicks, timeText, whyOf } from "./QuestionMeta.tsx";
import { flashcardOptions, isBlank, sameText } from "./shared.ts";
import type { Access } from "./shared.ts";

type Props = {
  eyebrow: string;
  // As it is in your changes; null: a new one.
  question: Question | null;
  index: number;
  // The flashcards as they are in your changes, to link.
  flashcards: readonly Flashcard[];
  // A new question added from a flashcard is linked to it.
  linkTo?: string | null;
  access: Access;
  onClose: () => void;
  // A change's fields: the ones changed, or all of a new one's.
  onDone: (fields: Partial<QuestionFields>) => void;
};

// A wrong option as it's edited: its text as it was (original) is kept when it wasn't touched.
type Option = { key: string; html: string; changed: boolean; original: string | null };
let made = 0;
const blankOption = (): Option => ({ key: `new-${made++}`, html: "", changed: false, original: null });
const LAST_OPTION = "A quiz question needs at least one wrong option.";
const wordsIn = (html: string) => textOf(html).split(" ").filter(Boolean).length;

export function QuestionDialog(props: Props) {
  return props.access === "guest" ? props.question && <QuestionView {...props} question={props.question} /> : <QuestionForm {...props} />;
}

function QuestionForm({ eyebrow, question, index, flashcards, linkTo, onClose, onDone }: Props) {
  const exists = (id: string | null | undefined) => !!id && flashcards.some((f) => f._id === id);
  const [text, setText] = useState({ html: question?.question ?? "", changed: false });
  const [answer, setAnswer] = useState({ html: question?.answer ?? "", changed: false });
  const original = useRef<Option[]>((question?.wrongAnswers ?? []).map((html, i) => ({ key: `kept-${i}`, html, changed: false, original: html })));
  const [options, setOptions] = useState<Option[]>(() => (question ? original.current : [blankOption(), blankOption(), blankOption()]));
  const [link, setLink] = useState<string>(() => [question?.flashcardId, linkTo].find(exists) ?? "");
  const [difficulty, setDifficulty] = useState<Difficulty | null>(question?.difficulty ?? null);
  const [explanation, setExplanation] = useState({ html: question?.explanation ?? "", changed: false });
  const [usualOnly, setUsualOnly] = useState(question?.usualOnly === true);
  const [tried, setTried] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const radioName = useId();
  const refs = { question: useRef<HTMLDivElement>(null), answer: useRef<HTMLDivElement>(null), options: useRef<HTMLFieldSetElement>(null), why: useRef<HTMLElement>(null) };
  // Suggestions are for questions that start without a link (new ones, or the odd unlinked one).
  const [suggest] = useState(() => !exists(question?.flashcardId) && !exists(linkTo));

  // A field you didn't touch keeps its text as it was (the editor tidies what it loads).
  const textHtml = text.changed || !question ? text.html : question.question;
  const answerHtml = answer.changed || !question ? answer.html : question.answer;
  const explanationHtml = explanation.changed || !question ? (isBlank(explanation.html) ? "" : explanation.html) : question.explanation;
  const wrongAnswers = useMemo(() => options.map((o) => (o.changed || o.original === null ? o.html : o.original)), [options]);
  const content = { question: textHtml, answer: answerHtml, wrongAnswers, difficulty };
  const timing = timeParts(content);
  const estimate = difficultyOf({ ...content, difficulty: null }).level;
  const cost = costOf(content);
  const enough = wordsIn(textHtml) + wordsIn(answerHtml) >= 4;
  const picks = useMemo(
    () => (suggest && enough ? closestFlashcards({ question: textHtml, answer: answerHtml, wrongAnswers }, flashcards, 3) : []),
    [suggest, enough, textHtml, answerHtml, wrongAnswers, flashcards],
  );

  const tooLong = (html: string) => html.length > EDITING.html;
  const optionErrors = options.map((o, i) => {
    if (isBlank(o.html)) return "Write this option, or remove it.";
    if (tooLong(o.html)) return `Keep it to ${EDITING.html.toLocaleString("en")} characters.`;
    if (!isBlank(answerHtml) && sameText(o.html, answerHtml)) return "It's the same as the correct answer.";
    if (options.some((p, j) => j < i && !isBlank(p.html) && sameText(p.html, o.html))) return "It's the same as another option.";
    return null;
  });
  const why = whyOf({ flashcardId: link || null, explanation: explanationHtml }, flashcards);
  const errors = {
    question: isBlank(textHtml) ? "Add a question." : tooLong(textHtml) ? `Keep the question to ${EDITING.html.toLocaleString("en")} characters.` : null,
    answer: isBlank(answerHtml) ? "Add the correct answer." : tooLong(answerHtml) ? `Keep the answer to ${EDITING.html.toLocaleString("en")} characters.` : null,
    // Every new question needs a "why"; one already in the set without it only gets a warning.
    why: !question && !why.has ? "Link the flashcard that teaches it, or write an explanation. Learners who miss it need something to read." : null,
  };
  const valid = !errors.question && !errors.answer && !errors.why && optionErrors.every((e) => !e);

  const optionsChanged = options.length !== original.current.length || options.some((o, i) => o.changed || o.key !== original.current[i]?.key);
  const fields: Partial<QuestionFields> = question
    ? {
        ...(text.changed ? { question: textHtml } : {}),
        ...(answer.changed ? { answer: answerHtml } : {}),
        ...(optionsChanged ? { wrongAnswers } : {}),
        ...((link || null) !== question.flashcardId ? { flashcardId: link || null } : {}),
        ...(difficulty !== question.difficulty ? { difficulty } : {}),
        ...(explanation.changed && explanationHtml !== question.explanation ? { explanation: explanationHtml } : {}),
        ...(usualOnly !== (question.usualOnly === true) ? { usualOnly } : {}),
      }
    : { question: textHtml, answer: answerHtml, wrongAnswers, flashcardId: link || null, difficulty, explanation: explanationHtml, ...(usualOnly ? { usualOnly: true } : {}) };
  // True or false, by the quiz's own rule (formats.ts), on the options written so far.
  const filled = { answer: answerHtml, wrongAnswers: wrongAnswers.filter((w) => !isBlank(w)) };
  const trueFalse = fitsTrueFalse(filled) ? null : leansOnOthers(filled) ? 'an option only makes sense beside the others ("all of the above")' : "it needs 3 wrong options";
  const changed = question ? Object.keys(fields).length > 0 : !isBlank(textHtml) || !isBlank(answerHtml) || options.some((o) => !isBlank(o.html));
  const linkTarget = linkTo ? flashcards.findIndex((f) => f._id === linkTo) : -1;

  const updateOption = (key: string, html: string, c: boolean) => setOptions((list) => list.map((o) => (o.key === key ? { ...o, html, changed: c } : o)));
  const done = () => {
    setTried(true);
    if (!changed) return;
    if (!valid) {
      const first = errors.question ? "question" : errors.answer ? "answer" : optionErrors.some(Boolean) ? "options" : "why";
      refs[first].current?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    onDone(fields);
    onClose();
  };

  return (
    <Dialog
      title={question ? `Edit quiz question ${index + 1}` : "New quiz question"}
      eyebrow={eyebrow}
      onClose={onClose}
      onCloseRequest={() => {
        if (!changed) return true;
        setLeaving(true);
        return false;
      }}
      wide
      footer={
        leaving ? (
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
            <span className="mr-auto self-center text-xs text-ink/65">
              {question && !changed ? "No changes yet" : `Learners see the answer and up to ${Math.min(3, options.length)} wrong ${options.length === 1 ? "option" : "options"}, shuffled`}
            </span>
            <Button onClick={onClose}>Cancel</Button>
            <Button tone="primary" disabled={!changed} onClick={done}>
              {question ? "Update question" : "Add question"}
            </Button>
          </>
        )
      }
    >
      <div className="space-y-4">
        <div ref={refs.question}>
          <RichField label="Question" value={question?.question ?? ""} onChange={(html, c) => setText({ html, changed: c })} error={tried ? errors.question : null} placeholder="Ask one clear thing" className="min-h-16" />
        </div>
        <div ref={refs.answer}>
          <RichField
            label="Correct answer"
            value={question?.answer ?? ""}
            onChange={(html, c) => setAnswer({ html, changed: c })}
            error={tried ? errors.answer : null}
            hint="Keep it short: it sits next to the wrong options."
            placeholder="The right answer"
            compact
            className="min-h-11"
          />
        </div>

        <fieldset ref={refs.options} className="space-y-2">
          <legend className="mb-1.5 text-sm font-semibold">Wrong options</legend>
          {options.map((o, i) => (
            <div key={o.key}>
              <div className="flex items-start gap-2">
                <span aria-hidden="true" className="mt-11 grid size-6 shrink-0 place-items-center rounded-md bg-ink/[0.06] text-xs font-bold text-ink/65">
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <RichEditor
                    label={`Wrong option ${i + 1}`}
                    value={o.original ?? ""}
                    onChange={(html, c) => updateOption(o.key, html, c)}
                    invalid={tried && !!optionErrors[i]}
                    placeholder="A believable wrong answer"
                    compact
                    className="min-h-10"
                  />
                </div>
                <IconButton
                  icon="x"
                  label={`Remove wrong option ${i + 1}`}
                  size="sm"
                  className="mt-10"
                  disabled={options.length <= 1}
                  title={options.length <= 1 ? LAST_OPTION : `Remove wrong option ${i + 1}`}
                  aria-describedby={options.length <= 1 ? `${radioName}-last-option` : undefined}
                  onClick={() => setOptions((list) => list.filter((x) => x.key !== o.key))}
                />
              </div>
              {tried && optionErrors[i] && <p className="mt-1 ml-8 text-xs font-medium text-rose-ink">{optionErrors[i]}</p>}
            </div>
          ))}
          {/* Why the last one can't be removed, for everyone: a disabled button's hover hint reaches neither the
              keyboard nor every screen reader (guide: tooltip). */}
          {options.length <= 1 && (
            <p id={`${radioName}-last-option`} className="ml-8 text-xs text-ink/65">
              {LAST_OPTION}
            </p>
          )}
          <Button size="sm" icon="plus" disabled={options.length >= EDITING.wrongAnswers.max} onClick={() => setOptions((list) => [...list, blankOption()])}>
            Add a wrong option
          </Button>
        </fieldset>

        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold">Difficulty</legend>
          <div className="flex flex-wrap gap-1.5">
            {[null, ...DIFFICULTIES].map((level) => {
              const on = difficulty === level;
              return (
                <label
                  key={level ?? "auto"}
                  className={cx(
                    "flex min-h-9 cursor-pointer items-center rounded-full border px-3 text-sm font-semibold transition-colors has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-brand/20 pointer-coarse:min-h-11",
                    on ? "border-brand bg-brand text-white" : "border-ink/12 bg-surface text-ink/70 hover:border-brand/50",
                  )}
                >
                  <input type="radio" name={radioName} className="sr-only" checked={on} onChange={() => setDifficulty(level)} />
                  {level ? DIFFICULTY[level].label : `Auto: ${DIFFICULTY[estimate].label}`}
                </label>
              );
            })}
          </div>
          <p className="mt-2 flex items-start gap-2 rounded-xl bg-ink/[0.035] px-3 py-2 text-xs text-ink/65">
            <Icon name="clock" className="mt-px size-4 shrink-0 text-ink/45" />
            <span>
              <strong className="font-semibold text-ink">{timing.seconds} s to answer in matches</strong>: {timeText(timing)}. It plays as a {cost}-cost player card.
            </span>
          </p>
          <p className="mt-1.5 text-xs text-ink/65">Auto guesses from the length, the code and whether it asks what the code logs. Pick a level when the guess is off, like a short question with tricky output.</p>
        </fieldset>

        <section aria-labelledby={`${radioName}-ways`} className="rounded-xl border border-ink/10 p-3 text-sm">
          <h2 id={`${radioName}-ways`} className="flex items-center gap-2 font-semibold">
            <Icon name="layers" className="size-4 text-brand-ink" />
            How a quiz can ask it
          </h2>
          <p className="mt-1 text-xs text-ink/65">
            Once someone holds it as a player card, a quiz may hide the options until they've thought of the answer
            {trueFalse ? "." : ", or show one answer and ask true or false (a false one is then put right from the others)."}
          </p>
          {trueFalse && <p className="mt-1 text-xs text-ink/65">Never true or false: {trueFalse}.</p>}
          <label className="mt-2 flex cursor-pointer gap-2.5 rounded-xl border border-ink/10 bg-surface p-3 hover:border-ink/25">
            <input type="checkbox" className="mt-0.5 accent-brand" checked={usualOnly} onChange={(e) => setUsualOnly(e.target.checked)} />
            <span>
              <span className="font-semibold">Ask the usual way only</span>
              <span className="block text-xs text-ink/65">The options from the start, every time.</span>
            </span>
          </label>
        </section>

        <section ref={refs.why} aria-labelledby={`${radioName}-why`} className="space-y-3 rounded-2xl border border-ink/[0.08] p-3 sm:p-4">
          <div>
            <h2 id={`${radioName}-why`} className="text-sm font-semibold">
              Why it's right
            </h2>
            <p className="mt-0.5 text-xs text-ink/65">
              Shown after someone answers, most of all when they miss it. Link the flashcard that teaches it, write an explanation, or both.{!question && " A new question needs at least one."}
            </p>
          </div>
          {tried && errors.why && (
            <p role="alert" className="rounded-xl bg-rose-wash px-3 py-2 text-xs font-medium text-rose-ink">
              {errors.why}
            </p>
          )}
          {question && !why.has && <p className="rounded-xl bg-bell-wash px-3 py-2 text-xs font-medium text-bell-ink">This question has no "why" yet, so people who miss it get nothing to read. You can still keep it without one.</p>}

          <Field label="The flashcard that teaches it" hint="Type a word from it, or its number, to find it. Learners who miss the question read this flashcard, and the question comes up with it in rounds.">
            {({ id, describedBy }) => <PickList id={id} aria-describedby={describedBy} value={link} onChange={setLink} options={flashcardOptions(flashcards, [{ value: "", label: "Not linked" }])} />}
          </Field>
          {!question && linkTarget >= 0 && link === linkTo && (
            <p className="flex items-start gap-2 text-xs text-brand-ink">
              <Icon name="review" className="mt-px size-4 shrink-0" /> Linked to flashcard {linkTarget + 1} because you're adding this question from it. Pick another above if it belongs elsewhere.
            </p>
          )}
          {suggest && (
            <div>
              <h3 className="mb-1.5 text-xs font-semibold text-ink/65">Suggested from this set</h3>
              {!enough ? (
                <p className="text-xs text-ink/65">Suggestions appear once the question and answer have a few words.</p>
              ) : picks.length ? (
                <>
                  <LinkPicks picks={picks} flashcards={flashcards} value={link || null} onPick={setLink} />
                  <p className="mt-1.5 text-[11px] text-ink/65">Matched by the words they share, so check it's the one that teaches this.</p>
                </>
              ) : (
                <p className="text-xs text-ink/65">No close matches in this set. Pick one from the list, or write an explanation.</p>
              )}
            </div>
          )}

          <RichField
            label="Explanation"
            value={question?.explanation ?? ""}
            onChange={(html, c) => setExplanation({ html, changed: c })}
            hint="Why the right answer is right, in a sentence or two. Shown first when someone misses it."
            placeholder="Why is the right answer right?"
            className="min-h-16"
          />
        </section>
      </div>
    </Dialog>
  );
}

function QuestionView({ eyebrow, question, index, flashcards, onClose }: Props & { question: Question }) {
  const location = useLocation();
  const why = whyOf(question, flashcards);
  return (
    <Dialog
      title={`Quiz question ${index + 1}`}
      eyebrow={eyebrow}
      onClose={onClose}
      wide
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Link to="/sign-in" state={{ returnTo: `${location.pathname}${location.search}` }} className={buttonClass("primary")}>
            Sign in to edit
          </Link>
        </>
      }
    >
      <div className="space-y-4">
        <RichText html={question.question} />
        <ul className="space-y-1.5">
          <li className="rounded-xl border border-mint bg-mint-wash px-3 py-2">
            <span className="sr-only">Correct answer: </span>
            <RichText html={question.answer} className="!text-sm" />
          </li>
          {question.wrongAnswers.map((html, i) => (
            <li key={i} className="rounded-xl border border-ink/10 px-3 py-2">
              <span className="sr-only">Wrong option: </span>
              <RichText html={html} className="!text-sm" />
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-1.5">
          {why.linked >= 0 ? <Chip tone="brand">Linked to flashcard {why.linked + 1}</Chip> : !why.has && <Chip tone="orange">No "why" yet</Chip>}
          <Chip>{plural(question.wrongAnswers.length + 1, "option")}</Chip>
          <DifficultyChip question={question} />
        </div>
        {why.explained && (
          <section>
            <h2 className="mb-1 text-xs font-semibold text-ink/65">Explanation</h2>
            <RichText html={question.explanation} />
          </section>
        )}
      </div>
    </Dialog>
  );
}
