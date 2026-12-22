import { WASM, WASMInstance } from "./wasm";
import binary from "@core/wasm/bcdec.wasm";

// ONE instance for every decode. Each used to get its own shared memory, which
// reserves its whole 512 MB maximum up front: a track decodes hundreds of
// textures at once and ran out with "WebAssembly.Memory(): could not allocate
// memory". Decodes cannot interleave: there is no await between allocating
// and copying the result out.
let shared: Promise<WASMInstance> | undefined;
function bcdec(): Promise<WASMInstance> {
  shared ??= (async () => {
    const wasm = new WASM(true);
    await wasm.compile(binary);
    return wasm.instance();
  })();
  return shared;
}

export class BC7 {
  static readonly BLOCK_SIZE = 16;

  static size(width: number, height: number): number {
    const w = Math.max(4, width) / 4;
    const h = Math.max(4, height) / 4;
    return w * h * BC7.BLOCK_SIZE;
  }

  static async decompress(width: number, height: number, blocks: ArrayBuffer): Promise<Uint8ClampedArray> {
    const a = new Date().getTime();

    const instance = await bcdec();
    instance.reset();
    const uncompressed = instance.allocateUint8Array(width * height * 4);
    const compressed = instance.allocateUint8Array(blocks.byteLength);
    compressed.setFromArrayBuffer(blocks);
    const bcdec_bc7_full = instance.object.exports.bcdec_bc7_full as Function;
    bcdec_bc7_full(compressed.byteOffset, uncompressed.byteOffset, width, height);

    const b = new Date().getTime();
    console.log("One thread: " + (b - a));

    // A copy: the view would be overwritten by the next decode.
    return uncompressed.getUint8ClampedArray().slice();
  }
}
