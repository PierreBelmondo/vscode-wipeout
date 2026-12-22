/**
 * PS4 .rcsskeleton and .rcsanimclip: the animation beside an .rcsmodel.
 *
 * Same container as the .rcsmodel (0xCA5CADED, little-endian, section-relative
 * 64-bit pointers), one section each. A clip animates skeleton nodes and a
 * skeleton node is a model node, both joined by the ids in the model's second
 * hash table.
 */
import { BufferRange } from "@core/utils/range";

const TRS = [3, 4, 3]; // component count of channel 0 scale, 1 quaternion, 2 translation

function section(buffer: ArrayBuffer): BufferRange {
  const range = new BufferRange(buffer);
  if (range.getUint32(0) !== 0xca5caded) throw new Error("not an rcs container");
  return range.slice(range.getUint32(0x0c));
}

const floats = (range: BufferRange, offset: number, count: number) => Array.from({ length: count }, (_, i) => range.getFloat32(offset + i * 4));

export type RcsSkeletonNode = {
  id: number;
  /** Index of the parent; the node's own index when it is a root. */
  parent: number;
  /** World matrix the node hangs under. Fixed for a root, the rest pose otherwise. */
  parentMatrix: number[];
  scale: number[];
  quaternion: number[];
  position: number[];
};

export function loadRcsSkeleton(buffer: ArrayBuffer): RcsSkeletonNode[] {
  // Header: +0x04 count, then pointers: ids, parents, rest poses, matrices.
  const range = section(buffer);
  const [ids, parents, poses, matrices] = [0x10, 0x18, 0x20, 0x28].map((o) => range.getUint32(o));
  return Array.from({ length: range.getUint32(0x04) }, (_, i) => {
    const channels = range.getUint32(poses + i * 16 + 8);
    const [scale, quaternion, position] = TRS.map((size, c) => floats(range, range.getUint32(range.getUint32(channels + c * 8) + 8), size));
    return {
      id: range.getUint32(ids + i * 4),
      parent: range.getUint32(parents + i * 4),
      parentMatrix: floats(range, matrices + i * 64, 16),
      scale,
      quaternion,
      position,
    };
  });
}

export type RcsCurve = { duration: number; /** Seconds between keys. */ step: number; values: number[] };
export type RcsClipTrack = { id: number; scale?: RcsCurve; quaternion?: RcsCurve; position?: RcsCurve };

export function loadRcsAnimClip(buffer: ArrayBuffer): RcsClipTrack[] {
  // Header: +0x04 count, +0x10 ids, +0x18 tracks (0x18 bytes: channel count at
  // +4, channel pointers at +8). Channels past translation are not decoded.
  const range = section(buffer);
  const ids = range.getUint32(0x10);
  const tracks = range.getUint32(0x18);
  return Array.from({ length: range.getUint32(0x04) }, (_, i) => {
    const channels = range.getUint32(tracks + i * 0x18 + 8);
    // Curve: +4 duration, +8 key count, +0x10 values, +0x1c key interval.
    const [scale, quaternion, position] = TRS.map((size, c) => {
      const curve = range.getUint32(channels + c * 8);
      if (curve === 0) return undefined;
      return {
        duration: range.getFloat32(curve + 0x04),
        step: range.getFloat32(curve + 0x1c),
        values: floats(range, range.getUint32(curve + 0x10), range.getUint32(curve + 0x08) * size),
      };
    });
    return { id: range.getUint32(ids + i * 4), scale, quaternion, position };
  });
}
