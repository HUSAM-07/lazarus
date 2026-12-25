import { Color, CustomBlending, Group, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial, Vector3, type Camera, type Scene } from "three";
import { Billboards, type PuffSpec } from "../../fx/particles";
import { FX_LAYER } from "../../render/layers";
import { EARTH } from "../layout";
import { earthUniforms } from "../light";
import type { GroundKind } from "../types";

/**
 * What the jets and the wheels do to the ground: dust off soil, spray and
 * driven ripples on water, thin smoke on concrete; puffs under the tyres; a
 * crown of water. Two pools of the game's own billboards (one tinted as soil,
 * one white), plus a flat disc for water, where the pattern matters more than
 * the volume.
 */
const DUST: PuffSpec = { life: 2.2, size0: 4, size1: 26, alpha: 0.2, drag: 1.5, shade: 0.85 };
const SPRAY: PuffSpec = { life: 1.1, size0: 2, size1: 11, alpha: 0.34, drag: 1.9, shade: 0.98 };
const SMOKE: PuffSpec = { life: 1.6, size0: 3, size1: 16, alpha: 0.075, drag: 1.3, shade: 0.9 };
const TYRE: PuffSpec = { life: 1.5, size0: 1.1, size1: 9, alpha: 0.42, drag: 2.2, shade: 0.93 };
const SMALL_SPLASH: PuffSpec = { life: .85, size0: .34, size1: 2.2, alpha: .68, drag: 2.6, shade: .98 };
const CROWN: PuffSpec = { life: 2.0, size0: 1.3, size1: 10, alpha: 0.42, drag: 0.7, shade: 0.98 };
/** Dry late-summer soil (linear). */
const SOIL = new Color(0.62, 0.48, 0.34), WHITE = new Color(1, 1, 1);
/** Hover jets reach the ground from this high (m). */
const REACH = 70;
/** The water disc floats this high (m): lower, and the swell cuts holes in it. */
const CLEAR = 1.3;

export function createWash() {
  const object = new Group();
  object.name = "wash";
  const pool = (max: number) => new Billboards(object as unknown as Scene, max, "smoke", EARTH.sun);
  const soil = pool(260), white = pool(420);

  const uniforms = { uTime: { value: 0 }, uJet: { value: 0 }, uHit: { value: 0 }, uAge: { value: 99 }, eSunColor: earthUniforms.eSunColor, eSkyColor: earthUniforms.eSkyColor };
  const plane = new PlaneGeometry(2, 2);
  plane.rotateX(-Math.PI / 2);
  const disc = new Mesh(
    plane,
    new ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -8,
      vertexShader: /* glsl */ `varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime, uJet, uHit, uAge;
        uniform vec3 eSunColor, eSkyColor;
        varying vec2 vP;
        float h2(vec2 p) { return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.5); }
        float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
        // The same, wrapping round after n cells in x (no seam where the angle starts over).
        float pn(vec2 p, float n) { vec2 i = floor(p), f = fract(p); f *= f * (3.0 - 2.0 * f); float x0 = mod(i.x, n), x1 = mod(i.x + 1.0, n); return mix(mix(h2(vec2(x0, i.y)), h2(vec2(x1, i.y)), f.x), mix(h2(vec2(x0, i.y + 1.0)), h2(vec2(x1, i.y + 1.0)), f.x), f.y); }
        void main() {
          float r = length(vP) * 75.0;                         // metres from the centre
          // Spray driven outward: long thin streaks in (angle, distance), torn by finer noise, over fine
          // ripples that only show as a sheen; bare, flattened water under the jet itself.
          float turn = atan(vP.y, vP.x) / 6.2831853 + 0.5, ragged = pn(vec2(turn * 13.0, uTime * 0.6), 13.0) * 14.0;
          float swirl = turn + 0.02 * sin(r * 0.35 - uTime * 2.0); // bent a little: ruler-straight rays look drawn
          float streak = pn(vec2(swirl * 70.0, r * 0.13 - uTime * 2.6), 70.0) * 0.45 + pn(vec2(swirl * 190.0, r * 0.45 - uTime * 7.0), 190.0) * 0.3 + vn(vP * 34.0) * 0.25;
          float wave = pow(0.5 + 0.5 * sin(r * 1.9 + ragged * 0.35 - uTime * 19.0), 3.0);
          float foam = smoothstep(0.46, 0.80, streak);
          float band = smoothstep(5.0, 15.0, r) * smoothstep(60.0, 16.0, r + ragged);
          float a = uJet * band * (0.13 + 0.6 * foam + 0.06 * wave);
          // A splash: one wide ring running out, foam left behind it.
          float front = uAge * 17.0, s = (r - front) / (2.5 + uAge * 1.6);
          a += uHit * (exp(-s * s) + 0.6 * smoothstep(front + 2.0, front - 8.0, r) * foam * smoothstep(0.0, front + 1.0, r)) * exp(-uAge * 0.8);
          a = clamp(a, 0.0, 0.9) * smoothstep(75.0, 60.0, r);
          vec3 white = (eSunColor * 0.5 + eSkyColor) * 0.3183;
          white = mix(vec3(dot(white, vec3(0.2126, 0.7152, 0.0722))), white, 0.4) * 1.15;
          gl_FragColor = vec4(white * a, a);
        }`,
    }),
  );
  // Placed in the world by hand: the group may ride on the ship.
  disc.matrixAutoUpdate = disc.matrixWorldAutoUpdate = false;
  disc.matrixWorld.makeScale(75, 1, 75);
  disc.renderOrder = 1;
  disc.frustumCulled = false;
  disc.layers.set(FX_LAYER);
  disc.visible = false;
  object.add(disc);

  /** `wash`: how far the light's own colour is lost, as in thick spray (0 = not at all). */
  const light = (b: Billboards, tint: Color, wash: number) => {
    const u = (b.mesh.material as ShaderMaterial).uniforms, sun = earthUniforms.eSunColor.value as Vector3, sky = earthUniforms.eSkyColor.value as Vector3;
    const mean = (sun.x * 0.2126 + sun.y * 0.7152 + sun.z * 0.0722) * wash, k = 1 - wash;
    (u.uSunColor.value as Color).setRGB((sun.x * k + mean) * tint.r, (sun.y * k + mean) * tint.g, (sun.z * k + mean) * tint.b).multiplyScalar(0.3);
    (u.uAmbient.value as Color).setRGB(sky.x * tint.r, sky.y * tint.g, sky.z * tint.b).multiplyScalar(0.4);
  };
  let owed = 0, jet = 0;
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);

  return {
    object,
    /** jets: 0..1 of full hover thrust. `ground`: the surface under the ship (y). */
    update(dt: number, camera: Camera, at: Vector3, ground: number, kind: GroundKind, jets: number) {
      const height = at.y - ground, near = Math.max(0, 1 - height / REACH), push = jets * near * near;
      jet += ((kind === "water" ? push : 0) - jet) * (1 - Math.exp(-dt * 4));
      uniforms.uAge.value += dt;
      uniforms.uTime.value = (uniforms.uTime.value + dt) % 600;
      uniforms.uJet.value = Math.min(1, jet * 1.6);
      disc.visible = jet > 0.01 || uniforms.uAge.value < 6;
      if (jet > 0.01 && uniforms.uAge.value > 6) disc.matrixWorld.setPosition(at.x, ground + CLEAR, at.z);
      if (push > 0.015) {
        owed += dt * push * (kind === "ground" ? 130 : kind === "water" ? 190 : 80);
        while (owed >= 1) {
          owed--;
          const a = rnd(0, 6.283), c = Math.cos(a), s = Math.sin(a), r = rnd(4, 15), v = rnd(16, 40) * (0.4 + push);
          const [b, spec] = kind === "ground" ? [soil, DUST] : [white, kind === "water" ? SPRAY : SMOKE];
          b.spawn(at.x + c * r, ground + rnd(2, 4.5), at.z + s * r, c * v, kind === "water" ? rnd(3, 10) : rnd(2, 6), s * v, spec);
        }
      } else owed = 0;
      light(soil, SOIL, 0);
      light(white, WHITE, 0.7);
      soil.update(dt, camera);
      white.update(dt, camera);
      soil.mesh.visible = (soil.mesh.geometry as unknown as { instanceCount: number }).instanceCount > 0;
      white.mesh.visible = (white.mesh.geometry as unknown as { instanceCount: number }).instanceCount > 0;
    },
    /** One wheel or strut meeting the ground at `p`, the ship moving at `v`. */
    touch(p: Vector3, v: Vector3, sink: number, kind: GroundKind) {
      const n = Math.round(6 + Math.min(14, sink * 4)), fast = Math.hypot(v.x, v.z);
      const [b, spec] = kind === "ground" ? [soil, DUST] : [white, fast > 15 ? TYRE : SMOKE];
      for (let i = 0; i < n; i++) {
        // Smoke is dragged along by the wheel at first, then left behind.
        const k = rnd(0.12, 0.6), a = rnd(0, 6.283), o = rnd(1, 4 + sink * 1.5);
        b.spawn(p.x + rnd(-0.6, 0.6), p.y + rnd(1, 2.2), p.z + rnd(-0.6, 0.6), v.x * k + Math.cos(a) * o, rnd(1.6, 4.5), v.z * k + Math.sin(a) * o, spec);
      }
    },
    waterImpact(at: Vector3) {
      for (let i = 0; i < 7; i++) {
        const a = (i + Math.random()) * Math.PI * 2 / 7;
        white.spawn(at.x, at.y + .18, at.z, Math.cos(a) * 2.1, rnd(2.2, 5.8), Math.sin(a) * 2.1, SMALL_SPLASH);
      }
    },
    splash(at: Vector3, v: Vector3, sink: number) {
      // Bobbing on the swell touches the water again and again: that is no splash.
      const force = Math.min(1, (sink - 0.6) * 0.16 + (Math.hypot(v.x, v.z) - 6) * 0.012);
      if (force <= 0.02) return;
      const n = Math.round(30 + 180 * force), up = 5 + 20 * force;
      for (let i = 0; i < n; i++) {
        const a = rnd(0, 6.283), r = rnd(3, 13), o = rnd(3, 11);
        white.spawn(at.x + Math.cos(a) * r, 0.5, at.z + Math.sin(a) * r * 2, v.x * 0.35 + Math.cos(a) * o, rnd(0.35, 1) * up, v.z * 0.35 + Math.sin(a) * o, CROWN);
      }
      disc.matrixWorld.setPosition(at.x, CLEAR, at.z);
      uniforms.uAge.value = 0;
      uniforms.uHit.value = force;
    },
    clear() {
      soil.clear();
      white.clear();
      jet = 0;
      uniforms.uAge.value = 99;
      disc.visible = false;
    },
    dispose() {
      plane.dispose();
      (disc.material as ShaderMaterial).dispose();
      for (const b of [soil, white]) (b.mesh.geometry.dispose(), (b.mesh.material as ShaderMaterial).dispose());
    },
  };
}
