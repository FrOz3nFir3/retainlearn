// Your trophies on your profile (decision 10: on the report card and your profile; not on the public profile yet, as
// skills): each topic where you've won some or beaten a bot, the most first, with the strongest bot you've beaten
// there. From the stadium's own page data, so they're the stadium's numbers.
import { Link } from "react-router-dom";
import { BOTS, BOT_LEVELS } from "@retainlearn/core";
import { useSession } from "#app/session.ts";
import { Icon } from "#components/ui/Icon.tsx";
import { SkeletonBlock } from "#components/ui/Skeleton.tsx";
import { browserTimeZone } from "#features/campus/campusApi.ts";
import { SECTION, SECTION_TITLE } from "#features/profile/ProfileSkeleton.tsx";
import { stadiumHref } from "./addresses.ts";
import { useGetStadiumQuery } from "./stadiumApi.ts";

export function ProfileTrophies() {
  const hub = useGetStadiumQuery({ tz: browserTimeZone() }, { skip: useSession() !== "in" });
  const topics = hub.data?.arenas.filter((a) => a.trophies > 0 || a.beaten.length > 0).toSorted((a, b) => b.trophies - a.trophies || a.topic.localeCompare(b.topic));
  return (
    <section aria-labelledby="trophies-title" className={SECTION}>
      <h2 id="trophies-title" className={SECTION_TITLE}>
        Trophies
      </h2>
      {!topics ? (
        <SkeletonBlock className="mt-3 h-7 w-40 rounded-full" />
      ) : topics.length ? (
        <ul className="mt-3 flex flex-wrap gap-2">
          {topics.map((a) => {
            const best = BOT_LEVELS.findLast((level) => a.beaten.includes(level));
            return (
              <li key={a.key}>
                <Link to={stadiumHref({ subject: a.subject, topic: a.topic })} className="inline-flex items-center gap-1.5 rounded-full bg-bell-wash px-3 py-1 text-sm font-semibold text-bell-ink hover:underline">
                  <Icon name="trophy" className="size-3.5" />
                  {`${a.topic}: ${a.trophies.toLocaleString("en")}${best ? `, ${BOTS[best].name} bot beaten` : ""}`}
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-1 text-sm text-pretty text-ink/55">
          None yet.{" "}
          <Link to="/stadium" className="font-semibold text-brand hover:underline">
            Win a timed match
          </Link>{" "}
          in the stadium to earn your first.
        </p>
      )}
    </section>
  );
}
