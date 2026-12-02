"use client";

import { useEffect, useSyncExternalStore } from "react";

import { api, type Preferences } from "@/lib/api";

const DEFAULTS: Preferences = { default_unit: "cm", reduce_motion: false };

// One copy for the whole page, loaded once and shared by every component that asks.
let current: Preferences | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function publish(next: Preferences) {
  current = next;
  // Applied to the whole document, so every animation follows it (globals.css).
  if (next.reduce_motion) document.documentElement.dataset.motion = "reduce";
  else delete document.documentElement.dataset.motion;
  listeners.forEach((listener) => listener());
}

function load() {
  loading ??= api.preferences().then(publish, () => {
    // Signed out or offline: defaults, and try again next time.
    loading = null;
  });
  return loading;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The signed-in user's display preferences; defaults until they load. */
export function usePreferences(): {
  preferences: Preferences;
  loaded: boolean;
  save: (next: Preferences) => Promise<void>;
} {
  const value = useSyncExternalStore(subscribe, () => current, () => null);
  useEffect(() => {
    void load();
  }, []);
  return {
    preferences: value ?? DEFAULTS,
    loaded: value !== null,
    // Shown at once; put back as it was if the server refuses.
    save: async (next) => {
      const before = current ?? DEFAULTS;
      publish(next);
      try {
        publish(await api.setPreferences(next));
      } catch (error) {
        publish(before);
        throw error;
      }
    },
  };
}

/** Applies the signed-in user's preferences to the page. Renders nothing. */
export function ApplyPreferences() {
  usePreferences();
  return null;
}
