# Browser checks

Node scripts that drive the installed Chrome through playwright-core, against the app running locally with the made-up
people from the seed (`ada_author`, `lee_learner`):

- **checks** print a line per thing checked (`ok` or `FAIL`) and end with exit code 1 when one fails;
- **looks** print what they found and save screenshots, and end with exit code 1 when a page logged errors;
- **setups** put what some checks need in place, and a few scripts check the build or the code.

`lib.mjs` is what they share. Screenshots go to `e2e/shots/` (not in git). The setups and checks that write to the
database directly only ever touch the local `retainlearn_e2e` (`lib.mjs` refuses any other).

## In CI

`node e2e/ci.mjs` (from `client/`) runs the checks that need no GPU, each with the fresh seed and setups it needs,
starting the API and the dev server itself: CI's "browser" job runs it on every pull request. `node e2e/ci.mjs editor
classroom` runs just those. It needs MongoDB on localhost and ports 3000 and 5173 free; the API it starts doesn't apply
its limits to this machine's own address. The 3D checks and the looks aren't in it: run them by hand as below.

## Running them

From the repository's root, with the server's usual local settings (the main README's Local development):

```bash
# 1. A fresh seed (--reset drops the database first):
MONGO_URI=mongodb://localhost:27017/retainlearn_e2e npm run db:seed --prefix server -- --reset
# 2. The API on it, started after each seed (it runs its migrations as it starts). With the cache off, the setups'
#    writes straight to the database show at once:
MONGO_URI=mongodb://localhost:27017/retainlearn_e2e REDIS_CACHE_ENABLED=false npm run start --prefix server
# 3. The client's dev server (http://localhost:5173):
npm run watch --prefix client
```

Then, from `client/`, `node e2e/wait-api.mjs` (waits until the API answers and its migrations have run: stop it
before then and the next start skips them for a while), the setups a check needs, and the check: `node e2e/<name>.mjs`.

The build checks need a build instead of the dev server. It goes to `server/public`, which the API serves; for
`vite preview`, stop the dev server first:

```bash
VITE_API_URL=http://localhost:3000 npm run build --prefix client
npm run preview --prefix client -- --port 5173
```

The API allows 10 failed sign-ins in 15 minutes from one address (one that works doesn't count), and 10 sign-ups. When
a check stops with "sign-in was refused (429)", wait, or clear the counts: restart the API if it keeps them in memory
(no Redis), else delete Redis's `rl:auth:*`, `rl:signup:*` and `strikes:auth:*` keys.

## Environment

- `E2E_BASE`: the app's address (default `http://localhost:5173`).
- `E2E_API`: the API's (default `http://localhost:3000/api`).
- `CHROME_PATH`: Chrome's executable (default the macOS app's). The WebGL checks start it with macOS's GPU flags
  (`CHROME` in `lib.mjs`).

## The scripts

Setups, once after a fresh seed:

- `setup-stadium.mjs`: a JavaScript set for the stadium, and 10 of its questions as Lee's player cards (3 fading). Database only.
- `setup-campus.mjs <subject>...`: subjects on Lee's campus, through the app (`Programming Biology`).
- `setup-paths.mjs`: Ada's skill paths, through the API.
- `setup-warm-again.mjs`: Lee's Programming studied once, then gone cold. The API, then the database.
- `setup-fading.mjs [N]`: fades N of Lee's JavaScript player cards again (3 unless given), for another training run. Database only.
- `wait-api.mjs`: waits up to 60 s for the API and its migrations.

After a seed (fresh for those marked \*); the API and the dev server:

- `classroom.mjs`\*: the classroom: rounds, Up next, your own order, the teacher's desk, a guest's view.
- `classroom-about.mjs`: the classroom's header, teacher's desk and About, its details changed in the editor.
- `class-ends.mjs`\*: a quiz's stake and end, a review's end, an answer read whole, the editor's preview.
- `class-keys.mjs`: a review's keys after a click; a guest's quiz following on from their review.
- `class-formats.mjs`\*: the other ways a class asks: think first and true or false in a quiz; fill the gap (and "My
  word fits too"), match the pairs and "Don't know" in a review; One more go; the editor's preview and "Ask the usual
  way only".
- `next-class-and-why.mjs`: the next class one tap away, "Why?", dialogs with more below, a save that failed.
- `up-next.mjs`\*: the classroom's Up next and carrying on a class (also writes to the database).
- `editor.mjs`\*: the editor end to end, as a guest, the author and a contributor.
- `suggestions-and-profiles.mjs`\*: the review queue, the reviewers, profiles, searching subjects and study sets from the
  top bar.
- `guest-keep.mjs`: a class tried as a guest, kept by signing in.
- `coach.mjs`\*: the coach on the 2D campus, what you tell them in "Change plans" (their days, a break, another
  coach) and the same in Settings, a change that doesn't go through, and the theme as a setting.
- `landing.mjs`: the home page for a visitor, and Try.
- `theme-loop-check.mjs`: the theme sync with its save failing doesn't save again and again.
- `contrast.mjs`\*: every text's contrast (axe's color-contrast, WCAG AA) on the main screens, signed out and in, light
  and dark, desktop and phone; it adds a flashcard of points and a question to the biology set.
- `class-progress.mjs`\*: a quiz finished with its last answer, the toasts going back, a review left partway carried on.
- `study-days.mjs`\*: the report card's days you studied (three days put in the database, and one two years back): the
  summary, each day's square, pointing at one, the months' table, an earlier year's calendar and back, a phone's
  calendar starting at this week, the dark theme, and the days on the public profile only while they're shown.
- `fading-flashcards.mjs`\*: a flashcard of four points whose marks are put back in time: the subject page's "Fading",
  the timetable's "Keep 1 flashcard fresh", the short class asking only the fading points, each one's step after it,
  and a phone.
- `account.mjs` (WebGL): signing in says so, the profile's Display saved to the account (only the theme without
  WebGL), signing out goes home.
- `stadium-hub.mjs`\*: a topic short of questions: Up next adds quizzes, in the set's editor.
- `campus-2d.mjs`\*: an empty 2D campus, its tiles, and adding a subject.
- `code-gap.mjs`\* (look): each screen's skeleton while its code and data load, and nothing moving.
- `editor-skeleton.mjs`\* (look): the same for the editor, as a guest, the author and a contributor.
- `skeletons.mjs [label]`\* (look): how far each screen moves when its content replaces its skeleton; the path and
  stadium pages after their setups (`ONLY`, `GUEST`, `WEBGL`: see its header).

The dev server only:

- `sanitizer.mjs`: user HTML put in the page safely both ways; the canonical link.
- `codeblocks.mjs`: code blocks and inline code from the old editor, kept and coloured.
- `legal.mjs`: the Terms' clauses boxed in capitals; a section picked glides into view, its heading focused and its
  link marked (the last one too); scrolled by hand, the marked link is the one aria-current names.

After `setup-campus.mjs Programming Biology` (paths: `setup-paths.mjs` and `setup-campus.mjs Programming`):

- `bell-2d.mjs`: the last bell on the 2D campus.
- `campus-3d.mjs` (WebGL): the 3D campus: the view, the HUD, the labels, the coach, walking, Start, the bell, a phone.
- `campus-3d-inside.mjs` (WebGL): the world alive behind the pages over it.
- `paths.mjs` (WebGL): skill paths, as a visitor, Lee and Ada; the final exam once every step is done, and the skill
  claimed once Ada takes the exam off.

After `setup-warm-again.mjs`:

- `warm-again.mjs`: "This subject is warm again." once, after a review.

After `setup-stadium.mjs`:

- `stadium-switch-3d.mjs` (WebGL): the pitch's 2D/3D switch, and a match opened signed out.
- `stadium-penalties.mjs` (look): the daily penalties as a guest, Lee and Ada. Once per seed.
- `stadium-training.mjs` (look): training Lee's fading cards (`setup-fading.mjs` before another run).
- `stadium-match.mjs [phone]` (look): a whole match in 2D, and its result.
- `stadium-elsewhere.mjs` (look): the stadium in the top bar, the campus, the classroom, a quiz, the trophies.
- `stadium-campus-3d.mjs` (look, WebGL): the stadium on the 3D campus.
- `stadium-match-3d.mjs [phone|wide] [minutes]` (look, WebGL): a match on the 3D pitch (6 minutes at most unless given).
- `stadium-turns-3d.mjs [phone]` (look, WebGL): the penalties and training on the 3D pitch.
- `stadium-calls-3d.mjs` (WebGL): a penalty's and a training card's call wait for the ball in 3D.

After `setup-stadium.mjs` and `setup-campus.mjs Programming`:

- `subject-page.mjs` (WebGL for the lobby): fading cards to Training from a subject's page, 2D and 3D; a subject not
  started taken off the campus; a subject with ten topics: every one on its row, and the list of them all with a box to
  find one (2D, 3D, and the 3D lobby).
- `campus-3d-moves.mjs` (WebGL): the match period's walk, a tap behind a page, a double-click in, a missing page.

The home page's pictures, on a fresh seed with the API and the dev server:

- `retake-screens.mjs` (WebGL): the campus and match screenshots under the home page's hero, taken again when those
  screens change (`public/images/campus-night-*` and `match-sky-*`, from sets it makes up). The frames it took are in
  `shots/retake-*.png`: look at them before committing the pictures.

With a build:

- `loop-check.mjs` (WebGL, `vite preview`, after `setup-stadium.mjs`): no reload loop on the 3D pages, the flat
  pitch when three.js won't load, and the home page when its player card's file won't.
- `campus3d-build.mjs` (WebGL, served by the API): the live site's headers: no CSP violations, three.js only on the campus.
- `chunk-cycles.mjs [assets folder]`: no built chunks importing each other.

The code, nothing running:

- `effect-mutations.mjs`, `effect-requests.mjs`: React effects that make requests, listed to read for request loops.
