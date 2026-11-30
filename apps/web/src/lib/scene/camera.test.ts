import { describe, expect, it } from "vitest";

import { MAX_ZOOM, panBy, viewOf, zoomAbout } from "./camera";

const frame = { x: -500, y: -500, width: 5000, height: 4000 };

describe("plan camera", () => {
  it("shows the whole frame when fitted", () => {
    expect(viewOf(frame, null)).toEqual(frame);
  });

  it("keeps the point under the pointer still while zooming", () => {
    const point: [number, number] = [3000, 500];
    const before = viewOf(frame, null);
    const camera = zoomAbout(frame, null, 2, point)!;
    const after = viewOf(frame, camera);

    // The pointer's relative position in the view is unchanged.
    expect((point[0] - after.x) / after.width).toBeCloseTo((point[0] - before.x) / before.width);
    expect((point[1] - after.y) / after.height).toBeCloseTo((point[1] - before.y) / before.height);
    expect(after.width).toBeCloseTo(frame.width / 2);
  });

  it("stops at the zoom limits, and fully out is fitted", () => {
    let camera = zoomAbout(frame, null, 1000, [0, 0]);
    expect(camera!.zoom).toBe(MAX_ZOOM);
    camera = zoomAbout(frame, camera, 0.0001, [0, 0]);
    expect(camera).toBeNull();
  });

  it("pans, but never so far the room leaves the view", () => {
    const camera = zoomAbout(frame, null, 4, [2000, 1500]);
    const moved = panBy(frame, camera, 1_000_000, -1_000_000)!;
    expect(moved.cx).toBe(frame.x + frame.width);
    expect(moved.cy).toBe(frame.y);
    expect(panBy(frame, null, 100, 100)).toBeNull();
  });
});
