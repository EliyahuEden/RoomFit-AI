"use client";

import { useThree } from "@react-three/fiber";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Color, type Material, Mesh, type Object3D } from "three";

import { fitted, loadModel } from "@/lib/three/glb";
import { CONFLICT_TINT } from "@/lib/three/materials";

/** Lightly tinted copies of a model's materials, one per original and conflict colour. */
const tinted = new WeakMap<Material, Map<string, Material>>();
function tint(original: Material, color: string): Material {
  let byColor = tinted.get(original);
  if (!byColor) tinted.set(original, (byColor = new Map()));
  let material = byColor.get(color);
  if (!material) {
    material = original.clone();
    const own = (material as Material & { color?: Color }).color;
    if (own instanceof Color) own.lerp(new Color(color), CONFLICT_TINT);
    byColor.set(color, material);
  }
  return material;
}

/**
 * A piece drawn with its model from the furniture library, stretched to the
 * item's measured size. Until the model loads, or if it can't be loaded (only
 * its owner can load it), `fallback` is drawn instead: the family's own model.
 * A piece with a problem keeps its own materials, lightly tinted toward
 * `conflict`; the view outlines it and hatches the floor as well.
 */
export function GlbLook({
  assetId,
  frontDeg,
  widthMm,
  depthMm,
  heightMm,
  conflict,
  fallback,
  onLoaded,
}: {
  assetId: string;
  frontDeg: number;
  widthMm: number;
  depthMm: number;
  heightMm: number;
  conflict: string | null;
  fallback: ReactNode;
  onLoaded?: (state: "ready" | "failed") => void;
}) {
  const [model, setModel] = useState<{ id: string; scene: Object3D } | "failed" | null>(null);
  useEffect(() => {
    let active = true;
    loadModel(assetId).then(
      (scene) => {
        if (!active) return;
        setModel((now) =>
          now && now !== "failed" && now.id === assetId && now.scene === scene ? now : { id: assetId, scene });
        onLoaded?.("ready");
      },
      () => {
        if (!active) return;
        setModel("failed");
        onLoaded?.("failed");
      },
    );
    return () => {
      active = false;
    };
  }, [assetId, onLoaded]);

  const scene = model && model !== "failed" && model.id === assetId ? model.scene : null;
  const object = useMemo(() => {
    if (!scene) return null;
    const { object: placed } = fitted(scene, frontDeg, widthMm, depthMm, heightMm);
    if (conflict) {
      placed.traverse((node) => {
        if (node instanceof Mesh) {
          node.material = Array.isArray(node.material)
            ? node.material.map((m: Material) => tint(m, conflict))
            : tint(node.material, conflict);
        }
      });
    }
    return placed;
  }, [scene, frontDeg, widthMm, depthMm, heightMm, conflict]);

  // The view draws on demand: a model arriving after the first frame must ask for one.
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    invalidate();
  }, [object, invalidate]);

  if (!object) return <>{fallback}</>;
  return <primitive object={object} />;
}
