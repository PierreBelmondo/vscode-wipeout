/**
 * PS3 .rcsmodel test suite -- parses every model and checks the decoded meshes.
 *
 * A misplaced mesh header does not always throw: on WipEout HD (version 4)
 * models, reading it 32 bytes too late left 966 of 03_track's 1040 meshes empty
 * and the rest built from index data. So beyond parsing, every mesh must decode
 * each of its vertex streams and index only vertices it has.
 *
 * PS4 and Vita models share the extension but not the format; they are skipped.
 */

import { readFile, defineTest } from "./helper";
import { RcsModel, RcsModelMesh1, RcsModelMesh5, RcsModelVBO, RcsModelIBO, RcsModelMeshInfo } from "@core/formats/rcs/rcsmodel_ps3";
import { Stride, streamComponents } from "@core/formats/rcs/ids";

function checkBuffers(where: string, info: RcsModelMeshInfo, vbo: RcsModelVBO, ibo: RcsModelIBO, failures: string[]) {
  if (ibo.indices.length === 0) {
    failures.push(`${where}: no indices`);
    return;
  }
  for (const stride of info.strides) {
    if (!vbo.byId.has(stride.id))
      failures.push(`${where}: stream #${stride.id.toString(16)} type 0x${stride.type.toString(16)} not decoded`);
  }
  // Vertex count from the first stream: not every mesh names its position
  // b9d31b0a -- 02_track's object 690 (WipEout HD) has one float3 stream,
  // #bf972b44, and nothing else.
  const first = info.strides[0];
  const values = first && vbo.byId.get(first.id);
  if (!values) return;
  const vertices = values.length / streamComponents(first.type);
  if (ibo.max >= vertices) failures.push(`${where}: index ${ibo.max} past ${vertices} vertices`);
  const position = vbo.byId.get(Stride.position);
  if (position && !position.every(Number.isFinite)) failures.push(`${where}: non-finite position`);
}

export default defineTest("RCSMODEL", "rcsmodel", (file) => {
  const buf = readFile(file);
  if (!RcsModel.canLoad(buf)) return;

  const rcs = RcsModel.load(buf);
  const failures: string[] = [];

  rcs.objects.forEach((object, i) => {
    const mesh = object.mesh;
    if (mesh instanceof RcsModelMesh1) {
      checkBuffers(`object[${i}]`, mesh.info, mesh.vbo, mesh.ibo, failures);
    } else if (mesh instanceof RcsModelMesh5) {
      mesh.submeshes.forEach((sub, j) => checkBuffers(`object[${i}].submesh[${j}]`, mesh.info, sub.vbo, sub.ibo, failures));
    } else {
      failures.push(`object[${i}]: no mesh (type ${object.header.type})`);
    }
    object.parts.forEach((part, j) => {
      const m = part.mesh;
      if (m instanceof RcsModelMesh1) checkBuffers(`object[${i}].part[${j}]`, m.info, m.vbo, m.ibo, failures);
      else m.submeshes.forEach((sub, k) => checkBuffers(`object[${i}].part[${j}].submesh[${k}]`, m.info, sub.vbo, sub.ibo, failures));
    });
  });

  if (failures.length > 0) {
    const shown = failures.slice(0, 8);
    if (failures.length > shown.length) shown.push(`... and ${failures.length - shown.length} more`);
    throw new Error(shown.join("\n"));
  }
});
