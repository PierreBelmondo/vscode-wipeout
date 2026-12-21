import * as THREE from "three";
import { MaterialFactory } from "./_abstract";

/**
 * data/new_mode_pads/<pad>/materials/emissivecolourchange.rcsmaterial
 *
 * A placeholder, not a reading of the shader: flat green. There is no
 * generated factory for this material, so this is what draws it.
 */
export const emissivecolourchange: MaterialFactory = {
  name: "emissivecolourchange.rcsmaterial",
  minTextures: 0,
  maxTextures: 0,
  make: (textures: THREE.Texture[]) => {
    return new THREE.MeshPhongMaterial({
      side: THREE.DoubleSide,
      color: 0x00FF00,
      emissive: 1.0,
    });
  },
};
