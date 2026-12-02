import { Box3, BoxGeometry, Mesh, MeshBasicMaterial } from "three";
import { describe, expect, it } from "vitest";

import { fitted, fitTransform, stretched, type Extent } from "./glb";
import { MM } from "./model";

const UNIT: Extent = { min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] };

describe("fitting a model into the measured box", () => {
  it("stretches each axis to the measured size and stands it on the floor", () => {
    const off: Extent = { min: [2, -1, 4], max: [4, 0, 5] };
    const { offset, scale } = fitTransform(off, 1200, 500, 800);
    expect(offset).toEqual([-3, 1, -4.5]);
    expect(scale[0]).toBeCloseTo(0.6);
    expect(scale[1]).toBeCloseTo(0.8);
    expect(scale[2]).toBeCloseTo(0.5);
  });

  it("a turned model still fills the box exactly", () => {
    const model = new Mesh(new BoxGeometry(2, 1, 0.5), new MeshBasicMaterial());
    const { object } = fitted(model, 90, 600, 1800, 900);
    object.updateMatrixWorld(true);
    const box = new Box3().setFromObject(object);
    expect(box.min.x).toBeCloseTo(-0.3);
    expect(box.max.x).toBeCloseTo(0.3);
    expect(box.min.y).toBeCloseTo(0);
    expect(box.max.y).toBeCloseTo(0.9);
    expect(box.max.z - box.min.z).toBeCloseTo(1800 * MM);
  });
});

describe("noticing a stretched model", () => {
  it("a cube fitted into a cube is fine", () => {
    expect(stretched(UNIT, 900, 900, 900)).toEqual([]);
  });

  it("names the side pulled out of proportion", () => {
    const sides = stretched(UNIT, 2000, 800, 800).map((s) => s.axis);
    expect(sides).toContain("width");
  });
});
