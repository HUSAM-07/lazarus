// The rig in the sculpting script: posing it, skin weights, and undoing a pose.
import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import { BIND, BONES, BONE_INDEX } from "../../src/person/rig.ts";
export const B = BONE_INDEX;
/** World matrices for a pose {bone: [x, y, z] Euler}, pelvis moved by `at`. */
export function solve(pose, at = [0, 0, 0]) {
  const out = [];
  for (const [name, parent, x, y, z] of BONES) {
    const p = parent ? BONES[B[parent]] : null, e = pose[name] ?? [0, 0, 0];
    const l = new Matrix4().compose(new Vector3(x - (p ? p[2] : -at[0]), y - (p ? p[3] : -at[1]), z - (p ? p[4] : -at[2])), new Quaternion().setFromEuler(new Euler(...e)), new Vector3(1, 1, 1));
    out.push(p ? out[B[parent]].clone().multiply(l) : l);
  }
  return out;
}
export const BIND_WORLD = solve(BIND), BIND_INV = BIND_WORLD.map((m) => m.clone().invert());
/** Mix of two poses. */
export const blendPose = (a, b, t) => Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k, [0, 1, 2].map((i) => (a[k]?.[i] ?? 0) * (1 - t) + (b[k]?.[i] ?? 0) * t)]));
/** Blended bone matrix of a vertex (12 numbers, row major 3×4), from skinning matrices. */
export function blended(skin, idx, wgt, v, out) {
  out.fill(0);
  for (let k = 0; k < 4; k++) {
    const w = wgt[v * 4 + k];
    if (!w) continue;
    const e = skin[idx[v * 4 + k]].elements;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) out[r * 4 + c] += w * e[c * 4 + r];
  }
}
export const skinMatrices = (world) => world.map((m, i) => m.clone().multiply(BIND_INV[i]));
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const v = new Vector3();
/** Weights in the bind pose: hats along the spine, and joints that hand over through their half-bend bones. `part`: "body" | "head" | "hand" | "boot". Returns [[bone, w]…] (≤ 4). */
export function weigh(x, y, z, part) {
  const c = x < 0 ? "L" : "R", s = x < 0 ? -1 : 1, w = {};
  const add = (n, k) => k > 1e-3 && (w[n] = (w[n] ?? 0) + k);
  const local = (n) => v.set(x, y, z).applyMatrix4(BIND_INV[B[n]]);
  if (part === "head") {
    const h = smooth(1.535, 1.6, y + (z > 0 ? -0.02 : 0.0) * smooth(0, 0.05, z)), n = smooth(1.44, 1.52, y);
    add("head", h); add("neck", (1 - h) * n); add("chest", (1 - h) * (1 - n));
  } else if (part === "boot") {
    local(`ankle${c}`);
    const t = smooth(-0.115, -0.165, v.z);
    add(`toe${c}`, t); add(`ankle${c}`, 1 - t);
  } else {
    // How far out along the arm / down the leg.
    const a = local(`shoulder${c}`).clone(), arm = part === "hand" ? 1 : smooth(-0.045, 0.07, -a.y + (s * a.x < 0 ? s * a.x * 0.9 : 0)) * (y > 0.9 || a.x * s > -0.09 ? 1 : 0);
    // Past the inside of the sleeve is the side of the chest: it stays when the arm swings.
    const inner = part === "hand" ? 1 : smooth(-0.125, -0.072, s * a.x);
    const onArm = arm > 0 && Math.hypot(a.x, a.z) < 0.16 ? arm * inner : 0;
    if (onArm > 0) {
      const e = local(`elbow${c}`).clone(), t = -a.y;
      const top = 1 - smooth(0.02, 0.2, t), lo = smooth(0.0, 0.065, t - 0.3), hi = 1 - smooth(-0.065, 0.0, t - 0.3);
      const tw = smooth(0.05, 0.16, -e.y), wr = part === "hand" ? smooth(0.245, 0.275, -e.y) : smooth(0.225, 0.262, -e.y);
      add(`armTop${c}`, onArm * hi * top); add(`shoulder${c}`, onArm * hi * (1 - top)); add(`elbowHalf${c}`, onArm * (1 - hi - lo));
      add(`elbow${c}`, onArm * lo * (1 - tw)); add(`foreTwist${c}`, onArm * lo * tw * (1 - wr)); add(`wrist${c}`, onArm * lo * wr);
    }
    const rest = 1 - onArm;
    if (rest > 0) {
      const l = local(`hip${c}`).clone(), down = -l.y - (l.z > 0 ? 0.035 : -0.005) * smooth(0, 0.09, Math.abs(l.z)), leg = smooth(-0.06, 0.085, down);
      if (leg > 0) {
        const t = -l.y - 0.43, hi = 1 - smooth(-0.085, 0.0, t), lo = smooth(0.0, 0.085, t);
        // Across the crotch the two legs share.
        const mid = smooth(0.03, 0.0, Math.abs(x)) * 0.5, o = c === "L" ? "R" : "L";
        add(`hip${c}`, rest * leg * hi * (1 - mid)); add(`hip${o}`, rest * leg * hi * mid);
        add(`kneeHalf${c}`, rest * leg * (1 - hi - lo)); add(`knee${c}`, rest * leg * lo);
      }
      const r = rest * (1 - leg), ch = smooth(1.13, 1.32, y), pe = 1 - smooth(0.99, 1.13, y), cl = 0.55 * smooth(0.05, 0.15, Math.abs(x)) * smooth(1.33, 1.46, y);
      add("pelvis", r * pe); add("spine", r * (1 - pe - ch)); add("chest", r * ch * (1 - cl)); add(`clav${c}`, r * ch * cl);
    }
  }
  const l = Object.entries(w).map(([n, k]) => [B[n], k]).sort((p, q) => q[1] - p[1]).slice(0, 4), sum = l.reduce((q, e) => q + e[1], 0);
  return l.map(([b, k]) => [b, k / sum]);
}
export function weights(pos, part) {
  const n = pos.length / 3, idx = new Uint8Array(n * 4), wgt = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) weigh(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], typeof part === "string" ? part : part(i)).forEach(([b, w], k) => ((idx[i * 4 + k] = b), (wgt[i * 4 + k] = w)));
  return { idx, wgt };
}
