"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * One-time hints: whether this browser has seen a hint, kept in local storage.
 * On the server, and where storage is blocked, every hint counts as seen, so a
 * hint never flashes up and away during hydration.
 */
const CHANGED = "roomfit:first-use";
const keyOf = (id: string) => `roomfit:seen:${id}`;

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener(CHANGED, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(CHANGED, notify);
  };
}

function seen(id: string) {
  try {
    return window.localStorage.getItem(keyOf(id)) === "1";
  } catch {
    return true;
  }
}

/** [whether to show the hint, mark it seen]. */
export function useFirstUse(id: string): [boolean, () => void] {
  const wasSeen = useSyncExternalStore(subscribe, () => seen(id), () => true);
  const markSeen = useCallback(() => {
    if (seen(id)) return;
    try {
      window.localStorage.setItem(keyOf(id), "1");
    } catch {
      // Storage blocked: the hint stays until the page is left.
    }
    window.dispatchEvent(new Event(CHANGED));
  }, [id]);
  return [!wasSeen, markSeen];
}
