// The browser's note that a session may be active (app/session.ts says how it's used). It's kept in localStorage, not
// in a cookie: the API is on another domain, and a cookie it sets can't be read here.
const SESSION_STATUS_KEY = "sessionStatus";

export function isSessionPotentiallyActive() {
  try {
    return window.localStorage.getItem(SESSION_STATUS_KEY) === "active";
  } catch {
    // Storage blocked (a browser setting): no note.
    return false;
  }
}

export function setSessionStatus(isActive) {
  try {
    if (isActive) {
      window.localStorage.setItem(SESSION_STATUS_KEY, "active");
    } else {
      window.localStorage.removeItem(SESSION_STATUS_KEY);
    }
  } catch {
    // Storage blocked (a browser setting): the note can't change.
  }
}
