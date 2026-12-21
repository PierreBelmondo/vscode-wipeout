import * as THREE from "three";

/**
 * Base for materials that run the engine's own shaders.
 *
 * It was written for hand-transcribed materials, when most .rcsmaterial files
 * were mapped onto one of Three's built-in materials. That works when a
 * material is "a diffuse map and maybe a lightmap", and stops working the
 * moment it is not: Three's material model has exactly one `map`, so a shader
 * sampling a diffuse AND a specular AND a mask has nowhere to put the extras.
 * A material built on this class declares the channels it wants by their
 * engine id and gets a shader that samples all of them.
 *
 * Today its one subclass is GeneratedRcsMaterial (_generated.ts), which runs
 * the programs rcsdump decompiles.
 *
 * ## Permutations
 *
 * A .rcsmaterial is not one shader but a table of precompiled variants: 27 for
 * base_diffusespecular, 91 for jd_simplespecular. The engine picks one per draw
 * from the render state. Reading their uniform sets shows what the axes are —
 * a directional light, a lightmap, the zone effect, shadow maps, up to two spot
 * lights — and which combination each variant is.
 *
 * We implement the one a viewer can honour: lit, lightmapped, no zone, no
 * shadow map, no spots. `Permutation` names it so a factory says which variant
 * it transcribed rather than leaving it implicit, and so the rest can be added
 * later without guessing what the existing code assumed.
 */
export const enum Permutation {
  /** Lit by directionalLight0 + lightmap. No zone, no shadow map, no spots. */
  LitLightmapped,
}

/**
 * Base for the transcribed materials.
 *
 * Takes the scene's directional and ambient lights each frame so these stay in
 * step with the Rendering toolbox, which drives them; a ShaderMaterial gets
 * none of Three's automatic light plumbing.
 */
export class RawRcsMaterial extends THREE.ShaderMaterial {
  readonly permutation: Permutation;

  constructor(params: THREE.ShaderMaterialParameters, permutation: Permutation) {
    super(params);
    this.permutation = permutation;
  }

  /**
   * Per-frame hook, which RCSModelLoader registers because this class exposes
   * it. A ShaderMaterial gets none of Three's automatic light plumbing, so the
   * scene's lights have to be pushed into the uniforms — and they change while
   * the viewer runs, since the Rendering toolbox drives them.
   *
   * The scene is reached from a mesh using this material rather than stored,
   * so the material does not outlive or pin a World it no longer belongs to.
   */
  tick(_delta: number) {
    const scene = this._scene;
    if (scene) this.syncLights(scene);
  }

  /** Set by RCSModelLoader once the material is attached to a scene. */
  private _scene: THREE.Scene | null = null;

  attachScene(scene: THREE.Scene) {
    this._scene = scene;
  }

  syncLights(scene: THREE.Scene) {
    let ambient = new THREE.Color(0, 0, 0);
    scene.traverse((object) => {
      if (object instanceof THREE.AmbientLight) {
        ambient.add(object.color.clone().multiplyScalar(object.intensity));
      } else if (object instanceof THREE.DirectionalLight && !object.name.startsWith(".World")) {
        this.uniforms.lightColour.value.copy(object.color).multiplyScalar(object.intensity);
        // The engine's uniform is the direction the light travels, which is the
        // negation of Three's light-position convention.
        this.uniforms.lightDirection.value.copy(object.position).normalize().negate();
      }
    });
    this.uniforms.ambientColour.value.copy(ambient);
  }
}
