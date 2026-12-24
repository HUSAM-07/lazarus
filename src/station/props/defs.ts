import type { GripDef, PropDef, Solid, UseKind, V3 } from "../interact";
import type { CellId } from "../layout";
import { Matrix4, Quaternion, Vector3 } from "three";
import HOMES from "./homes.json";

/**
 * What there is to pick up aboard: for each thing its weight, how a hand holds it, what it does and where it lives. The
 * shapes are in public/station/props.bin under the same names, built in the same frames (scripts/station/props_*.py):
 * metres, +y up when it is read, +z its face, or +x its working end. `solid` is what fingers close on: kept tight.
 */
export interface PropInfo extends Pick<PropDef, "kind" | "label" | "mass" | "solid" | "grips" | "support" | "use" | "verb" | "aim" | "tip"> {
  /** What lies against the wall at home: a direction out of its back and how far off that is (m). Its top is then +y (+z, if y is the back). */
  back: [V3, number];
  /** What holds it there, where on it (prop's frame), and its size (m): a clip's bore, a strap's width, how thick a block the velcro is on. */
  hold?: { at: V3; size: number };
  /** Some start out adrift: where (station), and which way up is up to chance. */
  adrift?: V3;
}
export interface Home {
  cell: CellId;
  /** The place on the wall, out of it, and which way the thing's top points. */
  wall: V3;
  out: V3;
  up: V3;
  kind: "velcro" | "clip" | "strap" | "loop";
}

const box = (c: V3, half: V3): Solid => ({ type: "box", c, half });
const rod = (a: V3, b: V3, r: number): Solid => ({ type: "capsule", a, b, r });
/** A limp sheet by its edge, between thumb and fingers, either way round. */
const edge = (at: V3, radius: number): GripDef => ({ shape: "clamp", at, out: [1, 0, 0], axis: [0, 0, 1], radius });
/**
 * Held by an edge, each hand by the one on its side: the thumb on the margin of the face, the fingers behind. The hand comes
 * from below and a little from the front (65 and 20 degrees), so that the open fingers pass behind the
 * edge, not across the face; found by trying them all on every stiff flat thing here (scripts/props-test.mjs has the rule).
 * `thumb`: how much further in than the grip it lies.
 */
const edges = ([x, y, z]: V3, radius: number, thumb = 0.012): GripDef[] => (["R", "L"] as const).map((hand, i) => {
  const s = i ? -1 : 1, front = 0.342, flat = 0.94;
  return { shape: "clamp", at: [s * x, y, z], out: [s * 0.423 * flat, -0.906 * flat, front], axis: [s * -0.423 * front, 0.906 * front, flat], thumb: [s * (x - thumb), y, z + radius], radius, hand, flip: false, exact: true };
});
/** Round a handle along x, thumb towards +x, where the switch is. */
const fist = (x: number, radius: number): GripDef => ({ shape: "wrap", at: [x, 0, 0], out: [0, 0, 1], axis: [-1, 0, 0], radius, flip: false });
const read = { use: "read" as UseKind, aim: [0, 0, -1] as V3 };
/** A roll of tape: posts round it, a flat piece below, where it is held (fingers through the core). */
const roll = (r: number, t: number): Solid[] => [box([0, -r, 0], [0.026, t, 0.025]), ...Array.from({ length: 11 }, (_, i) => { const a = ((i - 2.2) / 13.2) * Math.PI * 2, x = Math.cos(a) * r, y = Math.sin(a) * r; return rod([x, y, -0.025 + t], [x, y, 0.025 - t], t); })];
const pouch = (label: string, mass: number): PropInfo => ({
  kind: "pouch", label, mass, back: [[0, 0, -1], 0.015],
  solid: [box([0, -0.006, 0.0015], [0.034, 0.066, 0.0145]), box([0, -0.003, 0.001], [0.044, 0.086, 0.007]), rod([-0.004, 0.1, 0], [0.004, 0.18, 0.011], 0.0035)],
  grips: edges([0.028, -0.012, 0.0015], 0.0147), use: "drink", aim: [0.09, 0.95, 0.3], tip: [0.005, 0.1885, 0.015],
});

export const PROPS: Record<string, PropInfo> = {
  camera: {
    kind: "camera", label: "camera", mass: 2.4, back: [[0, -1, 0], 0.081], hold: { at: [0.02, -0.067, 0], size: 0.013 }, adrift: [-6.35, -1.35, 0.25],
    solid: [box([0, -0.01, -0.0005], [0.074, 0.05, 0.027]), box([0.008, 0.052, 0], [0.018, 0.011, 0.026]), rod([-0.0575, -0.044, 0.0265], [-0.0575, 0.018, 0.0265], 0.0185), rod([0.008, 0, 0.045], [0.008, 0, 0.07], 0.041), rod([0.008, 0, 0.07], [0.008, 0, 0.21], 0.0465), rod([0.008, 0, 0.225], [0.008, 0, 0.226], 0.0505)],
    // The right hand's side is -x, seen from behind. Three fingers round the grip in front, the index on top by the
    // shutter, the thumb on the back, the palm against the side; the forearm comes up from below (the wrap is tilted
    // 40 degrees about the side). Found with the hands' bench: arm at ease both raised and carried.
    grips: [{ shape: "wrap", at: [-0.054, -0.025, 0.012], out: [-1, 0, 0], axis: [0, -0.766, 0.643], radius: 0.034, hand: "R", flip: false, exact: true }],
    // The other hand under the lens while it is raised.
    // (A cupped palm on the barrel's lower left, the forearm from below: where the left arm is at ease.)
    support: { shape: "flat", at: [0.041, -0.033, 0.14], out: [0.707, -0.707, 0], axis: [0, 0, 1], hand: "L", exact: true },
    use: "shutter", aim: [0, 0, 1], tip: [-0.06, 0.0399, 0.0374],
  },
  torch: {
    kind: "torch", label: "torch", mass: 0.21, back: [[0, 0, -1], 0.0195], hold: { at: [-0.03, 0, 0], size: 0.0146 },
    solid: [rod([-0.062, 0, 0], [0.035, 0, 0], 0.0146), rod([0.056, 0, 0], [0.057, 0, 0], 0.0186), box([-0.034, 0, -0.0165], [0.026, 0.0035, 0.0025])],
    grips: [fist(-0.014, 0.0147)], use: "light", aim: [1, 0, 0], tip: [0.022, 0.0174, 0],
  },
  tablet: { kind: "tablet", label: "tablet", mass: 0.64, back: [[0, 0, -1], 0.0205], hold: { at: [0.08, 0.055, 0], size: 0.011 }, solid: [box([0, 0, -0.0015], [0.128, 0.093, 0.0073])], grips: edges([0.122, -0.01, -0.0015], 0.0076), ...read },
  cuebook: { kind: "book", label: "cue cards", mass: 0.36, back: [[0, 0, -1], 0.0122], hold: { at: [0, -0.04, 0], size: 0.0062 }, solid: [box([0, 0, 0], [0.066, 0.102, 0.0055]), box([0, -0.085, 0.004], [0.066, 0.017, 0.0085]), box([0.07, -0.025, 0], [0.004, 0.056, 0.001]), rod([-0.034, 0.1, 0], [0.034, 0.1, 0], 0.011)], grips: edges([0.063, -0.01, 0.0005], 0.006), ...read },
  pen: {
    kind: "pen", label: "pen", mass: 0.018, back: [[0, 1, 0], 0.0063], adrift: [0.45, 0.25, 7.6],
    solid: [rod([-0.066, 0, 0], [0.052, 0, 0], 0.0049), rod([0.056, 0, 0], [0.067, 0, 0], 0.002)],
    grips: [{ shape: "pinch", at: [0.026, 0, 0], out: [0, 0, 1], axis: [0, -1, 0], radius: 0.005 }, { name: "write", shape: "pen", at: [0.039, 0, 0], out: [0, 0, 1], axis: [1, 0, 0], radius: 0.005 }],
    use: "write", aim: [1, 0, 0], tip: [0.0695, 0, 0],
  },
  marker: {
    kind: "pen", label: "marker", mass: 0.026, back: [[0, 1, 0], 0.0105],
    solid: [rod([-0.084, 0, 0], [0.026, 0, 0], 0.0089), rod([0.036, 0, 0], [0.056, 0, 0], 0.0048)],
    grips: [{ shape: "pinch", at: [0.006, 0, 0], out: [0, 0, 1], axis: [0, -1, 0], radius: 0.009 }, { name: "write", shape: "pen", at: [0.028, 0, 0], out: [0, 0, 1], axis: [1, 0, 0], radius: 0.009 }],
    use: "write", aim: [1, 0, 0], tip: [0.0615, 0, 0.0014],
  },
  scissors: { kind: "scissors", label: "scissors", mass: 0.12, back: [[0, 0, -1], 0.0062], solid: [box([0.044, 0, 0], [0.054, 0.013, 0.0022]), box([-0.06, 0, 0], [0.03, 0.0335, 0.0052]), box([-0.02, 0, 0], [0.018, 0.01, 0.005])], grips: [{ shape: "clamp", at: [-0.052, 0, 0], out: [-1, 0, 0], axis: [0, 0, 1], radius: 0.0053 }], aim: [1, 0, 0] },
  driver: {
    kind: "driver", label: "power screwdriver", mass: 0.38, back: [[0, -1, 0], 0.0205],
    solid: [rod([-0.076, 0, 0], [0.04, 0, 0], 0.0182), box([0.006, 0.0195, 0], [0.012, 0.0035, 0.0065]), rod([0.06, 0, 0], [0.081, 0, 0], 0.0095), rod([0.095, 0, 0], [0.12, 0, 0], 0.003)],
    grips: [fist(-0.044, 0.0184)], use: "turn", aim: [1, 0, 0], tip: [0.1226, 0, 0],
  },
  ratchet: {
    kind: "wrench", label: "ratchet", mass: 0.32, back: [[0, 0, 1], 0.0125], hold: { at: [-0.106, 0, 0], size: 0.0099 },
    solid: [rod([-0.156, 0, 0], [-0.094, 0, 0], 0.0099), rod([-0.082, 0, 0], [-0.02, 0, 0], 0.0056), box([0, 0, 0], [0.0185, 0.015, 0.008]), rod([0.002, 0, -0.012], [0.002, 0, -0.0245], 0.0092)],
    grips: [fist(-0.122, 0.01)], use: "turn", aim: [0, 0, -1], tip: [0.002, 0, -0.034],
  },
  tape: { kind: "tape", label: "grey tape", mass: 0.44, back: [[0, 0, -1], 0.026], hold: { at: [0, 0, 0], size: 0.118 }, aim: [0, 0, -1], solid: roll(0.0465, 0.0088), grips: [{ shape: "clamp", at: [0, -0.0465, 0], out: [0, 0, 1], axis: [0, -1, 0], radius: 0.0088 }] },
  tape2: { kind: "tape", label: "orange tape", mass: 0.29, back: [[0, 0, -1], 0.026], hold: { at: [0, 0, 0], size: 0.108 }, adrift: [-6.9, 0.45, 0.1], aim: [0, 0, -1], solid: roll(0.0435, 0.0056), grips: [{ shape: "clamp", at: [0, -0.0435, 0], out: [0, 0, 1], axis: [0, -1, 0], radius: 0.0058 }] },
  multimeter: { kind: "meter", label: "multimeter", mass: 0.55, back: [[0, 0, -1], 0.0228], solid: [box([0, -0.03, -0.001], [0.041, 0.06, 0.0188]), box([0, 0.058, -0.001], [0.047, 0.033, 0.0188]), rod([0, -0.013, 0.01], [0, -0.013, 0.0105], 0.0215), rod([0.0086, -0.073, 0.02], [0.0086, -0.073, 0.0305], 0.0056), rod([0.026, -0.073, 0.02], [0.026, -0.073, 0.0305], 0.0056)], grips: edges([0.054, 0.005, -0.001], 0.019, 0.008), ...read },
  co2meter: { kind: "meter", label: "CO₂ meter", mass: 0.24, back: [[0, 0, -1], 0.0165], solid: [box([0, 0, 0], [0.034, 0.06, 0.0145])], grips: edges([0.024, -0.026, 0], 0.0146), ...read },
  curry: { kind: "food", label: "lentil curry", mass: 0.23, back: [[0, 0, -1], 0.0183], solid: [box([0, 0, 0.0005], [0.051, 0.068, 0.0165]), box([0, 0, 0], [0.064, 0.092, 0.007])], grips: edges([0.068, -0.02, 0.0005], 0.0168, 0.008), use: "drink", verb: "eat", aim: [0, 1, 0], tip: [0, 0.094, 0] },
  shrimp: { kind: "food", label: "prawn cocktail", mass: 0.06, back: [[0, 0, -1], 0.003], solid: [box([0, -0.012, 0.0055], [0.048, 0.056, 0.0065]), box([0, 0, 0.001], [0.061, 0.079, 0.001]), box([0, 0.084, 0], [0.009, 0.008, 0.003])], grips: [edge([0.05, 0.05, 0.001], 0.0012)], ...read },
  nuts: { kind: "food", label: "nuts and candy", mass: 0.05, back: [[0, 0, -1], 0.0165], adrift: [0.35, 0.3, 0.7], solid: [box([0, -0.006, 0.0015], [0.038, 0.036, 0.0145]), box([0, 0, 0.001], [0.048, 0.055, 0.006])], grips: edges([0.032, 0, 0.0015], 0.0148), use: "drink", verb: "eat", aim: [0, 1, 0], tip: [0, 0.062, 0] },
  drink: pouch("mango drink", 0.27),
  coffee: { ...pouch("coffee", 0.23), adrift: [-0.4, 0.15, -1.0] },
  tortillas: { kind: "food", label: "tortillas", mass: 0.23, back: [[0, 0, -1], 0.0097], solid: [box([0, -0.006, 0], [0.09, 0.09, 0.0075]), box([0, 0, 0.0005], [0.106, 0.121, 0.0012])], grips: [edge([0.078, -0.03, 0], 0.0085)], ...read },
  can: { kind: "food", label: "smoked mackerel", mass: 0.21, back: [[0, -1, 0], 0.019], solid: ([[0.0365, 0.013], [0.0325, 0.021], [0.0268, 0.0268], [0.021, 0.0325], [0.013, 0.0365]] as const).map(([x, z]) => box([0, 0, 0], [x, 0.0185, z])), grips: [{ shape: "clamp", at: [0.012, 0, 0], out: [1, 0, 0], axis: [0, 1, 0], radius: 0.0182 }], ...read },
  spoon: { kind: "spoon", label: "spoon", mass: 0.04, back: [[0, 0, -1], 0.0083], hold: { at: [-0.078, 0, 0], size: 0.0072 }, solid: [rod([-0.106, 0, 0.002], [0.05, 0, 0.002], 0.0024), box([0.082, 0, -0.002], [0.025, 0.015, 0.003])], grips: [{ shape: "pinch", at: [-0.05, 0, 0.0008], out: [0, -1, 0], axis: [0, 0, 1], radius: 0.0018 }], aim: [1, 0, 0] },
  sample: { kind: "sample", label: "rock samples", mass: 0.17, back: [[0, 0, -1], 0.0155], solid: [box([0, -0.034, 0], [0.056, 0.042, 0.01]), box([0, 0.05, 0], [0.072, 0.036, 0.0018])], grips: [edge([0.06, 0.052, 0], 0.002)], ...read },
  cargo: { kind: "bag", label: "cargo bag", mass: 2.1, back: [[0, 0, -1], 0.079], hold: { at: [0, 0, 0], size: 0.29 }, solid: [box([0, 0, 0], [0.128, 0.1, 0.07]), rod([-0.03, 0.128, 0.005], [0.03, 0.128, 0.005], 0.0085)], grips: [{ shape: "wrap", at: [0, 0.128, 0.005], out: [0, 1, 0], axis: [1, 0, 0], radius: 0.0088 }], aim: [0, -1, 0] },
  towel: { kind: "towel", label: "towel", mass: 0.17, back: [[0, 0, -1], 0.0255], hold: { at: [0, 0.134, 0], size: 0.0185 }, solid: [rod([0, 0.142, 0], [0, 0.126, 0], 0.018), rod([-0.002, 0.155, 0.001], [-0.002, 0.171, 0.005], 0.006), box([0, 0.02, 0.004], [0.07, 0.08, 0.016]), box([0.004, -0.13, 0.02], [0.1, 0.08, 0.024])], grips: [{ shape: "clamp", at: [0, 0.134, 0], out: [1, 0, 0], axis: [0, 0, 1], radius: 0.0185 }] },
  headset: { kind: "headset", label: "headset", mass: 0.27, back: [[0, 0, -1], 0.0372], hold: { at: [0, 0.09, 0], size: 0.07 }, solid: [rod([0.062, -0.014, 0], [0.076, -0.014, 0], 0.033), rod([-0.076, -0.014, 0], [-0.062, -0.014, 0], 0.033), box([0, 0.091, 0], [0.026, 0.0085, 0.0122]), rod([0.032, 0.083, 0], [0.074, 0.02, 0], 0.009), rod([-0.032, 0.083, 0], [-0.074, 0.02, 0], 0.009)], grips: [{ shape: "clamp", at: [0, 0.09, 0], out: [0, 1, 0], axis: [0, 0, 1], radius: 0.0105 }] },
  glasses: { kind: "glasses", label: "sunglasses", mass: 0.03, back: [[0, 0, 1], 0.0125], hold: { at: [0, 0, 0], size: 0.0045 }, adrift: [-5.9, -1.4, -0.3], solid: [box([0, 0, 0], [0.066, 0.018, 0.004]), rod([0.069, 0.008, -0.01], [0.069, 0.007, -0.1], 0.0035), rod([-0.069, 0.008, -0.01], [-0.069, 0.007, -0.1], 0.0035), rod([0.069, 0.005, -0.105], [0.067, -0.015, -0.146], 0.003), rod([-0.069, 0.005, -0.105], [-0.067, -0.015, -0.146], 0.003)], grips: [{ shape: "pinch", at: [0.0697, 0.0082, -0.045], out: [0, 1, 0], axis: [1, 0, 0], radius: 0.002 }] },
  plush: { kind: "toy", label: "toy whale", mass: 0.07, back: [[0, -1, 0], 0.036], adrift: [0.25, 0.35, 16.0], solid: [{ type: "sphere", c: [0.02, 0, 0], r: 0.0355 }, { type: "sphere", c: [-0.014, 0.001, 0], r: 0.0345 }, { type: "sphere", c: [-0.046, 0.01, 0], r: 0.02 }, box([-0.09, 0.022, 0], [0.018, 0.004, 0.036])], grips: [{ shape: "clamp", at: [-0.012, 0.004, 0], out: [0, 1, 0], axis: [0, 0, 1], radius: 0.032 }] },
  harmonica: { kind: "harmonica", label: "harmonica", mass: 0.12, back: [[0, 0, -1], 0.0118], solid: [box([0, 0, 0], [0.05, 0.0125, 0.0098])], grips: [{ shape: "clamp", at: [0.024, -0.003, 0], out: [0, -1, 0], axis: [0, 0, 1], radius: 0.0102 }], use: "drink", verb: "play", aim: [0, 1, 0], tip: [0, 0.0125, 0] },
  photo: { kind: "photo", label: "photo", mass: 0.006, back: [[0, 0, -1], 0.004], solid: [box([0, 0, -0.0002], [0.074, 0.049, 0.0008])], grips: [edge([0.06, -0.022, 0.001], 0.001)], ...read },
  bubble: { kind: "water", label: "water", mass: 0.058, back: [[0, 0, -1], 0.024], adrift: [-0.35, -0.1, 0.55], solid: [{ type: "sphere", c: [0, 0, 0], r: 0.0236 }], grips: [{ shape: "clamp", at: [0, 0, 0], out: [1, 0, 0], axis: [0, 0, 1], radius: 0.024 }], use: "drink", aim: [0, 1, 0], tip: [0, 0.022, 0] },
};

export const homes = HOMES as unknown as Record<string, Home>;

const top = (d: V3): V3 => (Math.abs(d[1]) > 0.5 ? [0, 0, 1] : [0, 1, 0]);
const frame = (z: Vector3, y: Vector3) => new Matrix4().makeBasis(new Vector3().crossVectors(y, z), y, z);
/** The wall's frame at a home: x across, y up, z out of it. */
export function wallQuat(h: Home) {
  return new Quaternion().setFromRotationMatrix(frame(new Vector3(...h.out).normalize(), new Vector3(...h.up)));
}
/** The box round a thing's solids, in a frame turned by `q` (its own by default): lowest and highest corner. */
export function extent(id: string, q = new Quaternion()) {
  const lo = new Vector3().setScalar(9), hi = new Vector3().setScalar(-9), p = new Vector3();
  const add = (x: number, y: number, z: number, r: number) => (p.set(x, y, z).applyQuaternion(q), lo.min(p.clone().subScalar(r)), hi.max(p.addScalar(r)));
  for (const s of PROPS[id].solid) {
    if (s.type === "sphere") add(...s.c, s.r);
    else if (s.type === "capsule") add(...s.a, s.r), add(...s.b, s.r);
    else for (let i = 0; i < 8; i++) add(s.c[0] + (i & 1 ? 1 : -1) * s.half[0], s.c[1] + (i & 2 ? 1 : -1) * s.half[1], s.c[2] + (i & 4 ? 1 : -1) * s.half[2], 0);
  }
  return { lo, hi };
}
/** Where a thing is when it is at home: the middle of it over the place on the wall. */
export function homePose(id: string) {
  const h = homes[id], [d, off] = PROPS[id].back, out = new Vector3(...h.out).normalize();
  // Its back to the wall, its top upwards.
  const own = frame(new Vector3(...d).negate(), new Vector3(...top(d))).transpose();
  const quat = new Quaternion().setFromRotationMatrix(frame(out, new Vector3(...h.up)).multiply(own));
  const { lo, hi } = extent(id, wallQuat(h).invert().multiply(quat)), mid = lo.add(hi).multiplyScalar(-0.5).setZ(off);
  return { at: mid.applyQuaternion(wallQuat(h)).add(new Vector3(...h.wall)), quat };
}
