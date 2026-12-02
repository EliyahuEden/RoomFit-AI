/**
 * Walls as people describe them, and door geometry for DRAWING. Whether a door is
 * blocked is decided only by the API. The door geometry is tested against
 * contracts/opening-cases.json, as is the engine's.
 */
import { walls, type Corner } from "./footprint";
import { LIMITS, type Door, type Opening, type Room } from "./types";

export type Side =
  | "top" | "bottom" | "left" | "right"
  | "top-left" | "top-right" | "bottom-left" | "bottom-right";

/** A, B, ... Z, then AA, AB ... for rooms with many walls. */
export function wallLetter(index: number): string {
  const letter = (i: number) => String.fromCharCode(65 + i);
  return index < 26 ? letter(index) : letter(Math.floor(index / 26) - 1) + letter(index % 26);
}

export type WallInfo = {
  index: number;
  letter: string;
  side: Side;
  horizontal: boolean;
  lengthMm: number;
  /** The end with the smaller x (or y). Opening offsets are measured from here. */
  near: Corner;
  /** Unit vector from the near end to the far end. */
  along: Corner;
  inward: Corner;
};

export function wallInfos(room: Room): WallInfo[] {
  return walls(room).map((wall, index) => {
    const a: Corner = [wall.a.x_mm, wall.a.y_mm];
    const b: Corner = [wall.b.x_mm, wall.b.y_mm];
    const aIsNear = a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
    const near = aIsNear ? a : b;
    const far = aIsNear ? b : a;
    const [ix, iy] = wall.inward;
    // A wall whose inward side is "down the plan" is a top wall. A wall at an
    // angle between two directions (more than 22.5° off both) is named by both.
    const slant = Math.sin(Math.PI / 8);
    const vertical = iy > slant ? "top" : iy < -slant ? "bottom" : null;
    const across = ix > slant ? "left" : ix < -slant ? "right" : null;
    const side: Side = (vertical && across ? `${vertical}-${across}` : vertical ?? across ?? "top") as Side;
    return {
      index,
      letter: wallLetter(index),
      side,
      horizontal: a[1] === b[1],
      lengthMm: wall.lengthMm,
      near,
      along: [(far[0] - near[0]) / wall.lengthMm, (far[1] - near[1]) / wall.lengthMm],
      inward: wall.inward,
    };
  });
}

/** What the near and far ends of a wall are called on the plan. */
export const endNames = (wall: WallInfo): { near: string; far: string } =>
  Math.abs(wall.along[0]) >= Math.abs(wall.along[1])
    ? { near: "left", far: "right" }
    : { near: "top", far: "bottom" };

export const onWall = (wall: WallInfo, distance: number, depth = 0): Corner => [
  wall.near[0] + wall.along[0] * distance + wall.inward[0] * depth,
  wall.near[1] + wall.along[1] * distance + wall.inward[1] * depth,
];

export function doorGeometry(wall: WallInfo, door: Door) {
  const hingeAt = door.hinge === "near" ? door.offset_mm : door.offset_mm + door.width_mm;
  const direction = door.hinge === "near" ? 1 : -1;
  const hinge = onWall(wall, hingeAt);
  const inwardSign = door.swing === "inward" ? 1 : -1;
  const tip = (angleDeg: number): Corner => {
    const radians = (angleDeg * Math.PI) / 180;
    const along = Math.cos(radians) * direction * door.width_mm;
    const across = Math.sin(radians) * inwardSign * door.width_mm;
    return [
      hinge[0] + wall.along[0] * along + wall.inward[0] * across,
      hinge[1] + wall.along[1] * along + wall.inward[1] * across,
    ];
  };
  return { hinge, tip };
}

/**
 * The same rules the API enforces, applied before an edit is made so the user is
 * told why. The API remains the authority.
 */
export function openingProblem(room: Room, opening: Opening): string | null {
  const wall = wallInfos(room)[opening.wall_index];
  if (!wall) return "Choose a wall.";
  const start = opening.offset_mm;
  const end = start + opening.width_mm;
  if (end > wall.lengthMm) return "It does not fit on that wall at that distance.";
  const sill = opening.kind === "window" ? opening.sill_height_mm : 0;
  if (sill + opening.height_mm > room.ceiling_height_mm) return "It reaches above the ceiling.";
  const clash = room.openings.find(
    (other) =>
      other.id !== opening.id &&
      other.wall_index === opening.wall_index &&
      start < other.offset_mm + other.width_mm &&
      other.offset_mm < end,
  );
  if (clash) return `It overlaps ${clash.name} on the same wall.`;
  if (opening.kind === "door" && opening.door_type === "sliding" && opening.track_depth_mm > 0) {
    const space = opening.hinge === "near" ? start : wall.lengthMm - end;
    if (space < opening.width_mm) return "There is not enough wall to slide along on that side.";
  }
  if (
    opening.width_mm < LIMITS.openingWidth.min ||
    opening.width_mm > LIMITS.openingWidth.max
  ) {
    return "The width is out of range.";
  }
  return null;
}
