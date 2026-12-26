import { BufferAttribute, BufferGeometry } from "three";
import { Kit } from "./buildings";
import { CITY_FRAGMENT, CITY_VERTEX } from "./glsl";

/**
 * What hangs on the houses: water tanks, fire escapes, stoops, awnings, pavement sheds. One small mesh each, whose
 * corners are an anchor in the piece's own box (x −½..½ along the wall, y 0..1 up, z 0..1 out from it) plus an
 * offset in metres, so a wide one keeps the same thin rails.
 */
type V3 = readonly [number, number, number];
/** Surface kinds; Lattice: a fire escape's bars, drawn as coverage. */
const enum M { Paint = 0, Wood = 1, Stone = 2, Dark = 3, Cloth = 4, Rail = 5, Grate = 6, Ladder = 7, Ply = 8 }

class Pieces {
  a: number[] = [];
  o: number[] = [];
  n: number[] = [];
  m: number[] = [];
  i: number[] = [];
  /** `uv` in metres where it matters; storey: only drawn if the piece has that many. */
  quad(p: readonly (readonly [V3, V3])[], n: V3, mat: M, storey = 0) {
    const k = this.a.length / 3;
    for (const [a, o] of p) this.a.push(...a), this.o.push(...o), this.n.push(...n), this.m.push(mat, storey);
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  tri(p: readonly (readonly [V3, V3])[], n: V3, mat: M) {
    const k = this.a.length / 3;
    for (const [a, o] of p) this.a.push(...a), this.o.push(...o), this.n.push(...n), this.m.push(mat, 0);
    this.i.push(k, k + 1, k + 2);
  }
  /** A box between two corners, each an anchor with an offset. */
  box(a: V3, ao: V3, b: V3, bo: V3, mat: M, storey = 0) {
    const c = (x: number, y: number, z: number): readonly [V3, V3] => [[x ? b[0] : a[0], y ? b[1] : a[1], z ? b[2] : a[2]], [x ? bo[0] : ao[0], y ? bo[1] : ao[1], z ? bo[2] : ao[2]]];
    this.quad([c(1, 0, 1), c(1, 0, 0), c(1, 1, 0), c(1, 1, 1)], [1, 0, 0], mat, storey);
    this.quad([c(0, 0, 0), c(0, 0, 1), c(0, 1, 1), c(0, 1, 0)], [-1, 0, 0], mat, storey);
    this.quad([c(0, 0, 1), c(1, 0, 1), c(1, 1, 1), c(0, 1, 1)], [0, 0, 1], mat, storey);
    this.quad([c(1, 0, 0), c(0, 0, 0), c(0, 1, 0), c(1, 1, 0)], [0, 0, -1], mat, storey);
    this.quad([c(0, 1, 1), c(1, 1, 1), c(1, 1, 0), c(0, 1, 0)], [0, 1, 0], mat, storey);
    this.quad([c(0, 0, 0), c(1, 0, 0), c(1, 0, 1), c(0, 0, 1)], [0, -1, 0], mat, storey);
  }
  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.a), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute("aOff", new BufferAttribute(new Float32Array(this.o), 3));
    g.setAttribute("aMat", new BufferAttribute(new Float32Array(this.m), 2));
    g.setIndex(this.i);
    return g;
  }
}
const O: V3 = [0, 0, 0];
/** Storeys a fire escape's mesh has; the piece says how many it shows. */
export const STOREYS = 5;

/** Index ranges [start, count] of a water tank. */
export const TANK_LOD = { near: [0, 0] as [number, number], far: [0, 0] as [number, number] };

export function kitGeometry(kind: Kit): BufferGeometry {
  const p = new Pieces();
  if (kind === Kit.Tank) {
    // A cedar barrel 3.6 m high with its hoops, a flat cone on top, steel legs. Centred: z runs −½..½ too.
    const barrel = (N: number) => {
      const at = (k: number, r: number): V3 => [Math.cos((k / N) * 6.28319) * r, 1, Math.sin((k / N) * 6.28319) * r];
      for (let k = 0; k < N; k++) {
        const a = at(k + 1, 0.5), b = at(k, 0.5), a1 = at(k + 1, 0.47), b1 = at(k, 0.47), th = ((k + 0.5) / N) * 6.28319, c = Math.cos(th), s = Math.sin(th);
        p.quad([[a, [0, -4.5, 0]], [b, [0, -4.5, 0]], [b1, [0, -0.95, 0]], [a1, [0, -0.95, 0]]], [c, 0, s], M.Wood);
        p.tri([[at(k + 1, 0.53), [0, -1, 0]], [at(k, 0.53), [0, -1, 0]], [[0, 1, 0], O]], [c * 0.42, 0.9, s * 0.42], M.Dark);
      }
    };
    // From 700 m off, where a leg is 0.4 pixels wide: a barrel of six staves on two crossed boards, 16 triangles for 108.
    barrel(6);
    for (const [x, z] of [[0.18, 0], [0, 0.18]]) p.quad([[[-x, 0, -z], [0, -0.3, 0]], [[x, 0, z], [0, -0.3, 0]], [[x, 1, z], [0, -4.5, 0]], [[-x, 1, -z], [0, -4.5, 0]]], [z ? 1 : 0, 0, x ? 1 : 0], M.Dark);
    TANK_LOD.far = [0, p.i.length];
    barrel(12);
    for (const x of [-0.36, 0.36]) for (const z of [-0.36, 0.36]) p.box([x, 0, z], [-0.09, -0.3, -0.09], [x, 1, z], [0.09, -4.5, 0.09], M.Dark);
    p.box([-0.48, 1, -0.48], [0, -4.75, 0], [0.48, 1, 0.48], [0, -4.5, 0], M.Dark);
    TANK_LOD.near = [TANK_LOD.far[1], p.i.length - TANK_LOD.far[1]];
  } else if (kind === Kit.Escape) {
    for (let f = 0; f < STOREYS; f++) {
      const y = (o: number): number => f + o; // storeys; the shader turns them into metres
      const q = (x: number, dy: number, z: number, ox = 0, oz = 0): readonly [V3, V3] => [[x, y(0), z], [ox, dy, oz]];
      p.quad([q(-0.5, 0, 1), q(0.5, 0, 1), q(0.5, 0, 0), q(-0.5, 0, 0)], [0, 1, 0], M.Grate, f);
      p.quad([q(-0.5, 0, 1), q(0.5, 0, 1), q(0.5, 1, 1), q(-0.5, 1, 1)], [0, 0, 1], M.Rail, f);
      for (const x of [-0.5, 0.5]) p.quad([q(x, 0, 0), q(x, 0, 1), q(x, 1, 1), q(x, 1, 0)], [x * 2, 0, 0], M.Rail, f);
      // Steep stairs up to the next landing.
      if (f + 1 < STOREYS) p.quad([q(-0.38, 0, 0.35), q(-0.38, 0, 0.9), [[0.3, y(1), 0.9], O], [[0.3, y(1), 0.35], O]], [-0.7, 0.7, 0], M.Ladder, f + 1);
    }
  } else if (kind === Kit.Stoop) {
    const N = 8;
    for (let k = 0; k < N; k++) p.box([-0.5, 0, 0], [0.16, -0.5, 0], [0.5, (k + 1) / N, 1 - k / N], [-0.16, 0, 0], M.Stone);
    for (const s of [-1, 1]) {
      // Cheek walls with the slope of the stairs, and an iron rail.
      const x0 = s * 0.5, i = -s * 0.17, top = 0.28;
      p.quad([[[x0, 0, 0], [0, -0.5, 0]], [[x0, 0, 1], [0, -0.5, 0.15]], [[x0, 0, 1], [0, 0.45, 0.15]], [[x0, 1, 0], [0, top, 0]]], [s, 0, 0], M.Stone);
      p.quad([[[x0, 0, 0], [i, -0.5, 0]], [[x0, 0, 1], [i, -0.5, 0.15]], [[x0, 0, 1], [i, 0.45, 0.15]], [[x0, 1, 0], [i, top, 0]]], [-s, 0, 0], M.Stone);
      p.quad([[[x0, 0, 1], [0, 0.45, 0.15]], [[x0, 0, 1], [i, 0.45, 0.15]], [[x0, 1, 0], [i, top, 0]], [[x0, 1, 0], [0, top, 0]]], [0, 0.8, 0.6], M.Stone);
      p.quad([[[x0, 0, 1], [0, -0.5, 0.15]], [[x0, 0, 1], [i, -0.5, 0.15]], [[x0, 0, 1], [i, 0.45, 0.15]], [[x0, 0, 1], [0, 0.45, 0.15]]], [0, 0, 1], M.Stone);
      p.box([x0, 0, 1], [i * 0.5 - 0.03, 1.25, 0.1], [x0, 1, 0], [i * 0.5 + 0.03, 1.15, 0], M.Dark);
    }
  } else if (kind === Kit.Awning) {
    p.quad([[[-0.5, 0, 1], O], [[0.5, 0, 1], O], [[0.5, 1, 0], O], [[-0.5, 1, 0], O]], [0, 0.8, 0.6], M.Cloth);
    p.quad([[[-0.5, 0, 1], [0, -0.28, 0]], [[0.5, 0, 1], [0, -0.28, 0]], [[0.5, 0, 1], O], [[-0.5, 0, 1], O]], [0, 0, 1], M.Cloth);
    for (const x of [-0.5, 0.5]) p.quad([[[x, 0, 0], O], [[x, 0, 1], O], [[x, 0.02, 1], O], [[x, 1, 0], O]], [x * 2, 0, 0], M.Cloth);
  } else {
    // Pavement shed: a plank deck on pipes, plywood boards round its edge.
    p.box([-0.5, 1, 0], [0, -0.3, 0.05], [0.5, 1, 1], [0, 0, 0], M.Wood);
    p.quad([[[-0.5, 1, 1], [0, -0.3, 0.02]], [[0.5, 1, 1], [0, -0.3, 0.02]], [[0.5, 1, 1], [0, 0.9, 0.02]], [[-0.5, 1, 1], [0, 0.9, 0.02]]], [0, 0, 1], M.Ply);
    for (const x of [-0.5, 0.5]) p.quad([[[x, 1, 0], [0, -0.3, 0]], [[x, 1, 1], [0, -0.3, 0]], [[x, 1, 1], [0, 0.9, 0]], [[x, 1, 0], [0, 0.9, 0]]], [x * 2, 0, 0], M.Ply);
    for (let k = 0; k <= 5; k++) for (const z of [0.06, 0.97]) p.box([-0.49 + k * 0.196, 0, z], [-0.04, -0.3, -0.04], [-0.49 + k * 0.196, 1, z], [0.04, -0.3, 0.04], M.Dark);
    p.box([-0.5, 0.45, 0.97], [0, 0, -0.03], [0.5, 0.45, 0.97], [0, 0.06, 0.03], M.Dark);
  }
  return p.geometry();
}

export const KIT_VERTEX = /* glsl */ `
${CITY_VERTEX}
attribute vec3 aOff;
attribute vec2 aMat;  // surface, storey
attribute vec4 aPos;  // x, y, z, angle
attribute vec4 aSize; // along, up, out, storeys
attribute vec4 aTint; // colour, canyon
varying vec3 vWp;
varying vec3 vN;
varying vec3 vL;
flat varying vec4 vTint;
flat varying float vMat;
void main() {
  // The integral part counts floors; damaged pieces compress their fixed trim by the same factor as the body.
  float storeys = floor(aSize.w), squeeze = 1.0 - 2.0 * fract(aSize.w);
  vec3 l = position * aSize.xyz + aOff * vec3(1.0,squeeze,1.0), n = normal;
  #ifdef LATTICE
    l.y = position.y * aSize.y / storeys + aOff.y*squeeze;
    if (aMat.y > storeys - 0.5) l = vec3(0.0);
    vL = vec3(abs(n.x) > 0.8 ? l.z : l.x, aOff.y, l.z);
    if (aMat.x > 6.5) vL = vec3(l.z / aSize.z, fract(position.y) + step(0.5, position.x) , 0.0) * vec3(1.0, aSize.y / storeys, 1.0);
  #else
    vL = vec3(abs(n.x) > 0.8 ? l.z : l.x, l.y, l.z);
  #endif
  vMat = aMat.x;
  vTint = aTint;
  float c = cos(aPos.w), s = sin(aPos.w);
  vWp = vec3(aPos.x + l.x * c + l.z * s, aPos.y + l.y, aPos.z - l.x * s + l.z * c);
  vN = vec3(n.x * c + n.z * s, n.y, -n.x * s + n.z * c);
  gl_Position = cityClip(vWp);
}
`;
export const KIT_FRAGMENT = /* glsl */ `
${CITY_FRAGMENT}
varying vec3 vWp;
varying vec3 vN;
varying vec3 vL;
flat varying vec4 vTint;
flat varying float vMat;
void main() {
  vec3 v = normalize(vWp - cameraPosition), n = normalize(vN), a = vTint.rgb;
  if (dot(n, v) > 0.0) n = -n;
  float px = max(length(fwidth(vL.xy)) * 0.7, 1e-4), sun = eSun(vWp), ao = mix(0.6, 1.0, smoothstep(-0.8, 0.8, n.y)) * mix(0.55, 1.0, smoothstep(0.0, vTint.a, vWp.y)), k = 1.0;
  #ifdef LATTICE
    // Bars as coverage: a rail thins out with distance instead of breaking into dashes.
    if (vMat < 5.5) k = max(max(line(vL.y, 0.98, 0.03, px), line(vL.y, 0.1, 0.025, px)), pulse(vL.x / 0.14, 0.0, 0.16, px / 0.14));
    else if (vMat < 6.5) k = max(pulse(vL.x / 0.06, 0.0, 0.55, px / 0.06), pulse(vL.z / 0.6, 0.0, 0.08, px / 0.6));
    else k = max(step(abs(abs(vL.x - 0.625) - 0.26), 0.02), pulse(vL.y / 0.26, 0.0, 0.3, px / 0.26));
    k *= 1.0 - smoothstep(300.0, 370.0, distance(vWp, cameraPosition));
    if (k < 0.02) discard;
  #else
    if (vMat > 0.5 && vMat < 1.5) {
      a *= (0.8 + 0.4 * h11(floor(vL.x / 0.14) + vTint.r * 900.0) * (1.0 - smoothstep(0.05, 0.2, px))) * (1.0 - 0.3 * smoothstep(0.4, 0.8, fnoise(vWp.xz * 2.0 + vWp.y * 0.2, px * 2.0)));
      a = mix(a, vec3(0.05), 0.7 * pulse(vL.y / 0.62, 0.0, 0.07, px / 0.62));
    } else if (vMat < 2.5 && vMat > 1.5) a *= 0.85 + 0.3 * fnoise(vWp.xz * 3.0 + vWp.y * 2.0, px * 3.0);
    else if (vMat < 3.5 && vMat > 2.5) a = vec3(0.05, 0.047, 0.045);
    else if (vMat < 4.5 && vMat > 3.5) { a *= mix(1.0, 0.75 + 0.5 * pulse(vL.x / 0.6, 0.0, 0.5, px / 0.6), step(0.2, a.r)); ao = max(ao, 0.7); }
    else if (vMat > 7.5) a = mix(vec3(0.04, 0.11, 0.075), vec3(0.03, 0.08, 0.16), step(0.5, h11(vTint.a * 7.0 + floor(vWp.x / 90.0)))) * (1.0 - 0.4 * pulse(vL.x / 1.22, 0.0, 0.015, px / 1.22));
  #endif
  vec3 col = a * lit(n, vWp, ao, sun);
  gl_FragColor = vec4(eAerial(max(col, 0.0), vWp), k);
}
`;
