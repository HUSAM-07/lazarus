import { Shape, type V3 } from "../street/mesh";

/** Skull sections from the underside of the jaw to the crown, facing +x. */
const skull = [
  [1.396, -.014, .050, .060],
  [1.432, -.024, .052, .049],
  [1.461, -.025, .051, .044],
  [1.478, -.024, .051, .043],
  [1.493, -.021, .052, .042],
  [1.505, -.016, .056, .043],
  [1.514, -.004, .067, .044],
  [1.522, .003, .081, .045],
  [1.536, .002, .085, .052],
  [1.551, -.003, .091, .059],
  [1.573, -.006, .097, .066],
  [1.600, -.005, .099, .071],
  [1.633, -.007, .104, .074],
  [1.660, -.005, .104, .074],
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
  // Round the angle of the mandible behind the cheeks. The chin projects
  // separately from the throat, leaving a distinct underside to the jaw.
  const jawAngle = .0019 * feature(y, facing, 1.555, .06, .024, .44);
  const neckTendon = .0037 * feature(y, facing, 1.467, .42 + (1.468 - y) * 8, .055, .22);
  const z = -lateral * (width + jawAngle + neckTendon);
  let x = center + depth * facing;
  x += .006 * feature(y, facing, 1.472, .98, .018, .13);
  x += .016 * feature(y, facing, 1.540, -1, .038, .33);
  x -= .003 * feature(y, facing, 1.519, .58, .021, .31);
  if (facing > 0) {
    const side = Math.abs(z), front = facing ** 1.4;
    x += front * (
      .011 * feature(y, z, 1.620, 0, .028, .0125) + // bridge
      .0175 * feature(y, z, 1.601, 0, .0118, .010) + // nasal dome
      .013 * feature(y, side, 1.596, .012, .0085, .0067) +
      .006 * feature(y, z, 1.592, 0, .006, .004) -
      .005 * feature(y, side, 1.592, .009, .0037, .004) -
      .011 * feature(y, side, 1.637, .033, .017, .019) + // orbit
      .0062 * feature(y, side, 1.638, .035, .0072, .014) +
      .0022 * feature(y, side, 1.644, .033, .0026, .014) +
      .0021 * feature(y, side, 1.632, .034, .0026, .016) -
      .0016 * feature(y, side, 1.626, .031, .003, .018) +
      .005 * feature(y, side, 1.656, .035, .009, .024) +
      .008 * feature(y, side, 1.610, .047, .023, .023) + // cheekbone
      .004 * feature(y, side, 1.585, .041, .022, .016) -
      .002 * feature(y, side, 1.575, .025 + (1.575-y)*.55, .016, .004) +
      .005 * feature(y, z, 1.570, 0, .0085, .029) +
      .007 * feature(y, z, 1.555, 0, .008, .026) -
      .002 * feature(y, z, 1.562, 0, .0035, .025) + // lip seam
      .002 * feature(y, side, 1.582, .006, .012, .003) + // philtral columns
      .006 * feature(y, z, 1.527, 0, .012, .029) -
      .003 * feature(y, z, 1.545, 0, .005, .015)
    );
  }
  return [x, y, z];
}

/** Denser rings at the eyes, jaw and lips keep silhouettes and mouth motion smooth. */
export function residentSkull(s: Shape, low: boolean): void {
  const sides = low ? 30 : 58;
  const heights = low
    ? [1.396, 1.471, 1.486, 1.498, 1.511, 1.528, 1.539, 1.551, 1.559, 1.567, 1.575, 1.586, 1.594, 1.601, 1.611, 1.623, 1.633, 1.641, 1.653, 1.667, 1.690, 1.713, 1.742, 1.770]
    : [1.396, 1.427, 1.453, 1.471, 1.483, 1.493, 1.503, 1.511, 1.516, 1.520, 1.525, 1.533, 1.542, 1.550, 1.555, 1.560, 1.565, 1.570, 1.576, 1.584, 1.589, 1.592, 1.596, 1.601, 1.605, 1.609, 1.616, 1.624, 1.630, 1.634, 1.638, 1.642, 1.645, 1.649, 1.654, 1.664, 1.677, 1.692, 1.707, 1.724, 1.739, 1.755, 1.770];
  const angles=Array.from({length:sides},(_,i)=>{
    const a=i*2*Math.PI/sides;
    return low?a:a-.485*Math.sin(a);
  });
  const edges=angles.map(hairline);
  // Pass the root's signed distance down the forehead. No extra attribute.
  s.skin(heights.map(y=>angles.map(a=>skullPoint(y,a))),
    (j,i)=>[angles[i]/(2*Math.PI),1+heights[j]-edges[i]]);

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
      points.map(([x, y]) => [x * scale * .87 + front - .009 - .22*(y-1.625), 1.625 + (y - 1.625) * scale,
        d * (depth - .004 * ((y - 1.632) / .035) ** 2 - .09 * x)]);
    s.skin([ring(.73, .062, 0), ring(1, .078, 0), ring(.84, .085, 0), ring(.69, .080, -.001),
      ring(.49, .084, -.001), ring(.28, .077, .002), ring(.016, .077, .006)]);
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

function hairline(a: number) {
  const forward = Math.cos(a);
  const temple = Math.exp(-(((forward+.10)/.245)**2));
  // Recess the temple above the ear, taper at the nape. Use the same
  // elliptical sections as the head, including a buried ring at the root.
  return 1.582 + .123 * Math.max(0, forward) ** .54 + .074 * temple;
}
function scalp(a: number, f: number): V3 {
  const forward = Math.cos(a), lateral = Math.sin(a);
  const edge=hairline(a);
  const y = edge + f * (1.769 - edge);
  const [x, , z] = skullPoint(y, a);
  const bulk = -.0046 + .0082 * Math.min(1,f/.106) + .0025*Math.sin(f*Math.PI);
  return [x + forward * bulk, y + .005 * f, z - lateral * bulk];
}

export function residentHair(s: Shape, low: boolean): void {
  const sides = low ? 30 : 56;
  const bands = low ? [0, .08, .32, .57, .80, .96, 1] : [0, .04, .10, .19, .32, .47, .61, .74, .85, .93, .98, 1];
  const surface = bands.map(f => Array.from({ length: sides }, (_, i) => scalp(i * 2 * Math.PI / sides, f)));
  surface.push(Array.from({ length: sides }, (): V3 => [-.015, 1.776, 0]));
  // Azimuth and height along the cap let each instance shape its own hairline,
  // silhouette and scalp part while sharing the same draw and vertex buffer.
  s.skin(surface, (j, i) => [i / sides, bands[j] ?? 1.015]);

  if(low)return;
  // Rooted, tapered locks. Stay on the scalp arc through the whole bend
  // instead of bridging the forehead with a straight line between two tips.
  const count = 104;
  for (let j=0; j<count; j++) {
    const a = j*2.39996323;
    // Keep the ribbons clear of the abrupt change of height over the ears.
    const fringe = j%3 !== 0;
    const root = fringe ? .018 : .14+.41*(.5+.5*Math.sin(j*8.63));
    const length = (fringe?.20:.28)+.07*Math.sin(j*13.8);
    const width = (fringe?.006:.013)*(1+.42*Math.sin(j*7.49));
    const o=s.size;
    for(let k=0;k<=4;k++){
      const t=k*.25, f=root+t*length;
      const drift=t*(.053*Math.sin(j*1.84)+.083*Math.sin(a))*Math.abs(Math.cos(a));
      const half=width*(1-.96*t*t);
      for(const side of [-1,1]){
        const angle=a+drift+side*half, [x,y,z]=scalp(angle,f);
        const lift=(.0020+.0013*Math.cos(j*9.03))*Math.sin(t*2.63);
        const ca=Math.cos(angle),sa=Math.sin(angle);
        const up=Math.min(.99,Math.max(0,(y-1.652)*8.3)), r=Math.sqrt(1-up*up);
        s.v([x+ca*lift*r,y+lift*up,z-sa*lift*r],[ca*r,up,-sa*r],
          (angle/(2*Math.PI)+1)%1,f+2);
      }
      if(k){
        const v=o+k*2;
        s.tri(v-2,v-1,v);
        s.tri(v,v-1,v+1);
      }
    }
  }
}

/** Fine strands share the actor's pose and hairstyle. This mesh is only
 * instanced in conversation range and uses the existing hair material. */
export function closeHair(){
  const s=new Shape(), tau=2*Math.PI;
  let seed=9001;
  function random(){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    return seed/4294967296;
  }
  // Ribbon roots are inside the cap. Curl over it, lift out of the dense
  // clumps and taper into flyaways. Vary the sweep with the local part.
  for(let i=0;i<1080;i++){
    const a=tau*random(), fringe=i<350, crown=i>=820;
    const root=fringe?.004+random()*.035:crown?.59+random()*.15:.04+.48*random();
    const length=Math.min(.997-root,(fringe?.21:.36)*(.61+.66*random()));
    const strand=random(), lift=.0019+.004*random()**2 + (i%23===0?.003:0.);
    const twist=(.16*Math.sin(a)+.11*(random()-.5))*Math.min(1,Math.abs(Math.cos(a))*3);
    const width=.00019+.00032*random(), start=s.size;
    for(let k=0;k<=5;k++){
      const t=k/5,f=root+t*length;
      const at=a+twist*t+.012*Math.sin(6*t+i)*t;
      const ca=Math.cos(at),sa=Math.sin(at),[x,y,z]=scalp(at,f);
      const up=Math.max(0,Math.min(.999,(y-1.645)*7.78)), r=Math.sqrt(1-up*up);
      const rise=lift*Math.sin(t*2.36)-.0012*(1.-t);
      s.as(6,[(4/255)**2,(.01+.99*t)**2,strand**2]);
      for(const d of [-1,1]){
        const w=d*width*(1.-.955*t**1.74);
        s.v([x+ca*rise*r-sa*w,y+rise*up,z-sa*rise*r-ca*w],
            [ca*r,up,-sa*r],at/tau,2+f);
      }
      if(k){
        const j=start+k*2;
        s.tri(j-2,j-1,j);
        s.tri(j,j-1,j+1);
      }
    }
  }
  // Curved ribbons for the shoulder-length cut. Travel from the crown to
  // staggered tips, using the same profile as the back of the hair below.
  for(let i=0;i<144;i++){
    const base=s.size, seed=random(), a=.5+random()*(Math.PI-.96)+(i%2)*Math.PI;
    for(let k=0;k<=10;k++){
      const t=k/10;
      s.as(10,[(4/255)**2,(.01+.99*t)**2,seed**2]);
      for(const side of [-1,1]){
        const angle=a+.03*Math.sin(t*7+seed*14)+side*.011*(1-.92*t*t);
        s.v([-.1,1.72-.24*t,0],[Math.cos(angle),0,-Math.sin(angle)],angle/tau,5-.997*t);
      }
      if(k){
        const j=base+2*k;
        s.tri(j-2,j,j-1);
        s.tri(j-1,j,j+1);
      }
    }
  }
  return s.geometry();
}

export function residentBun(s: Shape, low: boolean): void {
  const sides = low ? 16 : 26;
  const rings = [
    [-.098,1.623,.001],[-.110,1.633,.022],[-.120,1.653,.036],[-.124,1.678,.043],
    [-.122,1.692,.041],[-.119,1.704,.036],[-.115,1.713,.029],
    [-.111,1.719,.022],[-.107,1.723,.013],[-.103,1.724,.001],
  ];
  s.skin(rings.map(([x, y, r], k) =>
    Array.from({ length: sides }, (_, i): V3 => {
      const a = i * 2 * Math.PI / sides, twist = a + k * .16;
      const lock = 1 + .11 * Math.sin(twist * 7 + k * .91);
      return [x + Math.cos(a) * r * .91 * lock, y, -Math.sin(a) * r * lock];
    })), (j, i) => [i / sides, 4 + j / (rings.length - 1)]);
}
