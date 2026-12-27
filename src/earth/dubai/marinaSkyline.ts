import type {SolidGrid} from "../city/solids";
import {Batch, pool, skin, type P2, type Tint} from "./landmarkKit";
import {MARINA_SITES, type MarinaSite} from "./marinaSites";
import {marinaWestBank} from "./marinaWestBank";

const grade = 5.9;
const metal = skin(0xa5b2b7, 2);
const warmMetal = skin(0xbeb4a5, 2);
const roof = skin(0x96938c);
const shade = skin(0x50575b);
const awning = skin(0x374c56, 2);
const entryGlass = skin(0x365a63, 1);
const planted = skin(0x666d43);
const brightWindow = skin(0xceb593, 1);
const gateGlass = [skin(0x547c91, 1), skin(0x478092, 1), skin(0x568e98, 1)];
const seaGlass = skin(0x668e98, 1);
const silverGlass = skin(0x88a9b0, 1);

const jbrFacades = [
  {wall: skin(0xcaab87), pier: skin(0xdebf98), trim: skin(0xe7cba3), roof: skin(0x967655), glass: skin(0x506c71, 1)},
  {wall: skin(0xd2b095), pier: skin(0xe0bd9f), trim: skin(0xe9ceb0), roof: skin(0x9e795e), glass: skin(0x55727a, 1)},
  {wall: skin(0xc79e7d), pier: skin(0xd5ae89), trim: skin(0xe7c29c), roof: skin(0x987258), glass: skin(0x4b6570, 1)},
  {wall: skin(0xc8b38f), pier: skin(0xd9c29b), trim: skin(0xe0cda7), roof: skin(0x937f61), glass: skin(0x526b71, 1)},
];

interface Envelope {x: number; z: number; w: number; d: number; chamfer: number}
const footprint = (w: number, d: number, chamfer = 0, x = 0, z = 0): Envelope => ({x, z, w, d, chamfer});
const setback = (p: Envelope, dw: number, dd: number): Envelope => ({...p, w: p.w + dw, d: p.d + dd});

// Local elevations and trim share one transform, so the shell, floor bands and screen
// modules remain aligned on every lot even where the road curves away from the canal.
class Tower {
  readonly cos: number;
  readonly sin: number;

  constructor(readonly main: Batch, readonly detail: Batch, readonly site: MarinaSite) {
    this.cos = Math.cos(site.angle);
    this.sin = Math.sin(site.angle);
  }

  point(x: number, z: number): P2 {
    return [this.site.x + x * this.cos + z * this.sin, this.site.z - x * this.sin + z * this.cos];
  }

  plan(p: Envelope): P2[] {
    const left = p.x - p.w / 2, right = p.x + p.w / 2, front = p.z - p.d / 2, back = p.z + p.d / 2;
    if (!p.chamfer) return [this.point(left, front), this.point(right, front), this.point(right, back), this.point(left, back)];
    const cut = p.chamfer;
    return [[left + cut, front], [right - cut, front], [right, front + cut], [right, back - cut],
      [right - cut, back], [left + cut, back], [left, back - cut], [left, front + cut]]
      .map(([x, z]) => this.point(x, z));
  }

  curved(p: Envelope, r: number): P2[] {
    const [hw, hd] = [p.w / 2 - r, p.d / 2 - r];
    const plan: P2[] = [];
    for (let corner = 0; corner < 4; corner++) {
      const a = corner * Math.PI / 2;
      const x = p.x + (corner === 0 || corner === 3 ? hw : -hw);
      const z = p.z + (corner < 2 ? hd : -hd);
      for (let i = 0; i <= 3; i++) {
        const angle = a + i * Math.PI / 6;
        plan.push(this.point(x + r * Math.cos(angle), z + r * Math.sin(angle)));
      }
    }
    return plan;
  }

  box(p: Envelope, y0: number, y1: number, wall: Tint, roofTint = wall, fine = false): void {
    const outline = this.plan(p);
    const batch = fine ? this.detail : this.main;
    batch.loft(outline, outline, grade + y0, grade + y1, wall, roofTint);
  }

  band(plan: P2[], y: number, h: number, tint: Tint, fine = false): void {
    const batch = fine ? this.detail : this.main;
    batch.loft(plan, plan, grade + y, grade + y + h, tint);
  }

  panel(x: number, z: number, w: number, low: number, high: number, tint: Tint, rear = false, fine = false): void {
    this.vertical(x - w / 2, z, x + w / 2, z, low, high, tint, 0, rear ? 1 : -1, fine);
  }

  balcony(x: number, face: number, width: number, reach: number, y: number, side: number,
    fascia: Tint, fine: boolean): void {
    const z = face + side * (reach - .05);
    const a = x - width / 2, b = x + width / 2;
    const batch = fine ? this.detail : this.main;
    const plan = [this.point(a, z), this.point(b, z), this.point(b, face), this.point(a, face)];
    const soffit = grade + y - .24;
    this.panel(x, z, width, y - .24, y + .1, fascia, side > 0, fine);
    batch.face(plan.map(([px, pz]) => [px, soffit, pz]), fascia, [0, -1, 0]);
    if (reach > 1) {
      batch.top(plan, grade + y + .1, roof);
      this.vertical(a, face, a, z, y - .24, y + .1, fascia, -1, 0, fine);
      this.vertical(b, z, b, face, y - .24, y + .1, fascia, 1, 0, fine);
    }
  }

  vertical(x0: number, z0: number, x1: number, z1: number, low: number, high: number,
    tint: Tint, nx: number, nz: number, fine = false): void {
    const a = this.point(x0, z0), b = this.point(x1, z1);
    const batch = fine ? this.detail : this.main;
    batch.face([[a[0], grade + low, a[1]], [b[0], grade + low, b[1]], [b[0], grade + high, b[1]],
      [a[0], grade + high, a[1]]], tint, [nx * this.cos + nz * this.sin, 0, -nx * this.sin + nz * this.cos]);
  }
}

function podium(t: Tower, stone: Tint, edge: Tint, width: number, depth: number, height: number): void {
  const front = -depth / 2;
  t.box(footprint(width, depth, 1.7), -0.08, .55, stone);
  t.box(footprint(width - 1.4, depth - 2.3, 1.4, 0, .4), .56, 5.6, entryGlass, shade);
  for (let i = -3; i <= 3; i++) {
    const x = i * width / 8;
    t.box(footprint(1.05, 1.2, .12, x, front + 1.02), .55, 5.6, stone);
    t.panel(x + .45, front + .91, width / 9, 3.82, 4.22, brightWindow, false, true);
  }
  t.box(footprint(width, 3, .4, 0, front + 1.24), 4.6, 5.07, edge, roof);
  t.box(footprint(width - 1.7, depth - 1, 1.7, 0, .16), 5.1, height - .75, stone, roof);
  const louvreSpan = width * .76;
  t.panel(0, front + .31, louvreSpan, 6.18, height - 1.05, shade);
  for (let y = 6.4; y < height - 1.15; y += .72) {
    t.panel(0, front + .26, louvreSpan, y, y + .25, edge, false, true);
  }
  t.box(footprint(width - 1.1, depth - .65, 1.7), height - .75, height, edge, roof);
  for (const side of [-1, 1]) {
    const x = side * (width * .38);
    t.box(footprint(3.6, depth * .61, .75, x), height + .05, height + .65, stone, planted, true);
  }
}

function residence(t: Tower): void {
  const {height, width, depth, style} = t.site;
  const material = jbrFacades[style];
  const base = 11 + style * 1.25;
  podium(t, material.wall, material.trim, width - .8, depth - .9, base);
  const shaft = footprint(width * .8, depth * .81, 1.6, 0, .5);
  const waist = height - 15 - style * 1.4, crown = height - 6.8;
  t.box(shaft, base, waist, material.wall, material.roof);
  t.box(footprint(shaft.w * .83, shaft.d * .83, 1.3, style % 2 ? 1.6 : -1.15, 1), waist, crown, material.pier, material.roof);
  t.box(footprint(shaft.w * .54, shaft.d * .58, .9, -1.1, 3.15), crown, height - 1.7, material.wall, material.roof);
  t.box(footprint(shaft.w * .56, shaft.d * .6, .95, -1.1, 3.15), height - 1.7, height - .9, material.trim, material.roof);
  t.box(footprint(shaft.w * .26, shaft.d * .37, .55, -2.14, 3.8), height - .9, height, material.pier, material.roof);

  // The canyon-facing elevation recesses glass and loggias between broad masonry piers.
  const storey = (waist - base) / Math.round((waist - base) / 3.28);
  for (const side of [-1, 1]) {
    const face = shaft.z + side * shaft.d / 2;
    const recess = face + side * .045;
    const bay = shaft.w * (style === 3 ? .195 : .152);
    for (const u of [-.34, -.113, .113, .34]) {
      const x = u * shaft.w;
      t.panel(x, recess, bay, base + .23, waist - .2, material.glass, side === 1);
      if (Math.abs(u) > .2) {
        t.box(footprint(.56, .96, 0, x + u * 1.65, face + side * .45), base, waist,
          material.pier);
      }
      for (let k = 1; base + k * storey < waist - .2; k++) {
        const y = base + k * storey;
        const deep = (side < 0 || style === 3) && (Math.abs(u) > .2 || style === 1);
        const reach = deep ? 1.56 : .48;
        const sharedBand = k % 2 === 0;
        if (deep || sharedBand) {
          t.balcony(x, face, bay + .45, reach, y, side, material.trim, !sharedBand);
        }
        if (deep) {
          const bow = face + side * (reach - .18);
          t.panel(x, bow, bay + .18, y + .16, y + .81, shade, side === 1, true);
          t.panel(x, bow + side * .01, bay + .3, y + .81, y + .91, warmMetal, side === 1, true);
          if ((k + style) % 5 === 1 && u < 0) {
            t.panel(x + bay * .25, recess + side * .012, bay * .22, y + .29, y + 1.62, brightWindow, side === 1, true);
          }
        }
      }
    }
    // Setbacks terminate in short colonnades and recessed mechanical grilles.
    for (let i = -3; i <= 3; i++) {
      const x = i * shaft.w * .096;
      t.panel(x, 1 + side * shaft.d * .415 + side * .05, shaft.w * .056, waist + 2.4, crown - 1.12,
        material.glass, side === 1);
    }
  }

  for (const side of [-1, 1]) {
    const x = side * (shaft.w / 2 + .044), w = shaft.d * .18;
    for (const z of [-.24 * shaft.d, .14 * shaft.d]) {
      t.vertical(x, z - w / 2, x, z + w / 2, base, waist, material.glass, side, 0);
      for (let y = base + storey; y < waist - .1; y += storey * 2) {
        t.vertical(x + side * .014, z - w / 2, x + side * .014, z + w / 2, y - .21, y + .08, material.pier, side, 0);
      }
    }
    const wing = footprint(2.6 + style * .25, shaft.d * .38, .6, side * (shaft.w / 2 - .2), shaft.z + 1.6 * side);
    t.box(wing, base, waist - 8.5 + side * 2, material.pier, material.roof);
    t.box(setback(wing, .42, .42), waist - 9 + side * 2, waist - 8.45 + side * 2, material.trim, material.roof);
  }
  for (const y of [base + 1.42, waist, crown]) {
    const trim = y === crown ? footprint(shaft.w * .84, shaft.d * .84, 1.5, style % 2 ? 1.6 : -1.15, 1)
      : setback(shaft, 1.2, 1.1);
    t.box(trim, y - .55, y + .11, material.trim, material.roof);
  }
}

function marinaGate(t: Tower): void {
  const {width, depth, height, style} = t.site;
  const glazing = gateGlass[style];
  const base = 23 + style * 1.9;
  podium(t, skin(0x9d9790), metal, width - 1.1, depth - .8, 9.8);
  t.box(footprint(width - 3.8, depth - 3.4, 2), 9.8, base - 1.1, entryGlass, shade);
  for (let i = 0; i < 3; i++) {
    t.box(footprint(width - 3.4 + i, depth - 2.7 + i * .59, 2.2), 10.8 + i * 4.65, 11.44 + i * 4.65, metal, roof);
  }
  t.box(footprint(width - 1.5, depth - 1.2, 2.3), base - 1.15, base, metal, roof);
  const main = footprint(width * .79, depth * .75, 1.45, (style - 1) * 1.05);
  const waist = height - 16 - style * 2;
  t.box(main, base, waist, glazing, shade);
  t.box(footprint(main.w * .78, main.d * .8, 1.45, main.x - 1.9, 1.0), waist, height - 6.4, glazing, roof);
  t.box(footprint(main.w * .77, main.d * .8, 1.45, main.x - 1.9, 1.0), height - 6.4, height - 4.1, shade);
  const full = t.plan(setback(main, .54, .58));
  for (let floor = 1; base + floor * 3.85 < waist; floor++) {
    const h = base + floor * 3.85;
    if (floor % 6 === 0) t.band(full, h - .5, .64, metal);
    const sw = floor % 10 >= 5;
    for (const side of [-1, 1]) {
      const x = ((side === 1) === sw ? -.078 : .073) * main.w + main.x;
      const front = side * main.d / 2;
      const slabWidth = main.w * (style === 1 ? .78 : .69);
      const depth = 1.65 + (sw ? .28 : 0);
      t.balcony(x, front, slabWidth, depth, h, side, metal, floor % 2 !== 0);
      t.panel(x, front + side * (depth - .25), slabWidth - .65, h + .19, h + .89,
        silverGlass, side === 1, true);
    }
  }
  for (const side of [-1, 1]) {
    const x = main.x + side * (main.w * .39);
    const crown = height - (side === 1 ? 5.4 : .45);
    t.box(footprint(1.02, 1.4, .15, x, -main.d / 2 - .13), base, crown, warmMetal);
    t.box(footprint(.65, 1.25, .15, x + side * 1.1, main.d / 2 + .03), base, waist + 1, metal);
    t.box(footprint(1.08, main.d * .88, .2, x, -.18), crown - .62, crown, warmMetal);
  }
  t.box(footprint(main.w * .81, 1.36, .22, main.x - .62, -main.d / 2 - .13), height - .65, height, warmMetal);
  t.box(footprint(main.w * .57, 1.3, .17, main.x - 2, main.d * .31), height - 1.5, height - .88, metal);
}

function addressBeach(t: Tower): void {
  const {width, depth, height} = t.site;
  podium(t, skin(0xbdaca0), warmMetal, width - 2.3, depth - 2.4, 14);
  const lower = t.curved(footprint(width - 3, depth - 3.3), 8);
  t.main.loft(lower, lower, grade + 14, grade + 21.5, seaGlass, roof);
  t.band(lower, 14.23, .72, warmMetal);
  t.band(lower, 19.6, 1.25, warmMetal);
  for (const side of [-1, 1]) {
    const rings = [
      {y: 20.5, p: footprint(40, 38.8, 0, side * 25.6), r: 11.1},
      {y: 76, p: footprint(35.8, 35.3, 0, side * 25.3), r: 10},
      {y: 226, p: footprint(31.7, 34.7, 0, side * 24), r: 10.15},
      {y: height - 43, p: footprint(37, 36.4, 0, side * 25), r: 10.6},
    ];
    for (let n = 1; n < rings.length; n++) {
      const a = rings[n - 1], b = rings[n];
      t.main.loft(t.curved(a.p, a.r), t.curved(b.p, b.r), grade + a.y, grade + b.y, seaGlass);
      for (let y = Math.ceil(a.y / 4) * 4; y < b.y; y += 4) {
        const u = (y - a.y) / (b.y - a.y);
        const lerp = (l: number, r: number) => l + (r - l) * u;
        const p = footprint(lerp(a.p.w, b.p.w) + .9, lerp(a.p.d, b.p.d) + .9, 0, lerp(a.p.x, b.p.x));
        t.band(t.curved(p, lerp(a.r, b.r)), y, y % 16 === 0 ? .47 : .24, metal, y % 8 !== 0);
      }
    }
    const finX = side * 36.5;
    t.box(footprint(.83, .82, .09, finX, -13.85), 25, 230, warmMetal, warmMetal, true);
  }
  // The resort's opening is left entirely clear between the podium and sky bridge.
  // Four continuous curved skins form the glazed top, chamfered cap and pool parapet.
  const rings = [
    {y: height - 45, p: footprint(88, 36.8), r: 11.5},
    {y: height - 38, p: footprint(91.6, 39.8), r: 12.1},
    {y: height - 9, p: footprint(91.6, 40), r: 12.1},
    {y: height - 4.6, p: footprint(85.2, 37.5), r: 11.2},
    {y: height, p: footprint(82.2, 33.4), r: 10.7},
  ];
  const bridgeSoffit = t.curved(rings[0].p, rings[0].r);
  t.main.face(bridgeSoffit.map(([x, z]) => [x, grade + rings[0].y, z]), shade, [0, -1, 0]);
  for (let i = 1; i < rings.length; i++) {
    const a = rings[i - 1], b = rings[i];
    t.main.loft(t.curved(a.p, a.r), t.curved(b.p, b.r), grade + a.y, grade + b.y,
      i === 1 || i > 2 ? warmMetal : seaGlass, i === rings.length - 1 ? roof : undefined);
  }
  for (let y = height - 36; y < height - 10; y += 3.45) {
    t.band(t.curved(footprint(92, 40.5), 12.1), y, .28, metal);
  }
  const poolPlan = t.curved(footprint(62, 11.3, 0, -2, -5.4), 3.05);
  t.main.top(poolPlan, grade + height + .08, pool);
  t.band(poolPlan, height, .089, awning);
}

export function marinaSkyline(main: Batch, detail: Batch, grid: SolidGrid): void {
  for (const site of MARINA_SITES) {
    const t = new Tower(main, detail, site);
    const {width:w,depth:d,angle,height}=site;
    const block=(u:number,width:number,depth:number,base:number,top:number)=>{
      const [x,z]=t.point(u,0);
      grid.add({x,z,hx:width*.5,hz:depth*.5,angle,y0:grade+base,y1:grade+top});
    };
    // The central opening at the Address stays flyable.
    if(site.family==="Address"){
      block(0,w-2.3,d-2.4,0,21.5);
      for(const side of [-1,1])block(side*25,38,37,21.5,height-43);
      block(0,w-2,d-3,height-43,height);
    }else{
      const podiumH=site.family==="JBR"?11+site.style*1.25:15;
      block(0,w-1,d-1,0,podiumH);
      block(0,w*.81,d*.81,podiumH,height);
    }
    if (site.family === "Address") addressBeach(t);
    else if (site.family === "Marina Gate") marinaGate(t);
    else residence(t);
  }
  marinaWestBank(main, grid);
}
