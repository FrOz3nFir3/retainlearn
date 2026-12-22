// A choice of a few options side by side. Real radio buttons under the look, so arrow keys move between them and
// screen readers hear a group with its name (guide: forms). items: each option's value, label and optional icon.
// variant: fill (the default) shares the width out; wrap: pills that wrap onto more lines, for a few more options than
// fit across a phone; row: pills on one row that never wraps but scrolls sideways, its edges faded where there's more
// (.kit-tabs, as tabs that don't fit: guide: tabs), for a list of any length, the picked one scrolled into view. The
// picked option is marked by more than its colour: raised, outlined on a pill, and in forced colours (where fills and
// shadows are gone) the system's highlight.
import { useId, useLayoutEffect, useRef } from "react";
import { cx } from "#utils/cx.ts";
import { Icon } from "./Icon.tsx";
import type { IconName } from "./Icon.tsx";

type Item<T> = { value: T; label: string; icon?: IconName };
type Variant = "fill" | "wrap" | "row";
type Props<T> = { label: string; items: readonly Item<T>[]; value: T; onChange: (value: T) => void; variant?: Variant; className?: string };

const GROUP: Record<Variant, string> = {
  fill: "flex rounded-xl bg-ink/[0.06] p-0.5",
  wrap: "flex flex-wrap gap-1.5",
  row: "kit-tabs flex gap-1.5",
};
// relative: the hidden radio stays inside its option, so the row scrolls to it as it takes the focus.
const OPTION = "relative flex cursor-pointer items-center gap-1.5 text-xs font-semibold whitespace-nowrap has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand-ink";
const PICKED_FORCED = "forced-color-adjust-none forced-colors:bg-[Highlight] forced-colors:text-[HighlightText]";

// A pill (wrap and row; skeletons draw one not picked). On a row it keeps its width, and its outline and focus ring are
// drawn inside it, so the row's edges don't cut them off.
export const pillClass = (on: boolean, row = false): string =>
  cx(
    OPTION,
    "rounded-full px-3 py-1.5",
    row && "flex-none has-[:focus-visible]:-outline-offset-2",
    on ? cx("bg-surface text-ink ring-1 ring-ink/15", row ? "ring-inset" : "shadow-sm", PICKED_FORCED) : "bg-ink/[0.06] text-ink/65 hover:text-ink",
  );
const segmentClass = (on: boolean): string => cx(OPTION, "flex-1 justify-center rounded-[10px] px-2 py-1.5", on ? cx("bg-surface text-ink shadow-sm", PICKED_FORCED) : "text-ink/65 hover:text-ink");

export function Segmented<T extends string | boolean>({ label, items, value, onChange, variant = "fill", className }: Props<T>) {
  const name = useId();
  const group = useRef<HTMLFieldSetElement>(null);
  // On a row, the picked option scrolled into view: the row alone, not the page (guide: tabs).
  useLayoutEffect(() => {
    if (variant !== "row") return;
    group.current?.querySelector("input:checked")?.closest("label")?.scrollIntoView({ block: "nearest", inline: "nearest", container: "nearest" } as ScrollIntoViewOptions);
  }, [variant, value]);
  const options = items.map((item, i) => {
    const on = item.value === value;
    return (
      <label key={String(item.value)} className={variant === "fill" ? segmentClass(on) : pillClass(on, variant === "row")}>
        <input type="radio" name={name} value={i} checked={on} onChange={() => onChange(item.value)} className="sr-only" />
        {item.icon && <Icon name={item.icon} className="size-3.5" />}
        {item.label}
      </label>
    );
  });
  // A row scrolls in a box of its own: a fieldset scrolls through an inner box that ignores the row's scroll-padding,
  // which keeps the picked option clear of the faded edges.
  return (
    <fieldset ref={group} className={cx("min-w-0", variant !== "row" && GROUP[variant], className)}>
      <legend className="sr-only">{label}</legend>
      {variant === "row" ? <div className={GROUP.row}>{options}</div> : options}
    </fieldset>
  );
}
