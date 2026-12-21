import { BufferRange } from "@core/utils/range";

import pako from "pako";
import { md5 } from "@compat/util";

// Reads `size` bytes at `offset` in the archive; archives can be larger than a single buffer
export type PsarcReader = (offset: number, size: number) => Uint8Array;

export class PsarcFile {
  range = new BufferRange();
  parent = new Psarc();

  md5 = "0000000000000000";
  index = 0;
  size = 0;
  offset = 0;
  name = "";

  static get size(): number {
    return 30;
  }

  static load(range: BufferRange, parent: Psarc): PsarcFile {
    const ret = new PsarcFile();
    ret.range = range.slice(0, this.size);
    ret.parent = parent;

    ret.md5 = ret.range.slice(0, 16).getHexadecimal();
    ret.index = ret.range.getUint32(16);
    ret.size = ret.range.getUint40(20);
    ret.offset = ret.range.getUint40(25);

    return ret;
  }

  get head(): Uint8Array {
    return this.parent.getBlock(this.index, this.offset, 0).slice(0, 10);
  }

  // A file's blocks are stored one after another from its own offset; files
  // are not necessarily laid out in block-table order (data00 of PS4)
  get content(): ArrayBuffer {
    const finalarray = new Uint8Array(this.size);
    let index = this.index;
    let offset = this.offset;
    let position = 0;
    while (position < finalarray.length) {
      const array = this.parent.getBlock(index, offset, Math.min(this.parent.block_size, this.size - position));
      finalarray.set(array, position);
      position += array.length;
      offset += this.parent.blocks[index].size;
      index++;
    }
    return finalarray.buffer;
  }

  get filename(): string {
    return this.name;
  }
}

export class PsarcBlock {
  id = 0;
  size = 0;

  constructor(id: number, size: number) {
    this.id = id;
    this.size = size;
  }
}

export class PsarcManifest {
  names = [] as string[];

  static load(buffer: ArrayBuffer): PsarcManifest {
    const ret = new PsarcManifest();

    // PS3 separates names with "\n", PS4 with "\0"
    const text = new TextDecoder().decode(new Uint8Array(buffer));
    ret.names = text.split("\0").join("\n").split("\n").filter((name) => name.length > 0);
    return ret;
  }
}

export class Psarc {
  range = new BufferRange();
  read: PsarcReader = () => new Uint8Array(0);

  magic = "PSAR"; // PlayStation ARchive
  version_major = 1;
  version_minor = 3;
  compression = "zlib"; // zlib (default), lzma
  toc_length = 0; // Includes 32 byte header length + block length table following ToC
  toc_entry_size = 30; // Default is 30 bytes
  toc_entries = 1; // The manifest is always included as the first file in the archive without an assigned ID
  block_size = 65536; // Default is 65536 bytes
  archive_flags = 0; // 0 = relative paths (default) 1 = ignorecase paths 2 = absolute paths
  blocks = [] as PsarcBlock[];
  files = [] as PsarcFile[];

  get blockBytes(): number {
    if (this.block_size == 2 ** 8) return 1;
    if (this.block_size == 2 ** 16) return 2;
    if (this.block_size == 2 ** 24) return 3;
    return 0;
  }

  static load(read: PsarcReader): Psarc {
    const ret = new Psarc();
    ret.read = read;

    // Only the header and table of contents are read up front
    const tocLength = new DataView(read(0, 32).slice().buffer).getUint32(12);
    const toc = read(0, tocLength).slice();
    ret.range = new BufferRange(toc.buffer, undefined, undefined, false);

    ret.magic = ret.range.slice(0, 4).getString();
    ret.version_major = ret.range.getUint16(4);
    ret.version_minor = ret.range.getUint16(6);
    ret.compression = ret.range.slice(8, 12).getString();
    ret.toc_length = ret.range.getUint32(12);
    ret.toc_entry_size = ret.range.getUint32(16);
    ret.toc_entries = ret.range.getUint32(20);
    ret.block_size = ret.range.getUint32(24);
    ret.archive_flags = ret.range.getUint32(28);

    let fileRange = ret.range.slice(32);

    // Load TOC
    if (ret.toc_entry_size == 30) {
      for (let i = 0; i < ret.toc_entries; i++) {
        const file = PsarcFile.load(fileRange, ret);
        ret.files.push(file);
        fileRange = fileRange.slice(PsarcFile.size);
      }
    }

    // Get blocks
    const block_bytes = ret.blockBytes;
    const block_count = (ret.toc_length - fileRange.begin) / block_bytes;
    const block_range = fileRange.slice(0, block_count * block_bytes);
    for (let i = 0; i < block_count; i++) {
      let block_size = 0;
      switch (block_bytes) {
        case 1:
          block_size = block_range.getUint8(i * block_bytes);
          break;
        case 2:
          block_size = block_range.getUint16(i * block_bytes);
          break;
        case 3:
          block_size = block_range.getUint24(i * block_bytes);
          break;
        case 4:
          block_size = block_range.getUint32(i * block_bytes);
          break;
      }
      if (block_size == 0)
        block_size = ret.block_size;
      const block = new PsarcBlock(i, block_size);
      ret.blocks.push(block);
    }

    // Get manifest
    ret.files[0].name = "Manifest";
    const manifestData = ret.files[0].content;
    const manifest = PsarcManifest.load(manifestData);

    // Check all filenames are here
    if (manifest.names.length != ret.toc_entries - 1) {
      console.warn("Something went wrong");
      return ret;
    }

    // Entries are keyed by the MD5 of their name, uppercased in ignore-case
    // archives: PS3 lists them in manifest order, PS4 sorts them by the hash
    const byMd5 = new Map(ret.files.map((file) => [file.md5, file]));
    for (const name of manifest.names) {
      const file = byMd5.get(md5(ret.archive_flags & 1 ? name.toUpperCase() : name));
      if (file) file.name = name;
    }

    return ret;
  }

  /**
   * A block's bytes, inflated when compressed. It is compressed only when
   * stored smaller than the `expected` bytes it holds: a stored block may
   * itself begin with the zlib header (a PS4 SkyCube face does).
   */
  getBlock(index: number, offset: number, expected: number): Uint8Array {
    const deflated = this.read(offset, this.blocks[index].size);
    if (deflated.length < expected && deflated[0] == 0x78 && deflated[1] == 0xda) return pako.inflate(deflated);
    return deflated;
  }

  get version(): string {
    return `${this.version_major}.${this.version_minor}`;
  }

  get size(): number {
    return this.range.reset().size;
  }
}
