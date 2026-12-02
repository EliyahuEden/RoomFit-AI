"use client";

import { useEffect, useState } from "react";

import { api } from "@/lib/api";
import type { Report, Scene } from "@/lib/scene/types";

const DEBOUNCE_MS = 120;

export type Freshness = "current" | "checking" | "unavailable";

/**
 * Ask the engine about the scene on screen. A report is only "current" while it
 * belongs to exactly that scene; anything older is never presented as the result.
 */
export function useLiveValidation(scene: Scene, initial: Report, paused = false) {
  const [result, setResult] = useState({ scene, report: initial });
  const [failed, setFailed] = useState<Scene | null>(null);
  const [attempt, setAttempt] = useState(0);
  const upToDate = result.scene === scene;

  useEffect(() => {
    // While something is being dragged the plan shows a quick local check; the
    // engine is asked once the drag ends, not on every pointer move.
    if (upToDate || paused) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api.validate(scene, controller.signal).then(
        (report) => {
          setResult({ scene, report });
          setFailed(null);
        },
        (error) => {
          if (!controller.signal.aborted) {
            console.warn("validation failed", error);
            setFailed(scene);
          }
        },
      );
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [scene, upToDate, attempt, paused]);

  const freshness: Freshness = upToDate
    ? "current"
    : failed === scene
      ? "unavailable"
      : "checking";

  return {
    report: result.report,
    freshness,
    retry: () => {
      setFailed(null);
      setAttempt((n) => n + 1);
    },
  };
}
