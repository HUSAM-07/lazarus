/**
 * The skeleton, as plain data: the sculpting script (Node) and the game read the same numbers.
 *
 * Zero pose: standing, arms straight down, palms to the thighs, facing −z, origin between the soles.
 * Every bone's axes are the root's in that pose, so +x on a hip, shoulder or elbow swings the limb
 * forward and a knee bends with −x: the same signs as the space suit's bones.
 * Segment lengths after Winter (Biomechanics and Motor Control, table 4.1) for 1.77 m barefoot + 25 mm of sole.
 */
export type BoneDef = readonly [name: string, parent: string, x: number, y: number, z: number];

export const DIMS = { pelvis: 0.985, thigh: 0.43, shin: 0.43, ankle: 0.095 } as const;
export const ARM = { upper: 0.3, fore: 0.262 } as const;
/** Head sculpt (mm; y from the pupils, z from the ear canals) → root: where its origin sits. */
export const HEAD_AT = { y: 1.681, z: 0.006 } as const;
const HAND: Record<string, readonly (readonly [number, number, number])[]> = {
  // Knuckle, middle joint, last joint (mm from the wrist, right hand; see hand.mjs).
  thb: [[-9, -22, -27], [-17, -62, -47.5], [-20.5, -93, -58]],
  idx: [[1.5, -89, -25.5], [0.5, -132, -28.5], [-1.5, -157, -29.6]],
  mid: [[3, -92, -3.5], [2.4, -138, -3.8], [0, -167, -3.8]],
  rng: [[2, -87, 16.5], [1.4, -129.5, 19], [-1, -156.5, 20.2]],
  lit: [[-0.5, -78, 34], [-1.5, -110.5, 39.5], [-3.5, -130, 42.2]],
};
export const FINGERS = Object.keys(HAND);

const SH = { x: 0.185, y: 1.445, z: 0.012 }, HIP = { x: 0.092, y: 0.955, z: 0 };
const side = (s: -1 | 1, c: "L" | "R"): BoneDef[] => {
  const el = SH.y - ARM.upper, wr = el - ARM.fore, kn = HIP.y - DIMS.thigh, an = kn - DIMS.shin;
  return [
    [`clav${c}`, "chest", s * 0.022, 1.462, -0.012],
    [`shoulder${c}`, `clav${c}`, s * SH.x, SH.y, SH.z],
    // Follows the arm's swing but not its twist, so the shoulder cap doesn't wring.
    [`armTop${c}`, `clav${c}`, s * SH.x, SH.y, SH.z],
    [`elbow${c}`, `shoulder${c}`, s * SH.x, el, SH.z],
    // Half the bend: keeps the joint's volume.
    [`elbowHalf${c}`, `shoulder${c}`, s * SH.x, el, SH.z],
    [`foreTwist${c}`, `elbow${c}`, s * SH.x, el - ARM.fore * 0.5, SH.z],
    [`wrist${c}`, `elbow${c}`, s * SH.x, wr, SH.z],
    ...FINGERS.flatMap((f) => HAND[f].map(([x, y, z], i): BoneDef => [`${f}${i + 1}${c}`, i ? `${f}${i}${c}` : `wrist${c}`, s * (SH.x + x / 1000), wr + y / 1000, SH.z + z / 1000])),
    [`hip${c}`, "pelvis", s * HIP.x, HIP.y, HIP.z],
    [`knee${c}`, `hip${c}`, s * HIP.x, kn, HIP.z],
    [`kneeHalf${c}`, `hip${c}`, s * HIP.x, kn, HIP.z],
    [`ankle${c}`, `knee${c}`, s * HIP.x, an, HIP.z],
    [`toe${c}`, `ankle${c}`, s * (HIP.x + 0.006), 0.042, -0.145],
    [`eye${c}`, "head", s * 0.0315, HEAD_AT.y, HEAD_AT.z - 0.0726],
    [`lid${c}`, "head", s * 0.0315, HEAD_AT.y, HEAD_AT.z - 0.0726],
  ];
};
export const BONES: readonly BoneDef[] = [
  ["pelvis", "", 0, DIMS.pelvis, 0],
  ["spine", "pelvis", 0, 1.085, 0.005],
  ["chest", "spine", 0, 1.265, 0.005],
  ["neck", "chest", 0, 1.513, 0.018],
  ["head", "neck", 0, 1.628, 0.012],
  ["jaw", "head", 0, 1.655, 0.0],
  ...side(-1, "L"),
  ...side(1, "R"),
];
export const BONE_INDEX: Readonly<Record<string, number>> = Object.fromEntries(BONES.map((b, i) => [b[0], i]));

/** The pose the surface is modelled in: arms half raised, legs a little apart. Bone → Euler xyz (rad). */
export const BIND: Readonly<Record<string, readonly [number, number, number]>> = {
  shoulderL: [0, 0, -0.62], armTopL: [0, 0, -0.62], shoulderR: [0, 0, 0.62], armTopR: [0, 0, 0.62],
  elbowL: [0.16, 0, 0], elbowHalfL: [0.08, 0, 0], elbowR: [0.16, 0, 0], elbowHalfR: [0.08, 0, 0],
  hipL: [0, 0, -0.05], hipR: [0, 0, 0.05], ankleL: [0, 0, 0.05], ankleR: [0, 0, -0.05],
};
