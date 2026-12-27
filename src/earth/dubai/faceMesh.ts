import type { Shape, V3 } from "../street/mesh";

/** Skull sections from the underside of the jaw to the crown, facing +x. */
const skull = [
  [1.396, -.014, .050, .060],
  [1.432, -.020, .049, .052],
  [1.461, -.023, .045, .047],
  [1.478, -.022, .045, .046],
  [1.493, -.017, .047, .047],
  [1.503, -.007, .051, .050],
  [1.516, .002, .059, .053],
  [1.532, .004, .075, .060],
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
  const before = skull[Math.max(0, i - 2)], from = skull[i - 1];
  const to = skull[i], after = skull[Math.min(skull.length - 1, i + 1)];
  const span = to[0] - from[0], t = (y - from[0]) / span;
  return ([1, 2, 3] as const).map(k => {
    const m0 = span * (to[k] - before[k]) / (to[0] - before[0]);
    const m1 = span * (after[k] - from[k]) / (after[0] - from[0]);
    const value = from[k] + t * (m0 + t * (3 * (to[k] - from[k]) - 2 * m0 - m1 + t * (2 * (from[k] - to[k]) + m0 + m1)));
    return k === 1 ? value : Math.max(.001, value);
  });
}

function skullPoint(y: number, angle: number): V3 {
  const [center, depth, width] = section(y);
  const facing = Math.cos(angle), lateral = Math.sin(angle);
  const jawAngle = .0044 * feature(y, facing, 1.551, -.24, .025, .44);
  const neckTendon = .0037 * feature(y, facing, 1.467, .42 + (1.468 - y) * 8, .055, .22);
  const z = -lateral * (width + jawAngle + neckTendon);
  let x = center + depth * facing;
  if (facing > 0) {
    const side = Math.abs(z), front = facing ** 1.4;
    x += front * (
      .019 * feature(y, z, 1.624, 0, .031, .011) + // bridge
      .027 * feature(y, z, 1.601, 0, .011, .012) + // nose tip
      .009 * feature(y, side, 1.595, .013, .008, .006) -
      .004 * feature(y, side, 1.593, .009, .004, .004) - // nostril
      .009 * feature(y, side, 1.637, .033, .017, .016) + // orbit
      .004 * feature(y, side, 1.638, .033, .005, .010) + // cornea
      .002 * feature(y, side, 1.644, .033, .002, .014) + // upper lid
      .002 * feature(y, side, 1.632, .034, .0025, .016) +
      .005 * feature(y, side, 1.656, .035, .009, .024) +
      .007 * feature(y, side, 1.610, .047, .023, .023) + // cheekbone
      .005 * feature(y, z, 1.570, 0, .0085, .029) +
      .007 * feature(y, z, 1.555, 0, .008, .026) -
      .002 * feature(y, z, 1.562, 0, .0035, .025) + // lip seam
      .002 * feature(y, side, 1.582, .006, .012, .003) + // philtral columns
      .004 * feature(y, z, 1.524, 0, .015, .031)
    );
  }
  return [x, y, z];
}

/** Denser rings at the eyes, jaw and lips keep silhouettes and mouth motion smooth. */
export function residentSkull(s: Shape, low: boolean): void {
  const sides = low ? 30 : 54;
  const heights = low
    ? [1.396, 1.471, 1.486, 1.498, 1.511, 1.528, 1.539, 1.551, 1.559, 1.567, 1.575, 1.586, 1.594, 1.601, 1.611, 1.623, 1.633, 1.641, 1.653, 1.667, 1.690, 1.713, 1.742, 1.770]
    : [1.396, 1.427, 1.453, 1.471, 1.483, 1.493, 1.503, 1.513, 1.523, 1.533, 1.542, 1.550, 1.555, 1.560, 1.565, 1.570, 1.576, 1.584, 1.590, 1.595, 1.601, 1.608, 1.616, 1.624, 1.630, 1.634, 1.638, 1.642, 1.646, 1.654, 1.664, 1.677, 1.692, 1.707, 1.724, 1.739, 1.755, 1.770];
  s.skin(heights.map(y => Array.from({ length: sides }, (_, i) => {
    const a=i*2*Math.PI/sides;
    return skullPoint(y,low?a:a-.27*Math.sin(a));
  })));

  // The helix folds around the antihelix and the concha. A small separate
  // tragus shields the opening from the front, leaving the lobe rounded.
  const rim = [
    [.001,1.596], [.011,1.599], [.017,1.607], [.017,1.617], [.022,1.628], [.017,1.641],
    [.007,1.653], [-.004,1.658], [-.015,1.655], [-.023,1.647], [-.027,1.633],
    [-.026,1.620], [-.019,1.605], [-.010,1.598],
  ] as const;
  const shell = low ? rim.filter((_, i) => i % 2 === 0) : rim;
  for (const d of [-1, 1]) {
    const points = d < 0 ? shell.slice().reverse() : shell;
    const ring = (scale: number, depth: number, front: number): V3[] =>
      points.map(([x, y]) => [x * scale + front - .009, 1.625 + (y - 1.625) * scale,
        d * (depth - .006 * ((y - 1.632) / .035) ** 2 + .09 * x)]);
    s.skin([ring(.73, .067, 0), ring(1, .079, 0), ring(.82, .086, 0), ring(.69, .080, -.001),
      ring(.45, .083, -.001), ring(.26, .077, .002), ring(.016, .076, .006)]);
    const tragus = (y: number, r: number) => Array.from({ length: low ? 4 : 6 }, (_, i): V3 => {
      const a = i * Math.PI * 2 / (low ? 4 : 6);
      return [.004 + Math.cos(a) * r, y, d * .079 - Math.sin(a) * r * .8];
    });
    s.skin([tragus(1.611, .001), tragus(1.618, .0042), tragus(1.624, .0038), tragus(1.628, .001)]);
  }
}

/** Recessed palate, curved upper incisors and tongue for the close LOD. */
export function residentMouth(s:Shape){
  const part=(slot:number)=>s.as(11,[(slot/255)**2,0,0]);
  const shape=(x:number,y:number,z:number,dx:number,dz:number,n:number):V3[]=>
    Array.from({length:n},(_,i)=>{
      const t=i*2*Math.PI/n;
      return [x+dx*Math.cos(t),y,z-dz*Math.sin(t)];
    });
  part(11);
  s.skin([
    shape(.055,1.524,0,.003,.006,14),shape(.064,1.536,0,.015,.030,14),
    shape(.061,1.555,0,.018,.040,14),shape(.063,1.576,0,.016,.038,14),
    shape(.057,1.587,0,.004,.017,14),shape(.054,1.590,0,.002,.003,14),
  ]);
  part(12);
  for(const side of [-1,1])for(let i=0;i<4;i++){
    const z=side*(.00328+i*.00604),x=.0828-.0051*(i/3)**1.58;
    const y=1.5582+i*.00057,dz=.00385-i*.00015;
    s.skin([
      shape(x,y,z,.0024,dz*.82,7),shape(x,y+.0014,z,.0035,dz,7),
      shape(x-.0017,y+.0092,z,.0038,dz*.92,7),shape(x-.003,y+.012,z,.0021,dz*.62,7),
    ]);
  }
  part(13);
  s.skin([
    shape(.061,1.532,0,.004,.011,10),shape(.065,1.540,0,.016,.024,10),
    shape(.064,1.549,0,.013,.021,10),shape(.060,1.554,0,.004,.013,10),
  ]);
}

function scalp(a: number, f: number): V3 {
  const forward = Math.cos(a), lateral = Math.sin(a);
  const temple = Math.max(0, 1 - Math.abs(forward + .04) / .44) ** 1.5;
  const edge = 1.574 + .144 * Math.max(0, forward) ** .63 + .070 * temple;
  const y = edge + f * (1.769 - edge);
  const [x, , z] = skullPoint(y, a);
  const bulk = .0035 + .0045 * Math.sin(f * Math.PI * .86);
  return [x + forward * bulk, y + .005 * f, z - lateral * bulk];
}

export function residentHair(s: Shape, low: boolean): void {
  const sides = low ? 30 : 64;
  const bands = low ? [0, .08, .32, .57, .80, .96, 1] : [0, .04, .10, .19, .32, .47, .61, .74, .85, .93, .98, 1];
  const surface = bands.map(f => Array.from({ length: sides }, (_, i) => scalp(i * 2 * Math.PI / sides, f)));
  surface.push(Array.from({ length: sides }, (): V3 => [-.015, 1.776, 0]));
  // Azimuth and height along the cap let each instance shape its own hairline,
  // silhouette and scalp part while sharing the same draw and vertex buffer.
  s.skin(surface, (j, i) => [i / sides, bands[j] ?? 1.015]);

  // Tapered ribbons where individual locks leave the silhouette.
  const count = low ? 10 : 34;
  for (let j = 0; j < count; j++) {
    const a = j * Math.PI * 2 / count;
    const base = j % 3 === 0 ? .27 : .49 + .14 * Math.sin(j * 6.9);
    const lift = .003 + .0017 * Math.sin(j * 7.2);
    const o = s.size;
    for (let k = 0; k <= 3; k++) {
      const t = k / 3, f = base + t * .29, sweep = a + t * t * .18 * Math.sin(j * 7.7);
      const half = .065 * (1 - .91 * t);
      for (const side of [-1, 1]) {
        const angle = sweep + side * half, [x, y, z] = scalp(angle, f);
        const puff = lift * Math.sin(t * Math.PI * .75);
        const azimuth = (angle / (2 * Math.PI) + 1) % 1;
        s.v([x + puff * Math.cos(angle), y + puff * 1.18, z - puff * Math.sin(angle)],
          [Math.cos(angle) * .68, .73, -Math.sin(angle) * .68], azimuth, f + 2);
      }
      if (k > 0) {
        const v = o + k * 2;
        s.tri(v - 2, v - 1, v);
        s.tri(v, v - 1, v + 1);
      }
    }
  }
}

export function residentBun(s: Shape, low: boolean): void {
  const sides = low ? 16 : 26;
  const rings = [
    [-.098,1.623,.001],[-.110,1.633,.022],[-.120,1.653,.036],[-.124,1.678,.043],
    [-.120,1.700,.037],[-.111,1.718,.022],[-.103,1.728,.001],
  ];
  s.skin(rings.map(([x, y, r], k) =>
    Array.from({ length: sides }, (_, i): V3 => {
      const a = i * 2 * Math.PI / sides, twist = a + k * .16;
      const lock = 1 + .11 * Math.sin(twist * 7 + k * .91);
      return [x + Math.cos(a) * r * .91 * lock, y, -Math.sin(a) * r * lock];
    })), (j, i) => [i / sides, 4 + j / (rings.length - 1)]);
}
