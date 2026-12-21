import { BufferRange } from "@core/utils/range";
import { vec4 } from "gl-matrix";
import { VexxNode } from "../node";
import { Vexx4NodeType } from "./type";

/**
 * A light's rgba, float32x4.
 *
 * Some WipEout HD files (01_vineta_k, 03_track, 10_sebenco_climb, the
 * trophies) store it little-endian inside an otherwise big-endian file -- the
 * PSP bytes carried over unconverted -- while 04, 05, 12 and 15 and every HD
 * Fury file store it big-endian. No header field tells the two apart, so the
 * value does: read in the file's order and, if that is no colour, in the other.
 */
export function readLightRgba(range: BufferRange): Float32Array {
  const rgba = range.getFloat32Array(0, 4);
  // A colour component is 0 or within [1e-4, 16]; the wrong byte order gives
  // NaN, huge values, or denormal-like specks such as 3.6e-8.
  const plausible = (v: Float32Array) =>
    v.every((x) => Number.isFinite(x) && Math.abs(x) <= 16 && (x === 0 || Math.abs(x) >= 1e-4));
  if (range.le || plausible(rgba)) return rgba;
  const swapped = range.clone();
  swapped.le = true;
  const le = Float32Array.from([0, 4, 8, 12], (at) => swapped.getFloat32(at));
  return plausible(le) ? le : rgba;
}

// Reverse engineering progress: 100%
export class VexxNodeAmbientLight extends VexxNode {
  rgba = vec4.fromValues(0.3, 0.3, 0.3, 1.0);

  constructor() {
    super(Vexx4NodeType.AMBIENT_LIGHT);
  }

  override load(range: BufferRange): void {
    this.rgba = readLightRgba(range);
  }
}
