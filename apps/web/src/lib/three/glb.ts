/**
 * 3D models from the furniture library: loaded once per model, then stretched
 * into the item's own measured box. The box, not the model, is what every
 * check uses, so a model can never make a piece look smaller than it is.
 */
import { Box3, Group, type Object3D, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import { modelFileUrl } from "../api";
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

const cache = new Map<string, Promise<Object3D>>();

/** The model's scene, loaded once per id. Each caller clones it (geometry and materials are shared). */
export function loadModel(assetId: string): Promise<Object3D> {
  let pending = cache.get(assetId);
  if (!pending) {
    pending = new GLTFLoader().loadAsync(modelFileUrl(assetId)).then((gltf) => {
      gltf.scene.traverse((node) => {
        node.castShadow = true;
        node.receiveShadow = true;
      });
      return gltf.scene;
    });
    // A failed load may succeed later (signed in again, say); don't keep the failure.
    pending.catch(() => cache.delete(assetId));
    cache.set(assetId, pending);
  }
  return pending;
}

/** A copy of `model`, turned so its front faces +z, then fitted to the box. */
export function fitted(model: Object3D, frontDeg: number, widthMm: number, depthMm: number, heightMm: number) {
  const turned = new Group();
  turned.add(model.clone(true));
  turned.rotation.y = (frontDeg * Math.PI) / 180;
  turned.updateMatrixWorld(true);
  const box = new Box3().setFromObject(turned);
  const extent: Extent = { min: box.min.toArray(), max: box.max.toArray() };
  const { offset, scale } = fitTransform(extent, widthMm, depthMm, heightMm);
  turned.position.copy(new Vector3(...offset));
  const outer = new Group();
  outer.add(turned);
  outer.scale.set(...scale);
  return { object: outer, extent };
}
