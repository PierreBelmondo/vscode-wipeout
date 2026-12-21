/**
 * PS4 (GCN) detiling for GNF textures.
 *
 * Every GNF in the PS4 corpus uses tiling index 13, THIN_1D_THIN: the surface
 * is cut into 8×8-element micro-tiles stored row by row, with no macro-tiles,
 * pipe or bank swizzle. Inside a micro-tile the elements follow a Morton
 * (Z-order) curve, x on the even bits and y on the odd bits, whatever the
 * element size.
 *
 * An element is a 4×4 block for BC formats (8 or 16 bytes) and a pixel for
 * the others (1 to 16 bytes).
 */

const MICRO_TILE = 8; // elements per micro-tile side

function align(value: number, alignment: number): number {
  return Math.ceil(value / alignment) * alignment;
}

/**
 * Element index within a micro-tile: Morton interleave of the 3-bit x, y.
 */
function microTileIndex(x: number, y: number): number {
  let idx = 0;
  for (let bit = 0; bit < 3; bit++) {
    idx |= ((x >> bit) & 1) << (2 * bit);
    idx |= ((y >> bit) & 1) << (2 * bit + 1);
  }
  return idx;
}

/**
 * Detile one 1D-thin surface.
 *
 * @param src          Tiled data, starting at the surface
 * @param width        Width in elements to return
 * @param height       Height in elements to return
 * @param pitch        Pitch in elements (the tiled row length)
 * @param elementBytes Bytes per element
 * @returns            Linear data, width × height elements
 */
export function detile(src: Uint8Array, width: number, height: number, pitch: number, elementBytes: number): Uint8Array {
  const microTilesPerRow = align(pitch, MICRO_TILE) / MICRO_TILE;
  const microTileBytes = MICRO_TILE * MICRO_TILE * elementBytes;
  const dst = new Uint8Array(width * height * elementBytes);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const microTile = Math.floor(y / MICRO_TILE) * microTilesPerRow + Math.floor(x / MICRO_TILE);
      const srcOff = microTile * microTileBytes + microTileIndex(x & 7, y & 7) * elementBytes;
      if (srcOff + elementBytes <= src.length) {
        dst.set(src.subarray(srcOff, srcOff + elementBytes), (y * width + x) * elementBytes);
      }
    }
  }

  return dst;
}

/**
 * Bytes one surface takes: the pitch and height padded to whole micro-tiles,
 * the total to 256 bytes.
 */
export function tiledSize(height: number, pitch: number, elementBytes: number): number {
  return align(align(pitch, MICRO_TILE) * align(height, MICRO_TILE) * elementBytes, 256);
}
