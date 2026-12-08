// The stadium's Player cards tab (the prototype's Collection): your cards in what you play on (the "Questions from"
// bar: a study set's, a path's, or the whole topic's), 24 a page, the fading first, then the strongest. A search (in a
// card's question and answer), and filters: All, Fading, or one cost. A card opens "Your card". The page is in the
// address (?tab=cards&page=…), as the lists' pages are.
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CARD_FILTERS } from "@retainlearn/core";
import type { PlayerCardView } from "@retainlearn/core";
import { useSession } from "#app/session.ts";
import { buttonClass } from "#components/ui/Button.tsx";
import { Empty } from "#components/ui/Empty.tsx";
import { Pager } from "#components/ui/Pager.tsx";
import { SearchInput } from "#components/ui/SearchInput.tsx";
import { Segmented } from "#components/ui/Segmented.tsx";
import { SkeletonBlock } from "#components/ui/Skeleton.tsx";
import { browserTimeZone } from "#features/campus/campusApi.ts";
import { setPath } from "#features/classes/modes.ts";
import { cx } from "#utils/cx.ts";
import { plural } from "#utils/format.ts";
import { stadiumHref } from "./addresses.ts";
import { CardDialog, HowCardsWork, PlayerCard } from "./PlayerCard.tsx";
import { useGetPlayerCardsQuery } from "./stadiumApi.ts";
import type { Scope } from "./stadiumView.ts";

type Show = (typeof CARD_FILTERS)[number];
const CARDS_GRID = "mt-3 grid grid-cols-3 gap-2";

export function StadiumCards({ scope }: { scope: Scope }) {
  const signedIn = useSession() === "in";
  const [params, setParams] = useSearchParams();
  const page = Math.min(10_000, Math.max(1, Math.floor(Number(params.get("page"))) || 1));
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [reading, setReading] = useState<PlayerCardView | null>(null);
  const cards = useGetPlayerCardsQuery({ tz: browserTimeZone(), ...scope.place, search, show, page }, { skip: !signedIn || scope.view.cards === 0 });
  // Back to the first page when the search or the filter changes.
  const toFirstPage = () => {
    if (!params.has("page")) return;
    const next = new URLSearchParams(params);
    next.delete("page");
    setParams(next, { replace: true });
  };
  useEffect(() => {
    if (typed.trim() === search) return;
    const timer = setTimeout(() => {
      setSearch(typed.trim());
      toFirstPage();
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the typing, against the search
  }, [typed, search]);

  if (!signedIn) {
    return (
      <Empty
        icon="cards"
        title="Your player cards live here"
        body="Every quiz question you answer right becomes one. Sign in to collect them."
        action={
          <Link to="/sign-in" state={{ returnTo: `${stadiumHref(scope.place)}&tab=cards` }} className={buttonClass("primary")}>
            Sign in
          </Link>
        }
      />
    );
  }
  if (scope.view.cards === 0) {
    return (
      <Empty
        icon="cards"
        title={scope.set || scope.path ? `No cards from ${scope.name} yet` : `No ${scope.arena.topic} cards yet`}
        body="Every quiz question you answer right becomes a player card. Take a quiz to earn some."
      />
    );
  }

  const data = cards.data;
  const pageHref = (p: number) => {
    const next = new URLSearchParams(params);
    next.set("tab", "cards");
    if (p > 1) next.set("page", String(p));
    else next.delete("page");
    return `/stadium?${next}`;
  };
  const counts = data?.counts;
  return (
    <div>
      <HowCardsWork className="mb-3" />
      <SearchInput label={`Search your ${plural(scope.view.cards, "card")} in ${scope.set || scope.path ? scope.name : scope.arena.topic}`} value={typed} onChange={setTyped} maxLength={100} />
      <Segmented
        label="Show"
        wrap
        className="mt-2"
        items={[
          { value: "all", label: "All" },
          { value: "fading", label: `Fading ${counts?.fading ?? scope.view.fading}` },
          ...[1, 2, 3, 4].map((cost) => ({ value: `cost${cost}` as Show, label: `Cost ${cost}` })),
        ]}
        value={show}
        onChange={(value) => {
          setShow(value);
          toFirstPage();
        }}
      />
      {!data ? (
        <div className={CARDS_GRID} aria-busy="true">
          {Array.from({ length: Math.min(6, scope.view.cards) }, (_, i) => (
            <SkeletonBlock key={i} className="h-32 rounded-2xl sm:h-36" />
          ))}
        </div>
      ) : (
        <>
          <p role="status" className="sr-only">
            {cards.isFetching ? "" : plural(data.total, "card")}
          </p>
          {data.cards.length > 0 ? (
            <ul className={cx(CARDS_GRID, "transition-opacity", cards.isFetching && "opacity-60")} aria-busy={cards.isFetching}>
              {data.cards.map((card) => (
                <li key={card._id}>
                  <PlayerCard card={card} size="hand" onClick={() => setReading(card)} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-6 text-center text-sm text-ink/50">{show === "fading" && !search ? "Nothing is fading. Nice." : "No cards match."}</p>
          )}
          <Pager page={page} pages={data.pages} href={pageHref} label="Pages of your cards" className="mt-3" />
        </>
      )}
      {reading && (
        <CardDialog
          card={reading}
          onClose={() => setReading(null)}
          actions={
            <Link to={setPath(reading.setId)} className={buttonClass("primary")}>
              Open its study set
            </Link>
          }
        />
      )}
    </div>
  );
}
