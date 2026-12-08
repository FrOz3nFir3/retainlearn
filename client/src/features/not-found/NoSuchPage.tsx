// A page that doesn't exist (any address the app doesn't know, or a study set's page it can't place; the prototype's
// NotFound): what happened, and the two ways on. Kept out of search results. Loaded with the app: it's small, and an
// old link should answer at once. Where the 3D world shows (signed in, in 3D: view.ts), it's a card over the campus, as
// the prototype's was, said out at once (an alert) and fading in (growing too, with motion); otherwise a page of its own.
import { Link } from "react-router-dom";
import { Helmet } from "@dr.pogodin/react-helmet";
import { useSession } from "#app/session.ts";
import { buttonClass } from "#components/ui/Button.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { useWorld } from "#features/campus/view.ts";
import { cx } from "#utils/cx.ts";

const CARD = "panel w-full max-w-sm bg-surface p-6 text-center text-ink";

export default function NoSuchPage() {
  const signedIn = useSession() !== "out";
  const world = useWorld();
  const overWorld = world.shown && world.view.kind === "notFound";
  const head = (
    <Helmet>
      <title>Page not found - RetainLearn</title>
      <meta name="robots" content="noindex" />
    </Helmet>
  );
  const content = (
    <>
      <Icon name="locate" className="mx-auto size-8 text-brand/70" />
      <h1 className="mt-2 font-display text-2xl font-semibold text-balance">This page doesn't exist</h1>
      <p className="mt-1 text-sm text-pretty text-ink/60">The link may be old, or the study set was removed.</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <Link to="/" className={buttonClass("primary")}>
          {signedIn ? "Back to your campus" : "Go to the home page"}
        </Link>
        <Link to="/subjects" className={buttonClass("quiet")}>
          Browse subjects
        </Link>
      </div>
    </>
  );
  if (overWorld) {
    return (
      // The world stays in reach round the card: only the card takes taps.
      <div className="pointer-events-none fixed inset-0 z-20 grid place-items-center p-4">
        {head}
        <div role="alert" className={cx(CARD, "pointer-events-auto transition-[opacity,scale] duration-200 ease-out starting:opacity-0 motion-safe:starting:scale-96")}>
          {content}
        </div>
      </div>
    );
  }
  return (
    <div className="grid flex-1 place-items-center bg-mist px-4 py-16 text-ink">
      {head}
      <div className={CARD}>{content}</div>
    </div>
  );
}
