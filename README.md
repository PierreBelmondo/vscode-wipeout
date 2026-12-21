# Belmondo's Vision - WipEout Modding Tool

WipEout modding extension for Visual Studio Code — supports PSX, PSP, PS2, PS3, PSVita and PS4 game files.

![GitHub](https://img.shields.io/github/license/PierreBelmondo/vscode-wipeout)

## Features

### Archive unpacking

| Format | Description |
|--------|-------------|
| **WAD** | WipEout PSP archive — LZSS/zlib compressed, XTEA-encrypted DLC support |
| **WAC** | Hierarchical folder/file archive |
| **PSARC** | PlayStation Archive v1.3/v1.4 — deflate compressed or stored, manifest-based, archives over 2 GiB (PS3/PS4) |
| **BNK** | Sony SCREAM sound bank — exports PS-ADPCM audio to WAV (PS2/PS3/PSP/Vita) |

Right-click any supported archive in the Explorer to unpack it.

### 3D scene & model viewing

| Format | Extension | Platform |
|--------|-----------|----------|
| **VEXX** | `.vex` | PSP / PS2 / PS3 / PS4 |
| **RCS Model** | `.rcsmodel` | PS3 / PSVita / PS4 |

- Scene graph tree panel with node inspection
- Keyframe animation playback (position, rotation, scale)
- Material and texture reference browsing
- 40+ VEXX node types (meshes, transforms, lights, collisions, particles, sounds, effects, …)
- PS3 and PS4 `.vex` meshes load their geometry from the companion `.rcsmodel`
- PS3 rcsmodel (WipEout HD and HD Fury): materials run the game's own RSX shader programs, translated to GLSL
- PS4/PSVita rcsmodel: scene graph parsing, geometry extraction, stride detection, material/texture pipeline
- GNF texture loading with BC7 decompression and PS4 GCN macro-tile detiling (tiling mode 13)
- GXT texture loading with PVRTC2 4BPP software decoder (Morton-order unswizzle)

### Texture viewing

| Format | Extension | Platform | Compression |
|--------|-----------|----------|-------------|
| **GTF** | `.gtf` | PS3 | DXT1–DXT5, A8R8G8B8, and more |
| **GNF** | `.gnf` | PS4 | BC7/BCn (WASM-accelerated), macro-tile detiling |
| **GXT** | `.gxt` | PSVita | PVRTC2 4BPP, U8U8U8U8, UBC1, UBC3 |
| **DDS** | `.dds` | PC | DXT1/3/5, DX10/DXGI |
| **MIP** | `.mip` | PSP | 4-bit / 8-bit indexed, swizzled |
| **PCT** | `.pct` | PS2 | 4-bit / 8-bit indexed, GIF/GS DMA stream (billboard and font textures) |
| **FNT** | `.fnt` | PSP/PS2/PS3 | Grayscale bitmap font glyphs |

## Commands

| Command | Description |
|---------|-------------|
| `WipEout: Unpack BNK` | Export sound bank waves to WAV |
| `WipEout: Unpack WAD` | Extract WAD archive |
| `WipEout: Unpack WAC` | Extract WAC archive |
| `WipEout: Unpack PSARC` | Extract PSARC archive |

## Extension Settings

Nothing yet.

## Known Issues

- DXT5 alpha channel is buggy
- Not all VEXX node types are fully parsed
- PS4/PSVita rcsmodel: the platform's shaders aren't decoded; materials are drawn as plain textured surfaces

## Release Notes

See [CHANGELOG.md](CHANGELOG.md).

**Enjoy!**
