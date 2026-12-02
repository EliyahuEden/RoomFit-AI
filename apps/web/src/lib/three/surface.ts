/**
 * Floor and wall textures made from the room's photos (docs/10). Each is a
 * straightened, repeating patch with a real width and height; the room's
 * surfaces have UVs in plan metres, so a tile repeats once per its own size.
 */
import { RepeatWrapping, SRGBColorSpace, TextureLoader, type Texture } from "three";

const cache = new Map<string, Promise<Texture>>();

/** How many times per metre the tile repeats across and down. */
export function surfaceRepeat(tileWidthMm: number, tileHeightMm: number): [number, number] {
  return [1000 / tileWidthMm, 1000 / tileHeightMm];
}

/** The texture at `url`, loaded once; a failed load is forgotten so it can be tried again. */
export function loadSurface(url: string): Promise<Texture> {
  let found = cache.get(url);
  if (!found) {
    found = new TextureLoader().loadAsync(url).then((texture) => {
      texture.colorSpace = SRGBColorSpace;
      return texture;
    });
    found.catch(() => cache.delete(url));
    cache.set(url, found);
  }
  return found;
}

/** A copy of the shared image that repeats at the tile's real size. */
export function tiled(base: Texture, tileWidthMm: number, tileHeightMm: number): Texture {
  const texture = base.clone();
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  const [x, y] = surfaceRepeat(tileWidthMm, tileHeightMm);
  texture.repeat.set(x, y);
  texture.needsUpdate = true;
  return texture;
}
