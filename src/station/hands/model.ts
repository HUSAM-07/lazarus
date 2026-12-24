import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import type { HandShape } from "../interact";

/**
 * The hand as numbers: where its joints are, how each one turns, the shapes it makes,
 * and how far each finger can close before it meets what it is closing on.
 *
 * Everything is worked out for a right hand in the wrist bone's frame (src/person/rig.ts):
 * metres, fingers down −y, palm towards −x, thumb towards −z. A left hand is its mirror in x.
 * No rendering and no DOM here: scripts/hands-test.mjs runs it in Node.
 */

export const FINGERS = ["thb", "idx", "mid", "rng", "lit"] as const;
/** Knuckle, middle joint, last joint, tip (mm; the sculpt's own numbers, scripts/person/hand.mjs). */
const JOINTS: Record<string, number[][]> = {
  thb: [[-9, -22, -27], [-17, -62, -47.5], [-20.5, -93, -58], [-22, -119, -63.5]],
  idx: [[1.5, -89, -25.5], [0.5, -132, -28.5], [-1.5, -157, -29.6], [-3.5, -180, -30]],
  mid: [[3, -92, -3.5], [2.4, -138, -3.8], [0, -167, -3.8], [-2.5, -191, -3.6]],
  rng: [[2, -87, 16.5], [1.4, -129.5, 19], [-1, -156.5, 20.2], [-3.5, -180, 20.8]],
  lit: [[-0.5, -78, 34], [-1.5, -110.5, 39.5], [-3.5, -130, 42.2], [-5.5, -150, 44.4]],
};
const RADII: Record<string, number[]> = { thb: [13.5, 11.2, 9.9, 7.4], idx: [10.4, 9.0, 7.9, 6.4], mid: [10.6, 9.2, 8.1, 6.6], rng: [10.0, 8.6, 7.6, 6.2], lit: [8.8, 7.4, 6.6, 5.4] };
const J = FINGERS.map((f) => JOINTS[f].map((p) => new Vector3(p[0], p[1], p[2]).multiplyScalar(0.001)));
const R = FINGERS.map((f) => RADII[f].map((r) => r * 0.001));
/**
 * The skin of the first-person hand as sculpted (scripts/hands/measure.py prints this; mm): for each finger, each phalanx,
 * at SEG_AT along it, how far the skin is from the bone on the palm's side and on the back. Pads are fuller than backs,
 * so a finger is not a round tube: fingers close until THIS skin lies on a thing.
 */
const SKIN = [[[[14.81,12.55],[14.07,11.52],[11.23,11.26]],[[10.91,10.27],[11.04,9.56],[9.88,9.89]],[[9.9,10.02],[9.7,9.06],[6.91,6.37]]],[[[10.14,9.36],[10.21,8.76],[9.01,9.01]],[[8.89,8.16],[8.95,7.48],[7.89,7.86]],[[8.04,7.9],[7.98,7.07],[5.99,5.44]]],[[[10.33,9.55],[10.4,8.96],[9.21,9.22]],[[9.06,8.35],[9.15,7.68],[8.09,8.06]],[[8.23,8.11],[8.18,7.27],[6.16,5.61]]],[[[9.75,8.96],[9.8,8.37],[8.6,8.62]],[[8.51,7.78],[8.6,7.14],[7.59,7.56]],[[7.75,7.6],[7.71,6.78],[5.76,5.2]]],[[[9.56,8.04],[8.6,7.16],[7.41,7.41]],[[7.45,6.65],[7.51,6.07],[6.59,6.55]],[[6.82,6.58],[6.79,5.81],[5.07,4.48]]]];
/** How far a pad gives where it presses (m). */
export const PRESS = 0.0005;
/** The thumb's joints are hinges across it: its own axis, not the hand's. Its nail looks along BACK. */
const T_BACK = new Vector3(0.55, 0.12, -0.83).normalize();
const T_HINGE = new Vector3().subVectors(J[0][2], J[0][1]).normalize().cross(T_BACK.clone().negate()).normalize();
export const PALM = new Vector3(-0.013, -0.058, 0.002);

/**
 * A hand's pose: five numbers a finger.
 *   fingers: [knuckle bend, spread (+ towards the thumb), middle joint, last joint, –]
 *   thumb:   [base x, base y, base z (Euler, rad), middle joint, last joint]
 */
export type Pose = Float32Array;
export const pose = (v?: ArrayLike<number>): Pose => {
  const p = new Float32Array(25);
  if (v) p.set(v);
  return p;
};
const fingers = (t: number[], i: number[], m: number[], r: number[], l: number[]) => pose([...t, ...i, 0, ...m, 0, ...r, 0, ...l, 0]);
const T_REST = [0.1, -0.08, -0.22, 0.18, 0.25];
/** Nothing asked of it: fingers curl more towards the little one (the cascade of a hand at rest). */
export const RELAXED = fingers(T_REST, [0.42, 0, 0.55, 0.26], [0.5, 0, 0.64, 0.3], [0.58, 0, 0.72, 0.33], [0.66, 0, 0.8, 0.36]);
/** In weightlessness a resting hand is a little more open than on Earth (NASA's neutral body posture). */
export const FLOATING = fingers([0.02, -0.1, -0.16, 0.12, 0.16], [0.3, 0.03, 0.42, 0.2], [0.36, 0, 0.5, 0.24], [0.42, -0.02, 0.56, 0.27], [0.48, -0.06, 0.62, 0.3]);
/** How far joints go (rad): knuckle, middle, last. */
export const LIMIT = { knuckle: [-0.3, 1.57], middle: [0, 1.85], last: [-0.08, 1.3], thumb: [[-0.6, 1.2], [-1.0, 0.7], [-1.1, 0.5], [-0.1, 0.95], [-0.2, 1.25]] } as const;

// ------------------------------------------------------------------ where the joints are for a pose

const Q = [new Quaternion(), new Quaternion(), new Quaternion()], E = new Euler(), V = new Vector3(), ZAXIS = new Vector3(0, 0, 1);
/** Local rotations of a finger's three bones (right hand). */
export function boneQuats(p: Pose, f: number, out: Quaternion[] = Q) {
  const o = f * 5;
  if (f === 0) {
    out[0].setFromEuler(E.set(p[0], p[1], p[2], "XYZ"));
    out[1].setFromAxisAngle(T_HINGE, p[3]);
    out[2].setFromAxisAngle(T_HINGE, p[4]);
  } else {
    out[0].setFromEuler(E.set(p[o + 1], 0, -p[o], "XYZ"));
    out[1].setFromAxisAngle(ZAXIS, -p[o + 2]);
    out[2].setFromAxisAngle(ZAXIS, -p[o + 3]);
  }
  return out;
}
const QA = new Quaternion(), CH = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
/** The rotations of the three phalanges that the last call of `chain` found. */
const TURNED = [new Quaternion(), new Quaternion(), new Quaternion()];
/** The four points of a finger (three joints and the tip) for a pose; `rot` gets the last bone's rotation. */
export function chain(p: Pose, f: number, out: Vector3[] = CH, rot?: Quaternion) {
  const q = boneQuats(p, f), j = J[f];
  out[0].copy(j[0]);
  QA.copy(q[0]);
  TURNED[0].copy(QA);
  out[1].subVectors(j[1], j[0]).applyQuaternion(QA).add(out[0]);
  QA.multiply(q[1]);
  TURNED[1].copy(QA);
  out[2].subVectors(j[2], j[1]).applyQuaternion(QA).add(out[1]);
  QA.multiply(q[2]);
  TURNED[2].copy(QA);
  out[3].subVectors(j[3], j[2]).applyQuaternion(QA).add(out[2]);
  rot?.copy(QA);
  return out;
}
const PADQ = new Quaternion(), PADC = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
/** The middle of a fingertip's pad (on the skin), and which way it faces. */
export function pad(p: Pose, f: number, out: Vector3, facing?: Vector3) {
  const c = chain(p, f, PADC, PADQ), n = V;
  if (f === 0) n.copy(T_BACK).negate();
  else n.set(-1, 0, 0);
  n.applyQuaternion(PADQ);
  out.lerpVectors(c[2], c[3], 0.62).addScaledVector(n, SKIN[f][2][1][0] * 0.001 - PRESS);
  facing?.copy(n);
  return out;
}

// ------------------------------------------------------------------ closing on something

export type Field = (p: Vector3) => number;
const STEPS = 10, SEG_AT = [0.3, 0.62, 0.96], C0 = [new Vector3(), new Vector3(), new Vector3(), new Vector3()], S = new Vector3(), N = new Vector3();
/**
 * The least clearance of a finger from phalanx `from` to its tip (skin to the field). `c` must be what `chain` has just
 * returned: the phalanges' rotations are taken from that call. Each place is a ball that reaches the sculpted skin on
 * the palm's side and on the back (SKIN).
 */
function clearance(c: Vector3[], f: number, from: number, field: Field, to = 2) {
  let least = Infinity;
  for (let seg = from; seg <= to; seg++) {
    if (f === 0) N.copy(T_BACK).negate();
    else N.set(-1, 0, 0);
    N.applyQuaternion(TURNED[seg]);
    for (let k = 0; k < 3; k++) {
      const sk = SKIN[f][seg][k];
      S.lerpVectors(c[seg], c[seg + 1], SEG_AT[k]).addScaledVector(N, (sk[0] - sk[1]) * 0.0005);
      least = Math.min(least, field(S) - (sk[0] + sk[1]) * 0.0005);
    }
  }
  return least;
}
/**
 * Close a hand from `open` towards `shut` until each phalanx meets the field (a signed distance in this
 * hand's frame). Joint by joint from the knuckle out, as a hand wraps: the knuckle turns until anything
 * beyond it touches, then the next joint, then the last. `press`: how far the skin gives (m).
 * Returns a bit set: the fingers that found something.
 */
export function close(open: Pose, shut: Pose, field: Field, out: Pose, press = PRESS, which = 31): number {
  let touched = 0;
  out.set(open);
  // Fingers first; the thumb last, and it may come to rest on them as well as on the thing (as round a thin bar).
  for (const f of [1, 2, 3, 4, 0]) {
    if (!(which & (1 << f))) continue;
    const o = f * 5, given = field;
    if (f === 0 && which & 6) {
      for (const g of [1, 2]) chain(out, g, OWN[g - 1]);
      field = (p) => Math.min(given(p), ownFingers(p));
    }
    // Stages: which of the five numbers move together.
    const stages = f === 0 ? [[0, 1, 2], [3], [4]] : [[0, 1], [2], [3]];
    for (let s = 0; s < 3; s++) {
      const set = (t: number) => {
        for (const k of stages[s]) out[o + k] = open[o + k] + (shut[o + k] - open[o + k]) * t;
      };
      // Walk in from the open side to the first touch (a small thing could be stepped over by halving alone), then halve.
      let lo = 0, hi = -1;
      for (let i = 1; i <= STEPS; i++) {
        set(i / STEPS);
        if (clearance(chain(out, f, C0), f, s, field) < -press) { hi = i / STEPS; break; }
        lo = i / STEPS;
      }
      if (hi < 0) continue;
      for (let i = 0; i < 7; i++) {
        const mid = (lo + hi) / 2;
        set(mid);
        if (clearance(chain(out, f, C0), f, s, field) >= -press) lo = mid;
        else hi = mid;
      }
      set(lo);
      touched |= 1 << f;
    }
    // (The thumb's pad lies on the thing or, where they are in the way, on the fingers round it.)
    if (f === 0 || touched & (1 << f)) settle(out, f, field, field, press);
    if (f === 0 && Math.abs(field(pad(out, 0, SP))) > 0.001) seatThumb(out, shut, field, press);
    field = given;
  }
  return touched;
}
const SN = new Vector3(), TRY = pose();
/**
 * The thumb came to rest against something on its way and its pad is in the air (round a thin bar it meets the side of
 * the index finger first). A real thumb goes round: so every way of holding it is looked at, coarsely, for the one that
 * puts the pad squarely on the thing or on the fingers with nothing inside anything, nearest to what the shape asks;
 * and that one is settled.
 */
function seatThumb(out: Pose, shut: Pose, field: Field, press: number) {
  const L = LIMIT.thumb, at = (k: number, t: number) => L[k][0] + (L[k][1] - L[k][0]) * t;
  const merit = (p: Pose, toShut: number) => {
    const d = field(pad(p, 0, SP, SN)), facing = field(SP.addScaledVector(SN, 0.003)) - d + 0.003; // 0 when the pad faces the surface squarely
    let m = Math.abs(d) + facing + 30 * Math.max(0, -(clearance(chain(p, 0, C0), 0, 1, field) + press));
    for (let k = 0; k < 5; k++) m += toShut * (p[k] - shut[k]) ** 2;
    return m;
  };
  let best = Infinity;
  TRY.set(out);
  const found = [0, 0, 0, 0, 0];
  for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) for (let k = 0; k < 5; k++) for (let m = 0; m < 2; m++) for (let l = 0; l < 2; l++) {
    TRY[0] = at(0, i / 5), TRY[1] = at(1, j / 4), TRY[2] = at(2, k / 4), TRY[3] = at(3, 0.3 + m * 0.6), TRY[4] = at(4, 0.2 + l * 0.4);
    const c = merit(TRY, 0.002);
    if (c < best) { best = c; for (let q = 0; q < 5; q++) found[q] = TRY[q]; }
  }
  for (let q = 0; q < 5; q++) TRY[q] = found[q];
  settle(TRY, 0, field, field, press);
  if (merit(TRY, 0) < merit(out, 0)) for (let q = 0; q < 5; q++) out[q] = TRY[q];
}
const OWN = [0, 1].map(() => [new Vector3(), new Vector3(), new Vector3(), new Vector3()]), OA = new Vector3(), OB = new Vector3();
/** How far a point is from the skin of the index and middle fingers of a pose. */
export function fingersDistance(pose: Pose, p: Vector3) {
  for (const g of [1, 2]) chain(pose, g, OWN[g - 1]);
  return ownFingers(p);
}
function ownFingers(p: Vector3) {
  let least = Infinity;
  for (let g = 0; g < 2; g++) for (let s = 0; s < 3; s++) {
    const a = OWN[g][s], ab = OA.subVectors(OWN[g][s + 1], a), t = Math.max(0, Math.min(1, OB.subVectors(p, a).dot(ab) / ab.lengthSq()));
    least = Math.min(least, OB.addScaledVector(ab, -t).length() - (R[g + 1][s] + (R[g + 1][s + 1] - R[g + 1][s]) * t));
  }
  return least;
}
const SP = new Vector3(), LIM_F = [LIMIT.knuckle, [-0.3, 0.3], LIMIT.middle, LIMIT.last] as const, G1 = [0, 0, 0, 0, 0], G2 = [0, 0, 0, 0, 0], FREE = [0, 0, 0, 0, 0];
/**
 * A finger that has closed on a thing has met it somewhere: with its tip, or the side of a joint. A real finger then
 * settles until the pad itself lies on the thing. So here, by turns: the joints are turned by the least that brings the
 * middle of the pad onto the surface, then by the least that takes every part of the finger out of the thing again; and
 * so on until both hold. `field` is what the pad is to lie on, `solid` everything the finger must stay out of.
 */
function settle(p: Pose, f: number, field: Field, solid: Field, press: number) {
  const o = f * 5, ks = f === 0 ? [0, 1, 2, 3, 4] : [0, 1, 2, 3], n = ks.length;
  // (Spreading is the last thing a finger does; the thumb's first bone is inside the hand, where the ball of the thumb gives way.)
  const weight = f === 0 ? [1, 1, 1, 1, 1] : [1, 0.2, 1, 0.8], lim = ks.map((k) => (f === 0 ? LIMIT.thumb[k] : LIM_F[k]));
  const onPad = () => field(pad(p, f, SP)), room = () => clearance(chain(p, f, C0), f, f === 0 ? 1 : 0, solid) + press;
  const slope = (what: () => number, at: number, g: number[]) => {
    for (let i = 0; i < n; i++) {
      const k = o + ks[i], v = p[k];
      p[k] = v + 0.01;
      g[i] = (what() - at) * 100;
      p[k] = v;
    }
  };
  const dot = (a: number[], b: number[]) => { let v = 0; for (let i = 0; i < n; i++) v += weight[i] * a[i] * b[i]; return v; };
  const turn = (g: number[], by: number) => {
    // A joint at its limit that is asked to go further takes no part: the others do its share.
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const v = p[o + ks[i]], way = by * g[i];
      FREE[i] = (v <= lim[i][0] + 1e-4 && way < 0) || (v >= lim[i][1] - 1e-4 && way > 0) ? 0 : 1;
      sum += FREE[i] * weight[i] * g[i] * g[i];
    }
    if (sum < 1e-9) return;
    for (let i = 0; i < n; i++) {
      const k = o + ks[i], d = Math.max(-0.2, Math.min(0.2, (by * FREE[i] * weight[i] * g[i]) / sum));
      p[k] = Math.max(lim[i][0], Math.min(lim[i][1], p[k] + d));
    }
    // A finger's last joint cannot bend alone: it follows the middle one.
    if (f > 0) p[o + 3] = Math.min(p[o + 3], p[o + 2] * 0.9 + 0.3);
  };
  if (Math.abs(onPad()) > 0.03) return; // nowhere near: nothing to settle on
  // The other fingers stay where they are meanwhile: this one settles beside them, not through them.
  if (f > 0) for (let g = 1; g < 5; g++) if (g !== f) chain(p, g, XA[g]);
  const beside = () => {
    if (f === 0) return 1;
    chain(p, f, XA[f]);
    let least = 1;
    for (let g = 1; g < 5; g++) if (g !== f) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      if (i === 0 && j === 0) continue;
      least = Math.min(least, segments(XA[f][i], XA[f][i + 1], XA[g][j], XA[g][j + 1]) - Math.min(R[f][i], R[f][i + 1]) - Math.min(R[g][j], R[g][j + 1]));
    }
    return least;
  };
  // How far from done: the pad off the surface, and (much worse) anything inside the thing or inside another finger.
  const merit = () => Math.abs(onPad()) + 30 * Math.max(0, -room()) + 30 * Math.max(0, -beside());
  const keep = new Float32Array(5), bestPose = new Float32Array(5);
  let best = merit();
  for (let k = 0; k < 5; k++) bestPose[k] = p[o + k];
  /** A turn is kept only if it helps; if not, half of it is tried, and a quarter. */
  const attempt = (g: number[], by: number) => {
    for (let k = 0; k < 5; k++) keep[k] = p[o + k];
    for (let half = 0; half < 4; half++, by *= 0.5) {
      turn(g, by);
      const m = merit();
      if (m < best) { best = m; for (let k = 0; k < 5; k++) bestPose[k] = p[o + k]; return true; }
      for (let k = 0; k < 5; k++) p[o + k] = keep[k];
    }
    return false;
  };
  for (let it = 0, stuck = 0; it < 20 && best > 0.00015 && stuck < 2; it++) {
    const c = room(), d = onPad();
    if (c < -0.00002) {
      // Out of the thing first.
      slope(room, c, G2);
      if (!attempt(G2, -c)) stuck++;
      continue;
    }
    slope(onPad, d, G1);
    // Where some part of the finger already lies on the thing, the pad comes down by turning about that part:
    // only the turns that leave it where it is.
    if (c < 0.0005) {
      slope(room, c, G2);
      const hh = dot(G2, G2), gh = dot(G1, G2);
      if (hh > 1e-9 && -d * gh < 0) for (let i = 0; i < n; i++) G1[i] -= (gh / hh) * G2[i];
    }
    if (attempt(G1, -d)) stuck = 0;
    else {
      // No such turn: straight at it, and out again next time round.
      slope(onPad, d, G1);
      for (let k = 0; k < 5; k++) keep[k] = p[o + k];
      turn(G1, -d * 0.5);
      const cc = room();
      if (cc < -0.00002) slope(room, cc, G2), turn(G2, -cc);
      const m = merit();
      if (m < best) { best = m; for (let k = 0; k < 5; k++) bestPose[k] = p[o + k]; stuck = 0; }
      else { for (let k = 0; k < 5; k++) p[o + k] = keep[k]; stuck++; }
    }
  }
  for (let k = 0; k < 5; k++) p[o + k] = bestPose[k];
}
/** One finger's least distance, skin to the field (the thumb's from its second bone: the first is inside the hand). */
export const fingerClearance = (p: Pose, f: number, field: Field) => clearance(chain(p, f, C0), f, f === 0 ? 1 : 0, field);
/** The least distance from any phalanx's skin to the field: negative = through it. */
export function deepest(p: Pose, field: Field) {
  let least = Infinity;
  for (let f = 0; f < 5; f++) {
    const c = chain(p, f, C0);
    least = Math.min(least, clearance(c, f, 0, field));
  }
  return least;
}

// ------------------------------------------------------------------ the thumb goes where it is sent

const TP = new Vector3(), TN = new Vector3();
/** Thumb numbers that put its pad on `target`, facing `facing` if given; starts from `seed`. Writes them into `out` (a pose). */
export function aimThumb(target: Vector3, facing: Vector3 | null, out: Pose, seed: ArrayLike<number> = T_REST, avoid?: Field) {
  const L = LIMIT.thumb, x = [seed[0], seed[1], seed[2], seed[3], seed[4]];
  const cost = () => {
    for (let k = 0; k < 5; k++) out[k] = x[k];
    pad(out, 0, TP, TN);
    let c = TP.distanceToSquared(target);
    if (facing) c += 0.00025 * (1 - TN.dot(facing));
    for (let k = 0; k < 5; k++) c += 4e-6 * (x[k] - T_REST[k]) ** 2;
    if (avoid) {
      // Its own bones keep out of the thing (the pad may press on it).
      const ch = chain(out, 0, C0);
      for (let s = 0; s < 3; s++) { const d = clearance(ch, 0, s, avoid, s) + 0.001; if (d < 0) c += d * d * 6; }
    }
    return c;
  };
  let best = cost(), step = 0.35;
  for (let it = 0; it < 26; it++) {
    for (let k = 0; k < 5; k++) for (const d of [step, -step]) {
      const was = x[k];
      x[k] = Math.max(L[k][0], Math.min(L[k][1], was + d));
      const c = cost();
      if (c < best) best = c;
      else x[k] = was;
    }
    step *= 0.78;
  }
  for (let k = 0; k < 5; k++) out[k] = x[k];
  return Math.sqrt(best);
}

// ------------------------------------------------------------------ shapes

interface ShapeDef {
  open: Pose;
  shut: Pose;
  /** Fingers that close on the thing (bits, thumb = 1); the rest keep `open`. */
  active: number;
}
const T_OUT = [-0.2, -0.45, -0.5, 0.1, 0.05]; // the thumb held away from the palm, ready
const SHAPES: Record<HandShape, ShapeDef> = {
  wrap: { open: fingers(T_OUT, [0.0, 0.06, 0.3, 0.15], [0.0, 0, 0.32, 0.15], [0.02, -0.03, 0.34, 0.16], [0.05, -0.08, 0.36, 0.17]), shut: fingers(T_REST, [1.5, 0, 1.8, 1.2], [1.52, 0, 1.8, 1.2], [1.54, 0, 1.8, 1.2], [1.56, 0, 1.8, 1.2]), active: 31 },
  clamp: { open: fingers(T_OUT, [0.5, 0.04, 0.18, 0.06], [0.52, 0, 0.2, 0.06], [0.54, -0.02, 0.2, 0.06], [0.56, -0.05, 0.22, 0.07]), shut: fingers(T_REST, [1.5, 0, 0.55, 0.25], [1.5, 0, 0.6, 0.25], [1.5, 0, 0.62, 0.25], [1.5, 0, 0.65, 0.25]), active: 31 },
  pinch: { open: fingers(T_OUT, [0.45, 0.05, 0.45, 0.2], [1.2, 0, 1.4, 0.65], [1.3, 0, 1.5, 0.7], [1.36, 0, 1.52, 0.7]), shut: fingers(T_REST, [1.1, 0, 1.1, 0.55], [1.2, 0, 1.4, 0.65], [1.3, 0, 1.5, 0.7], [1.36, 0, 1.52, 0.7]), active: 3 },
  pen: { open: fingers(T_OUT, [0.5, 0.03, 0.5, 0.25], [0.75, 0, 0.85, 0.4], [1.2, 0, 1.4, 0.6], [1.3, 0, 1.45, 0.65]), shut: fingers(T_REST, [1.1, 0, 1.1, 0.55], [1.2, 0, 1.3, 0.6], [1.2, 0, 1.4, 0.6], [1.3, 0, 1.45, 0.65]), active: 7 },
  turn: { open: fingers(T_OUT, [0.35, 0.16, 0.5, 0.28], [0.32, 0, 0.5, 0.28], [0.35, -0.14, 0.52, 0.3], [0.6, -0.2, 0.8, 0.4]), shut: fingers(T_REST, [1.1, 0.1, 1.2, 0.7], [1.1, 0, 1.2, 0.7], [1.1, -0.1, 1.2, 0.7], [0.6, -0.2, 0.8, 0.4]), active: 15 },
  press: { open: fingers([0.3, 0.1, -0.1, 0.45, 0.5], [0.22, 0, 0.16, 0.1], [1.25, 0, 1.45, 0.7], [1.32, 0, 1.5, 0.72], [1.38, 0, 1.52, 0.72]), shut: fingers([0.3, 0.1, -0.1, 0.45, 0.5], [0.22, 0, 0.16, 0.1], [1.25, 0, 1.45, 0.7], [1.32, 0, 1.5, 0.72], [1.38, 0, 1.52, 0.72]), active: 0 },
  flat: { open: fingers([-0.1, -0.2, -0.3, 0.05, 0.05], [0.06, 0.08, 0.08, 0.04], [0.05, 0, 0.08, 0.04], [0.06, -0.06, 0.08, 0.04], [0.08, -0.14, 0.1, 0.05]), shut: fingers([-0.1, -0.2, -0.3, 0.05, 0.05], [0.3, 0.08, 0.2, 0.1], [0.3, 0, 0.2, 0.1], [0.3, -0.06, 0.2, 0.1], [0.3, -0.14, 0.2, 0.1]), active: 30 },
};

/** Where a shape holds its thing, in the hand: the point, the hand's direction that goes to the grip's `out`, and to its `axis`. */
export interface Anchor { at: Vector3; out: Vector3; axis: Vector3; /** Any turn about `out` will do: the arm picks. */ spin: boolean; flip: boolean }
const A1 = new Vector3(), A2 = new Vector3(), A3 = new Vector3(), A4 = new Vector3(), TMP = pose();
const KNUCKLES = new Vector3().subVectors(J[4][0], J[1][0]).normalize(); // along the row of knuckles: a bar lies along it

/** A shape for a thing of this radius: the two poses to close between, where the thing sits, and where the thumb is sent. */
export function shapeFor(shape: HandShape, radius: number, a: Anchor = { at: new Vector3(), out: new Vector3(), axis: new Vector3(), spin: false, flip: false }): { open: Pose; shut: Pose; active: number; anchor: Anchor } {
  const d = SHAPES[shape], open = pose(d.open), shut = pose(d.shut);
  a.spin = false;
  a.flip = shape === "wrap" || shape === "clamp" || shape === "pinch";
  if (shape === "wrap") {
    // The bar lies across the roots of the fingers, clear of the palm's skin and of straight fingers.
    a.at.set(-0.0135 - radius, -0.079 + radius * 0.1, 0.003);
    a.out.set(1, 0, 0);
    a.axis.copy(KNUCKLES);
    // The thumb goes round the other way: under the bar on the wrist's side, its pad on the far side beside the index finger.
    const bar: Field = (p) => A3.subVectors(p, a.at).addScaledVector(a.axis, -A3.dot(a.axis)).length() - radius;
    aimThumb(A1.copy(a.at).add(A2.set(-radius - 0.03, radius + 0.03, -0.036)), null, open, T_OUT, bar);
    aimThumb(A1.copy(a.at).add(A2.set(-radius * 0.75, radius * 0.45, -0.036)), null, shut, open, bar);
  } else if (shape === "clamp" || shape === "pinch" || shape === "pen") {
    // Finger pads half-way closed; the thing's middle is `radius` off them, towards the thumb.
    const n = shape === "clamp" ? 2 : 1;
    for (let i = 0; i < 25; i++) TMP[i] = (d.open[i] + d.shut[i]) / 2;
    A1.set(0, 0, 0), A2.set(0, 0, 0);
    for (let f = 1; f <= n; f++) A1.add(pad(TMP, f, A3, A4)), A2.add(A4);
    A1.multiplyScalar(1 / n), A2.normalize();
    a.at.copy(A1).addScaledVector(A2, radius);
    // The thumb is sent through the thing to the fingers' pads: it stops on the thing.
    aimThumb(A1, A3.copy(A2).negate(), shut);
    if (shape === "pen") {
      // The shaft runs from the web of the thumb past the pads; its point is beyond the fingertips. It rests ON the
      // edge of the hand beside the index knuckle (0.6 mm clear of the sculpted skin for a 10 mm pen: scripts/hands/shape.py).
      a.axis.subVectors(a.at, A4.set(0.005, -0.07, -0.0425)).normalize();
      a.out.set(1, 0, 0).addScaledVector(a.axis, -a.axis.x).normalize();
    } else {
      // Squeezed along the line from the fingers' pads to where the thumb waits; the forearm lies behind, across that line.
      // (A pinch is squeezed straight through the pad, where the thumb ends up; a clamp towards where the thumb waits.)
      pad(open, 0, A4);
      if (shape === "clamp") a.axis.subVectors(A4, A1).normalize();
      else a.axis.copy(A2);
      a.at.copy(A1).addScaledVector(A2, radius);
      a.out.copy(a.at).negate();
      a.out.addScaledVector(a.axis, -a.out.dot(a.axis)).normalize();
    }
  } else if (shape === "turn") {
    // Fingertips in a ring: its middle is between the pads of thumb, index and middle finger.
    for (let i = 0; i < 25; i++) TMP[i] = d.open[i] * 0.4 + d.shut[i] * 0.6;
    aimThumb(A1.set(-0.045, -0.12, -0.02), null, TMP);
    a.at.set(0, 0, 0);
    for (let f = 0; f <= 2; f++) a.at.add(pad(TMP, f, A3));
    a.at.multiplyScalar(1 / 3);
    aimThumb(a.at, null, shut);
    a.out.copy(a.at).negate().normalize();
    a.axis.set(1, 0, 0).addScaledVector(a.out, -a.out.x).normalize();
    a.spin = true;
  } else if (shape === "press") {
    // The pad of the index finger, the finger coming down at a slant as on a key.
    pad(open, 1, a.at, A2);
    chain(open, 1, CH);
    A1.subVectors(CH[2], CH[3]).normalize();
    a.out.copy(A2).negate().multiplyScalar(0.75).addScaledVector(A1, 0.66).normalize();
    a.axis.set(0, 0, 1).addScaledVector(a.out, -a.out.z).normalize();
    a.spin = true;
  } else {
    a.at.copy(PALM).add(A1.set(0, -0.03, 0));
    a.out.set(1, 0, 0);
    a.axis.set(0, 0, 1);
    a.spin = true;
  }
  return { open, shut, active: d.active, anchor: a };
}

const MH = new Matrix4(), MW = new Matrix4(), X1 = new Vector3(), Y1 = new Vector3(), Z1 = new Vector3();
/**
 * The wrist's pose that puts a shape's anchor on a grip. `out` and `axis` as the grip gives them (the same frame the
 * result is in); `turn`: the hand turned this far round `out` (rad; π = the other way round a bar). `left`: a left hand.
 * `lean`: then swung this far round the axis (a rail taken from above or below, a switch from the side).
 */
export function wristFor(a: Anchor, at: Vector3, out: Vector3, axis: Vector3 | null, turn: number, left: boolean, pos: Vector3, quat: Quaternion, lean = 0) {
  const m = left ? -1 : 1;
  // Hand side: an orthonormal frame from the anchor's out and axis (mirrored for a left hand).
  X1.set(a.out.x * m, a.out.y, a.out.z);
  Y1.set(a.axis.x * m, a.axis.y, a.axis.z).addScaledVector(X1, -(a.axis.x * a.out.x + a.axis.y * a.out.y + a.axis.z * a.out.z)).normalize();
  Z1.crossVectors(X1, Y1);
  MH.makeBasis(X1, Y1, Z1);
  // Thing side.
  X1.copy(out).normalize();
  if (axis) Y1.copy(axis);
  else Y1.set(0, 1, 0);
  Y1.addScaledVector(X1, -Y1.dot(X1));
  if (Y1.lengthSq() < 1e-6) Y1.set(1, 0, 0).addScaledVector(X1, -X1.x), Y1.lengthSq() < 1e-6 && Y1.set(0, 0, 1);
  Y1.normalize();
  if (turn) Y1.applyAxisAngle(X1, turn);
  // Leaning: the hand comes at the thing from one side of its free direction, round the axis.
  if (lean) X1.applyAxisAngle(Y1, lean);
  Z1.crossVectors(X1, Y1);
  MW.makeBasis(X1, Y1, Z1);
  quat.setFromRotationMatrix(MW.multiply(MH.transpose()));
  pos.set(a.at.x * m, a.at.y, a.at.z).applyQuaternion(quat).negate().add(at);
}

/** Blend poses: out = a + (b − a) · t. */
export function mixPose(a: Pose, b: Pose, t: number, out: Pose) {
  for (let i = 0; i < 25; i++) out[i] = a[i] + (b[i] - a[i]) * t;
  return out;
}
export const FINGER_RADII = R, FINGER_JOINTS = J;
const XA = [0, 1, 2, 3, 4].map(() => [new Vector3(), new Vector3(), new Vector3(), new Vector3()]), XU = new Vector3(), XV = new Vector3(), XW = new Vector3();
/** Two segments' nearest approach. */
function segments(a0: Vector3, a1: Vector3, b0: Vector3, b1: Vector3) {
  const u = XU.subVectors(a1, a0), v = XV.subVectors(b1, b0), w = XW.subVectors(a0, b0), a = u.dot(u), b = u.dot(v), c = v.dot(v), d = u.dot(w), e = v.dot(w), D = a * c - b * b;
  let s = D > 1e-12 ? Math.min(1, Math.max(0, (b * e - c * d) / D)) : 0, t = c > 1e-12 ? Math.min(1, Math.max(0, (b * s + e) / c)) : 0;
  s = a > 1e-12 ? Math.min(1, Math.max(0, (b * t - d) / a)) : 0;
  return w.addScaledVector(u, s).addScaledVector(v, -t).length();
}
/**
 * How far the fingers are from one another in a pose (m; under 0: one is in another, by so much): the nearest two
 * phalanges of different fingers, as tubes of the sculpt's radii. The first phalanges lie side by side in the webs
 * and are not counted against each other; nor is the thumb's first bone, which is in the hand.
 */
export function fingersApart(p: Pose, out?: { f: number; g: number }) {
  for (let f = 0; f < 5; f++) chain(p, f, XA[f]);
  let best = Infinity;
  for (let f = 0; f < 5; f++) for (let g = f + 1; g < 5; g++) for (let i = f === 0 ? 1 : 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    if (i === 0 && j === 0) continue;
    const d = segments(XA[f][i], XA[f][i + 1], XA[g][j], XA[g][j + 1]) - Math.min(R[f][i], R[f][i + 1]) - Math.min(R[g][j], R[g][j + 1]);
    if (d < best) (best = d), out && ((out.f = f), (out.g = g));
  }
  return best;
}
