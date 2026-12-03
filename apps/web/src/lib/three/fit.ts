/**
 * Fitting a 3D model into an item's measured box: pure maths with no three.js,
 * so pages that only check a model's proportions don't load the 3D library.
 */
import { MM } from "./model";

export type Extent = { min: [number, number, number]; max: [number, number, number] };

/**
 * Where a model goes and how much it is stretched on each axis so its bounding
 * box exactly fills width x height x depth, standing on the floor, centred.
 * `offset` is in the model's own units, applied before the scale.
 */
export function fitTransform(box: Extent, widthMm: number, depthMm: number, heightMm: number) {
  const size = [0, 1, 2].map((i) => Math.max(box.max[i]! - box.min[i]!, 1e-6)) as [number, number, number];
  return {
    offset: [
      -(box.min[0] + box.max[0]) / 2,
      -box.min[1],
      -(box.min[2] + box.max[2]) / 2,
    ] as [number, number, number],
    scale: [(widthMm * MM) / size[0], (heightMm * MM) / size[1], (depthMm * MM) / size[2]] as [
      number,
      number,
      number,
    ],
  };
}

const AXES = ["width", "height", "depth"] as const;

/**
 * Which sides a model would be visibly stretched or squashed along (more than
 * 15% against the others) to fit the measured size: the model's proportions
 * don't match the measurements, or its front is turned the wrong way.
 */
export function stretched(box: Extent, widthMm: number, depthMm: number, heightMm: number) {
  const { scale } = fitTransform(box, widthMm, depthMm, heightMm);
  const mean = Math.cbrt(scale[0] * scale[1] * scale[2]);
  return AXES.flatMap((axis, i) => {
    const factor = scale[i]! / mean;
    return factor > 1.15 || factor < 1 / 1.15 ? [{ axis, factor }] : [];
  });
}
