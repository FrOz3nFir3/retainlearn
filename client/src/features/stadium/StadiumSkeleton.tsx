// The stadium's skeleton (PLAN 14.15): loaded with the app, so /stadium shows it the moment it's opened, before its own
// code arrives. Built from the page's real frame: its heading, the "Questions from" bar, the Play | Player cards tabs,
// Up next, the daily penalties and training tiles, and the opponents' rows, in their shapes, the words that don't
// change as they are. In 3D, a panel over the campus (as the paths list).
import { buttonClass } from "#components/ui/Button.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { Page } from "#components/ui/Page.tsx";
import { Loading, SkeletonBlock, SkeletonText } from "#components/ui/Skeleton.tsx";
import { TABLIST_CLASS, countClass, tabClass } from "#components/ui/Tabs.tsx";
import { useWorld } from "#features/campus/view.ts";
import { cx } from "#utils/cx.ts";

export const STADIUM_TITLE = { title: "Stadium", eyebrow: "Play matches with the questions you've learned" };
export const STADIUM_DESCRIPTION = "The stadium on RetainLearn: play matches against bots with the quiz questions you've learned, take today's daily penalties, and train your fading player cards.";

// The shapes the page and its skeleton share.
export const SCOPE_BAR = "flex w-full items-center gap-3 rounded-2xl border border-ink/8 bg-surface px-3 py-2.5 text-left";
export const SCOPE_MARK = "grid size-10 shrink-0 place-items-center rounded-xl bg-brand/10 font-display font-semibold text-brand";
export const UP_NEXT = cx(buttonClass("primary"), "w-full justify-start! gap-3 px-4! py-3! text-left");
export const TILES = "grid grid-cols-2 gap-2";
export const TILE = cx(buttonClass("quiet"), "flex-col! items-start! gap-1! px-3! py-2.5! text-left");
export const ROWS = "divide-y divide-ink/6 overflow-hidden rounded-2xl border border-ink/8 bg-surface";
export const ROW = "flex items-center gap-3 px-3 py-2.5";
export const STADIUM_WIDTH = "max-w-3xl";

export function StadiumSkeleton() {
  const world = useWorld();
  const overWorld = world.shown && world.view.kind === "stadium";
  return (
    <Page title={STADIUM_TITLE.title} eyebrow={STADIUM_TITLE.eyebrow} back={overWorld ? "/" : false} description={STADIUM_DESCRIPTION} width={STADIUM_WIDTH} panel={overWorld ? "side" : undefined}>
      <Loading label="Loading the stadium">
        <div className={SCOPE_BAR}>
          <span className={SCOPE_MARK} />
          <span className="min-w-0 flex-1">
            <span className="block text-[11px] font-semibold text-ink/50">Questions from</span>
            <SkeletonText className="block w-40 font-semibold" />
            <SkeletonText className="block w-52 text-xs" />
          </span>
          <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-brand">
            Change <Icon name="chevronDown" className="size-4" />
          </span>
        </div>
        <div className={cx(TABLIST_CLASS, "mt-2")}>
          <span className={tabClass(true)}>Play</span>
          <span className={tabClass(false)}>
            Player cards <span className={countClass(false)}>&nbsp;&nbsp;</span>
          </span>
        </div>
        <div className="mt-4 space-y-4">
          <SkeletonBlock className="h-[4.25rem] w-full rounded-xl" />
          <div className={TILES}>
            <SkeletonBlock className="h-[4.5rem] rounded-xl" />
            <SkeletonBlock className="h-[4.5rem] rounded-xl" />
          </div>
          <section>
            <SkeletonText className="mb-1.5 block w-36 text-xs" />
            <ul className={ROWS}>
              {[0, 1, 2].map((i) => (
                <li key={i} className={ROW}>
                  <SkeletonBlock className="size-9 shrink-0 rounded-full" />
                  <div className="min-w-0 flex-1">
                    <SkeletonText className="block w-32 text-sm" />
                    <SkeletonText className="block w-56 text-xs" />
                  </div>
                  <SkeletonBlock className="h-8 w-14 shrink-0 rounded-xl" />
                </li>
              ))}
            </ul>
          </section>
        </div>
      </Loading>
    </Page>
  );
}
