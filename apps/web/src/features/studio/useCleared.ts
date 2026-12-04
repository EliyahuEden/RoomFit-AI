import { useEffect, useState } from "react";

/** The cleared list after `ids` replaced `prev`: what just left joins it; what came back leaves it. */
export function nextCleared(prev: Set<string>, ids: Set<string>, cleared: string[]): string[] {
  const gone = [...prev].filter((id) => !ids.has(id));
  return [...cleared.filter((id) => !ids.has(id) && !gone.includes(id)), ...gone];
}

/**
 * The ids that just left `ids`: a piece whose conflict was fixed. Each stays
 * for `ms`, long enough for a brief "Fits" before it fades.
 */
export function useCleared(ids: Set<string>, ms = 1800): string[] {
  const [state, setState] = useState<{ prev: Set<string>; cleared: string[] }>({ prev: ids, cleared: [] });
  if (state.prev !== ids) setState({ prev: ids, cleared: nextCleared(state.prev, ids, state.cleared) });
  useEffect(() => {
    if (state.cleared.length === 0) return;
    const timer = setTimeout(() => setState((now) => ({ ...now, cleared: [] })), ms);
    return () => clearTimeout(timer);
  }, [state.cleared, ms]);
  return state.cleared;
}
