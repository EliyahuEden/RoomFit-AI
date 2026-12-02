/**
 * Editing a room's walls: move a wall or corner, add or remove a corner, cut a
 * niche, set a wall's exact length. Pure functions on the scene, so the room
 * builder, the studio and the tests agree.
 *
 * Doors and windows are carried along: each keeps its place on the wall it was
 * on (or on the part of a split wall it was on). Nothing is dropped silently: an
 * opening that no longer fits, or a shape the API would refuse, is returned as a
 * problem with the edited scene, and the caller refuses to commit it.
 */
import type { Corner } from "./footprint";
import { footprint, walls } from "./footprint";
import { openingProblem, wallInfos, wallLetter, type WallInfo } from "./openings";
import { leavesRoom } from "./quickfit";
import type { Opening, Point, Room, Scene } from "./types";

export const MIN_WALL_MM = 100;
export const MAX_CORNERS = 64;
export const MIN_ACROSS_MM = 300;
const MAX_COORD_MM = 100_000;
const MIN_TURN = Math.sin(Math.PI / 180); // 1°

export type RoomEditResult = {
  scene: Scene;
  /** Reasons the edit can't be kept: the API would refuse the room, or an opening lost its wall. */
  problems: string[];
  /** Furniture the edit leaves outside the room. Allowed, and reported by the fit check. */
  outside: string[];
};

const pt = (p: Point): Corner => [p.x_mm, p.y_mm];
const toPoint = ([x, y]: Corner): Point => ({ x_mm: Math.round(x), y_mm: Math.round(y) });
const sub = (a: Corner, b: Corner): Corner => [a[0] - b[0], a[1] - b[1]];
const dot = (a: Corner, b: Corner) => a[0] * b[0] + a[1] * b[1];
const cross = (a: Corner, b: Corner) => a[0] * b[1] - a[1] * b[0];
const len = (a: Corner) => Math.hypot(a[0], a[1]);

// ---------------------------------------------------------------------------
// The outline rules, mirroring room_shape_problem in the API.
// ---------------------------------------------------------------------------

function segmentsCross(p1: Corner, p2: Corner, q1: Corner, q2: Corner): boolean {
  const d1 = cross(sub(q2, q1), sub(p1, q1));
  const d2 = cross(sub(q2, q1), sub(p2, q1));
  const d3 = cross(sub(p2, p1), sub(q1, p1));
  const d4 = cross(sub(p2, p1), sub(q2, p1));
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  const on = (a: Corner, b: Corner, c: Corner) =>
    cross(sub(b, a), sub(c, a)) === 0 &&
    Math.min(a[0], b[0]) <= c[0] && c[0] <= Math.max(a[0], b[0]) &&
    Math.min(a[1], b[1]) <= c[1] && c[1] <= Math.max(a[1], b[1]);
  return on(q1, q2, p1) || on(q1, q2, p2) || on(p1, p2, q1) || on(p1, p2, q2);
}

function convexHull(points: Corner[]): Corner[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Corner[]) => {
    const out: Corner[] = [];
    for (const p of list) {
      while (out.length >= 2 && cross(sub(out[out.length - 1]!, out[out.length - 2]!), sub(p, out[out.length - 2]!)) <= 0) {
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

/** The narrowest way across the outline, in any direction. */
export function narrowestAcross(points: Corner[]): number {
  const hull = convexHull(points);
  let best = Infinity;
  hull.forEach((a, i) => {
    const b = hull[(i + 1) % hull.length]!;
    const edge = sub(b, a);
    const l = len(edge);
    if (l === 0) return;
    const normal: Corner = [-edge[1] / l, edge[0] / l];
    const spread = hull.map((p) => dot(sub(p, a), normal));
    best = Math.min(best, Math.max(...spread) - Math.min(...spread));
  });
  return best;
}

/** Why the API would refuse this outline, or null. */
export function outlineProblem(vertices: Point[]): string | null {
  const n = vertices.length;
  if (n < 3 || n > MAX_CORNERS) return `A room needs between 3 and ${MAX_CORNERS} corners.`;
  const pts = vertices.map(pt);
  if (pts.some(([x, y]) => x < 0 || y < 0 || x > MAX_COORD_MM || y > MAX_COORD_MM)) {
    return "The room is too large.";
  }
  for (let i = 0; i < n; i++) {
    if (len(sub(pts[(i + 1) % n]!, pts[i]!)) < MIN_WALL_MM) {
      return `Every wall must be at least ${MIN_WALL_MM / 10} cm long.`;
    }
  }
  for (let i = 0; i < n; i++) {
    const u = sub(pts[i]!, pts[(i - 1 + n) % n]!);
    const v = sub(pts[(i + 1) % n]!, pts[i]!);
    if (dot(u, v) > 0 && Math.abs(cross(u, v)) < MIN_TURN * len(u) * len(v)) {
      return "Walls must turn at every corner.";
    }
  }
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const adjacent = j === i + 1 || (i === 0 && j === n - 1);
      const [a, b, c, d] = [pts[i]!, pts[(i + 1) % n]!, pts[j]!, pts[(j + 1) % n]!];
      if (adjacent) {
        // Neighbours share a corner; they must not fold back over each other.
        const shared = j === i + 1 ? b : a;
        const other1 = j === i + 1 ? a : b;
        const other2 = j === i + 1 ? d : c;
        if (cross(sub(other1, shared), sub(other2, shared)) === 0 && dot(sub(other1, shared), sub(other2, shared)) > 0) {
          return "Walls must not cross or touch each other.";
        }
        continue;
      }
      if (segmentsCross(a, b, c, d)) return "Walls must not cross or touch each other.";
    }
  }
  if (narrowestAcross(pts) < MIN_ACROSS_MM) return `The room must be at least ${MIN_ACROSS_MM / 10} cm across.`;
  return null;
}

// ---------------------------------------------------------------------------
// Carrying openings and furniture through an edit.
// ---------------------------------------------------------------------------

/** Where an opening's two ends are on the plan. */
function openingEnds(wall: WallInfo, opening: Opening): [Corner, Corner] {
  const at = (d: number): Corner => [wall.near[0] + wall.along[0] * d, wall.near[1] + wall.along[1] * d];
  return [at(opening.offset_mm), at(opening.offset_mm + opening.width_mm)];
}

/**
 * Re-measure each opening on its new wall. `target(oldIndex, midpoint)` names the
 * new wall, or null when the opening has nowhere to go.
 */
function carryOpenings(
  before: Room,
  vertices: Point[],
  target: (oldIndex: number, middle: Corner) => number | null,
): { openings: Opening[]; problems: string[] } {
  const oldWalls = wallInfos(before);
  const newWalls = wallInfos({ ...before, vertices });
  const problems: string[] = [];
  const openings = before.openings.map((opening) => {
    const old = oldWalls[opening.wall_index];
    if (!old) return opening;
    const [s, e] = openingEnds(old, opening);
    const middle: Corner = [(s[0] + e[0]) / 2, (s[1] + e[1]) / 2];
    const index = target(opening.wall_index, middle);
    const wall = index === null ? undefined : newWalls[index];
    if (!wall) {
      problems.push(`${opening.name} would have no wall left to stand in.`);
      return opening;
    }
    const a = dot(sub(s, wall.near), wall.along);
    const b = dot(sub(e, wall.near), wall.along);
    const offset = Math.max(0, Math.round(Math.min(a, b)));
    return { ...opening, wall_index: wall.index, offset_mm: offset };
  });
  return { openings, problems };
}

/** Move everything so no coordinate is negative (the API stores 0 and up). */
function keepOnSheet(scene: Scene): Scene {
  const minX = Math.min(...scene.room.vertices.map((p) => p.x_mm));
  const minY = Math.min(...scene.room.vertices.map((p) => p.y_mm));
  const dx = minX < 0 ? -minX : 0;
  const dy = minY < 0 ? -minY : 0;
  if (!dx && !dy) return scene;
  return {
    ...scene,
    room: { ...scene.room, vertices: scene.room.vertices.map((p) => ({ x_mm: p.x_mm + dx, y_mm: p.y_mm + dy })) },
    items: scene.items.map((i) => ({ ...i, x_mm: i.x_mm + dx, y_mm: i.y_mm + dy })),
    obstacles: scene.obstacles.map((o) => ({ ...o, x_mm: o.x_mm + dx, y_mm: o.y_mm + dy })),
  };
}

/** What's wrong with a room as it stands: blocking problems, and furniture left outside. */
export function checkRoom(scene: Scene): Omit<RoomEditResult, "scene"> {
  const problems: string[] = [];
  const shape = outlineProblem(scene.room.vertices);
  if (shape) problems.push(shape);
  else {
    for (const opening of scene.room.openings) {
      const problem = openingProblem(scene.room, opening);
      if (problem) problems.push(`${opening.name}: ${problem}`);
    }
  }
  const outside = shape
    ? []
    : [...scene.items.filter((i) => i.kind !== "rug"), ...scene.obstacles]
        .filter((thing) => leavesRoom(scene, footprint(thing)))
        .map((thing) => thing.name);
  return { problems, outside };
}

function finish(scene: Scene, vertices: Point[], carried: { openings: Opening[]; problems: string[] }): RoomEditResult {
  const room: Room = { ...scene.room, vertices, openings: carried.openings };
  const next = keepOnSheet({ ...scene, room });
  const checked = checkRoom(next);
  return { scene: next, problems: [...new Set([...carried.problems, ...checked.problems])], outside: checked.outside };
}

// ---------------------------------------------------------------------------
// The edits.
// ---------------------------------------------------------------------------

const lineIntersection = (p: Corner, dp: Corner, q: Corner, dq: Corner): Corner | null => {
  const denom = cross(dp, dq);
  if (Math.abs(denom) < 1e-9) return null;
  const t = cross(sub(q, p), dq) / denom;
  return [p[0] + dp[0] * t, p[1] + dp[1] * t];
};

/**
 * Move wall `index` by `distanceMm` along its inward normal (negative moves it
 * outwards, making the room bigger). Its neighbours keep their direction and
 * stretch or shrink to meet it, so square corners stay square.
 */
export function moveWall(scene: Scene, index: number, distanceMm: number): RoomEditResult {
  const pts = scene.room.vertices.map(pt);
  const n = pts.length;
  const wall = walls(scene.room)[index]!;
  const shift: Corner = [wall.inward[0] * distanceMm, wall.inward[1] * distanceMm];
  const a = pts[index]!;
  const b = pts[(index + 1) % n]!;
  const a2: Corner = [a[0] + shift[0], a[1] + shift[1]];
  const b2: Corner = [b[0] + shift[0], b[1] + shift[1]];
  const dir = sub(b, a);
  const prev = pts[(index - 1 + n) % n]!;
  const next = pts[(index + 2) % n]!;
  const newA = lineIntersection(a2, dir, prev, sub(a, prev)) ?? a2;
  const newB = lineIntersection(a2, dir, next, sub(b, next)) ?? b2;
  const moved = [...pts];
  moved[index] = newA;
  moved[(index + 1) % n] = newB;
  const vertices = moved.map(toPoint);
  return finish(scene, vertices, carryOpenings(scene.room, vertices, (i) => i));
}

/** Move one corner to a new spot. The two walls meeting there follow it. */
export function moveCorner(scene: Scene, index: number, to: Corner): RoomEditResult {
  const vertices = scene.room.vertices.map((p, i) => (i === index ? toPoint(to) : p));
  return finish(scene, vertices, carryOpenings(scene.room, vertices, (i) => i));
}

/** Add a corner on wall `index`, `alongMm` from its first corner (in outline order). */
export function insertCorner(scene: Scene, index: number, alongMm: number): RoomEditResult {
  const pts = scene.room.vertices.map(pt);
  const a = pts[index]!;
  const b = pts[(index + 1) % pts.length]!;
  const l = len(sub(b, a));
  const t = Math.min(1, Math.max(0, alongMm / l));
  const corner: Corner = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const vertices = [...scene.room.vertices];
  vertices.splice(index + 1, 0, toPoint(corner));
  // The new corner is a straight-through corner until it is dragged, which the
  // API refuses; the builder inserts and drags in one step.
  const carried = carryOpenings(scene.room, vertices, (old, middle) => {
    if (old < index) return old;
    if (old > index) return old + 1;
    return dot(sub(middle, a), sub(b, a)) / (l * l) < t ? index : index + 1;
  });
  for (const opening of scene.room.openings) {
    if (opening.wall_index !== index) continue;
    const wall = wallInfos(scene.room)[index]!;
    const [s, e] = openingEnds(wall, opening);
    const ts = dot(sub(s, a), sub(b, a)) / (l * l);
    const te = dot(sub(e, a), sub(b, a)) / (l * l);
    if (Math.min(ts, te) < t && t < Math.max(ts, te)) {
      carried.problems.push(`${opening.name} is where the new corner would go.`);
    }
  }
  return finish(scene, vertices, carried);
}

/** Remove a corner: the two walls meeting there become one straight wall. */
export function deleteCorner(scene: Scene, index: number): RoomEditResult {
  const n = scene.room.vertices.length;
  if (n <= 3) {
    return { scene, problems: ["A room needs at least 3 corners."], outside: [] };
  }
  const vertices = scene.room.vertices.filter((_, i) => i !== index);
  // Walls index-1 and index merge into wall index-1 (or the last wall, for corner 0).
  const merged = index === 0 ? n - 2 : index - 1;
  const carried = carryOpenings(scene.room, vertices, (old) => {
    if (index === 0) return old === 0 || old === n - 1 ? merged : old - 1;
    if (old === index - 1 || old === index) return merged;
    return old > index ? old - 1 : old;
  });
  return finish(scene, vertices, carried);
}

/**
 * Cut a rectangular niche into wall `index` (positive `depthMm`, out of the
 * room) or build a box out from it (negative, into the room). `centerMm` is
 * measured from the wall's near end, like door positions.
 */
export function addNiche(
  scene: Scene,
  index: number,
  centerMm: number,
  widthMm: number,
  depthMm: number,
): RoomEditResult {
  const info = wallInfos(scene.room)[index]!;
  const pts = scene.room.vertices.map(pt);
  const a = pts[index]!;
  const b = pts[(index + 1) % pts.length]!;
  // Work in outline order (a to b), whichever end is "near".
  const nearIsA = info.near[0] === a[0] && info.near[1] === a[1];
  const fromA = nearIsA ? centerMm : info.lengthMm - centerMm;
  const dir: Corner = [(b[0] - a[0]) / info.lengthMm, (b[1] - a[1]) / info.lengthMm];
  const out: Corner = [-info.inward[0] * depthMm, -info.inward[1] * depthMm];
  const s = fromA - widthMm / 2;
  const e = fromA + widthMm / 2;
  const p1: Corner = [a[0] + dir[0] * s, a[1] + dir[1] * s];
  const p2: Corner = [a[0] + dir[0] * e, a[1] + dir[1] * e];
  const corners = [p1, [p1[0] + out[0], p1[1] + out[1]] as Corner, [p2[0] + out[0], p2[1] + out[1]] as Corner, p2];
  const vertices = [...scene.room.vertices];
  vertices.splice(index + 1, 0, ...corners.map(toPoint));
  const problems: string[] = [];
  if (s < MIN_WALL_MM || e > info.lengthMm - MIN_WALL_MM) {
    problems.push(`Leave at least ${MIN_WALL_MM / 10} cm of wall on each side of it.`);
  }
  const carried = carryOpenings(scene.room, vertices, (old, middle) => {
    if (old < index) return old;
    if (old > index) return old + 4;
    const at = dot(sub(middle, a), dir);
    return at < s ? index : at > e ? index + 4 : null;
  });
  for (const opening of scene.room.openings) {
    if (opening.wall_index !== index) continue;
    const [os, oe] = openingEnds(info, opening).map((p) => dot(sub(p, a), dir));
    if (Math.min(os!, oe!) < e && s < Math.max(os!, oe!)) {
      carried.problems.push(`${opening.name} is in the way. Move it along the wall first.`);
    }
  }
  carried.problems.unshift(...problems);
  return finish(scene, vertices, carried);
}

/**
 * Make wall `index` exactly `lengthMm` long by moving the next wall along its
 * normal. The wall's first corner (in outline order) stays put.
 */
export function setWallLength(scene: Scene, index: number, lengthMm: number): RoomEditResult {
  const n = scene.room.vertices.length;
  const current = walls(scene.room)[index]!.lengthMm;
  const next = (index + 1) % n;
  // Corners are whole millimetres, so measure the effect over a long move.
  const probe = moveWall(scene, next, 1000);
  const perMm = (walls(probe.scene.room)[index]!.lengthMm - current) / 1000;
  if (Math.abs(perMm) < 1e-6) {
    return { scene, problems: ["This wall's length is set by the walls around it."], outside: [] };
  }
  // keepOnSheet may shift the probe, but lengths don't depend on position.
  return moveWall(scene, next, (lengthMm - current) / perMm);
}

/** A short name for a wall, for messages: "wall C". */
export const wallName = (index: number) => `wall ${wallLetter(index)}`;
