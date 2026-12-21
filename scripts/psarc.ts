import * as fs from "fs";
import * as path from "path";

import { Command } from "commander";
import { Psarc } from "@core/formats/psarc";

// Archives can exceed 2 GiB, so read them by range instead of whole
function loadPsarc(filename: string): Psarc {
  const fd = fs.openSync(filename, "r");
  return Psarc.load((offset, size) => {
    const buffer = Buffer.alloc(size);
    fs.readSync(fd, buffer, 0, size, offset);
    return new Uint8Array(buffer.buffer, buffer.byteOffset, size);
  });
}

function findPsarcFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findPsarcFiles(fullPath));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".psarc")) {
      results.push(fullPath);
    }
  }
  return results;
}

const program = new Command();

program
  .name("psarc")
  .description("WipEout PSARC archive tool");

program
  .command("scan")
  .description("Scan ../project-example/ for PSARC files and print their contents")
  .action(() => {
    const root = "../project-example/";
    const psarcFiles = findPsarcFiles(root);

    for (const filename of psarcFiles) {
      console.log(`\n=== ${filename} ===`);
      try {
        const psarc = loadPsarc(filename);
        console.log(`  version=${psarc.version} entries=${psarc.toc_entries}`);
        // files[0] is the manifest, skip it
        for (const file of psarc.files.slice(1)) {
          console.log(`  File ${file.filename} (${file.size} bytes)`);
        }
      } catch (e) {
        console.log(`  Error: ${e}`);
      }
    }
  });

function extractPsarc(psarcPath: string, outDir = path.dirname(psarcPath)) {
  const psarc = loadPsarc(psarcPath);
  // files[0] is the manifest, skip it
  const dataFiles = psarc.files.slice(1);
  console.log(`Extracting ${dataFiles.length} files from ${psarcPath}`);
  for (const entry of dataFiles) {
    const outPath = path.join(outDir, entry.filename);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    const content = Buffer.from(entry.content);
    fs.writeFileSync(outPath, content);
    console.log(`  ${entry.filename} (${content.length} bytes)`);
  }
}

program
  .command("extract")
  .description("Extract a PSARC file into the directory where it resides")
  .argument("<file>", "Path to the .psarc file")
  .option("-o, --out <dir>", "Extract here instead")
  .action((file: string, opts: { out?: string }) => {
    extractPsarc(path.resolve(file), opts.out && path.resolve(opts.out));
  });

program
  .command("extract-all")
  .description("Extract all PSARC files found under a directory (default: ../project-example/)")
  .argument("[dir]", "Root directory to search", "../project-example/")
  .action((dir: string) => {
    const psarcFiles = findPsarcFiles(dir);
    for (const psarcPath of psarcFiles) {
      try {
        extractPsarc(path.resolve(psarcPath));
      } catch (e) {
        console.error(`  Skipping ${psarcPath}: ${e}`);
      }
    }
  });

program.parse();
