/** Access-space presets and zone outlines (drawing only; the API decides what is blocked). */
import { footprint, type Corner } from "./footprint";
import type { AccessRequirement, Face, Item } from "./types";

export const ACCESS_PRESETS: { value: string; label: string; faces: Face[] }[] = [
  { value: "front", label: "Front", faces: ["front"] },
  { value: "back", label: "Back", faces: ["back"] },
  { value: "left", label: "Left side", faces: ["left"] },
  { value: "right", label: "Right side", faces: ["right"] },
  { value: "either-side", label: "Left or right side", faces: ["left", "right"] },
  { value: "any", label: "Any one side", faces: ["front", "back", "left", "right"] },
];

export function presetFor(faces: Face[]) {
  const key = [...faces].sort().join();
  return ACCESS_PRESETS.find((preset) => [...preset.faces].sort().join() === key);
}

/** Outline of the zone `depth` deep outside one face, following the item's rotation. */
export function faceZone(item: Item, face: Face, depth: number): Corner[] {
  const sideways = face === "left" || face === "right";
  const sign = face === "front" || face === "right" ? 1 : -1;
  const localX = sideways ? sign * (item.width_mm / 2 + depth / 2) : 0;
  const localY = sideways ? 0 : sign * (item.depth_mm / 2 + depth / 2);
  const radians = (item.rotation_deg * Math.PI) / 180;
  const cos = item.rotation_deg % 90 === 0 ? Math.round(Math.cos(radians)) : Math.cos(radians);
  const sin = item.rotation_deg % 90 === 0 ? Math.round(Math.sin(radians)) : Math.sin(radians);
  return footprint({
    x_mm: item.x_mm + localX * cos - localY * sin,
    y_mm: item.y_mm + localX * sin + localY * cos,
    width_mm: sideways ? depth : item.width_mm,
    depth_mm: sideways ? item.depth_mm : depth,
    rotation_deg: item.rotation_deg,
  });
}

export const zonesOf = (item: Item, requirement: AccessRequirement) =>
  requirement.faces.map((face) => ({ face, corners: faceZone(item, face, requirement.depth_mm) }));
