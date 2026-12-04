// A flashcard's answer part by part, as its recall points see it (the prototype's RecallMap): the titles, each point
// (asked or not, its prompt, and where it came from), the sentence that prompts a list, and the parts no point asks,
// each with "Make it a point". Nothing here changes the answer: its editors only choose what's asked, and how
// (core's RecallOverrides, by key; recallPoints.ts applies them).
import { EDITING } from "@retainlearn/core";
import { Chip } from "#components/ui/Chip.tsx";
import type { ChipTone } from "#components/ui/Chip.tsx";
import { inputClass } from "#components/ui/Field.tsx";
import type { AnswerAnalysis, AnswerBlock, RecallPoint } from "#features/classes/recallPoints.ts";
import { cx } from "#utils/cx.ts";
import { textOf } from "#utils/safeHtml.ts";
import { clip } from "./shared.ts";

// One point's change as it's being made (false and "" for undone; recallOf keeps what's real).
export type Override = { label?: string; hidden?: boolean; split?: boolean; add?: boolean };
export type Overrides = Record<string, Override>;

// Where a point came from, as the editor names it.
const SOURCE: Record<RecallPoint["kind"], [string, ChipTone]> = {
  label: ["Bold label", "cold"],
  list: ["List", "cold"],
  section: ["Part's text", "cold"],
  opening: ["Opening", "cold"],
  item: ["Bullet", "cold"],
  added: ["Added by you", "mint"],
};

type Props = { analysis: AnswerAnalysis; overrides: Overrides; onOverride: (key: string, patch: Override) => void; readOnly?: boolean };

export function RecallMap({ analysis, overrides, onOverride, readOnly = false }: Props) {
  const starts = new Map<number, RecallPoint[]>(); // a block's index: the points that start in it
  for (const p of analysis.points) starts.set(Math.floor(p.at), [...(starts.get(Math.floor(p.at)) ?? []), p]);
  return (
    <ol className="mt-2 space-y-1.5" aria-label="The answer's parts and recall points">
      {analysis.blocks.map((b) => {
        if (b.kind === "title") {
          return (
            <li key={b.at} className="pt-2 text-xs font-semibold text-ink/60 first:pt-0">
              {clip(b.text, 90)}
            </li>
          );
        }
        if (b.role === "point") return (starts.get(b.at) ?? []).map((p) => <PointRow key={p.key} point={p} overrides={overrides} onOverride={onOverride} readOnly={readOnly} />);
        if (b.role === "prompt") return <Quiet key={b.at} block={b} note="Prompts the list below" />;
        const o = (b.key && overrides[b.key]) || {};
        if (b.key && o.add) return <AddedRow key={b.at} block={b} override={o} onOverride={onOverride} readOnly={readOnly} />;
        const key = b.key;
        return <Quiet key={b.at} block={b} note="Not asked" onMake={!readOnly && key ? () => onOverride(key, { add: true, hidden: false }) : undefined} />;
      })}
    </ol>
  );
}

const excerptOf = (html: string) => clip(textOf(html), 180);
const codeLine = (b: AnswerBlock) => `Code${b.lang ? ` (${b.lang})` : ""}: ${clip(b.text, 140)}`;
const LINK = "min-h-6 cursor-pointer text-xs font-semibold text-brand hover:underline focus-visible:outline-2 focus-visible:outline-brand";
// A checkbox with its label as the target (44px on touch screens; guide: checkbox).
const CHECK = "flex min-h-6 shrink-0 cursor-pointer items-center pointer-coarse:min-h-11 pointer-coarse:min-w-11";

function PromptInput({ value, placeholder, disabled, readOnly, label, onChange, onReset }: { value: string | undefined; placeholder: string; disabled?: boolean; readOnly: boolean; label: string; onChange: (label: string) => void; onReset?: () => void }) {
  if (readOnly) return <span className={cx("min-w-0 flex-1 text-sm font-medium", disabled && "text-ink/40 line-through")}>{value || placeholder}</span>;
  return (
    <>
      <input
        className={cx(inputClass, "min-w-0 flex-1 !py-1.5")}
        value={value ?? ""}
        placeholder={placeholder}
        disabled={disabled}
        maxLength={EDITING.recallLabel}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
      />
      {value?.trim() && onReset && (
        <button type="button" className={cx(LINK, "shrink-0")} onClick={onReset}>
          Use detected
        </button>
      )}
    </>
  );
}

function PointRow({ point: p, overrides, onOverride, readOnly }: { point: RecallPoint; overrides: Overrides; onOverride: Props["onOverride"]; readOnly: boolean }) {
  const o = overrides[p.key] ?? {};
  const split = !!(p.parts && o.split && !o.hidden);
  const renamed = !!o.label?.trim();
  const [source, tone] = p.cue ? SOURCE[p.kind] : (["Needs a prompt", "bell"] as const);
  const name = clip(p.label, 60);
  return (
    <li className={cx("rounded-xl border-l-[3px] bg-surface px-2.5 py-2", o.hidden ? "border-ink/15" : "border-brand")}>
      <div className="flex items-center gap-2">
        <label className={CHECK}>
          <input type="checkbox" className="size-4 accent-brand" checked={!o.hidden} disabled={readOnly} onChange={(e) => onOverride(p.key, { hidden: !e.target.checked })} />
          <span className="sr-only">Ask "{name}"</span>
        </label>
        {split ? (
          <span className="min-w-0 flex-1 text-xs font-semibold text-ink/60">{clip(p.label.replace(/\s\(\d+ items\)$/, ""), 90)}</span>
        ) : (
          <PromptInput
            value={o.label}
            placeholder={p.label}
            disabled={!!o.hidden}
            readOnly={readOnly}
            label={`Prompt for "${name}"`}
            onChange={(label) => onOverride(p.key, { label })}
            onReset={() => onOverride(p.key, { label: "" })}
          />
        )}
        {!renamed && !split && (
          <Chip tone={tone} className="shrink-0">
            {source}
          </Chip>
        )}
      </div>
      {split && p.parts ? (
        <ul className="mt-1.5 space-y-1.5 pl-6">
          {p.parts.map((part, i) => {
            const key = `${p.key}›${i + 1}`;
            const po = overrides[key] ?? {};
            return (
              <li key={key}>
                <div className="flex items-center gap-2">
                  <label className={CHECK}>
                    <input type="checkbox" className="size-4 accent-brand" checked={!po.hidden} disabled={readOnly} onChange={(e) => onOverride(key, { hidden: !e.target.checked })} />
                    <span className="sr-only">Ask bullet {i + 1}</span>
                  </label>
                  <PromptInput
                    value={po.label}
                    placeholder={`Prompt for: ${clip(part.text, 50)}`}
                    disabled={!!po.hidden}
                    readOnly={readOnly}
                    label={`Prompt for bullet ${i + 1}`}
                    onChange={(label) => onOverride(key, { label })}
                  />
                  {!po.label?.trim() && !po.hidden && (
                    <Chip tone="bell" className="shrink-0">
                      Needs a prompt
                    </Chip>
                  )}
                </div>
                <p className="mt-0.5 line-clamp-2 pl-6 text-xs text-ink/55">{excerptOf(part.html)}</p>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={cx("mt-1 line-clamp-2 pl-6 text-xs", o.hidden ? "text-ink/40" : "text-ink/55")}>{excerptOf(p.html)}</p>
      )}
      {p.parts && p.parts.length > 1 && !o.hidden && !readOnly && (
        <button type="button" className={cx(LINK, "mt-1 ml-6")} onClick={() => onOverride(p.key, { split: !o.split })}>
          {o.split ? "Join back into one point" : `Split into ${p.parts.length} points`}
        </button>
      )}
    </li>
  );
}

function AddedRow({ block: b, override: o, onOverride, readOnly }: { block: AnswerBlock; override: Override; onOverride: Props["onOverride"]; readOnly: boolean }) {
  const key = b.key as string;
  return (
    <li className="rounded-xl border-l-[3px] border-mint bg-surface px-2.5 py-2">
      <div className="flex items-center gap-2">
        <PromptInput
          value={o.label}
          placeholder={b.suggest ?? "Write the question this part answers"}
          readOnly={readOnly}
          label={`Prompt for the part "${clip(b.text, 40)}"`}
          onChange={(label) => onOverride(key, { label })}
        />
        {o.label?.trim() || b.suggest ? (
          <Chip tone="mint" className="shrink-0">
            Added by you
          </Chip>
        ) : (
          <Chip tone="bell" className="shrink-0">
            Needs a prompt
          </Chip>
        )}
      </div>
      <p className="mt-1 line-clamp-2 text-xs text-ink/55">{b.kind === "code" ? codeLine(b) : clip(b.text, 180)}</p>
      {!readOnly && (
        <button type="button" className={cx(LINK, "mt-1 text-ink/55 hover:text-rose-ink")} onClick={() => onOverride(key, { add: false, label: "" })}>
          Stop asking this
        </button>
      )}
    </li>
  );
}

// A part no point asks (or the sentence that prompts a list): shown faintly, so you can see what's left out.
function Quiet({ block: b, note, onMake }: { block: AnswerBlock; note: string; onMake?: (() => void) | undefined }) {
  return (
    <li className="rounded-xl border border-dashed border-ink/15 px-2.5 py-1.5">
      <p className="line-clamp-2 text-xs text-ink/55">{b.kind === "code" ? codeLine(b) : clip(b.text, 180)}</p>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[11px]">
        <span className="text-ink/45">{note}</span>
        {onMake && (
          <button type="button" className={LINK} onClick={onMake}>
            + Make it a point
          </button>
        )}
      </div>
    </li>
  );
}
