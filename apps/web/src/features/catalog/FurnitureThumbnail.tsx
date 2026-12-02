import { useMemo } from "react";

import type { Finish } from "@/lib/catalog";
import type { ItemKind } from "@/lib/scene/types";
import { surfaceOf } from "@/lib/three/materials";
import { furnitureParts } from "@/lib/three/model";
import { thumbnail } from "@/lib/three/thumbnail";

type Props = {
  kind: ItemKind;
  shape: string;
  widthMm: number;
  depthMm: number;
  heightMm: number;
  finish: Finish | undefined;
  /** A second colour for legs and frames. */
  accent?: string | null;
  className?: string;
};

/** An isometric picture drawn from the same model the 3D view uses. Decorative. */
export function FurnitureThumbnail({
  kind, shape, widthMm, depthMm, heightMm, finish, accent = null, className,
}: Props) {
  const picture = useMemo(() => {
    const parts = furnitureParts(kind, widthMm, depthMm, heightMm, shape);
    const base = finish?.color ?? "#d8cfc2";
    return thumbnail(parts, (part) =>
      surfaceOf(part.tone, base, finish?.material ?? null, null, accent).color);
  }, [kind, shape, widthMm, depthMm, heightMm, finish, accent]);
  return (
    <svg viewBox={picture.viewBox} className={className} aria-hidden="true" focusable="false"
      preserveAspectRatio="xMidYMid meet">
      {picture.faces.map((face, index) => (
        <polygon key={index} points={face.points} fill={face.fill} stroke={face.fill}
          strokeWidth={0.002} strokeLinejoin="round" />
      ))}
    </svg>
  );
}
