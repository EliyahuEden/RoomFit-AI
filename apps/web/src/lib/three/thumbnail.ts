/**
 * A small isometric drawing of a model, from the same parts as the 3D view, so
 * a catalog picture always matches what lands in the room. Pure: returns SVG
 * polygons. Parts are drawn back to front: a part that lies entirely behind
 * another along some axis comes first (exact for separate boxes, as the view
 * looks along +x, +y and +z at once); ties fall back to depth.
 */
import type { Part } from "./model";
import { mix } from "./materials";

export type ThumbnailFace = { points: string; fill: string };
export type Thumbnail = { viewBox: string; faces: ThumbnailFace[] };

type Vec = [number, number, number];

/** Toward the viewer: front-right, above. */
const VIEW: Vec = normalise([1, 0.9, 1.4]);
const LIGHT: Vec = normalise([0.5, 1, 0.8]);
const SIDES = 16;

function normalise([x, y, z]: Vec): Vec {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Screen x grows right and screen y down; plan +z (front) comes toward the viewer. */
function project([x, y, z]: Vec): [number, number] {
  const cos = Math.cos(Math.PI / 6);
  const sin = Math.sin(Math.PI / 6);
  return [(x - z) * cos, -y + (x + z) * sin * 0.9];
}

/** Outline of the part's cross-section, counter-clockwise, in its own two axes. */
function section(part: Part): [number, number][] {
  if (part.form !== "cylinder") return [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
  return Array.from({ length: SIDES }, (_, i) => {
    const angle = (i / SIDES) * Math.PI * 2;
    return [Math.cos(angle) / 2, Math.sin(angle) / 2] as [number, number];
  });
}

/** The prism's faces as 3D polygons with outward normals. */
function prismFaces(part: Part): { corners: Vec[]; normal: Vec }[] {
  const axis = part.form === "cylinder" ? (part.axis ?? "y") : "y";
  const [sx, sy, sz] = part.size;
  const [cx, cy, cz] = part.center;
  // Map (u, v, t) in the unit prism to world: t runs along the axis.
  const place = (u: number, v: number, t: number): Vec => {
    if (axis === "y") return [cx + u * sx, cy + t * sy, cz + v * sz];
    if (axis === "z") return [cx + u * sx, cy + v * sy, cz + t * sz];
    return [cx + t * sx, cy + u * sy, cz + v * sz];
  };
  const ring = section(part);
  const faces: { corners: Vec[]; normal: Vec }[] = [];
  const centroidNormal = (corners: Vec[], centre: Vec): Vec => {
    // Outward: from the part's centre through the face's centre.
    const mid = corners.reduce<Vec>(
      (sum, c) => [sum[0] + c[0] / corners.length, sum[1] + c[1] / corners.length, sum[2] + c[2] / corners.length],
      [0, 0, 0],
    );
    return normalise([mid[0] - centre[0], mid[1] - centre[1], mid[2] - centre[2]]);
  };
  const centre: Vec = [cx, cy, cz];
  const caps = [-0.5, 0.5].map((t) => ring.map(([u, v]) => place(u, v, t)));
  for (const cap of caps) faces.push({ corners: cap, normal: centroidNormal(cap, centre) });
  ring.forEach(([u0, v0], i) => {
    const [u1, v1] = ring[(i + 1) % ring.length]!;
    const corners = [place(u0, v0, -0.5), place(u1, v1, -0.5), place(u1, v1, 0.5), place(u0, v0, 0.5)];
    faces.push({ corners, normal: centroidNormal(corners, centre) });
  });
  return faces;
}

const EPS = 1e-7;

function bounds(part: Part) {
  const min = part.center.map((c, i) => c - part.size[i]! / 2);
  const max = part.center.map((c, i) => c + part.size[i]! / 2);
  return { min, max };
}

/** Back-to-front order of parts (indices). */
export function paintOrder(parts: Part[]): number[] {
  const boxes = parts.map(bounds);
  const depth = parts.map((p) => dot(p.center, VIEW));
  const behind = (a: number, b: number) =>
    [0, 1, 2].some((axis) => boxes[a]!.max[axis]! <= boxes[b]!.min[axis]! + EPS);
  const remaining = new Set(parts.map((_, i) => i));
  const order: number[] = [];
  while (remaining.size) {
    // Parts nothing remaining is drawn behind of... i.e. no remaining part must come before them.
    const ready = [...remaining].filter(
      (i) => ![...remaining].some((j) => j !== i && behind(j, i) && !behind(i, j)),
    );
    // A cycle (overlapping parts) falls back to depth alone.
    const pool = ready.length ? ready : [...remaining];
    const next = pool.reduce((best, i) => (depth[i]! < depth[best]! ? i : best));
    order.push(next);
    remaining.delete(next);
  }
  return order;
}

export function thumbnail(parts: Part[], colorOf: (part: Part) => string): Thumbnail {
  const drawn: { points: [number, number][]; fill: string }[] = [];
  for (const index of paintOrder(parts)) {
    const part = parts[index]!;
    const color = colorOf(part);
    const faces = prismFaces(part)
      .filter((face) => dot(face.normal, VIEW) > 1e-6)
      // A convex solid's front faces never overlap; sorting only keeps output stable.
      .map((face) => ({
        face,
        depth: face.corners.reduce((sum, c) => sum + dot(c, VIEW), 0) / face.corners.length,
      }))
      .sort((a, b) => a.depth - b.depth);
    for (const { face } of faces) {
      const light = 0.62 + 0.38 * Math.max(0, dot(face.normal, LIGHT));
      drawn.push({
        points: face.corners.map(project),
        fill: mix(color, "#000000", 1 - light),
      });
    }
  }
  const xs = drawn.flatMap((f) => f.points.map((p) => p[0]));
  const ys = drawn.flatMap((f) => f.points.map((p) => p[1]));
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const width = Math.max(...xs) - minX || 1;
  const height = Math.max(...ys) - minY || 1;
  const pad = Math.max(width, height) * 0.06;
  const fmt = (n: number) => Number(n.toFixed(4));
  return {
    viewBox: [minX - pad, minY - pad, width + 2 * pad, height + 2 * pad].map(fmt).join(" "),
    faces: drawn.map((f) => ({
      points: f.points.map(([x, y]) => `${fmt(x)},${fmt(y)}`).join(" "),
      fill: f.fill,
    })),
  };
}
