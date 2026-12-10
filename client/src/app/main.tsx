import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import "@fontsource-variable/fraunces/opsz.css";
import "@fontsource-variable/fraunces/opsz-italic.css";
import "@fontsource-variable/plus-jakarta-sans/wght.css";
// No italic: its real italic is visually identical to the browser's synthetic
// slant for this typeface, so it's not worth shipping the extra file.
import "#styles/main.css";
import App from "./App.tsx";
import store from "./configureStore.ts";

// A part of the app loaded later that won't load: most often a release went out while this page was open, so the old
// file is gone, and loading the page again fetches the new ones. Once a minute at most: a part that fails every time
// (#80's broke as it ran) reloaded the page in an endless loop, hundreds of times a minute. After that the error goes on
// to the page's own fallback (a 3D scene to 2D, a page to the crash screen).
const RELOADED = "retainlearn:reloaded-for-update";
window.addEventListener("vite:preloadError", (event) => {
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED) ?? 0) < 60_000) return;
    sessionStorage.setItem(RELOADED, String(Date.now()));
  } catch {
    return; // nowhere to note it: no reload, rather than risk a loop
  }
  event.preventDefault();
  window.location.reload();
});

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root to draw the app in");
createRoot(root).render(
  <Provider store={store}>
    <App />
  </Provider>,
);
