import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat, UnsignedByteType } from "three";

/** Shops that don't exist. */
const NAMES = [
  "ROSSO PIZZA", "Halden Deli", "LUCKY 9 GROCERY", "Bellweather Books", "CORNER BAGELS", "Finch & Daughter", "NAIL ATELIER", "Orchard Pharmacy",
  "THE BRASS LANTERN", "Kwan's Noodles", "EASTSIDE LOCKSMITH", "Marlowe Shoes", "GOLDEN CUP COFFEE", "Pier 40 Oysters", "SUDS LAUNDROMAT", "Vesper",
  "HARDWARE & PAINT", "Lenz Optical", "TAQUERIA LA LUNA", "Amsterdam Flowers", "EMPIRE DRY CLEANERS", "Plum", "DOLLAR HARBOR", "Quill Stationers",
  "NONNA'S", "Tenth Street Tailor", "FRESH JUICE BAR", "Odell Jewelers", "BLUE HERON DINER", "Mott & Vine Wines", "PHONE REPAIR", "Saffron House",
  "GREENMARKET", "Bodega Ramona", "KNICKERBOCKER BANK", "Little Istanbul", "THE UPTOWN GRILL", "Paper Crane Sushi", "CHECKS CASHED", "Rowan",
  "DELI & GRILL 24H", "Harbor Fitness", "LINEN HOUSE", "Cobbler", "MIDTOWN CAMERA", "Bluebird Bakery", "STEAKS & CHOPS", "Nassau Hats",
  "PRINTING COPIES", "Juniper", "IRISH PUB", "Tile & Lighting", "WIG WORLD", "Dumpling Alley", "BARBER SHOP", "Fulton Fish",
  "THE LONG ISLAND BAR", "Astor Piano", "UNISEX SALON", "Hudson Cycles", "SOUVENIRS", "Ivy & Oak", "LIQUORS", "Cafe Meridian",
];

/** The names as coverage, 4 across and 16 down, one byte a texel with mipmaps (2.7 MB). */
export function signTexture(): DataTexture {
  const W = 2048, H = 1024, c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, W, H);
  g.fillStyle = "#fff";
  g.textAlign = "center";
  g.textBaseline = "middle";
  const faces = ["700 46px Georgia, serif", "700 44px Helvetica, Arial, sans-serif", "italic 700 48px Georgia, serif", "800 42px 'Avenir Next Condensed', Arial Narrow, sans-serif"];
  NAMES.forEach((n, i) => {
    g.font = faces[(i * 7 + (i >> 2)) % 4];
    g.fillText(n, ((i % 4) + 0.5) * 512, (Math.floor(i / 4) + 0.52) * 64, 490);
  });
  const px = g.getImageData(0, 0, W, H).data, data = new Uint8Array(W * H);
  // Upside down: rows of a texture go up, and a name's own bottom must be at its cell's bottom.
  for (let row = 0; row < 16; row++) for (let y = 0; y < 64; y++) for (let x = 0; x < W; x++) data[(row * 64 + 63 - y) * W + x] = px[((row * 64 + y) * W + x) * 4];
  const t = new DataTexture(data, W, H, RedFormat, UnsignedByteType);
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
