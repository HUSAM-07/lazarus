import {
  CanvasTexture,
  Color,
  Matrix4,
  MeshPhysicalMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Vector4,
  type MeshPhysicalMaterialParameters,
  type Texture,
} from "three";
import { GLSL_NOISE, mulberry32 } from "../engine/noise";
import { withRayTracedShadows } from "../render/raytrace";

/**
 * Materials for the concept-art ship: chalky white paint that has seen a lot
 * of space, dark gunmetal machinery, and a dark smoked canopy.
 *
 * Two layers of detail:
 *  - Painted on a <canvas> at startup (panel lines, the dark wing insets and
 *    their white "lightning" stripe, stencils). Crisp, art-directed.
 *  - Computed per pixel in the shader (grime, soot streaks running aft from
 *    the nose). Never repeats, never pixelates, costs no memory.
 */

const rand = mulberry32(7);

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!] as const;
}

/** Soft dirt blots and pitting on top of whatever is drawn. */
function grime(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number) {
  for (let i = 0; i < 900 * amount; i++) {
    const x = rand() * w, y = rand() * h, r = 1 + rand() * 14;
    ctx.fillStyle = `rgba(${40 + rand() * 30},${38 + rand() * 30},${34 + rand() * 30},${0.015 + rand() * 0.05})`;
    ctx.beginPath();
    ctx.ellipse(x, y, r * (1 + rand() * 2), r, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // Fine scratches
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 1;
  for (let i = 0; i < 120 * amount; i++) {
    const x = rand() * w, y = rand() * h;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rand() - 0.5) * 40, y + (rand() - 0.5) * 8);
    ctx.stroke();
  }
}

/** Fuselage: u = around the hull, v = along it. */
export function makeHullTexture(): Texture {
  const [c, ctx] = canvas(1024, 1024);
  ctx.fillStyle = "#e6e7e3";
  ctx.fillRect(0, 0, 1024, 1024);
  // Plates in slightly different whites
  for (let i = 0; i < 70; i++) {
    const x = Math.floor(rand() * 8) * 128, y = rand() * 1024;
    const w = 128 * (1 + Math.floor(rand() * 2)), h = 40 + rand() * 160;
    const v = 214 + Math.floor(rand() * 30);
    ctx.fillStyle = `rgb(${v},${v + 1},${v - 2})`;
    ctx.fillRect(x, y, w, h);
  }
  // Panel seams
  ctx.strokeStyle = "rgba(55,58,62,0.55)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 26; i++) {
    const y = rand() * 1024;
    const x0 = Math.floor(rand() * 8) * 128;
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x0 + 128 * (1 + Math.floor(rand() * 3)), y);
    ctx.stroke();
  }
  for (let i = 0; i <= 8; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 128, 0);
    ctx.lineTo(i * 128, 1024);
    ctx.stroke();
  }
  // Dark hatches and vents
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(45,49,55,${0.55 + rand() * 0.35})`;
    ctx.fillRect(rand() * 1024, rand() * 1024, 8 + rand() * 40, 4 + rand() * 18);
  }
  // Stencils
  ctx.fillStyle = "rgba(40,44,50,0.75)";
  ctx.font = "bold 22px sans-serif";
  ctx.fillText("LAZARUS-01", 150, 420);
  ctx.fillText("LAZARUS-01", 662, 420);
  ctx.font = "12px sans-serif";
  ctx.fillText("NO STEP", 290, 700);
  ctx.fillText("NO STEP", 802, 700);
  grime(ctx, 1024, 1024, 1);
  return finish(c, 1, 1);
}

/** Wing panel: u = span (root → tip), v = chord (leading → trailing edge). */
export function makeWingTexture(): Texture {
  const W = 1024, H = 320;
  const [c, ctx] = canvas(W, H);
  ctx.fillStyle = "#e4e5e1";
  ctx.fillRect(0, 0, W, H);

  // The dark inset that defines the concept art's wings, with clipped corners.
  const x0 = W * 0.07, x1 = W * 0.9, y0 = H * 0.2, y1 = H * 0.8, k = 26;
  ctx.fillStyle = "#3a3e44";
  ctx.beginPath();
  ctx.moveTo(x0 + k, y0);
  ctx.lineTo(x1 - k * 1.6, y0);
  ctx.lineTo(x1, y0 + k * 1.6);
  ctx.lineTo(x1, y1 - k);
  ctx.lineTo(x1 - k, y1);
  ctx.lineTo(x0, y1);
  ctx.lineTo(x0, y0 + k);
  ctx.closePath();
  ctx.fill();
  // Mottled, worn dark paint
  for (let i = 0; i < 500; i++) {
    const g = 45 + rand() * 30;
    ctx.fillStyle = `rgba(${g},${g + 3},${g + 6},${0.06 + rand() * 0.12})`;
    ctx.fillRect(x0 + rand() * (x1 - x0), y0 + rand() * (y1 - y0), 4 + rand() * 30, 2 + rand() * 10);
  }

  // The white stepped "lightning" stripe running along the inset
  ctx.fillStyle = "#e9eae6";
  const s = H * 0.075; // stripe half-thickness
  const yA = H * 0.6, yB = H * 0.36;
  ctx.beginPath();
  ctx.moveTo(x0 - 2, yA - s);
  ctx.lineTo(W * 0.3, yA - s);
  ctx.lineTo(W * 0.38, yB - s);
  ctx.lineTo(x1 - W * 0.06, yB - s);
  ctx.lineTo(x1 - W * 0.06, yB + s);
  ctx.lineTo(W * 0.4, yB + s);
  ctx.lineTo(W * 0.32, yA + s);
  ctx.lineTo(x0 - 2, yA + s);
  ctx.closePath();
  ctx.fill();

  // Panel lines and access hatches on the white frame
  ctx.strokeStyle = "rgba(50,54,60,0.6)";
  ctx.lineWidth = 2;
  ctx.strokeRect(W * 0.012, H * 0.05, W * 0.97, H * 0.9);
  for (const x of [0.2, 0.47, 0.72]) {
    ctx.beginPath();
    ctx.moveTo(W * x, H * 0.05);
    ctx.lineTo(W * x, y0);
    ctx.moveTo(W * x, y1);
    ctx.lineTo(W * x, H * 0.95);
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(48,52,58,0.8)";
  ctx.fillRect(W * 0.93, H * 0.3, W * 0.03, H * 0.4);
  ctx.fillRect(W * 0.02, H * 0.86, W * 0.12, H * 0.04);
  ctx.font = "bold 18px sans-serif";
  ctx.fillText("S-01", W * 0.8, H * 0.92);

  grime(ctx, W, H, 0.8);
  return finish(c, 1, 1);
}

function finish(c: HTMLCanvasElement, rx: number, ry: number): Texture {
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.anisotropy = 8;
  return tex;
}

/**
 * Battle damage, shared by every Lazarus hull material: up to 8 marks, each a
 * point in the ship's own frame (xyz) with a radius in metres (w), plus how
 * hot it still is. Set by game code (see DamageMarks in fx/hullDamage.ts).
 */
export const DAMAGE_SLOTS = 8;

/**
 * One owner's set of damage marks (the Lazarus, Harbor). `objectSpace`: the
 * marks are in the meshes' own coordinates (every mesh of the owner shares
 * one frame, as Harbor's baked parts do, even after it breaks into moving
 * sections); otherwise they're in the frame `uShipInv` maps the world into.
 */
export interface DamageSet {
  key: string;
  slots: number;
  objectSpace: boolean;
  uniforms: {
    uDamage: { value: Vector4[] };
    uDamageHeat: { value: number[] };
    uShipInv: { value: Matrix4 };
  };
}

export function createDamageSet(key: string, slots: number, objectSpace: boolean): DamageSet {
  return {
    key,
    slots,
    objectSpace,
    uniforms: {
      uDamage: { value: Array.from({ length: slots }, () => new Vector4(0, 0, 0, 0)) },
      uDamageHeat: { value: new Array<number>(slots).fill(0) },
      uShipInv: { value: new Matrix4() },
    },
  };
}

export const shipDamage = createDamageSet("ship", DAMAGE_SLOTS, false);
export const damageUniforms = shipDamage.uniforms;

/**
 * Procedural weathering: soot streaks that run aft (+Z, as if blasted by
 * dust at speed) plus patchy grime. Computed in OBJECT space so it sticks to
 * the ship as it moves; raises roughness where dirty so grime isn't shiny.
 */
export function weathered(
  params: MeshPhysicalMaterialParameters,
  amount: number,
  key: string,
  rt: { skipShip?: boolean; skipMoon?: boolean } = { skipShip: true },
  damage: boolean | DamageSet = false,
) {
  const set = damage === true ? shipDamage : damage || null;
  const damageable = !!set;
  const slots = set?.slots ?? 0;
  const mat = new MeshPhysicalMaterial(params);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGrime = { value: amount };
    if (set) Object.assign(shader.uniforms, set.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vShipPos;\n${damageable ? "uniform mat4 uShipInv;\nvarying vec3 vDmgPos;" : ""}`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         vShipPos = position;
         ${
           damageable
             ? set!.objectSpace
               ? `vDmgPos = transformed;`
               : `vec4 dmgW = vec4(transformed, 1.0);
                #ifdef USE_INSTANCING
                  dmgW = instanceMatrix * dmgW;
                #endif
                vDmgPos = (uShipInv * modelMatrix * dmgW).xyz;`
             : ""
         }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nuniform float uGrime;\nvarying vec3 vShipPos;\n${GLSL_NOISE}
         ${
           damageable
             ? `uniform vec4 uDamage[${slots}];
                uniform float uDamageHeat[${slots}];
                varying vec3 vDmgPos;`
             : ""
         }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
         vec3 gp = vShipPos;
         float patches = snoise(gp * 0.16) * 0.55 + snoise(gp * 0.55) * 0.3;
         float streaks = snoise(vec3(gp.x * 1.6, gp.y * 1.6, gp.z * 0.09));
         float grime = smoothstep(0.15, 0.95, patches * 0.5 + 0.5) * 0.7
                     + smoothstep(0.35, 0.9, streaks) * 0.45;
         grime = clamp(grime * uGrime, 0.0, 1.0);
         diffuseColor.rgb *= mix(1.0, 0.58, grime);
         float dmg = 0.0, dmgHot = 0.0, scratch = 0.0;
         ${
           damageable
             ? `for (int i = 0; i < ${slots}; i++) {
                  vec4 d = uDamage[i];
                  if (d.w <= 0.0) continue;
                  vec3 o = vDmgPos - d.xyz;
                  float r = length(o) / d.w;
                  if (r > 1.8) continue;
                  // Ragged burn: a scorched core, a soot halo fading out from
                  // it, and bare-metal gouges raked along the ship's length.
                  float edge = r + snoise(vDmgPos * 0.9) * 0.3 + snoise(vDmgPos * 2.6) * 0.12;
                  float core = 1.0 - smoothstep(0.35, 0.8, edge);
                  float halo = 1.0 - smoothstep(0.5, 1.6, edge);
                  float g = smoothstep(0.45, 0.85, snoise(vec3(vDmgPos.x * 2.2, vDmgPos.y * 2.2, vDmgPos.z * 0.35)));
                  dmg = max(dmg, max(core, halo * 0.6));
                  scratch = max(scratch, g * core);
                  dmgHot = max(dmgHot, uDamageHeat[i] * core);
                }
                // Scorched black-brown paint, with bright bare metal in the gouges.
                diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.018, 0.015, 0.012), dmg);
                diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.43, 0.45), scratch * 0.7);`
             : ""
         }`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.88, grime * 0.8);\nroughnessFactor = mix(roughnessFactor, 0.8, dmg);",
      )
      .replace(
        "#include <metalnessmap_fragment>",
        "#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.9, scratch * 0.8);",
      )
      .replace(
        "#include <lights_physical_fragment>",
        // Burnt paint has lost its lacquer: no clearcoat sheen over a scorch.
        "#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= 1.0 - dmg;\n#endif",
      )
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += dmgHot * dmgHot * vec3(2.6, 0.7, 0.16);",
      );
  };
  mat.customProgramCacheKey = () => `weathered-${key}${set ? `-dmg-${set.key}` : ""}`;
  return withRayTracedShadows(mat, rt);
}

export function createShipMaterials() {
  const hull = weathered(
    { color: 0xffffff, map: makeHullTexture(), roughness: 0.46, metalness: 0.06, clearcoat: 0.45, clearcoatRoughness: 0.32 },
    0.9,
    "hull",
    undefined,
    true,
  );
  const wing = weathered(
    { color: 0xffffff, map: makeWingTexture(), roughness: 0.52, metalness: 0.08, clearcoat: 0.3, clearcoatRoughness: 0.4 },
    1.0,
    "wing",
    undefined,
    true,
  );
  const metal = weathered({ color: 0x30343a, roughness: 0.42, metalness: 0.75 }, 0.5, "metal", undefined, true);
  const glass = withRayTracedShadows(
    new MeshPhysicalMaterial({
      color: 0x04070c,
      roughness: 0.04,
      metalness: 0.0,
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      iridescence: 0.35, // the faint oil-slick tint coated canopies get
      iridescenceIOR: 1.6,
      emissive: new Color(0.02, 0.07, 0.12), // instrument glow inside
      envMapIntensity: 2.4,
    }),
    { skipShip: true },
  );
  return { hull, wing, metal, glass };
}
