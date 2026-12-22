import * as THREE from "three";
import type { RcsModelPS4Material } from "@core/formats/rcs/rcsmodel_ps4";
import { rcsHash } from "@core/formats/rcs/ids";
import { channelSlot } from "./_channels";

/**
 * Materials for PS4/Vita models.
 *
 * The PS3 factories run PS3 vertex programs, which draw nothing on these
 * meshes, and the PS4 shader binaries are not decompiled. So this is one Phong
 * material driven by what the file states -- sampler names, constants, state
 * bits -- with the few places the engine packs data into an alpha channel
 * patched in.
 */

type Channel = { id: number; filename: string; texture: THREE.Texture | null };

const LIGHTMAP = rcsHash("lightmap");
const ids = (...names: string[]) => names.map(rcsHash);

// Names from the PS4 .rcsmaterial files, which store them as text.
const COLOUR_MAPS = ids("alpha_emissive", "DiffuseMap", "Diffuse_SpecularInAlpha", "DiffuseAlphaMap", "DiffuseAlphaReflectMask", "Diffuse_AlphaSpecMask", "diffuse_TEXTURE", "Texture1diffuse", "texture1_alpha_for_reflect");
const NORMAL_MAPS = ids("NormalMap", "NormalMapTexture", "NormalMap1", "NormalMap2", "Normal01", "NormalAndSpecular");
const EMISSIVE_MAPS = ids("EmissiveMap", "emissivetx");
const COLOURS = ids("Colour", "ColourTint", "ColourTint1", "ColourConstant", "colour_TINT", "ColourMult", "DiffuseColour", "Diffusecolourtint", "glass_colour");
const SPECULAR_COLOURS = ids("SpecularColour", "SpecularColor", "Specular_Colour", "SpecMult", "SpecTint", "ColourSpecTint", "Constant2");
const EMISSIVE_COLOURS = ids("glowtinrt", "GlowTint", "Emissive_Tint", "EmissiveMult", "emisiveTint", "Constant_emissive");
const REFLECTIVITIES = ids("Refbrightness", "reflectivity", "Reflectivity");
const SPECULAR_POWERS = ids("SpecularPower", "SpecScale");
/** The surface colour of a material without a colour map, else its glow's. */
const EITHER = ids("Constant1", "Tint");

/** `Lighting.Nova prelit scale bias power`: how baked light is unpacked. Shared by every material. */
export const ps4Prelit = { value: new THREE.Vector3(2, 0, 2.5) };

/**
 * The track's reflection cube, shared by every material and filled in once it
 * has loaded; until then, and off tracks, it reads as black.
 *
 * It is baked in the sky's own space with x and z swapped, checked against the
 * sky's face textures on three tracks, so a lookup undoes the sky's rotation.
 */
export const ps4Reflection = {
  cube: { value: null as THREE.CubeTexture | null },
  rotation: { value: new THREE.Vector2(1, 0) }, // cos, sin
};

/** For materials whose own formula is not known: `Lighting.Ship reflective scale`. */
const REFLECTIVE_SCALE = 0.498;

const NORMAL_SUFFIXES = ["_n", "_ns", "_ne", "_nc", "_norm", "_normal", "_01n"];

const basename = (filename: string) => filename.slice(filename.lastIndexOf("/") + 1, filename.lastIndexOf(".")).toLowerCase();

/** Several materials bind their normal map to plain "Texture2", so the file name decides too. */
function isNormal(channel: Channel) {
  const name = basename(channel.filename);
  return NORMAL_MAPS.includes(channel.id) || channelSlot(channel.id) === "normalMap" || name.includes("normalmap") || NORMAL_SUFFIXES.some((suffix) => name.endsWith(suffix));
}

// One function for every material: Three keys the compiled program on its source
// text, so what differs between materials goes in `defines`.
function patch(shader: THREE.Shader) {
  shader.uniforms.prelitParams = ps4Prelit;
  shader.uniforms.skyReflection = ps4Reflection.cube;
  shader.uniforms.skyRotation = ps4Reflection.rotation;
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nattribute vec4 prelit;\nvarying vec3 vPrelit;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPrelit = prelit.rgb;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vPrelit;\nuniform vec3 prelitParams;\nvec3 unpackPrelit(vec3 c) { return PI * pow(max(c * prelitParams.x + prelitParams.y, 0.0), vec3(prelitParams.z)); }\n#ifdef REFLECTIVITY\nuniform samplerCube skyReflection;\nuniform vec2 skyRotation;\n#endif")
    .replace("#include <map_fragment>", `
      #ifdef TINT_MASK
        // Red scales the tint, blue the reflection.
        vec4 tintMask = texture2D(map, vUv);
        diffuseColor.rgb *= tintMask.r;
      #else
        #include <map_fragment>
      #endif`)
    .replace("#include <envmap_fragment>", `
      #ifdef REFLECTIVITY
        vec3 reflected = inverseTransformDirection(reflect(-normalize(vViewPosition), normal), viewMatrix);
        reflected.xz = vec2(skyRotation.x * reflected.x - skyRotation.y * reflected.z, skyRotation.y * reflected.x + skyRotation.x * reflected.z);
        vec3 reflection = REFLECTIVITY * textureCube(skyReflection, reflected.zyx).rgb;
        #if defined(TINT_MASK)
          reflection *= tintMask.b;
        #elif defined(REFLECTION_IN_INVERSE_ALPHA)
          reflection *= 1.0 - diffuseColor.a;
        #elif defined(REFLECTION_IN_ALPHA)
          reflection *= diffuseColor.a;
        #endif
        #ifdef BLENDED
          // The engine adds the reflection on top of the blended surface, so
          // it has to count as coverage or clear glass would lose it.
          float coverage = mix(diffuseColor.a, 1.0, min(1.0, max(reflection.r, max(reflection.g, reflection.b))));
          outgoingLight = (outgoingLight * diffuseColor.a + reflection) / max(coverage, 1e-3);
          diffuseColor.a = coverage;
        #else
          outgoingLight += reflection;
        #endif
      #endif`)
    .replace("#include <specularmap_fragment>", `#include <specularmap_fragment>
      #ifdef SPECULAR_IN_ALPHA
        specularStrength = diffuseColor.a;
      #endif`)
    .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
      #if defined(EMISSIVE_IN_ALPHA)
        totalEmissiveRadiance = emissive * diffuseColor.rgb * diffuseColor.a;
      #elif defined(EMISSIVE_IN_NORMAL_ALPHA)
        totalEmissiveRadiance = emissive * diffuseColor.rgb * texture2D(normalMap, vUv).a;
      #endif`)
    .replace("#include <lights_fragment_maps>", `
      #ifdef USE_LIGHTMAP
        irradiance += unpackPrelit(texture2D(lightMap, vUv2).rgb) * lightMapIntensity;
      #endif
      irradiance += unpackPrelit(vPrelit);`);
}

export function createPS4Material(name: string, source: RcsModelPS4Material, channels: Channel[], vertexColors: boolean, reflective: boolean): THREE.Material {
  const loaded = channels.filter((c) => c.texture);
  const lightmap = loaded.find((c) => c.id === LIGHTMAP);
  const normal = loaded.find((c) => c !== lightmap && isNormal(c));
  const emissive = loaded.find((c) => EMISSIVE_MAPS.includes(c.id) || channelSlot(c.id) === "emissiveMap");
  const rest = loaded.filter((c) => c !== lightmap && c !== emissive && !isNormal(c));
  // Distance fields (_df2) and reflection maps come first in some lists.
  const colour = rest.find((c) => COLOUR_MAPS.includes(c.id) || channelSlot(c.id) === "map") ?? rest.find((c) => !basename(c.filename).endsWith("_df2"));

  const { blend, additive, alphaTest, depthWrite } = source.renderState ?? { blend: false, additive: false, alphaTest: false, depthWrite: true };
  const material = new THREE.MeshPhongMaterial({
    name,
    vertexColors,
    side: THREE.DoubleSide,
    specular: name.includes("spec") || name.includes("glass") || name.includes("water") ? 0x444444 : 0x000000,
    shininess: 40,
    transparent: blend,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    alphaTest: alphaTest ? 0.5 : 0,
    depthWrite,
    map: colour?.texture ?? null,
    normalMap: normal?.texture ?? null,
    lightMap: lightmap?.texture ?? null,
    emissiveMap: emissive?.texture ?? null,
  });

  const constant = (names: number[]) => {
    const value = names.map((id) => source.constants.get(id)).find((v) => v?.length === 3);
    return value && new THREE.Color(value[0], value[1], value[2]);
  };
  const either = constant(EITHER);
  const surface = constant(COLOURS) ?? (colour ? undefined : either);
  if (surface) material.color.copy(surface);
  const specular = constant(SPECULAR_COLOURS);
  if (specular) material.specular.copy(specular);
  const power = SPECULAR_POWERS.map((id) => source.constants.get(id)?.[0]).find((v) => v);
  if (power) material.shininess = power;

  const glows = name.includes("emis") || name.includes("emmis") || name.includes("emss") || name.includes("glow");
  material.defines = {};
  if (emissive) {
    material.emissive.copy(constant(EMISSIVE_COLOURS) ?? new THREE.Color(1, 1, 1));
    if (!colour) material.color.setRGB(0, 0, 0);
  } else if (glows) {
    material.emissive.copy(constant(EMISSIVE_COLOURS) ?? either ?? (colour ? new THREE.Color(1, 1, 1) : material.color));
    if (normal) material.defines.EMISSIVE_IN_NORMAL_ALPHA = "";
    else if (colour) material.defines.EMISSIVE_IN_ALPHA = "";
  }
  if (colour && !blend && !alphaTest && name.includes("spec")) material.defines.SPECULAR_IN_ALPHA = "";

  if (reflective) {
    // The formulas are the PS3 versions' of the same materials: glass reflects
    // where its texture is clear, water everywhere. Neither has a view-angle
    // term. The rest (ships, wet track) are taken to reflect where they shine.
    const value = REFLECTIVITIES.map((id) => source.constants.get(id)).find((v) => v);
    const glass = name.includes("glass");
    const tinted = colour?.id === rcsHash("DiffuseTexture") && source.constants.has(rcsHash("ColourSpecTint"));
    const scale = value ?? (glass || tinted || !colour ? [1] : [REFLECTIVE_SCALE]);
    material.defines.REFLECTIVITY = `vec3(${(scale.length === 3 ? scale : [scale[0]]).map((v) => v.toFixed(4)).join(", ")})`;
    if (tinted) material.defines.TINT_MASK = "";
    else if (colour) material.defines[glass ? "REFLECTION_IN_INVERSE_ALPHA" : "REFLECTION_IN_ALPHA"] = "";
    if (blend) material.defines.BLENDED = "";
  }

  material.onBeforeCompile = patch;
  return material;
}
