// A topic as a small link with its number of study sets, to the subject's page on that topic: on a subject's card on
// Subjects, and on a subject's page for the topics a search names. found: the one a search found, marked by more than
// its colour (filled, and said to screen readers).
import { Link } from "react-router-dom";
import type { TopicCount } from "@retainlearn/core";
import { cx } from "#utils/cx.ts";
import { plural } from "#utils/format.ts";

type Props = { topic: TopicCount; to: string; found?: boolean; className?: string };
export function TopicChip({ topic, to, found = false, className }: Props) {
  return (
    <Link
      to={to}
      aria-label={`${topic.name}: ${plural(topic.sets, "study set")}${found ? ", found" : ""}`}
      className={cx(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-brand-ink",
        // In forced colours the fill is gone: an outline marks the one found instead.
        found ? "bg-brand text-white forced-colors:outline-2" : "bg-ink/5 text-ink/65 hover:bg-ink/10",
        className,
      )}
    >
      {topic.name}
      <span className="tabular-nums opacity-70">{topic.sets}</span>
    </Link>
  );
}
