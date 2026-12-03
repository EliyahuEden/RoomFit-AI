/**
 * 3D models from the furniture library: loaded once per model, then stretched
 * into the item's own measured box. The box, not the model, is what every
 * check uses, so a model can never make a piece look smaller than it is.
 */
import { Box3, Group, type Object3D, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import { modelFileUrl } from "../api";
import { fitTransform, type Extent } from "./fit";

export { fitTransform, stretched, type Extent } from "./fit";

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
