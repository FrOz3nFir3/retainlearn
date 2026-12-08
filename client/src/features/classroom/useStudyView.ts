// What the classroom shows of each round: its review and its quiz (Both), or one of them. One of your settings when
// you're signed in, saved as you pick it (PATCH /api/campus/settings). A guest's pick is kept on this device, so it's
// still theirs next visit (Both, the default, needs nothing kept), and a pick made in another tab follows here too
// (guide: dark-mode-toggle). If the browser won't keep it (site data blocked), it holds for this visit.
import { useSyncExternalStore } from "react";
import { STUDY_VIEWS } from "@retainlearn/core";
import type { StudyView } from "@retainlearn/core";
import { useCampus, useSaveSettingsMutation } from "#features/campus/campusApi.ts";

const isStudyView = (value: unknown): value is StudyView => (STUDY_VIEWS as readonly unknown[]).includes(value);

const KEY = "retainlearn:study-view";
const stored = (): StudyView => {
  try {
    const value = localStorage.getItem(KEY);
    return isStudyView(value) ? value : "both";
  } catch {
    return "both";
  }
};

let guest: StudyView = typeof window === "undefined" ? "both" : stored();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

function keepGuestView(view: StudyView): void {
  try {
    if (view === "both") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, view);
  } catch {
    // Not kept, but still this visit's.
  }
  guest = view;
  notify();
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event: StorageEvent) => {
    if (event.key !== KEY && event.key !== null) return;
    guest = stored();
    notify();
  });
}

export function useStudyView(signedIn: boolean): { view: StudyView; setView: (view: StudyView) => void; loading: boolean } {
  const campus = useCampus(!signedIn);
  const [save] = useSaveSettingsMutation();
  const kept = useSyncExternalStore(subscribe, () => guest, (): StudyView => "both");
  const saved = campus.data?.player.settings.studyView;
  return {
    view: signedIn ? (isStudyView(saved) ? saved : "both") : kept,
    setView: (view) => (signedIn ? void save({ studyView: view }) : keepGuestView(view)),
    loading: signedIn && campus.isLoading,
  };
}
