import { BufferRange } from "@core/utils/range";
import { Mipmaps } from "@core/utils/mipmaps";
import { BC7 } from "@core/utils/bcdec";
import { DXT1, DXT3, DXT5 } from "@core/utils/dxt";
import { GNMTexture, GnmTextureType, SurfaceFormat } from "./gnm";
import { detile, tiledSize } from "./detile";

class GNFHeader {
  range = new BufferRange();

  magic = 0x20464e47; // "GNF "
  contents_size = 0; // bytes from 0x08 to the pixel data
  version = 2;
  texture_count = 1;
  alignment = 8; // log2
  stream_size = 0; // whole file

  static load(range: BufferRange): GNFHeader {
    const ret = new GNFHeader();
    ret.range = range.slice(0, 0x10);
    ret.magic = ret.range.getUint32(0);
    ret.contents_size = ret.range.getUint32(4);
    ret.version = ret.range.getUint8(8);
    ret.texture_count = ret.range.getUint8(9);
    ret.alignment = ret.range.getUint8(10);
    ret.stream_size = ret.range.getUint32(12);

    if (ret.magic != 0x20464e47) console.warn("GNF magic should be \"GNF \"");
    if (ret.texture_count != 1) console.warn("GNF with more than one texture: only the first is read");
    return ret;
  }

  get size(): number {
    return this.range.size;
  }

  // Pixel data starts after the contents, which follow the 8-byte magic/size pair
  get data_offset(): number {
    return 8 + this.contents_size;
  }
}

/**
 * How an element of a surface format is stored. BC formats are 4×4 blocks
 * handed to a block decoder; the others are pixels of 1-4 components.
 */
type FormatInfo =
  | { block: true; bytes: number; decode: (width: number, height: number, blocks: ArrayBuffer) => Promise<Uint8ClampedArray> | Uint8ClampedArray }
  | { block: false; bytes: number; bits: number[] };

const FORMATS = new Map<SurfaceFormat, FormatInfo>([
  [SurfaceFormat.SURFMT_BC1, { block: true, bytes: 8, decode: DXT1.decompress }],
  [SurfaceFormat.SURFMT_BC2, { block: true, bytes: 16, decode: DXT3.decompress }],
  [SurfaceFormat.SURFMT_BC3, { block: true, bytes: 16, decode: DXT5.decompress }],
  [SurfaceFormat.SURFMT_BC7, { block: true, bytes: 16, decode: BC7.decompress }],
  [SurfaceFormat.SURFMT_8, { block: false, bytes: 1, bits: [8] }],
  [SurfaceFormat.SURFMT_16, { block: false, bytes: 2, bits: [16] }],
  [SurfaceFormat.SURFMT_8_8, { block: false, bytes: 2, bits: [8, 8] }],
  [SurfaceFormat.SURFMT_32, { block: false, bytes: 4, bits: [32] }],
  [SurfaceFormat.SURFMT_16_16, { block: false, bytes: 4, bits: [16, 16] }],
  [SurfaceFormat.SURFMT_8_8_8_8, { block: false, bytes: 4, bits: [8, 8, 8, 8] }],
  [SurfaceFormat.SURFMT_32_32, { block: false, bytes: 8, bits: [32, 32] }],
  [SurfaceFormat.SURFMT_16_16_16_16, { block: false, bytes: 8, bits: [16, 16, 16, 16] }],
  [SurfaceFormat.SURFMT_32_32_32_32, { block: false, bytes: 16, bits: [32, 32, 32, 32] }],
]);

const NUM_FORMAT_FLOAT = 7;

// Channel selects of the descriptor's dst_sel fields
const SEL_0 = 0;
const SEL_1 = 1;
const SEL_X = 4;

function nextPow2(value: number): number {
  let ret = 1;
  while (ret < value) ret *= 2;
  return ret;
}

function halfToFloat(h: number): number {
  const exponent = (h >> 10) & 0x1f;
  const mantissa = h & 0x3ff;
  const sign = h & 0x8000 ? -1 : 1;
  if (exponent == 0) return sign * mantissa * 2 ** -24;
  if (exponent == 31) return mantissa ? NaN : sign * Infinity;
  return sign * (1 + mantissa / 1024) * 2 ** (exponent - 15);
}

export class GNF {
  range = new BufferRange();
  header = new GNFHeader();
  textures = [] as GNMTexture[];
  mipmaps: Mipmaps = [];

  /**
   * @param keepBC7 leave BC7 levels as (untiled) blocks, for a GPU that samples
   * them itself. Decoding them here is most of a track's load time.
   * @param slice which face of a cubemap, or layer of an array, to read
   */
  static async load(buffer: ArrayBuffer, keepBC7 = false, slice = 0): Promise<GNF> {
    const ret = new GNF();
    ret.range = new BufferRange(buffer);

    ret.header = GNFHeader.load(ret.range);
    if (ret.header.texture_count > 0) ret.textures.push(GNMTexture.load(ret.range.slice(0x10)));

    const dataRange = ret.range.slice(ret.header.data_offset);
    if (ret.textures.length > 0) await ret.loadMipmaps(ret.textures[0], dataRange, keepBC7, slice);
    return ret;
  }

  /**
   * Decode every mip level of one slice.
   *
   * Levels follow one another, each holding all of its slices: a cubemap's
   * 6 faces, an array's layers, padded to a power of two when the texture is
   * pow2-padded. A slice is its tiled surface padded to 256 bytes. Level 0
   * uses the descriptor's pitch; a pow2-padded texture pads each level's
   * size up to a power of two and crops it back.
   */
  async loadMipmaps(texture: GNMTexture, dataRange: BufferRange, keepBC7 = false, slice = 0) {
    this.mipmaps = [];

    const format = FORMATS.get(texture.dataFormat);
    if (format === undefined) {
      console.warn(`GNF surface format 0x${texture.dataFormat.toString(16)} is not supported`);
      return;
    }
    const elementSize = format.block ? 4 : 1; // pixels per element side
    const keepBlocks = keepBC7 && texture.dataFormat == SurfaceFormat.SURFMT_BC7 && GNF.selectsIdentity(texture);

    const layered = texture.type == GnmTextureType.TEXTURE_CUBEMAP || texture.type == GnmTextureType.TEXTURE_2D_ARRAY;
    let slices = layered ? texture.lastarray + 1 : 1;
    if (texture.pow2pad) slices = nextPow2(slices);

    let dataOffset = 0;
    for (let level = texture.baselevel; level <= texture.lastlevel; level++) {
      const width = Math.max(1, texture.width >> level);
      const height = Math.max(1, texture.height >> level);
      const paddedWidth = texture.pow2pad ? nextPow2(width) : width;
      const paddedHeight = texture.pow2pad ? nextPow2(height) : height;
      const pitch = level == 0 ? texture.pitch : paddedWidth;

      const elementsX = Math.ceil(width / elementSize);
      const elementsY = Math.ceil(height / elementSize);
      const pitchElements = Math.ceil(pitch / elementSize);
      const surfaceSize = tiledSize(Math.ceil(paddedHeight / elementSize), pitchElements, format.bytes);

      const sliceOffset = dataOffset + slice * surfaceSize;
      const tiled = dataRange.getUint8Array(sliceOffset, Math.min(surfaceSize, dataRange.size - sliceOffset));
      const linear = detile(tiled, elementsX, elementsY, pitchElements, format.bytes);

      dataOffset += surfaceSize * slices;

      if (keepBlocks) {
        this.mipmaps.push({ type: "BC7", width, height, data: linear });
        continue;
      }

      let rgba: Uint8ClampedArray;
      if ("decode" in format) {
        const blocks = (linear.buffer as ArrayBuffer).slice(linear.byteOffset, linear.byteOffset + linear.byteLength);
        const decoded = await format.decode(elementsX * 4, elementsY * 4, blocks);
        rgba = GNF.crop(decoded, elementsX * 4, width, height);
      } else {
        rgba = GNF.decodePixels(linear, width * height, format.bits, texture.numFormat == NUM_FORMAT_FLOAT);
      }
      GNF.select(rgba, texture);
      this.mipmaps.push({ type: "RGBA", width, height, data: rgba });
    }
  }

  static crop(rgba: Uint8ClampedArray, stride: number, width: number, height: number): Uint8ClampedArray {
    if (stride == width && rgba.length == width * height * 4) return rgba;
    const ret = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) ret.set(rgba.subarray(y * stride * 4, (y * stride + width) * 4), y * width * 4);
    return ret;
  }

  /**
   * Unpack little-endian pixels of up to 4 components into RGBA: unsigned
   * normalized, or float for half/single components. Missing components
   * read as 0 (alpha as 1), as the descriptor's selects expect.
   */
  static decodePixels(linear: Uint8Array, count: number, bits: number[], float: boolean): Uint8ClampedArray {
    const view = new DataView(linear.buffer, linear.byteOffset, linear.byteLength);
    const bytes = bits.reduce((a, b) => a + b, 0) / 8;
    const rgba = new Uint8ClampedArray(count * 4);
    for (let i = 0; i < count; i++) {
      rgba[i * 4 + 3] = 255;
      let offset = i * bytes;
      for (let c = 0; c < bits.length; c++) {
        let value: number;
        if (bits[c] == 8) value = view.getUint8(offset) / 255;
        else if (bits[c] == 16) value = float ? halfToFloat(view.getUint16(offset, true)) : view.getUint16(offset, true) / 65535;
        else value = float ? view.getFloat32(offset, true) : view.getUint32(offset, true) / 4294967295;
        rgba[i * 4 + c] = Math.round(value * 255);
        offset += bits[c] / 8;
      }
    }
    return rgba;
  }

  static selectsIdentity(texture: GNMTexture): boolean {
    return [texture.dstselx, texture.dstsely, texture.dstselz, texture.dstselw].every((s, i) => s == SEL_X + i);
  }

  /**
   * Apply the descriptor's dst_sel: each output channel takes a component
   * (X-W) or a constant.
   */
  static select(rgba: Uint8ClampedArray, texture: GNMTexture) {
    if (GNF.selectsIdentity(texture)) return;
    const sel = [texture.dstselx, texture.dstsely, texture.dstselz, texture.dstselw];
    const src = [0, 0, 0, 0];
    for (let i = 0; i < rgba.length; i += 4) {
      for (let c = 0; c < 4; c++) src[c] = rgba[i + c];
      for (let c = 0; c < 4; c++) {
        const s = sel[c];
        rgba[i + c] = s == SEL_0 ? 0 : s == SEL_1 ? 255 : s >= SEL_X ? src[s - SEL_X] : 0;
      }
    }
  }

  export(): Mipmaps {
    return this.mipmaps;
  }
}
