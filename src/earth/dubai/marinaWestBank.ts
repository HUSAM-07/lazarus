import type {SolidGrid} from "../city/solids";
import {Batch, bright, skin, type P2, type Tint} from "./landmarkKit";
import {coastX, mainlandHeight, noise, shoreDistance, streetZ, waterways} from "./layout";
import {marinaSkylineReserve} from "./marinaSites";

const runs = [[6190, streetZ(41) - 24], [streetZ(41) + 24, streetZ(49) - 24],
  [streetZ(49) + 24, 7950]] as const;
const marina = waterways[1];
const waterEdge = -3.6, quay = 2.52;
const wetStone = skin(0x666b68, 8.9), ashlar = skin(0xa99e8a, 8.9);
const coping = skin(0xd5bf9f), beigeTile = skin(0xb4a38c, 8.9), roseTile = skin(0x9b7c62, 8.9);
const planted = skin(0x697447, 7), planter = skin(0xc2ae91), rail = skin(0x718183, 2);
const roof = skin(0x9d988f), soffit = skin(0x4d5353), wood = skin(0xa98158);
const shopGlass = skin(0x365757, 1), balustrade = skin(0x597b81, 1);
const cityGlass = [skin(0x58777b, 1), skin(0x4d6e7d, 1), skin(0x67878e, 1)];
const render = [
  [skin(0xc5ac8e), skin(0xe2caab), skin(0x97866d)],
  [skin(0xb4a9a0), skin(0xd6c6b5), skin(0x8f8378)],
  [skin(0xbca18a), skin(0xdfbfa4), skin(0x927766)],
  [skin(0xc6b9a3), skin(0xe1d1b8), skin(0x918875)],
] as const;

const shoreCache = new Map<string, number>();
function westX(z: number, offset: number): number {
  const key = z + "/" + offset;
  const saved = shoreCache.get(key);
  if (saved !== undefined) return saved;
  const end = marina.findIndex(p => p[1] >= z);
  const a = marina[end - 1], b = marina[end];
  const center = a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]);
  const limit = coastX(z) + Math.max(1, offset);
  let result = NaN, inner = center;
  for (let outer = center - 10; outer > limit; outer -= 10) {
    if (shoreDistance(outer, z) >= offset) {
      for (let i = 0; i < 13; i++) {
        const middle = (outer + inner) * .5;
        if (shoreDistance(middle, z) >= offset) outer = middle;
        else inner = middle;
      }
      result = outer;
      break;
    }
    inner = outer;
  }
  shoreCache.set(key, result);
  return result;
}

function strip(main: Batch, z0: number, z1: number, u: number, v: number, y0: number, y1: number, tint: Tint): void {
  main.face([[westX(z0, u), y0, z0], [westX(z1, u), y0, z1],
    [westX(z1, v), y1, z1], [westX(z0, v), y1, z0]], tint, [0, 1, 0]);
}

function waterfront(main: Batch, grid: SolidGrid): void {
  for (const [start, end] of runs) {
    const sections = Math.ceil((end - start) / 9);
    for (let i = 0; i < sections; i++) {
      const z0 = start + (end - start) * i / sections, z1 = start + (end - start) * (i + 1) / sections;
      const a = westX(z0, waterEdge), b = westX(z1, waterEdge);
      const z = (z0 + z1) * .5;
      if (![a, b, westX(z0, 34), westX(z1, 34)].every(Number.isFinite)) continue;
      const length = Math.hypot(b - a, z1 - z0), angle = Math.atan2(b - a, z1 - z0);
      const edge = (lo: number, hi: number, tint: Tint) =>
        main.face([[a, lo, z0], [b, lo, z1], [b, hi, z1], [a, hi, z0]], tint, [1, 0, 0]);
      edge(-.32, .61, wetStone);
      edge(.61, quay - .22, ashlar);
      edge(quay - .22, quay, coping);
      strip(main, z0, z1, waterEdge, -2.65, quay, quay, coping);
      strip(main, z0, z1, -2.65, -.13, quay, quay, roseTile);
      strip(main, z0, z1, -.13, 16.8, quay, quay, beigeTile);
      strip(main, z0, z1, 16.8, 18.5, quay, quay, roseTile);
      strip(main, z0, z1, 18.5, 34, quay, 4.15, beigeTile);
      // The deck follows the same offset curve as the visible cap and paving.
      const middle0 = (a + westX(z0, 18.5)) * .5, middle1 = (b + westX(z1, 18.5)) * .5;
      const width = Math.min(a - westX(z0, 18.5), b - westX(z1, 18.5));
      grid.addDeck([{x: middle0, z: z0, y: quay}, {x: middle1, z: z1, y: quay}],
        width * .5 * Math.cos(angle));
      const x = (a + b) / 2;
      grid.add({x: x - .09, z, hx: .13, hz: length * .5, angle, y0: -.32, y1: quay});
      const mooring = [6758, 7082, 7600].some(m => Math.abs(m - z) < 7);
      if (!mooring && i > 0 && i + 1 < sections) {
        const r0 = westX(z0, -3.28), r1 = westX(z1, -3.28);
        for (const y of [quay + .47, quay + .99]) {
          main.face([[r0, y, z0], [r1, y, z1], [r1, y + .062, z1], [r0, y + .062, z0]], rail, [1, 0, 0]);
        }
        main.box(r0, z0, .105, .11, quay, quay + 1.052, rail, angle);
        grid.add({x: (r0 + r1) * .5, z, hx: .06, hz: length * .49, angle, y0: quay + .35, y1: quay + 1.05});
      }
      if (i % 3 === 1) {
        const xp = westX(z, 17);
        main.box(xp, z, 2.9, 4.8, quay, quay + .63, planter, angle, planted);
        main.palm(xp + .04, z, quay + .58, 5.45 + noise(13, i) * 2.5, z * .37);
        grid.add({x: xp, z, hx: 1.45, hz: 2.4, angle, y0: quay, y1: quay + .63});
      } else if (i % 6 === 5) {
        const xp = westX(z, 1.7);
        main.box(xp, z, .13, .15, quay, quay + 4.42, rail);
        main.box(xp + .25, z, .7, .25, quay + 4.39, quay + 4.52, rail, angle);
        main.box(xp + .29, z, .48, .2, quay + 4.345, quay + 4.41, bright, angle);
      }
    }
  }

  for (const z of [6758, 7082, 7600]) {
    const land = westX(z, waterEdge + .75), pier = westX(z, -19.5) - 1.05, y = .948, w = 1.12;
    const a = {x: land, z, y: quay + .014}, b = {x: pier, z, y};
    main.face([[land, a.y, z - w], [pier, y, z - w], [pier, y, z + w], [land, a.y, z + w]], wood, [0, 1, 0]);
    for (const s of [-1, 1]) {
      const edge = z + s * w;
      main.face([[land, a.y - .18, edge], [pier, y - .18, edge], [pier, y, edge], [land, a.y, edge]], soffit, [0, 0, s]);
      main.beam([land, a.y + .93, edge], [pier, y + .93, edge], .046, rail, 4);
      for (const t of [.03, .34, .65, .97]) {
        const x = land + (pier - land) * t, h = a.y + (y - a.y) * t;
        main.box(x, edge, .08, .084, h, h + .94, rail);
      }
    }
    grid.addDeck([a, b], w);
  }
}

interface Plot {x: number; z: number; w: number; d: number; angle: number; seed: number; height: number}
function fit(z: number, width: number, seed: number): Plot | undefined {
  const u = 36, x = westX(z, u), slope = (westX(z + 2, u) - westX(z - 2, u)) / 4;
  const angle = -Math.PI / 2 + Math.atan(slope), cos = Math.cos(angle), sin = Math.sin(angle);
  if (!Number.isFinite(x + angle)) return undefined;
  const depth = 15 + noise(seed, 18) * 3.5;
  for (const edge of [-1, 1]) {
    for (const along of [-1, -.5, 0, .5, 1]) {
      const px = x + cos * width * .5 * along + sin * depth * .5 * edge;
      const pz = z - sin * width * .5 * along + cos * depth * .5 * edge;
      const d = shoreDistance(px, pz);
      if (d < 24 || d > 48 || marinaSkylineReserve(px, pz, 3)) return undefined;
    }
  }
  const taller = seed % 7 === 2 || seed % 7 === 5;
  const height = taller ? 32 + 52 * noise(seed, 78) : 18 + 19 * noise(seed, 39);
  return {x, z, w: width, d: depth, angle, seed, height};
}

function podium(main: Batch, grid: SolidGrid, p: Plot): void {
  const {x, z, w, d, angle, seed, height} = p;
  const [stone, fascia, screen] = render[seed % render.length];
  const glass = cityGlass[seed % cityGlass.length];
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const at = (u: number, v: number): P2 => [x + u * cos + v * sin, z - u * sin + v * cos];
  const base = mainlandHeight(x, z) - 1.32, front = -d / 2;
  const plinthH = 10.6 + 2.2 * noise(seed, 52);
  function box(u: number, v: number, width: number, depth: number, y0: number, y1: number,
    wall: Tint, top = wall, collision = false): void {
    const [px, pz] = at(u, v);
    main.box(px, pz, width, depth, y0, y1, wall, angle, top);
    if (collision) grid.add({x: px, z: pz, hx: width / 2, hz: depth / 2, angle, y0, y1});
  }
  function wall(u0: number, u1: number, v: number, a: number, b: number, ink: Tint): void {
    const p0 = at(u0, v), p1 = at(u1, v);
    main.face([[p0[0], a, p0[1]], [p1[0], a, p1[1]], [p1[0], b, p1[1]], [p0[0], b, p0[1]]], ink,
      [-sin, 0, -cos]);
  }

  box(0, 0, w, d - .12, base, 5.4, stone, coping, true);
  box(0, .6, w - 1.15, d - 1.35, 5.4, plinthH, stone, roof, true);
  const shops = Math.max(3, Math.round(w / 7.5));
  const pitch = w / shops;
  for (let i = 0; i < shops; i++) {
    const u = -w * .5 + pitch * (i + .5);
    wall(u - pitch * .39, u + pitch * .39, front + 1.21, 5.62, 8.97, shopGlass);
    const canopy = [skin(0x7f422e), skin(0x3a5d58), skin(0x766443), skin(0x42555d)];
    box(u, front + .79, pitch * .83, 1.56, 8.71, 8.96, canopy[(i + seed) % canopy.length]);
    wall(u - pitch * .22, u + pitch * .22, front + 1.20, 9.13, 9.46, screen);
    if ((i + seed) % 3 === 0) wall(u - pitch * .14, u + pitch * .19, front + 1.205, 5.71, 6.27, bright);
  }
  box(0, 0, w - .16, d - .05, plinthH - .52, plinthH, fascia, roof);
  const stagger = (seed % 3 - 1) * w * .078;
  const upperWidth = w * (.56 + .18 * noise(seed, 41)), upperDepth = d * .75;
  const upperBase = plinthH + .045;
  box(stagger, .66, upperWidth, upperDepth, upperBase, height - 2.1, glass, roof, true);
  box(stagger, .75, upperWidth + .4, upperDepth + .44, height - 2.1, height - 1.3, fascia, roof);
  box(stagger + upperWidth * .1, .75, upperWidth * .63, upperDepth * .68, height - 1.3, height, stone, roof, true);
  for (const side of [-1, 1]) {
    const u = stagger + side * (upperWidth / 2 - .72);
    box(u, -.16, 1.14, upperDepth + .76, upperBase, height - 2.6, stone);
  }
  const wingFace = -upperDepth / 2 + .59;
  for (let y = upperBase + 2.7; y < height - 2.8; y += height > 50 ? 6.2 : 3.1) {
    const [u0, u1] = [stagger - upperWidth * .46, stagger + upperWidth * .46];
    wall(u0, u1, wingFace - .44, y, y + .34, fascia);
    main.top([at(u0, wingFace - .44), at(u1, wingFace - .44), at(u1, wingFace + .07),
      at(u0, wingFace + .07)], y + .34, roof);
  }
  const terrace = stagger > 0 ? -.36 * w : .36 * w;
  if (height < 47 && Math.abs(terrace - stagger) > upperWidth * .54 + 1.6)
    box(terrace, -.42, w * .145, d * .77, plinthH, plinthH + .6, fascia, planted);
  if (height > 42) {
    const side = seed % 2 ? 1 : -1;
    box(stagger + side * upperWidth * .27, .35, upperWidth * .21, upperDepth * .89, height - 9, height + 1.9, stone, fascia);
    wall(stagger - upperWidth * .45, stagger + upperWidth * .45, wingFace - .13, height - 5.7, height - 4.44, balustrade);
  }
}

export function marinaWestBank(main: Batch, grid: SolidGrid): void {
  waterfront(main, grid);
  let seed = 0;
  for (const [start, end] of runs) {
    let z = start + 25;
    while (z < end - 16) {
      const span = 28 + noise(seed, 2) * 20;
      const slope = (westX(z + 2, 36) - westX(z - 2, 36)) * .25;
      const scale = Math.hypot(1, slope) || 1;
      const hz = span / scale * .5 + 4;
      if (z + hz < end) {
        const p = fit(z, span, seed) ?? fit(z, span * .69, seed);
        if (p) podium(main, grid, p);
      }
      z += 2 * hz + 4;
      seed++;
    }
  }
  shoreCache.clear();
}
