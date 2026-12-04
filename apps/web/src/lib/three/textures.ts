/**
 * Surface textures drawn once into canvases: no image files to download, and
 * the same look on every load (each uses a fixed pseudo-random sequence).
 * Every texture is laid out in metres: geometry gets metre UVs (see
 * `metreUVs`), and `repeat` is 1 / the tile's size.
 */
import {
  BufferGeometry,
  CanvasTexture,
  ClampToEdgeWrapping,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  type Texture,
} from "three";

type Draw = (g: CanvasRenderingContext2D, size: number, random: () => number) => void;

function seeded(seed: number) {
  let state = seed;
  return () => ((state = (state * 16807) % 2147483647) - 1) / 2147483646;
}

function canvasTexture(size: number, tileM: number, draw: Draw, colour: boolean, seed = 7): Texture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext("2d");
  if (!g) return null;
  draw(g, size, seeded(seed));
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = colour ? SRGBColorSpace : NoColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 8;
  texture.repeat.set(1 / tileM, 1 / tileM);
  return texture;
}

/** Fine speckle in grey around mid-grey: for bump and roughness detail. */
function speckle(g: CanvasRenderingContext2D, size: number, random: () => number, spread: number, dot: number) {
  g.fillStyle = "rgb(128,128,128)";
  g.fillRect(0, 0, size, size);
  const count = (size * size) / (dot * dot * 1.5);
  for (let n = 0; n < count; n++) {
    const v = Math.round(128 + (random() - 0.5) * spread);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(random() * size, random() * size, dot, dot);
  }
}

/** Oak floorboards, 180 mm wide, on a 0.72 m tile. */
export function oakFloor() {
  return canvasTexture(512, 0.72, (g, size, random) => {
    const rows = 4;
    const rowHeight = size / rows;
    for (let row = 0; row < rows; row++) {
      let x = -random() * size * 0.6;
      while (x < size) {
        const length = size * (0.45 + random() * 0.55);
        const tone = 204 + Math.round(random() * 12);
        g.fillStyle = `rgb(${tone}, ${Math.round(tone * 0.86)}, ${Math.round(tone * 0.7)})`;
        g.fillRect(x, row * rowHeight, length, rowHeight);
        g.strokeStyle = `rgba(110, 78, 46, ${0.04 + random() * 0.04})`;
        g.lineWidth = 1;
        for (let line = 0; line < 6; line++) {
          const y = row * rowHeight + random() * rowHeight;
          g.beginPath();
          g.moveTo(x, y);
          g.bezierCurveTo(x + length * 0.3, y + 3, x + length * 0.6, y - 3, x + length, y);
          g.stroke();
        }
        g.fillStyle = "rgba(90, 64, 40, 0.22)";
        g.fillRect(x, row * rowHeight, 2, rowHeight);
        x += length;
      }
      g.fillStyle = "rgba(90, 64, 40, 0.25)";
      g.fillRect(0, row * rowHeight, size, 2);
    }
  }, true);
}

/**
 * Straw mats, 1800 x 900 mm, in running rows half a mat apart (the landing's
 * plan draws the same lattice). The weave runs along each mat; olive cloth
 * binds the long edges. One tile is 1.8 m square: a row of whole mats above a
 * row offset by half.
 */
export function strawMats() {
  return canvasTexture(1024, 1.8, (g, size, random) => {
    const half = size / 2;
    const px = size / 1800; // pixels per millimetre
    const mat = (x: number, y: number) => {
      g.save();
      g.beginPath();
      g.rect(0, 0, size, size);
      g.clip();
      g.fillStyle = "#d9ccbb";
      g.fillRect(x, y, size, half);
      // Weave: fine lines across the short side, so they run along the mat.
      for (let i = 0; i < size; i += 2.2) {
        const v = random();
        g.fillStyle = v > 0.5 ? `rgba(161,124,87,${0.05 + v * 0.07})` : `rgba(245,241,233,${0.08 + v * 0.1})`;
        g.fillRect(x + i, y, 1.1, half);
      }
      // Binding along both long edges, 28 mm of olive cloth.
      g.fillStyle = "#7d8b70";
      g.fillRect(x, y, size, 28 * px);
      g.fillRect(x, y + half - 28 * px, size, 28 * px);
      // The butt joint at the short ends.
      g.fillStyle = "rgba(48,53,50,0.28)";
      g.fillRect(x, y, 2, half);
      g.restore();
    };
    mat(0, 0);
    mat(-half, half);
    mat(half, half);
  }, true, 11);
}

/** Matching bump for the mats: the weave ridges and sunken joints. */
export function strawMatsBump() {
  return canvasTexture(512, 1.8, (g, size, random) => {
    const half = size / 2;
    g.fillStyle = "rgb(150,150,150)";
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < size; i += 1.1) {
      const v = Math.round(130 + random() * 50);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(i, 0, 0.6, size);
    }
    g.fillStyle = "rgb(40,40,40)";
    g.fillRect(0, 0, size, 2);
    g.fillRect(0, half - 1, size, 2);
    g.fillRect(0, 0, 2, half);
    g.fillRect(half, half, 2, half);
  }, false, 12);
}

/** Plaster: a soft trowelled speckle for bump; walls take their colour from the material. */
export function plasterBump() {
  return canvasTexture(256, 0.6, (g, size, random) => {
    speckle(g, size, random, 60, 2);
    g.filter = "blur(1.2px)";
    g.drawImage(g.canvas, 0, 0);
    g.filter = "none";
  }, false, 21);
}

/** Wood grain, near white so it tints whatever colour the finish is. */
export function woodGrain() {
  return canvasTexture(512, 0.5, (g, size, random) => {
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, size, size);
    for (let line = 0; line < 70; line++) {
      const y = random() * size;
      const wave = 2 + random() * 5;
      g.strokeStyle = `rgba(80, 52, 28, ${0.04 + random() * 0.08})`;
      g.lineWidth = 0.6 + random() * 1.6;
      g.beginPath();
      g.moveTo(0, y);
      for (let x = 0; x <= size; x += size / 8) {
        g.lineTo(x, y + Math.sin((x / size) * Math.PI * 2 + line) * wave);
      }
      g.stroke();
    }
  }, true, 31);
}

/** Fabric weave for bump: a fine basket pattern with a little irregularity. */
export function fabricWeave() {
  return canvasTexture(256, 0.08, (g, size, random) => {
    g.fillStyle = "rgb(128,128,128)";
    g.fillRect(0, 0, size, size);
    const cell = 8;
    for (let y = 0; y < size; y += cell) {
      for (let x = 0; x < size; x += cell) {
        const over = ((x + y) / cell) % 2 === 0;
        const v = Math.round((over ? 170 : 95) + (random() - 0.5) * 30);
        g.fillStyle = `rgb(${v},${v},${v})`;
        g.fillRect(x, y, over ? cell : cell - 1, over ? cell - 1 : cell);
      }
    }
  }, false, 41);
}

/** How far a contact shadow reaches past a footprint, in metres. */
export const CONTACT_REACH_M = 0.16;

/**
 * The soft, dark pool where a piece meets the floor: its footprint (width by
 * depth, in metres) blurred out by CONTACT_REACH_M on every side, in alpha
 * only. Drawn at a fixed pixel density, so the falloff is the same width under
 * a stool and a wardrobe, and laid on a plane CONTACT_REACH_M bigger all round.
 */
export function contactShadow(widthM: number, depthM: number): Texture | null {
  if (typeof document === "undefined") return null;
  const planeW = widthM + CONTACT_REACH_M * 2;
  const planeD = depthM + CONTACT_REACH_M * 2;
  const perMetre = Math.min(110, 256 / Math.max(planeW, planeD));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(8, Math.ceil(planeW * perMetre));
  canvas.height = Math.max(8, Math.ceil(planeD * perMetre));
  const g = canvas.getContext("2d");
  if (!g) return null;
  // Only the blurred shadow of the rectangle lands on the canvas: the
  // rectangle itself is drawn far off to the left and offset back.
  // The core spreads a little past the footprint, so the pool is darkest right
  // where the piece meets the floor and fades out over the rest of the reach.
  const away = canvas.width * 4;
  const spread = 0.025 * perMetre;
  g.shadowColor = "rgba(0, 0, 0, 1)";
  g.shadowBlur = CONTACT_REACH_M * perMetre * 0.7;
  g.shadowOffsetX = away;
  g.fillStyle = "#000000";
  g.fillRect(CONTACT_REACH_M * perMetre - spread - away, CONTACT_REACH_M * perMetre - spread,
    widthM * perMetre + spread * 2, depthM * perMetre + spread * 2);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = NoColorSpace;
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  return texture;
}

/**
 * The shade where floor meets wall, across a strip laid along the wall: darkest
 * at the wall (the canvas top) and gone a hand's width out, in alpha only.
 */
export function wallShade(): Texture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 4;
  canvas.height = 64;
  const g = canvas.getContext("2d");
  if (!g) return null;
  const fade = g.createLinearGradient(0, 0, 0, 64);
  // Held dark past the skirting board's depth, then eased out.
  fade.addColorStop(0, "rgba(0, 0, 0, 1)");
  fade.addColorStop(0.28, "rgba(0, 0, 0, 0.62)");
  fade.addColorStop(0.62, "rgba(0, 0, 0, 0.18)");
  fade.addColorStop(1, "rgba(0, 0, 0, 0)");
  g.fillStyle = fade;
  g.fillRect(0, 0, 4, 64);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = NoColorSpace;
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  return texture;
}

/**
 * Replace a geometry's UVs with box-projected plan metres, picked per vertex
 * by its normal, so a texture tiles at the same scale on a 5 cm leg and a 2 m
 * wardrobe door. `origin` shifts the projection (a part's centre in its item).
 */
export function metreUVs(geometry: BufferGeometry, origin: [number, number, number] = [0, 0, 0]) {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const uv = geometry.getAttribute("uv");
  if (!position || !normal || !uv) return geometry;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i) + origin[0];
    const y = position.getY(i) + origin[1];
    const z = position.getZ(i) + origin[2];
    const nx = Math.abs(normal.getX(i));
    const ny = Math.abs(normal.getY(i));
    const nz = Math.abs(normal.getZ(i));
    if (ny >= nx && ny >= nz) uv.setXY(i, x, z);
    else if (nx >= nz) uv.setXY(i, z, y);
    else uv.setXY(i, x, y);
  }
  uv.needsUpdate = true;
  return geometry;
}

/**
 * The plan's conflict hatch on the floor: diagonal strokes in `colour` on
 * nothing, one to a 12 cm tile, so the floor shows through between them.
 */
export function conflictHatch(colour: string): Texture | null {
  return canvasTexture(64, 0.12, (g, size) => {
    g.strokeStyle = colour;
    g.lineWidth = size * 0.11;
    g.beginPath();
    for (const offset of [-size, 0, size]) {
      g.moveTo(offset, size);
      g.lineTo(offset + size, 0);
    }
    g.stroke();
  }, true);
}
