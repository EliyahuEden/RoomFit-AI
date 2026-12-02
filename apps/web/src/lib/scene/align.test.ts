import { describe, expect, it } from "vitest";

import { pushToWall } from "./align";
import { boundsOf, footprint } from "./footprint";
import { lShape, rectangle } from "./room";

const room = { vertices: rectangle(4000, 3000) };
const desk = { x_mm: 2000, y_mm: 1500, width_mm: 1200, depth_mm: 600, rotation_deg: 0 };

describe("pushToWall", () => {
  it("moves flush to each wall of a rectangle, keeping the other coordinate", () => {
    expect(pushToWall(desk, room, "left")).toEqual({ x_mm: 600, y_mm: 1500 });
    expect(pushToWall(desk, room, "right")).toEqual({ x_mm: 3400, y_mm: 1500 });
    expect(pushToWall(desk, room, "top")).toEqual({ x_mm: 2000, y_mm: 300 });
    expect(pushToWall(desk, room, "bottom")).toEqual({ x_mm: 2000, y_mm: 2700 });
  });

  it("uses the rotated footprint", () => {
    const turned = { ...desk, rotation_deg: 90 };
    expect(pushToWall(turned, room, "left")).toEqual({ x_mm: 300, y_mm: 1500 });
    expect(pushToWall(turned, room, "top")).toEqual({ x_mm: 2000, y_mm: 600 });
  });

  it("never crosses the wall at odd angles, staying on the half-millimetre grid", () => {
    const tilted = { ...desk, rotation_deg: 17 };
    const moved = pushToWall(tilted, room, "left")!;
    const box = boundsOf(footprint({ ...tilted, ...moved }));
    expect(box.minX).toBeGreaterThanOrEqual(0);
    expect(box.minX).toBeLessThan(0.5);
    expect(moved.x_mm * 2).toBe(Math.round(moved.x_mm * 2));
  });

  it("stops at the inner corner of an L-shaped room", () => {
    // 6 x 5 m with a 2.2 x 1.8 m cut-out at the top right.
    const l = { vertices: lShape(6000, 5000, 2200, 1800, "top-right") };
    const nearCutOut = { ...desk, x_mm: 2000, y_mm: 900 };
    expect(pushToWall(nearCutOut, l, "right")).toEqual({ x_mm: 6000 - 2200 - 600, y_mm: 900 });
    const below = { ...desk, x_mm: 2000, y_mm: 3000 };
    expect(pushToWall(below, l, "right")).toEqual({ x_mm: 6000 - 600, y_mm: 3000 });
  });

  it("finds nothing when no wall faces the piece on that side", () => {
    const outside = { ...desk, x_mm: -2000 };
    expect(pushToWall(outside, room, "left")).toBeNull();
  });
});
