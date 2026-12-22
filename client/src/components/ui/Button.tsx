// A button with the kit's look. tone: primary for the one main action on a screen, quiet for the others, danger for
// what can't be undone; on the stadium's night frame, amber for its main action, surface for going on (Continue,
// Next) and dark for the others; link for one that reads as a link (Start over, Show all): no box, and the size of
// the text around it unless given one (with an icon: flex classes of its own). An icon goes before the text where it
// helps say what the button does. buttonClass gives a link the same look.
import type { ComponentPropsWithRef } from "react";
import { cx } from "#utils/cx.ts";
import { Icon } from "./Icon.tsx";
import type { IconName } from "./Icon.tsx";

export type ButtonTone = "primary" | "quiet" | "danger" | "mint" | "bell" | "amber" | "surface" | "dark" | "link";
export type ButtonSize = "md" | "sm";

// Each boxed tone with its focus ring: brand on the app's pages, white on the night frame, where brand would show at
// under 3:1 (guide: accessibility). mint and bell: a review's marks, dark text on their fills (white reads at under
// 3:1 on both); amber is the bell on the night frame. A tone is one set of classes: one added in className doesn't
// reliably beat the tone's own (the generated CSS decides, not the order written).
const TONES: Record<Exclude<ButtonTone, "link">, string> = {
  primary: "bg-brand text-white hover:bg-brand-deep focus-visible:outline-brand-ink",
  quiet: "border border-ink/10 bg-surface text-ink hover:bg-ink/[0.04] focus-visible:outline-brand-ink",
  danger: "bg-danger text-white hover:bg-danger-deep focus-visible:outline-brand-ink",
  mint: "bg-mint text-night hover:bg-mint/90 focus-visible:outline-brand-ink",
  bell: "bg-bell text-night hover:bg-bell/90 focus-visible:outline-brand-ink",
  amber: "bg-bell text-night hover:bg-amber-400 focus-visible:outline-white",
  surface: "bg-surface text-ink hover:bg-mist focus-visible:outline-white",
  dark: "bg-white/10 text-white hover:bg-white/20 focus-visible:outline-white",
};
const SIZES: Record<ButtonSize, string> = { md: "px-3.5 py-2 text-sm", sm: "px-2.5 py-1.5 text-xs" };
const STATES = "focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-45";
const LINK = "cursor-pointer font-semibold text-brand-ink underline-offset-2 hover:underline focus-visible:outline-brand-ink";

export const buttonClass = (tone: ButtonTone = "quiet", size: ButtonSize = "md"): string =>
  tone === "link"
    ? cx(LINK, STATES)
    : cx("inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl font-semibold transition-colors", STATES, TONES[tone], SIZES[size]);

type Props = ComponentPropsWithRef<"button"> & { tone?: ButtonTone; size?: ButtonSize; icon?: IconName };

export function Button({ tone = "quiet", size = "md", icon, type = "button", className, children, ...rest }: Props) {
  return (
    <button type={type} className={cx(buttonClass(tone, size), className)} {...rest}>
      {icon && <Icon name={icon} className="size-4 shrink-0" />}
      {children}
    </button>
  );
}
