"use client";

import { useEffect, useState } from "react";

import { blendScenes, easeOutExpo } from "@/lib/scene/glide";
import type { Scene } from "@/lib/scene/types";

const GLIDE_MS = 700;

function reducedMotion() {
  return typeof window !== "undefined" && (
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
    || document.documentElement.dataset.motion === "reduce"
  );
}

type Glide = { id: number; from: Scene; t: number };

/**
 * The scene to draw: `scene`, except just after the view switches (a new `key`)
 * in a way `glides` allows, when the furniture slides from where it was drawn
 * to where the new scene puts it. Returns [scene to draw, whether it is gliding].
 * Under reduced motion it switches at once.
 */
export function useGlide(scene: Scene, key: string, glides: (before: string, after: string) => boolean): [Scene, boolean] {
  const [last, setLast] = useState({ key, scene });
  const [glide, setGlide] = useState<Glide | null>(null);
  // Adjusted while rendering, so the first frame after a switch already starts the glide.
  if (last.key !== key || last.scene !== scene) {
    if (last.key !== key && glides(last.key, key) && !reducedMotion()) {
      // From what is on screen now, even if that is part-way through another glide.
      const from = glide ? blendScenes(glide.from, last.scene, easeOutExpo(glide.t)) : last.scene;
      setGlide({ id: (glide?.id ?? 0) + 1, from, t: 0 });
    } else if (last.key !== key) {
      setGlide(null);
    }
    setLast({ key, scene });
  }

  const id = glide?.id;
  useEffect(() => {
    if (id === undefined) return;
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const t = Math.min(1, (now - start) / GLIDE_MS);
      setGlide((current) => (current?.id === id ? (t >= 1 ? null : { ...current, t }) : current));
      if (t < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [id]);

  return glide ? [blendScenes(glide.from, scene, easeOutExpo(glide.t)), true] : [scene, false];
}
