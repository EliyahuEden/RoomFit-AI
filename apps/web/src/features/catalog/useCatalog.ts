"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { api, messageOf } from "@/lib/api";
import { pushRecent, type Catalog } from "@/lib/catalog";

// One request per page load: the catalog changes only with a deploy.
let pending: Promise<Catalog> | null = null;
let loaded: Catalog | null = null;

function loadCatalog(): Promise<Catalog> {
  pending ??= api.catalog().then(
    (catalog) => (loaded = catalog),
    (error: unknown) => {
      pending = null; // let a later mount try again
      throw error;
    },
  );
  return pending;
}

/** The catalog, or null while it loads. Items still draw (as plain shapes) without it. */
export function useCatalog(): { catalog: Catalog | null; failure: string | null } {
  const [catalog, setCatalog] = useState<Catalog | null>(loaded);
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => {
    if (loaded) return;
    let active = true;
    loadCatalog().then(
      (result) => active && setCatalog(result),
      (error) => active && setFailure(messageOf(error)),
    );
    return () => {
      active = false;
    };
  }, []);
  return { catalog, failure };
}

/** Favourites are stored with the account, so they follow the user between devices. */
export function useFavourites() {
  const [favourites, setFavourites] = useState<string[]>([]);
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    api.favourites().then(
      (result) => active && setFavourites(result.family_ids),
      () => undefined, // without favourites the catalog still works
    );
    return () => {
      active = false;
    };
  }, []);

  const current = useRef(favourites);
  useEffect(() => {
    current.current = favourites;
  }, [favourites]);

  const toggle = useCallback(async (familyId: string) => {
    const on = !current.current.includes(familyId);
    const without = (list: string[]) => list.filter((id) => id !== familyId);
    setFavourites((list) => (on ? [familyId, ...without(list)] : without(list)));
    setFailure(null);
    try {
      await api.setFavourite(familyId, on);
    } catch (error) {
      // Put it back as it was, and say why.
      setFavourites((list) => (on ? without(list) : [familyId, ...without(list)]));
      setFailure(messageOf(error));
    }
  }, []);

  return { favourites, toggle, failure };
}

const RECENT_KEY = "roomfit.recent-families";

/** Recently added families, remembered in this browser only. */
function readRecent(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return []; // the server, private windows and blocked storage start empty
  }
}

export function useRecent() {
  // Read once on mount. The list is only shown after the catalog loads, which
  // never happens during server rendering, so this cannot cause a hydration mismatch.
  const [recent, setRecent] = useState<string[]>(readRecent);
  const remember = useCallback((familyId: string) => {
    setRecent((current) => {
      const next = pushRecent(current, familyId);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        // Not saved; it still works for this visit.
      }
      return next;
    });
  }, []);
  return { recent, remember };
}
