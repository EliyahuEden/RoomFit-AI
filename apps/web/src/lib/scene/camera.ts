/** Pan and zoom of the 2D plan. Pure: plan millimetres in, plan millimetres out. */

export type Camera = { zoom: number; cx: number; cy: number };
export type Frame = { x: number; y: number; width: number; height: number };

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 8;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export const fitted = (frame: Frame): Camera => ({
  zoom: 1,
  cx: frame.x + frame.width / 2,
  cy: frame.y + frame.height / 2,
});

/** The visible part of the plan for a camera over a fitted frame. */
export function viewOf(frame: Frame, camera: Camera | null): Frame {
  const { zoom, cx, cy } = camera ?? fitted(frame);
  const width = frame.width / zoom;
  const height = frame.height / zoom;
  return { x: cx - width / 2, y: cy - height / 2, width, height };
}

/** Zoom by `factor`, keeping the plan point under the pointer where it is. */
export function zoomAbout(
  frame: Frame,
  camera: Camera | null,
  factor: number,
  point: [number, number],
): Camera | null {
  const current = camera ?? fitted(frame);
  const zoom = clamp(current.zoom * factor, MIN_ZOOM, MAX_ZOOM);
  if (zoom === MIN_ZOOM) return null; // fully out is simply "fit"
  const keep = current.zoom / zoom;
  return {
    zoom,
    cx: point[0] - (point[0] - current.cx) * keep,
    cy: point[1] - (point[1] - current.cy) * keep,
  };
}

/** Move the view by a distance in plan millimetres, staying near the room. */
export function panBy(frame: Frame, camera: Camera | null, dx: number, dy: number): Camera | null {
  if (!camera) return null; // a fitted plan already shows everything
  return {
    ...camera,
    cx: clamp(camera.cx + dx, frame.x, frame.x + frame.width),
    cy: clamp(camera.cy + dy, frame.y, frame.y + frame.height),
  };
}
