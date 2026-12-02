/**
 * Models built from the user's choices in the builder: a carcass with a grid of
 * drawers, doors or open shelves, on legs, a plinth or the floor. Like every
 * parametric model, all parts stay inside the item's width x height x depth and
 * reach each of its faces. The front is +z, as for catalog models.
 */
import type { components } from "../api-types";
import { MM, type Part } from "./model";

export type BuiltParams = components["schemas"]["BuiltParams-Output"];

const PANEL = 18 * MM;
const GAP = 3 * MM;
const METAL = "#3a3b38";

function shade(hex: string, amount: number): string {
  const channel = (i: number) =>
    Math.round(Number.parseInt(hex.slice(i, i + 2), 16) * (1 - amount)).toString(16).padStart(2, "0");
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

export function builtParts(params: BuiltParams, widthMm: number, depthMm: number, heightMm: number): Part[] {
  const w = widthMm * MM;
  const d = depthMm * MM;
  const h = heightMm * MM;
  const body = params.body_color;
  const fronts = params.front_color ?? body;
  const accent = params.accent_color ?? shade(body, 0.35);
  const handleColour = params.accent_color ?? METAL;
  const parts: Part[] = [];

  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: string): Part => ({
    size: [x1 - x0, y1 - y0, z1 - z0],
    center: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
    tone: "main",
    color,
  });

  // What it stands on: never more than a fifth of its height.
  const base = params.base === "legs" ? Math.min(0.14, h * 0.2) : params.base === "plinth" ? Math.min(0.08, h * 0.15) : 0;
  if (params.base === "legs") {
    const leg = Math.min(0.045, w / 6, d / 6);
    const inset = Math.min(0.03, w / 10, d / 10);
    for (const x of [-w / 2 + inset, w / 2 - inset - leg]) {
      for (const z of [-d / 2 + inset, d / 2 - inset - leg]) {
        parts.push({ ...box(x, x + leg, 0, base, z, z + leg, accent), form: "cylinder" });
      }
    }
  } else if (params.base === "plinth") {
    parts.push(box(-w / 2 + 0.01, w / 2 - 0.01, 0, base, -d / 2 + 0.01, d / 2 - 0.03, accent));
  }

  const front = d / 2;
  const t = Math.min(PANEL, d / 8, w / 8);
  const top = h;
  const bottom = base;
  const columns = params.columns;
  const rows = params.rows;
  const cellW = (w - 2 * t) / columns;
  const cellH = (top - bottom - 2 * t) / rows;

  if (params.fronts === "open") {
    // A shell: sides, top, bottom and back, then shelves and dividers.
    parts.push(
      box(-w / 2, -w / 2 + t, bottom, top, -d / 2, front, body),
      box(w / 2 - t, w / 2, bottom, top, -d / 2, front, body),
      box(-w / 2 + t, w / 2 - t, top - t, top, -d / 2, front, body),
      box(-w / 2 + t, w / 2 - t, bottom, bottom + t, -d / 2, front, body),
      box(-w / 2 + t, w / 2 - t, bottom + t, top - t, -d / 2, -d / 2 + t / 2, shade(body, 0.08)),
    );
    for (let row = 1; row < rows; row++) {
      const y = bottom + t + row * cellH;
      parts.push(box(-w / 2 + t, w / 2 - t, y - t / 2, y + t / 2, -d / 2 + t / 2, front - t / 2, body));
    }
    for (let column = 1; column < columns; column++) {
      const x = -w / 2 + t + column * cellW;
      parts.push(box(x - t / 2, x + t / 2, bottom + t, top - t, -d / 2 + t / 2, front - t / 2, body));
    }
    return parts;
  }

  // Closed: a solid carcass behind a grid of fronts, with the pulls reaching the front face.
  const pull = params.handle === "none" ? 0 : Math.min(0.022, d / 10);
  parts.push(box(-w / 2, w / 2, bottom, top, -d / 2, front - t - pull, body));
  for (let column = 0; column < columns; column++) {
    for (let row = 0; row < rows; row++) {
      const x0 = -w / 2 + t + column * cellW + GAP;
      const x1 = x0 + cellW - 2 * GAP;
      const y0 = bottom + t + row * cellH + GAP;
      const y1 = y0 + cellH - 2 * GAP;
      parts.push(box(x0, x1, y0, y1, front - t - pull, front - pull, fronts));
      if (params.handle === "none") continue;
      const z0 = front - pull;
      if (params.fronts === "drawers") {
        const cx = (x0 + x1) / 2;
        const cy = y1 - Math.min(0.05, (y1 - y0) * 0.25);
        if (params.handle === "bar") {
          const half = Math.min(0.08, (x1 - x0) * 0.25);
          parts.push(box(cx - half, cx + half, cy - 0.006, cy + 0.006, z0, front, handleColour));
        } else {
          parts.push({ ...box(cx - 0.0125, cx + 0.0125, cy - 0.0125, cy + 0.0125, z0, front, handleColour), form: "cylinder", axis: "z" });
        }
      } else {
        // Doors open away from the middle of each pair; the pull sits on the inner edge.
        const inner = columns > 1 && column % 2 === 0 ? x1 - 0.03 : x0 + 0.03;
        // A single tall door is pulled at about a metre, like a real one.
        const cy = rows === 1 ? Math.min(y1 - 0.06, Math.max(y0 + 0.06, 1.0)) : (y0 + y1) / 2;
        if (params.handle === "bar") {
          const half = Math.min(0.08, (y1 - y0) * 0.2);
          parts.push(box(inner - 0.006, inner + 0.006, cy - half, cy + half, z0, front, handleColour));
        } else {
          parts.push({ ...box(inner - 0.0125, inner + 0.0125, cy - 0.0125, cy + 0.0125, z0, front, handleColour), form: "cylinder", axis: "z" });
        }
      }
    }
  }
  return parts;
}
