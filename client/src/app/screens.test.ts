// The app's own screens, which take the whole screen (no bars) and stay out of search: a class, the stadium's games,
// signing in or up. Pages to find (a set, a subject, a profile, the lists) keep their bars and can be indexed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isFullScreen } from "./screens.ts";

const SET = "/study-sets/000000000000000000000b01";

test("a class, a game in the stadium, and signing in or up are whole-screen and kept out of search", () => {
  for (const path of [`${SET}/review`, `${SET}/quiz`, `${SET}/review/`, "/stadium/match", "/stadium/penalties", "/stadium/training", "/sign-in", "/sign-up"]) {
    assert.equal(isFullScreen(path), true, path);
  }
});

test("the pages people look for are not", () => {
  for (const path of ["/", SET, `${SET}/edit`, "/subjects", "/subjects/Programming", "/paths", "/stadium", "/profile/ada_author", "/report-card", "/privacy"]) {
    assert.equal(isFullScreen(path), false, path);
  }
});
