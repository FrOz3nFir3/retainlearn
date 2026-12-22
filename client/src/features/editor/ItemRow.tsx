// A flashcard's or quiz question's row in the editor's lists, and what the two lists share: its number, its content,
// its mark when your changes touch it ("New", "Edited" or "Deleted": a coloured edge and a tag, with its own Undo; a
// deleted one stays where it was, struck through), a box to select it (to delete several at once), and its buttons;
// the selection, the box that selects all, one line that tells screen readers what an action did, and focus put back
// where it belongs after one (guide: dynamic-sort).
import { useEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { Button } from "#components/ui/Button.tsx";
import { Chip } from "#components/ui/Chip.tsx";
import type { ChipTone } from "#components/ui/Chip.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { cx } from "#utils/cx.ts";
import type { Mark } from "./draft.ts";

const MARK: Record<Mark, { label: string; tone: ChipTone; edge: string }> = {
  new: { label: "New", tone: "mint", edge: "border-l-mint" },
  edited: { label: "Edited", tone: "bell", edge: "border-l-bell" },
  deleted: { label: "Deleted", tone: "rose", edge: "border-l-rose-ink/60" },
};

// A checkbox with its label as the target: 24px, 44px on touch screens (guide: checkbox).
export const CHECKBOX_LABEL = "flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md pointer-coarse:size-11 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand-ink";

type Props = {
  id: string;
  // Its place in your changes (null: deleted).
  number: number | null;
  tone: "brand" | "bell";
  mark: Mark | null;
  // What the row is, for its buttons' names ("flashcard 3").
  name: string;
  select?: { checked: boolean; onChange: (checked: boolean) => void } | null;
  onUndo?: (() => void) | null;
  children: ReactNode;
  actions?: ReactNode;
};

export function ItemRow({ id, number, tone, mark, name, select, onUndo, children, actions }: Props) {
  const deleted = mark === "deleted";
  return (
    // Rows off screen skip their rendering work: a set can have a thousand (guide: dynamic-sort, performance).
    <li
      data-item={id}
      className={cx("rounded-2xl border border-ink/[0.07] bg-surface p-3 [contain-intrinsic-size:auto_8rem] [content-visibility:auto] sm:p-4", mark && cx("border-l-4", MARK[mark].edge))}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className="flex min-w-0 flex-1 gap-3">
          {select && (
            <label className={CHECKBOX_LABEL}>
              <input type="checkbox" className="size-4 accent-brand" checked={select.checked} onChange={(e) => select.onChange(e.target.checked)} />
              <span className="sr-only">Select {name}</span>
            </label>
          )}
          <span
            className={cx(
              "grid size-8 shrink-0 place-items-center rounded-lg text-sm font-bold tabular-nums",
              deleted ? "bg-rose-wash text-rose-ink" : tone === "brand" ? "bg-brand/10 text-brand-ink" : "bg-bell-wash text-bell-ink",
            )}
          >
            {number === null ? <Icon name="trash" className="size-4" /> : number}
          </span>
          <div className={cx("min-w-0 flex-1", deleted && "text-ink/65 [&_p]:line-through")}>
            {mark && (
              <Chip tone={MARK[mark].tone} className="mb-1.5">
                {MARK[mark].label}
                <span className="sr-only">, not saved yet</span>
              </Chip>
            )}
            {children}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1 self-end sm:self-start">
          {onUndo && (
            <Button size="sm" icon="rotateLeft" data-undo onClick={onUndo}>
              Undo<span className="sr-only"> the change to {name}</span>
            </Button>
          )}
          {!deleted && actions}
        </div>
      </div>
    </li>
  );
}

// Which of the shown items are selected (ones hidden by a search, or gone, don't count).
export function useSelection(shown: readonly string[]) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const chosen = shown.filter((id) => picked.has(id));
  return {
    chosen,
    has: (id: string) => picked.has(id),
    toggle: (id: string, on: boolean) =>
      setPicked((s) => {
        const next = new Set(s);
        if (on) next.add(id);
        else next.delete(id);
        return next;
      }),
    all: (on: boolean) => setPicked(on ? new Set(shown) : new Set()),
    clear: () => setPicked(new Set()),
  };
}

// Selects every item shown, or none; part-way, it shows a dash (guide: checkbox, indeterminate).
export function SelectAll({ count, total, filtered, onChange }: { count: number; total: number; filtered: boolean; onChange: (on: boolean) => void }) {
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (box.current) box.current.indeterminate = count > 0 && count < total;
  }, [count, total]);
  return (
    <label className="flex min-h-8 w-fit cursor-pointer items-center gap-2 rounded-lg pr-2 pl-1 text-sm text-ink/65 pointer-coarse:min-h-11 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand-ink">
      <span className="grid size-6 place-items-center">
        <input ref={box} type="checkbox" className="size-4 accent-brand" checked={total > 0 && count === total} onChange={(e) => onChange(e.target.checked)} />
      </span>
      {filtered ? `Select the ${total} shown` : `Select all ${total}`}
    </label>
  );
}

// The bar over a list while items are selected: how many, and what to do with them.
export function SelectionBar({ count, word, onDelete, onClear }: { count: number; word: string; onDelete: () => void; onClear: () => void }) {
  if (!count) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-brand/[0.06] px-3 py-2 text-sm">
      <span className="mr-auto font-semibold">
        {count} {word}
        {count === 1 ? "" : "s"} selected
      </span>
      <Button size="sm" onClick={onClear}>
        Clear the selection
      </Button>
      <Button size="sm" icon="trash" className="text-rose-ink hover:bg-rose-wash" onClick={onDelete}>
        Delete {count === 1 ? "it" : `all ${count}`}
      </Button>
    </div>
  );
}

// One line, read by screen readers, saying what an action did ("Moved flashcard 3 to 2nd"): in the page before it
// speaks, and set once per action, never per item moved (guide: dynamic-sort). The same words twice are still read.
export function useAnnouncer() {
  const [text, setText] = useState("");
  const say = (next: string) => setText((was) => (was === next ? `${next} ` : next));
  const region = (
    <p role="status" className="sr-only">
      {text}
    </p>
  );
  return { say, region };
}

// Focus to the first of these that's there once the list has drawn (an item that moved or was deleted can lose it).
export function focusSoon(root: RefObject<HTMLElement | null>, ...selectors: string[]) {
  requestAnimationFrame(() => {
    for (const selector of selectors) {
      const el = root.current?.querySelector<HTMLElement>(selector);
      if (el && !(el as HTMLButtonElement).disabled) return el.focus();
    }
  });
}
