type MarinaFamily = "JBR" | "Marina Gate" | "Address";

export interface MarinaSite {
  name: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  angle: number;
  height: number;
  family: MarinaFamily;
  style: number;
}

// Lots follow the game's canal and road survey. Dimensions include every facade projection.
const lots: readonly (readonly [string, number, number, number, number, number, number, MarinaFamily, number])[] = [
  ["Address Beach Resort", -1307, 7872, 95, 45, -1.54, 301, "Address", 0],
  ["Marina Gate I", -1070, 6452, 50, 38, -1.44, 205, "Marina Gate", 0],
  ["Marina Gate II", -1135, 6492, 55, 40, -1.44, 257, "Marina Gate", 1],
  ["Jumeirah Living Marina Gate", -1036, 6540, 53, 40, -1.44, 224, "Marina Gate", 2],
  ["Murjan 1", -992, 6680, 42, 33, -1.48, 150, "JBR", 0],
  ["Murjan 3", -1136, 6732, 43, 34, -1.49, 175, "JBR", 1],
  ["Murjan 5", -1070, 6778, 37, 30, -1.49, 124, "JBR", 2],
  ["Sadaf 2", -950, 6839, 43, 33, -1.57, 143, "JBR", 1],
  ["Sadaf 4", -1090, 6865, 47, 34, -1.56, 163, "JBR", 0],
  ["Sadaf 6", -1210, 6920, 38, 33, -1.57, 130, "JBR", 3],
  ["Bahar 1", -911, 7009, 39, 33, -1.62, 151, "JBR", 2],
  ["Bahar 4", -1049, 7079, 42, 32, -1.61, 130, "JBR", 1],
  ["Bahar 6", -1150, 7116, 35, 30, -1.57, 114, "JBR", 0],
  ["Rimal 2", -906, 7166, 42, 34, -1.6, 177, "JBR", 0],
  ["Rimal 4", -973, 7240, 44, 35, -1.56, 138, "JBR", 3],
  ["Rimal 6", -1064, 7286, 39, 32, -1.55, 150, "JBR", 1],
  ["Amwaj 1", -973, 7429, 42, 33, -1.58, 134, "JBR", 3],
  ["Amwaj 3", -1061, 7374, 42, 34, -1.58, 157, "JBR", 2],
  ["Amwaj 5", -1171, 7518, 34, 29, -1.58, 108, "JBR", 1],
  ["Shams 1", -1129, 7636, 45, 36, -1.58, 154, "JBR", 2],
  ["Shams 2", -1190, 7622, 35, 32, -1.58, 114, "JBR", 0],
  ["Shams 4", -1217, 7721, 41, 34, -1.59, 145, "JBR", 3],
];

export const MARINA_SITES: readonly MarinaSite[] = lots.map(([name, x, z, width, depth, angle, height, family, style]) =>
  ({name, x, z, width, depth, angle, height, family, style}));

const footprints = MARINA_SITES.map(({x, z, width, depth, angle}) => ({
  x, z, halfW: width / 2, halfD: depth / 2, cos: Math.cos(angle), sin: Math.sin(angle),
}));

export function marinaSkylineReserve(x: number, z: number, pad = 0): boolean {
  if (x < -1350 - pad || x > -870 + pad || z < 6400 - pad || z > 7930 + pad) return false;
  return footprints.some(site => {
    const dx = x - site.x, dz = z - site.z;
    const u = dx * site.cos - dz * site.sin;
    const v = dx * site.sin + dz * site.cos;
    return Math.abs(u) <= site.halfW + pad && Math.abs(v) <= site.halfD + pad;
  });
}
