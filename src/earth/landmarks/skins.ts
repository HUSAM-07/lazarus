/**
 * What every wall, roof and beam of a landmark is made of. One shader draws them all; a vertex carries only the
 * number of its skin, and the shader looks its numbers up here (`packSkins`).
 *
 * A facade is a relief of three planes: piers in front, spandrels `d1` behind them, glass `d2` behind those.
 */
export const enum Kind {
  Facade = 0,
  Roof = 1,
  /** Arch-shaped sheet: u in rays, v from the springing ring (0) to the rim (1). */
  Sunburst = 2,
  /** The flat lid of a memorial pool: what is below it is traced. */
  Pool = 3,
  Glow = 4,
  /** Riveted plate: u metres across the member from its middle, v metres along it. */
  Steel = 5,
  /** Two bars with lacing between: holes you see through (its own material, near by). */
  Laced = 6,
  Copper = 7,
  /** A dial: u, v from −1 to 1. */
  Clock = 8,
  Flag = 9,
  /** Falling or standing water in a basin. */
  Water = 10,
  /** Planks along v. */
  Wood = 11,
}
export const enum Stone {
  Plain = 0,
  /** Sawn blocks, thin joints. */
  Ashlar = 1,
  Brick = 2,
  /** Rock-faced blocks with deep joints. */
  Rustic = 3,
  /** Metal or terracotta panels. */
  Panel = 4,
  /** Standing seams. */
  Seams = 5,
  /** Fine upright flutes. */
  Fluted = 6,
}
type C = readonly [number, number, number];
export interface Skin {
  name: string;
  kind?: Kind;
  /** Metres per unit of u and v: a bay (pier to pier) and a storey. */
  bay: number;
  floor: number;
  /** Share of the bay taken by the pier (0.. 1; 1: no openings), sill and head of the window as shares of the storey. */
  pier?: number;
  y0?: number;
  y1?: number;
  /** 0: square heads, 1: round, 2: pointed. */
  arch?: number;
  /** How far spandrels sit behind piers, and glass behind spandrels (m). */
  d1?: number;
  d2?: number;
  /** Lights side by side in one bay, and the bar between them (m, whole width). */
  lights?: number;
  bar?: number;
  wall: C;
  /** 0 stone … 1 polished metal. */
  metal?: number;
  band?: C;
  bandMetal?: number;
  frame?: C;
  /** Share of windows with a light on. */
  lit?: number;
  glass?: C;
  /** How much the glass mirrors head-on. */
  f0?: number;
  /** Plant floors: every `each` storeys, `tall` of them, first at `first`. */
  each?: number;
  tall?: number;
  first?: number;
  stone?: Stone;
  /** Size of the blocks or panels (m): width, height. */
  bw?: number;
  bh?: number;
  /** Fine stripes on the bands (Chrysler), rods in front of the glass (Times): strength 0..1. */
  stripe?: number;
  rods?: number;
  /** The skin of this wall's edges, soffits, copings. */
  plain?: S;
}

/** Skins by name: the order of SKINS below. */
export const enum S {
  roof, coping, limestone, granite, concrete, white, dark, steel, bronze, gold, copper, black,
  esb, esbBase, esbMast, chrysler, chryslerBase, chryslerDark, crown, crownSteel, crownWin,
  wtc1, wtc1Base, wtc3, wtc4, pool, oculusRib, oculusGlass,
  woolworth, woolworthTop, wall40, wall40Base, pine70, spruce, spruceBase, greenRoof,
  flatironBase, flatiron, flatironTop, metlife, metlifePlant,
  gct, gctWing, onevb, rock, park432, park432Void, steinFace, steinSide, cpt, cptPlant,
  hy30, hy10, vesselSkin, garden, gardenGlass, bank, nyt, nytCore, tsq, redGlow, citi, citiLeg,
  unGlass, unMarble, unHall, archStone, met, metWin, gugg, guggTower, screen, mast,
  brooklynStone, brickVault, blueSteel, blueLace, greySteel, greyLace, tanSteel, tanLace, silverSteel, silverLace, narrowsSteel, darkSteel, wood,
  liberty, torchGold, fort, pedestal, globe, clock, flag, water, crownGlow, grass, metRoof, cream, louvre, bankSpire, terrace, jet, rope, cable, narrowsLace, crownWindow,
}

const LIME: C = [0.53, 0.48, 0.4], GRANITE: C = [0.36, 0.345, 0.325], DARK: C = [0.035, 0.037, 0.042];
const GLASS: C = [0.03, 0.035, 0.042];

export const SKINS: Skin[] = [
  { name: "roof", kind: Kind.Roof, bay: 1, floor: 1, wall: [0.24, 0.23, 0.21] },
  { name: "coping", bay: 3, floor: 3, pier: 1, wall: [0.44, 0.42, 0.38], stone: Stone.Ashlar, bw: 1.5, bh: 0.8 },
  { name: "limestone", bay: 1, floor: 1, pier: 1, wall: LIME, stone: Stone.Ashlar, bw: 1.5, bh: 0.75 },
  { name: "granite", bay: 1, floor: 1, pier: 1, wall: GRANITE, stone: Stone.Ashlar, bw: 1.4, bh: 0.6 },
  { name: "concrete", bay: 1, floor: 1, pier: 1, wall: [0.44, 0.42, 0.38], stone: Stone.Panel, bw: 3, bh: 1.5 },
  { name: "white", bay: 1, floor: 1, pier: 1, wall: [0.72, 0.71, 0.68] },
  { name: "dark", bay: 1, floor: 1, pier: 1, wall: [0.06, 0.06, 0.065] },
  { name: "steel", bay: 1, floor: 1, pier: 1, wall: [0.55, 0.56, 0.57], metal: 0.75, stone: Stone.Panel, bw: 1.2, bh: 2.4 },
  { name: "bronze", bay: 1, floor: 1, pier: 1, wall: [0.16, 0.1, 0.05], metal: 0.4 },
  { name: "gold", bay: 1, floor: 1, pier: 1, wall: [0.86, 0.56, 0.16], metal: 0.85 },
  { name: "copper", kind: Kind.Copper, bay: 1, floor: 1, wall: [0.2, 0.36, 0.29] },
  { name: "black", bay: 1, floor: 1, pier: 1, wall: [0.012, 0.012, 0.013] },
  // --- Empire State: limestone piers, pairs of windows between bright steel strips, grey aluminium spandrels.
  { name: "esb", bay: 5.6, floor: 3.72, pier: 0.34, y0: 0.34, y1: 0.9, d1: 0.32, d2: 0.12, lights: 2, bar: 0.34, wall: [0.55, 0.5, 0.42], band: [0.15, 0.15, 0.155], bandMetal: 0.25, frame: [0.62, 0.63, 0.63], lit: 0.2, glass: GLASS, f0: 0.07, stone: Stone.Ashlar, bw: 1.9, bh: 0.93, plain: S.limestone },
  { name: "esbBase", bay: 7, floor: 4.8, pier: 0.4, y0: 0.2, y1: 0.93, d1: 0.5, d2: 0.15, lights: 3, bar: 0.3, wall: [0.54, 0.49, 0.41], band: [0.12, 0.12, 0.12], bandMetal: 0.3, frame: [0.6, 0.6, 0.6], lit: 0.45, glass: GLASS, f0: 0.07, stone: Stone.Ashlar, bw: 1.9, bh: 0.96, plain: S.limestone },
  { name: "esbMast", bay: 1.6, floor: 5, pier: 0.3, y0: 0.05, y1: 0.95, d1: 0.15, d2: 0.05, lights: 1, bar: 0.1, wall: [0.6, 0.6, 0.6], metal: 0.8, band: [0.5, 0.5, 0.5], bandMetal: 0.8, frame: [0.6, 0.6, 0.6], lit: 0.9, glass: [0.14, 0.12, 0.09], f0: 0.12, plain: S.steel },
  // --- Chrysler: white brick, grey brick between the windows of a column, dark bands at the corners.
  { name: "chrysler", bay: 3.3, floor: 3.55, pier: 0.5, y0: 0.32, y1: 0.86, d1: 0.06, d2: 0.18, lights: 1, bar: 0.1, wall: [0.62, 0.6, 0.55], band: [0.3, 0.295, 0.29], stripe: 0.6, frame: [0.2, 0.2, 0.2], lit: 0.2, glass: GLASS, f0: 0.07, stone: Stone.Brick, plain: S.white },
  { name: "chryslerBase", bay: 5.5, floor: 5.2, pier: 0.22, y0: 0.1, y1: 0.85, d1: 0.4, d2: 0.1, lights: 3, bar: 0.12, wall: [0.05, 0.05, 0.055], metal: 0.25, band: [0.5, 0.5, 0.5], bandMetal: 0.8, frame: [0.6, 0.6, 0.6], lit: 0.55, glass: GLASS, f0: 0.08, stone: Stone.Panel, bw: 1.6, bh: 1.2 },
  { name: "chryslerDark", bay: 3.3, floor: 3.55, pier: 0.5, y0: 0.32, y1: 0.86, d1: 0, d2: 0.18, lights: 1, bar: 0.1, wall: [0.33, 0.325, 0.315], band: [0.6, 0.58, 0.54], frame: [0.2, 0.2, 0.2], lit: 0.2, glass: GLASS, f0: 0.07, stone: Stone.Brick, plain: S.steel },
  { name: "crown", kind: Kind.Sunburst, bay: 1, floor: 1, wall: [0.66, 0.67, 0.68], metal: 0.9, lit: 0.8 },
  { name: "crownSteel", bay: 1.1, floor: 3, pier: 1, wall: [0.64, 0.65, 0.66], metal: 0.9, stone: Stone.Seams, bw: 0.55, bh: 2, plain: S.crownSteel },
  { name: "crownWin", bay: 2.2, floor: 3.55, pier: 0.55, y0: 0.3, y1: 0.8, d1: 0, d2: 0.15, wall: [0.62, 0.63, 0.64], metal: 0.9, frame: [0.4, 0.4, 0.4], lit: 0.5, glass: GLASS, f0: 0.1, stone: Stone.Seams, bw: 0.55, bh: 2, plain: S.crownSteel },
  // --- World Trade Center.
  { name: "wtc1", bay: 1.52, floor: 4.06, pier: 0.04, y0: 0.05, y1: 0.99, d1: 0, d2: 0.03, wall: [0.3, 0.32, 0.34], metal: 0.5, band: [0.2, 0.22, 0.25], frame: [0.3, 0.3, 0.3], lit: 0.1, glass: [0.035, 0.05, 0.07], f0: 0.34, each: 45, tall: 1, first: 44, plain: S.steel },
  { name: "wtc1Base", bay: 1.5, floor: 4.0, pier: 0.5, y0: 0.0, y1: 1.0, d1: 0.5, d2: 0.05, wall: [0.5, 0.53, 0.55], metal: 0.45, band: [0.5, 0.5, 0.5], frame: [0.4, 0.4, 0.4], lit: 0.25, glass: [0.09, 0.11, 0.12], f0: 0.3, plain: S.steel },
  { name: "wtc3", bay: 1.52, floor: 4.1, pier: 0.05, y0: 0.12, y1: 0.98, d1: 0, d2: 0.04, wall: [0.3, 0.31, 0.32], metal: 0.6, band: [0.16, 0.18, 0.2], frame: [0.3, 0.3, 0.3], lit: 0.16, glass: [0.03, 0.045, 0.06], f0: 0.27, each: 20, tall: 2, first: 17, plain: S.steel },
  { name: "wtc4", bay: 1.52, floor: 4.1, pier: 0.02, y0: 0.02, y1: 1.0, d1: 0, d2: 0.02, wall: [0.35, 0.37, 0.4], metal: 0.6, band: [0.25, 0.28, 0.32], frame: [0.4, 0.4, 0.4], lit: 0.06, glass: [0.05, 0.065, 0.085], f0: 0.42, plain: S.steel },
  { name: "pool", kind: Kind.Pool, bay: 1, floor: 1, wall: [0.05, 0.05, 0.055] },
  { name: "oculusRib", bay: 1, floor: 1, pier: 1, wall: [0.76, 0.76, 0.75] },
  { name: "oculusGlass", bay: 2.2, floor: 2.4, pier: 0.05, y0: 0.03, y1: 0.97, d1: 0, d2: 0.05, wall: [0.7, 0.7, 0.7], band: [0.7, 0.7, 0.7], frame: [0.7, 0.7, 0.7], lit: 0.5, glass: [0.06, 0.07, 0.08], f0: 0.16 },
  // --- Downtown's old crowns.
  { name: "woolworth", bay: 3.4, floor: 3.9, pier: 0.4, y0: 0.26, y1: 0.86, d1: 0.45, d2: 0.15, lights: 2, bar: 0.32, wall: [0.62, 0.58, 0.49], band: [0.42, 0.4, 0.33], frame: [0.58, 0.55, 0.46], lit: 0.2, glass: GLASS, f0: 0.07, stone: Stone.Fluted, bw: 0.45, bh: 1.3, plain: S.cream },
  { name: "woolworthTop", bay: 3.4, floor: 7.8, pier: 0.34, y0: 0.08, y1: 0.92, arch: 2, d1: 0, d2: 0.6, lights: 2, bar: 0.25, wall: [0.62, 0.58, 0.49], band: [0.45, 0.44, 0.36], frame: [0.5, 0.48, 0.4], lit: 0.3, glass: GLASS, f0: 0.07, stone: Stone.Fluted, bw: 0.4, bh: 1.3, plain: S.cream },
  { name: "wall40", bay: 3.3, floor: 3.6, pier: 0.52, y0: 0.28, y1: 0.84, d1: 0.16, d2: 0.2, lights: 1, bar: 0.1, wall: [0.5, 0.45, 0.37], band: [0.36, 0.33, 0.28], frame: [0.18, 0.18, 0.17], lit: 0.18, glass: GLASS, f0: 0.07, stone: Stone.Brick, plain: S.limestone },
  { name: "wall40Base", bay: 5, floor: 9, pier: 0.4, y0: 0.05, y1: 0.86, arch: 1, d1: 0, d2: 0.7, lights: 3, bar: 0.14, wall: [0.54, 0.5, 0.42], band: [0.2, 0.2, 0.2], frame: [0.12, 0.1, 0.07], lit: 0.5, glass: GLASS, f0: 0.07, stone: Stone.Rustic, bw: 1.4, bh: 0.7, plain: S.limestone },
  { name: "pine70", bay: 3.1, floor: 3.6, pier: 0.5, y0: 0.3, y1: 0.86, d1: 0.22, d2: 0.18, lights: 1, bar: 0.1, wall: [0.56, 0.5, 0.41], band: [0.33, 0.26, 0.19], frame: [0.2, 0.19, 0.17], lit: 0.18, glass: GLASS, f0: 0.07, stone: Stone.Brick, plain: S.limestone },
  { name: "spruce", bay: 2.6, floor: 3.25, pier: 0.42, y0: 0.24, y1: 0.86, d1: 0, d2: 0.16, lights: 1, bar: 0.06, wall: [0.6, 0.61, 0.62], metal: 0.82, frame: [0.2, 0.2, 0.2], lit: 0.2, glass: GLASS, f0: 0.1, stone: Stone.Panel, bw: 1.3, bh: 3.25, plain: S.steel },
  { name: "spruceBase", bay: 4, floor: 4.6, pier: 0.4, y0: 0.2, y1: 0.86, d1: 0, d2: 0.3, lights: 2, bar: 0.12, wall: [0.36, 0.2, 0.13], frame: [0.1, 0.1, 0.1], lit: 0.4, glass: GLASS, f0: 0.07, stone: Stone.Brick },
  { name: "greenRoof", kind: Kind.Copper, bay: 1, floor: 1, wall: [0.17, 0.33, 0.26] },
  // --- Flatiron: rusticated limestone, then twelve storeys of terracotta, arches and a cornice.
  { name: "flatironBase", bay: 4.6, floor: 5.0, pier: 0.42, y0: 0.12, y1: 0.84, d1: 0, d2: 0.5, lights: 3, bar: 0.14, wall: [0.5, 0.45, 0.37], frame: [0.12, 0.16, 0.13], lit: 0.4, glass: GLASS, f0: 0.07, stone: Stone.Rustic, bw: 1.6, bh: 0.62, plain: S.limestone },
  { name: "flatiron", bay: 2.35, floor: 3.95, pier: 0.44, y0: 0.24, y1: 0.8, d1: 0.1, d2: 0.3, lights: 1, bar: 0.1, wall: [0.56, 0.5, 0.4], band: [0.5, 0.44, 0.34], frame: [0.14, 0.17, 0.14], lit: 0.22, glass: GLASS, f0: 0.07, stone: Stone.Rustic, bw: 1.2, bh: 0.44, plain: S.limestone },
  { name: "flatironTop", bay: 4.7, floor: 9.4, pier: 0.3, y0: 0.06, y1: 0.9, arch: 1, d1: 0, d2: 0.5, lights: 2, bar: 0.5, wall: [0.57, 0.51, 0.41], band: [0.45, 0.4, 0.32], frame: [0.5, 0.45, 0.36], lit: 0.25, glass: GLASS, f0: 0.07, stone: Stone.Rustic, bw: 1.2, bh: 0.44, plain: S.limestone },
  // --- Park Avenue.
  { name: "metlife", bay: 1.83, floor: 3.7, pier: 0.32, y0: 0.24, y1: 0.86, d1: 0.36, d2: 0.1, lights: 1, bar: 0.06, wall: [0.5, 0.485, 0.45], band: [0.42, 0.41, 0.385], frame: [0.1, 0.1, 0.1], lit: 0.26, glass: GLASS, f0: 0.08, stone: Stone.Panel, bw: 1.83, bh: 3.7, plain: S.concrete },
  { name: "metlifePlant", bay: 3.66, floor: 7.4, pier: 0.24, y0: 0.06, y1: 0.94, d1: 0, d2: 2.4, lights: 1, bar: 0.1, wall: [0.47, 0.455, 0.42], frame: [0.05, 0.05, 0.05], lit: 0, glass: [0.01, 0.01, 0.011], f0: 0.02, plain: S.concrete },
  { name: "gct", bay: 1, floor: 1, pier: 1, wall: [0.55, 0.49, 0.41], stone: Stone.Ashlar, bw: 1.7, bh: 0.8 },
  { name: "gctWing", bay: 5.2, floor: 6.4, pier: 0.52, y0: 0.16, y1: 0.86, d1: 0, d2: 0.5, lights: 2, bar: 0.14, wall: [0.55, 0.49, 0.41], frame: [0.09, 0.1, 0.08], lit: 0.4, glass: GLASS, f0: 0.07, stone: Stone.Ashlar, bw: 1.7, bh: 0.8, plain: S.gct },
  { name: "onevb", bay: 1.5, floor: 4.6, pier: 0.05, y0: 0.24, y1: 0.98, d1: 0, d2: 0.05, wall: [0.45, 0.46, 0.46], metal: 0.4, band: [0.58, 0.55, 0.5], frame: [0.4, 0.4, 0.4], lit: 0.16, glass: [0.035, 0.05, 0.062], f0: 0.24, plain: S.steel },
  { name: "rock", bay: 2.75, floor: 3.66, pier: 0.46, y0: 0.32, y1: 0.86, d1: 0.34, d2: 0.1, lights: 1, bar: 0.08, wall: [0.55, 0.505, 0.425], band: [0.2, 0.2, 0.2], bandMetal: 0.25, frame: [0.3, 0.3, 0.3], lit: 0.22, glass: GLASS, f0: 0.07, stone: Stone.Ashlar, bw: 1.3, bh: 0.92, plain: S.limestone },
  // --- Billionaires' Row.
  { name: "park432", bay: 4.75, floor: 4.72, pier: 0.34, y0: 0.17, y1: 0.83, d1: 0, d2: 0.55, lights: 1, bar: 0.1, wall: [0.64, 0.63, 0.6], frame: [0.1, 0.1, 0.1], lit: 0.14, glass: [0.03, 0.036, 0.045], f0: 0.13, plain: S.white },
  { name: "park432Void", bay: 4.75, floor: 4.72, pier: 0.34, y0: 0.17, y1: 0.83, d1: 0, d2: 4, lights: 1, bar: 0, wall: [0.64, 0.63, 0.6], frame: [0.1, 0.1, 0.1], lit: 0, glass: [0.02, 0.02, 0.022], f0: 0.0, plain: S.white },
  { name: "steinFace", bay: 2.95, floor: 4.6, pier: 0.05, y0: 0.05, y1: 0.98, d1: 0, d2: 0.06, lights: 1, bar: 0.1, wall: [0.25, 0.19, 0.12], metal: 0.5, band: [0.12, 0.11, 0.1], frame: [0.25, 0.19, 0.12], lit: 0.14, glass: [0.035, 0.042, 0.05], f0: 0.2, plain: S.bronze },
  { name: "steinSide", bay: 1.65, floor: 4.6, pier: 0.62, y0: 0.0, y1: 1.0, d1: 0.5, d2: 0.05, lights: 1, bar: 0.24, wall: [0.62, 0.57, 0.48], band: [0.3, 0.22, 0.13], frame: [0.32, 0.23, 0.13], lit: 0.14, glass: [0.035, 0.042, 0.05], f0: 0.16, stone: Stone.Panel, bw: 0.8, bh: 1.2, plain: S.cream },
  { name: "cpt", bay: 1.5, floor: 4.5, pier: 0.1, y0: 0.04, y1: 0.97, d1: 0.14, d2: 0.03, lights: 1, bar: 0.06, wall: [0.62, 0.63, 0.64], metal: 0.7, band: [0.3, 0.32, 0.34], bandMetal: 0.4, frame: [0.4, 0.4, 0.4], lit: 0.12, glass: [0.04, 0.052, 0.066], f0: 0.27, each: 23, tall: 2, first: 21, plain: S.steel },
  { name: "cptPlant", bay: 1.5, floor: 0.6, pier: 0.06, y0: 0.3, y1: 0.95, d1: 0, d2: 0.3, wall: [0.4, 0.41, 0.42], metal: 0.5, band: [0.4, 0.41, 0.42], frame: [0.3, 0.3, 0.3], lit: 0, glass: [0.02, 0.02, 0.02], f0: 0.02, plain: S.steel },
  // --- West side.
  { name: "hy30", bay: 1.52, floor: 4.15, pier: 0.03, y0: 0.2, y1: 0.99, d1: 0, d2: 0.03, wall: [0.3, 0.32, 0.34], metal: 0.6, band: [0.2, 0.23, 0.27], bandMetal: 0.3, frame: [0.3, 0.3, 0.3], lit: 0.16, glass: [0.032, 0.046, 0.062], f0: 0.27, each: 26, tall: 2, first: 24, plain: S.steel },
  { name: "hy10", bay: 1.52, floor: 4.15, pier: 0.08, y0: 0.22, y1: 0.98, d1: 0, d2: 0.05, wall: [0.36, 0.36, 0.35], metal: 0.5, band: [0.32, 0.32, 0.31], bandMetal: 0.4, frame: [0.3, 0.3, 0.3], lit: 0.18, glass: [0.034, 0.044, 0.055], f0: 0.23, plain: S.steel },
  { name: "vesselSkin", bay: 1, floor: 1, pier: 1, wall: [0.62, 0.3, 0.16], metal: 0.8 },
  { name: "garden", bay: 2.2, floor: 24, pier: 0.86, y0: 0.0, y1: 1, d1: 0.35, d2: 0, wall: [0.44, 0.38, 0.29], band: [0.3, 0.26, 0.2], frame: [0.3, 0.26, 0.2], lit: 0, glass: [0.05, 0.045, 0.04], f0: 0.03, stone: Stone.Panel, bw: 2.2, bh: 6, plain: S.concrete },
  { name: "gardenGlass", bay: 3, floor: 5, pier: 0.08, y0: 0.05, y1: 0.95, d1: 0.1, d2: 0.05, lights: 2, bar: 0.08, wall: [0.2, 0.2, 0.2], band: [0.2, 0.2, 0.2], frame: [0.2, 0.2, 0.2], lit: 0.8, glass: [0.06, 0.05, 0.04], f0: 0.1, plain: S.dark },
  { name: "bank", bay: 1.52, floor: 4.4, pier: 0.03, y0: 0.14, y1: 0.98, d1: 0, d2: 0.03, wall: [0.5, 0.52, 0.52], metal: 0.5, band: [0.46, 0.48, 0.48], frame: [0.4, 0.4, 0.4], lit: 0.18, glass: [0.05, 0.062, 0.066], f0: 0.28, plain: S.steel },
  { name: "nyt", bay: 1.52, floor: 4.2, pier: 0.04, y0: 0.02, y1: 0.98, d1: 0, d2: 0.5, wall: [0.6, 0.6, 0.59], band: [0.4, 0.4, 0.4], frame: [0.4, 0.4, 0.4], lit: 0.3, glass: [0.05, 0.05, 0.05], f0: 0.1, rods: 0.62, plain: S.greySteel },
  { name: "nytCore", bay: 1.52, floor: 4.2, pier: 0.06, y0: 0.1, y1: 0.98, d1: 0, d2: 0.05, wall: [0.4, 0.4, 0.4], band: [0.4, 0.4, 0.4], frame: [0.4, 0.4, 0.4], lit: 0.4, glass: [0.04, 0.045, 0.05], f0: 0.14, plain: S.greySteel },
  { name: "tsq", bay: 2.9, floor: 4.6, pier: 0.9, y0: 0.3, y1: 0.7, d1: 0, d2: 0.1, wall: [0.5, 0.49, 0.47], frame: [0.2, 0.2, 0.2], lit: 0.2, glass: GLASS, f0: 0.07, stone: Stone.Panel, bw: 1.45, bh: 2.3, plain: S.concrete },
  { name: "redGlow", kind: Kind.Glow, bay: 1, floor: 1, wall: [1.5, 0.06, 0.035] },
  { name: "citi", bay: 1.5, floor: 3.9, pier: 0.02, y0: 0.46, y1: 0.98, d1: 0, d2: 0.03, wall: [0.56, 0.57, 0.58], metal: 0.45, band: [0.56, 0.57, 0.58], bandMetal: 0.5, frame: [0.3, 0.3, 0.3], lit: 0.22, glass: [0.03, 0.037, 0.045], f0: 0.17, plain: S.steel },
  { name: "citiLeg", bay: 7.3, floor: 3.9, pier: 1, wall: [0.55, 0.56, 0.57], metal: 0.4, stone: Stone.Panel, bw: 1.8, bh: 1.95 },
  // --- United Nations.
  { name: "unGlass", bay: 1.22, floor: 3.66, pier: 0.05, y0: 0.32, y1: 0.98, d1: 0.05, d2: 0.02, wall: [0.4, 0.42, 0.42], metal: 0.6, band: [0.05, 0.1, 0.095], frame: [0.4, 0.4, 0.4], lit: 0.2, glass: [0.03, 0.07, 0.066], f0: 0.2, each: 11, tall: 1, first: 5, plain: S.unMarble },
  { name: "unMarble", bay: 1, floor: 1, pier: 1, wall: [0.66, 0.65, 0.61], stone: Stone.Ashlar, bw: 1.2, bh: 1.8 },
  { name: "unHall", bay: 3, floor: 12, pier: 0.3, y0: 0.04, y1: 0.96, d1: 0.6, d2: 0.1, lights: 2, bar: 0.1, wall: [0.62, 0.61, 0.57], band: [0.3, 0.3, 0.3], frame: [0.3, 0.3, 0.3], lit: 0.5, glass: [0.05, 0.06, 0.055], f0: 0.12, plain: S.unMarble },
  // --- Museums and the arch.
  { name: "archStone", bay: 1, floor: 1, pier: 1, wall: [0.62, 0.6, 0.55], stone: Stone.Ashlar, bw: 1.5, bh: 0.62 },
  { name: "met", bay: 1, floor: 1, pier: 1, wall: [0.56, 0.52, 0.44], stone: Stone.Ashlar, bw: 1.8, bh: 0.72 },
  { name: "metWin", bay: 7.2, floor: 13.5, pier: 0.56, y0: 0.14, y1: 0.78, d1: 0, d2: 0.6, lights: 3, bar: 0.14, wall: [0.56, 0.52, 0.44], frame: [0.1, 0.1, 0.1], lit: 0.2, glass: GLASS, f0: 0.07, stone: Stone.Ashlar, bw: 1.8, bh: 0.72, plain: S.met },
  { name: "gugg", bay: 1, floor: 1, pier: 1, wall: [0.68, 0.66, 0.6] },
  { name: "guggTower", bay: 2.4, floor: 3.4, pier: 0.16, y0: 0.12, y1: 0.95, d1: 0.1, d2: 0.1, lights: 1, bar: 0.1, wall: [0.55, 0.52, 0.45], band: [0.5, 0.47, 0.41], frame: [0.4, 0.4, 0.38], lit: 0.05, glass: [0.36, 0.34, 0.29], f0: 0.03, stone: Stone.Ashlar, bw: 1.2, bh: 0.85, plain: S.limestone },
  { name: "screen", bay: 1.5, floor: 4.2, pier: 0.12, y0: 0.06, y1: 0.96, d1: 0, d2: 0.02, wall: [0.4, 0.4, 0.4], metal: 0.5, band: [0.3, 0.3, 0.3], frame: [0.3, 0.3, 0.3], lit: 0, glass: [0.22, 0.25, 0.28], f0: 0.2, plain: S.steel },
  { name: "mast", bay: 1, floor: 1, pier: 1, wall: [0.5, 0.5, 0.5], metal: 0.4 },
  // --- Bridges.
  { name: "brooklynStone", bay: 1, floor: 1, pier: 1, wall: [0.42, 0.37, 0.305], stone: Stone.Rustic, bw: 1.5, bh: 0.72 },
  { name: "brickVault", bay: 1, floor: 1, pier: 1, wall: [0.36, 0.27, 0.19], stone: Stone.Brick },
  { name: "blueSteel", kind: Kind.Steel, bay: 1, floor: 1, wall: [0.1, 0.2, 0.31] },
  { name: "blueLace", kind: Kind.Laced, bay: 1, floor: 1, wall: [0.1, 0.2, 0.31] },
  { name: "greySteel", kind: Kind.Steel, bay: 1, floor: 1, wall: [0.31, 0.32, 0.32] },
  { name: "greyLace", kind: Kind.Laced, bay: 1, floor: 1, wall: [0.31, 0.32, 0.32] },
  { name: "tanSteel", kind: Kind.Steel, bay: 1, floor: 1, wall: [0.37, 0.31, 0.225] },
  { name: "tanLace", kind: Kind.Laced, bay: 1, floor: 1, wall: [0.37, 0.31, 0.225] },
  { name: "silverSteel", kind: Kind.Steel, bay: 1, floor: 1, wall: [0.44, 0.455, 0.46] },
  { name: "silverLace", kind: Kind.Laced, bay: 1, floor: 1, wall: [0.44, 0.455, 0.46] },
  { name: "narrowsSteel", kind: Kind.Steel, bay: 1, floor: 1, wall: [0.36, 0.41, 0.43] },
  { name: "darkSteel", kind: Kind.Steel, bay: 1, floor: 1, wall: [0.07, 0.075, 0.08] },
  { name: "wood", kind: Kind.Wood, bay: 1, floor: 1, wall: [0.3, 0.235, 0.165] },
  // --- Liberty.
  { name: "liberty", kind: Kind.Copper, bay: 1, floor: 1, wall: [0.225, 0.42, 0.345] },
  { name: "torchGold", bay: 1, floor: 1, pier: 1, wall: [0.95, 0.62, 0.2], metal: 0.9 },
  { name: "fort", bay: 1, floor: 1, pier: 1, wall: [0.34, 0.325, 0.3], stone: Stone.Rustic, bw: 1.2, bh: 0.55 },
  { name: "pedestal", bay: 1, floor: 1, pier: 1, wall: [0.5, 0.455, 0.385], stone: Stone.Ashlar, bw: 1.6, bh: 0.72 },
  { name: "globe", kind: Kind.Glow, bay: 1, floor: 1, wall: [2.6, 1.9, 1.15] },
  { name: "clock", kind: Kind.Clock, bay: 1, floor: 1, wall: [0.75, 0.68, 0.5] },
  { name: "flag", kind: Kind.Flag, bay: 1, floor: 1, wall: [0.5, 0.5, 0.5] },
  { name: "water", kind: Kind.Water, bay: 1, floor: 1, wall: [0.04, 0.07, 0.07] },
  { name: "crownGlow", kind: Kind.Glow, bay: 1, floor: 1, wall: [2.4, 2.0, 1.4] },
  { name: "grass", kind: Kind.Roof, bay: 1, floor: 1, wall: [0.09, 0.14, 0.04] },
  { name: "metRoof", kind: Kind.Roof, bay: 1, floor: 1, wall: [0.3, 0.31, 0.31] },
  { name: "cream", bay: 1, floor: 1, pier: 1, wall: [0.62, 0.58, 0.49], stone: Stone.Ashlar, bw: 0.9, bh: 0.6 },
  { name: "louvre", bay: 3, floor: 0.5, pier: 0.04, y0: 0.35, y1: 0.95, d1: 0, d2: 0.25, wall: [0.3, 0.3, 0.3], band: [0.3, 0.3, 0.3], frame: [0.3, 0.3, 0.3], lit: 0, glass: [0.015, 0.015, 0.015], f0: 0.02, plain: S.dark },
  { name: "bankSpire", kind: Kind.Laced, bay: 1, floor: 1, wall: [0.6, 0.61, 0.62] },
  { name: "terrace", kind: Kind.Roof, bay: 1, floor: 1, wall: [0.36, 0.34, 0.3] },
  { name: "jet", bay: 1, floor: 1, pier: 1, wall: [0.8, 0.84, 0.86] },
  { name: "rope", bay: 1, floor: 1, pier: 1, wall: [0.3, 0.285, 0.26] },
  { name: "cable", bay: 1, floor: 1, pier: 1, wall: [0.36, 0.33, 0.29] },
  { name: "narrowsLace", kind: Kind.Laced, bay: 1, floor: 1, wall: [0.36, 0.41, 0.43] },
  { name: "crownWindow", kind: Kind.Glow, bay: 1, floor: 1, wall: [0.07, 0.06, 0.045] },
];

export const SKIN_COLUMNS = 9;
/** One row per skin, for a small float texture. Openings are symmetrical, so half the pier is enough. */
export function packSkins(): Float32Array {
  const out = new Float32Array(SKINS.length * SKIN_COLUMNS * 4);
  SKINS.forEach((s, i) => {
    const kind = s.kind ?? Kind.Facade, pier = kind === Kind.Facade ? (s.pier ?? 1) : 1, lights = s.lights ?? 1;
    out.set(
      [
        s.bay, s.floor, kind, s.stone ?? 0,
        pier / 2, s.y0 ?? 0, s.y1 ?? 1, s.arch ?? 0,
        s.d1 ?? 0, s.d2 ?? 0, lights, ((s.bar ?? 0) / s.bay / Math.max(1 - pier, 0.01)) * lights * 0.5,
        ...s.wall, s.metal ?? 0,
        ...(s.band ?? s.wall), s.bandMetal ?? (s.band ? 0 : (s.metal ?? 0)),
        ...(s.frame ?? s.wall), s.lit ?? 0,
        ...(s.glass ?? DARK), s.f0 ?? 0.05,
        s.each ?? 0, s.tall ?? 0, s.first ?? 0, s.stripe ?? 0,
        s.bw ?? 1.5, s.bh ?? 0.75, s.rods ?? 0, 0,
      ],
      i * SKIN_COLUMNS * 4,
    );
  });
  return out;
}
