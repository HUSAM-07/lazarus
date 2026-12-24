import { Matrix4, Quaternion, Vector3 } from "three";

/**
 * An arm from the shoulder to a wrist that has to be somewhere, facing some way.
 *
 * Two bones and a hinge leave one freedom: the elbow may swing round the line from shoulder
 * to wrist. It is put where a person would put it: low and a little out, unless that asks
 * the wrist for more than a wrist can do, or puts the elbow in the chest; then it moves
 * round until it doesn't. What is still too much for the wrist is refused: the hand turns
 * as far as it can and no further.
 *
 * All in the chest's frame (metres; +x the body's left… as src/person/rig.ts: +x is his right
 * hand's side, +y up, −z ahead). Angles follow the rig: zero is the arm hanging, palm to the thigh.
 * Nothing here draws: scripts/hands-test.mjs runs it in Node.
 */

export const UPPER = 0.3, FORE = 0.262, REACH = (UPPER + FORE) * 0.985;
/** Shoulder joint and the collar bone's own joint, from the chest bone (right side; mirror x for the left). */
const SHOULDER = new Vector3(0.185, 0.18, 0.007), CLAV = new Vector3(0.022, 0.197, -0.017);
/** Wrist limits (rad), right-hand sense: [least, comfortable least, comfortable most, most]. */
export const WRIST = {
  /** + = palm towards the forearm. */
  flex: [-1.05, -0.55, 0.6, 1.3],
  /** + = towards the thumb. */
  radial: [-0.6, -0.3, 0.15, 0.36],
  /** + = palm turned back (pronation), from the palm facing in. */
  twist: [-1.5, -0.95, 0.95, 1.4],
} as const;

export interface Arm {
  side: 1 | -1;
  /** Local rotations for the rig's bones. */
  clav: Quaternion;
  shoulder: Quaternion;
  /** Bend (rad, 0 straight). */
  elbow: number;
  wrist: Quaternion;
  /** Round the shoulder–wrist line, from the natural place (rad). */
  swivel: number;
  /** 0 at ease; above 1 something is at its limit. */
  cost: number;
  /** The wrist asked for is this far beyond the arm (m). */
  short: number;
  /** In the chest's frame. */
  elbowAt: Vector3;
  shoulderAt: Vector3;
  /** Where the wrist is and how it is turned, after limits. */
  wristAt: Vector3;
  wristQuat: Quaternion;
}
export const newArm = (side: 1 | -1): Arm => ({ side, clav: new Quaternion(), shoulder: new Quaternion(), elbow: 0.4, wrist: new Quaternion(), swivel: 0, cost: 0, short: 0, elbowAt: new Vector3(), shoulderAt: new Vector3(), wristAt: new Vector3(), wristQuat: new Quaternion() });

const S = new Vector3(), N = new Vector3(), P0 = new Vector3(), PP = new Vector3(), E = new Vector3(), U = new Vector3(), F = new Vector3(), H = new Vector3(), X = new Vector3(), Y = new Vector3(), Z = new Vector3(), C = new Vector3(), T = new Vector3(), W = new Vector3();
const QU = new Quaternion(), QF = new Quaternion(), QL = new Quaternion(), QT = new Quaternion(), QS = new Quaternion(), QC = new Quaternion(), M = new Matrix4(), XA = new Vector3(1, 0, 0);
const over = (v: number, l: readonly number[]) => {
  const soft = v < l[1] ? l[1] - v : v > l[2] ? v - l[2] : 0, hard = v < l[0] ? l[0] - v : v > l[3] ? v - l[3] : 0;
  return soft * soft * 1.2 + hard * hard * 40 + (hard > 0 ? 1 : 0);
};
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** A wrist's rotation from the forearm, as what a wrist does: [flex, radial, twist] (right-hand sense). */
export function wristAngles(q: Quaternion, side: 1 | -1, out: number[]) {
  // Mirror a left hand's rotation to a right hand's.
  const x = q.x, y = q.y * side, z = q.z * side, w = q.w;
  const l = Math.hypot(y, w) || 1, ty = y / l, tw = w / l;
  // swing = q · twist⁻¹
  const sx = x * tw + z * ty, sz = z * tw - x * ty, sw = w * tw + y * ty;
  const a = 2 * Math.acos(clamp(sw, -1, 1)), k = a < 1e-6 ? 2 : a / Math.sin(a / 2);
  let tw2 = 2 * Math.atan2(ty, tw);
  if (tw2 > Math.PI) tw2 -= 2 * Math.PI;
  if (tw2 < -Math.PI) tw2 += 2 * Math.PI;
  out[0] = -sz * k;
  out[1] = sx * k;
  out[2] = tw2;
  return out;
}
/** The other way: a wrist rotation from [flex, radial, twist]. */
export function wristFrom(a: ArrayLike<number>, side: 1 | -1, out: Quaternion) {
  const sx = a[1], sz = -a[0], l = Math.hypot(sx, sz), s = l < 1e-6 ? 0.5 : Math.sin(l / 2) / l;
  out.set(sx * s, 0, sz * s, Math.cos(l / 2)).multiply(QT.set(0, Math.sin(a[2] / 2), 0, Math.cos(a[2] / 2)));
  out.y *= side;
  out.z *= side;
  return out;
}

const ANG = [0, 0, 0];
/** Bones for one swivel; returns its cost. `blocked`: how deep (m) a point of the chest's frame is in a wall. */
function attempt(a: Arm, wrist: Vector3, quat: Quaternion, swivel: number, apply: boolean, blocked?: (p: Vector3) => number) {
  const s = a.side, d = a.wristAt.subVectors(wrist, S).length();
  // S (shoulder) and N (towards the wrist) are set by solve().
  const dd = clamp(d, 0.18, REACH), ca = clamp((UPPER * UPPER + dd * dd - FORE * FORE) / (2 * UPPER * dd), -1, 1), sa = Math.sqrt(1 - ca * ca);
  PP.copy(P0).applyAxisAngle(N, swivel * s);
  E.copy(S).addScaledVector(N, UPPER * ca).addScaledVector(PP, UPPER * sa);
  W.copy(S).addScaledVector(N, dd);
  U.subVectors(E, S).normalize();
  F.subVectors(W, E).normalize();
  H.crossVectors(U, F);
  if (H.lengthSq() < 1e-8) H.crossVectors(PP, N);
  H.normalize();
  Y.copy(U).negate();
  X.copy(H);
  Z.crossVectors(X, Y);
  QU.setFromRotationMatrix(M.makeBasis(X, Y, Z));
  const bend = Math.acos(clamp(U.dot(F), -1, 1));
  QF.copy(QU).multiply(QS.setFromAxisAngle(XA, bend));
  QL.copy(QF).invert().multiply(quat);
  wristAngles(QL, s, ANG);
  let cost = over(ANG[0], WRIST.flex) + over(ANG[1], WRIST.radial) + over(ANG[2], WRIST.twist) + 0.16 * swivel * swivel;
  // The elbow keeps out of the trunk (a column 15 cm round under the neck) and out of the walls.
  const tr = Math.hypot(E.x, E.z - 0.02), deep = E.y < 0.22 ? Math.max(0, 0.2 - tr) : 0;
  cost += deep * deep * 500 + (deep > 0.05 ? 1 : 0);
  // Not behind the back: a shoulder turns the upper arm back only so far.
  if (U.z > 0.45) cost += (U.z - 0.45) ** 2 * 12;
  if (blocked) cost += blocked(E) * 30;
  if (apply) {
    a.elbowAt.copy(E);
    a.wristAt.copy(W);
    a.shoulder.copy(QC).invert().multiply(QU);
    a.elbow = bend;
    ANG[0] = clamp(ANG[0], WRIST.flex[0], WRIST.flex[3]);
    ANG[1] = clamp(ANG[1], WRIST.radial[0], WRIST.radial[3]);
    ANG[2] = clamp(ANG[2], WRIST.twist[0], WRIST.twist[3]);
    wristFrom(ANG, s, a.wrist);
    a.wristQuat.copy(QF).multiply(a.wrist);
    a.swivel = swivel;
    a.cost = cost;
    a.short = Math.max(0, d - REACH, 0.18 - d);
  }
  return cost;
}

const SWIVELS = [-1.1, -0.75, -0.45, -0.2, 0, 0.2, 0.45, 0.75, 1.1, 1.5];
/**
 * Solve an arm. `wrist`, `quat`: where the wrist bone should be and how turned (chest frame).
 * `dt` > 0: the elbow moves on from where it was, no faster than a person's does; 0: wherever is best.
 */
export function solveArm(a: Arm, wrist: Vector3, quat: Quaternion, dt = 0, blocked?: (p: Vector3) => number): Arm {
  const s = a.side;
  // The shoulder itself comes forward a few centimetres for a long reach.
  S.set(SHOULDER.x * s, SHOULDER.y, SHOULDER.z);
  C.set(CLAV.x * s, CLAV.y, CLAV.z);
  T.subVectors(wrist, S);
  const far = T.length(), k = clamp((far - 0.4) / 0.2, 0, 1), give = 0.05 * k * k * (3 - 2 * k);
  X.subVectors(S, C);
  Y.copy(X).addScaledVector(T.normalize(), give).setLength(X.length());
  QC.setFromUnitVectors(X.normalize(), Z.copy(Y).normalize());
  S.copy(C).add(Y);
  a.clav.copy(QC);
  a.shoulderAt.copy(S);
  N.subVectors(wrist, S).normalize();
  // Natural elbow: down, out and a little back, as seen from the line to the wrist.
  P0.set(0.5 * s, -1, 0.32);
  P0.addScaledVector(N, -P0.dot(N));
  if (P0.lengthSq() < 1e-4) P0.set(s, 0, 0.3).addScaledVector(N, -N.x * s);
  P0.normalize();
  let best = 0, bc = Infinity;
  for (const w of SWIVELS) {
    const c = attempt(a, wrist, quat, w, false, blocked) + (dt > 0 ? 0.05 * (w - a.swivel) ** 2 : 0);
    if (c < bc) (bc = c), (best = w);
  }
  // Finer round the best.
  for (let step = 0.12; step > 0.02; step /= 2) for (const w of [best - step, best + step]) {
    const c = attempt(a, wrist, quat, w, false, blocked) + (dt > 0 ? 0.05 * (w - a.swivel) ** 2 : 0);
    if (c < bc) (bc = c), (best = w);
  }
  if (dt > 0) best = a.swivel + clamp(best - a.swivel, -3.2 * dt, 3.2 * dt);
  attempt(a, wrist, quat, best, true, blocked);
  return a;
}
/** How hard a wrist pose is for this arm (see Arm.cost), plus what it lacks in reach. Leaves the arm as it was. */
const PROBE = [newArm(1), newArm(-1)];
export function effort(side: 1 | -1, wrist: Vector3, quat: Quaternion) {
  const a = solveArm(PROBE[side > 0 ? 0 : 1], wrist, quat);
  return a.cost + a.short * 40;
}
