import type { Shape, V3 } from "../street/mesh";

/** Skull sections from the underside of the jaw to the crown, facing +x. */
const skull = [
  [1.419, -.018, .045, .054],
  [1.471, -.024, .045, .047],
  [1.486, -.020, .046, .043],
  [1.498, -.012, .048, .043],
  [1.511, .005, .051, .047],
  [1.529, .004, .071, .057],
  [1.550, -.003, .089, .066],
  [1.573, -.006, .096, .072],
  [1.600, -.005, .100, .076],
  [1.633, -.007, .104, .076],
  [1.660, -.005, .104, .073],
  [1.689, -.009, .102, .073],
  [1.713, -.012, .094, .068],
  [1.734, -.014, .073, .060],
  [1.751, -.015, .056, .044],
  [1.763, -.015, .029, .025],
  [1.770, -.015, .002, .002],
] as const;

const feature = (y: number, z: number, cy: number, cz: number, hy: number, hz: number) =>
  Math.exp(-(((y - cy) / hy) ** 2 + ((z - cz) / hz) ** 2));

function section(y: number) {
  let i = 1;
  while (i < skull.length - 1 && y > skull[i][0]) i++;
  const [start, x0, d0, w0] = skull[i - 1];
  const [stop, x1, d1, w1] = skull[i];
  const t = (y - start) / (stop - start);
  return [x0 + (x1 - x0) * t, d0 + (d1 - d0) * t, w0 + (w1 - w0) * t];
}

function skullPoint(y: number, angle: number): V3 {
  const [center, depth, width] = section(y);
  const facing = Math.cos(angle), z = -Math.sin(angle) * width;
  let x = center + depth * facing;
  if (facing > 0) {
    const side = Math.abs(z), front = facing ** 1.4;
    x += front * (
      .020 * feature(y, z, 1.622, 0, .029, .011) + // bridge
      .027 * feature(y, z, 1.601, 0, .011, .012) + // nose tip
      .008 * feature(y, side, 1.595, .013, .008, .006) - // nostril
      .003 * feature(y, side, 1.593, .009, .004, .005) -
      .009 * feature(y, side, 1.637, .033, .017, .016) + // orbit
      .004 * feature(y, side, 1.638, .033, .005, .010) + // cornea
      .005 * feature(y, side, 1.656, .035, .009, .024) +
      .005 * feature(y, side, 1.610, .047, .023, .024) + // cheekbone
      .008 * feature(y, z, 1.565, 0, .014, .032) + // lip volume
      .005 * feature(y, z, 1.530, 0, .014, .031)
    );
  }
  return [x, y, z];
}

/** Denser rings at the eyes, jaw and lips keep silhouettes and mouth motion smooth. */
export function residentSkull(s: Shape, low: boolean): void {
  const sides = low ? 30 : 48;
  const heights = low
    ? [1.419, 1.471, 1.486, 1.498, 1.511, 1.528, 1.539, 1.551, 1.559, 1.567, 1.575, 1.586, 1.594, 1.601, 1.611, 1.623, 1.633, 1.641, 1.653, 1.667, 1.690, 1.713, 1.742, 1.770]
    : [1.419, 1.471, 1.486, 1.498, 1.506, 1.515, 1.524, 1.533, 1.542, 1.551, 1.556, 1.561, 1.566, 1.571, 1.576, 1.584, 1.590, 1.595, 1.601, 1.608, 1.616, 1.624, 1.630, 1.636, 1.642, 1.650, 1.658, 1.668, 1.679, 1.692, 1.707, 1.724, 1.739, 1.755, 1.770];
  s.skin(heights.map(y => Array.from({ length: sides }, (_, i) => skullPoint(y, i * 2 * Math.PI / sides))));

  // The outer ear folds around a recessed concha. It emerges behind the cheek from a profile view.
  const rim = [[.005, 1.595], [.022, 1.609], [.022, 1.631], [.007, 1.651], [-.009, 1.658], [-.022, 1.644], [-.025, 1.625], [-.019, 1.606]];
  for (const d of [-1, 1]) {
    const points = d < 0 ? rim.slice().reverse() : rim;
    const ring = (scale: number, z: number): V3[] =>
      points.map(([x, y]) => [x * scale - .006, 1.625 + (y - 1.625) * scale, d * (z - .006 * ((y-1.63)/.033)**2 + .10*x)]);
    s.skin([ring(.77, .069), ring(1, .081), ring(.76, .087), ring(.47, .078), ring(.03, .079)]);
  }
}

export function residentHair(s: Shape, low: boolean): void {
  const sides = low ? 24 : 40;
  const rings = low ? [0, .29, .54, .79, 1] : [0, .12, .26, .42, .58, .73, .86, .94, 1];
  const surface = rings.map(f => Array.from({ length: sides }, (_, i): V3 => {
    const a = i * 2 * Math.PI / sides, forward = Math.cos(a);
    const temple = Math.max(0, 1 - Math.abs(forward + .04) / .44) ** 1.5;
    const edge = 1.574 + .144 * Math.max(0, forward) ** .63 + .070 * temple;
    const y = edge + f * (1.769 - edge);
    const [x, , z] = skullPoint(y, a);
    const bulk = .003 + .006 * Math.sin(f * Math.PI * .85);
    return [x + forward * bulk, y + .004 * f, z - Math.sin(a) * bulk];
  }));
  surface.push(Array.from({ length: sides }, (): V3 => [-.015, 1.774, 0]));
  s.skin(surface);
}

export function residentBun(s: Shape, low: boolean): void {
  const sides = low ? 12 : 18;
  s.skin([[-.105, 1.636, .004], [-.112, 1.648, .026], [-.112, 1.672, .038], [-.107, 1.698, .033], [-.105, 1.714, .010], [-.104, 1.717, .001]].map(([x, y, r]) =>
    Array.from({ length: sides }, (_, i): V3 => {
      const a = i * 2 * Math.PI / sides;
      return [x + Math.cos(a) * r * .92, y, -Math.sin(a) * r];
    })));
}
