import { fromGrid } from "../layout";

// NYC CECM's plaza lengths, south to north, in metres. The local street grid
// stays connected to the game's Seventh Avenue and its existing crossings.
export const PLAZAS = [
  { s: 3657, e: -294, length: 52.73, width: 8.23, name: "EVENING EDITION", trade: "PAPERS   ·   MAGAZINES", colour: "#893e32" },
  { s: 3743, e: -294, length: 28.96, width: 10, name: "CAFÉ MERIDIAN", trade: "ESPRESSO   ·   PASTRIES", colour: "#16534e" },
  { s: 3829, e: -294, length: 63.70, width: 12, name: "THE FLOWER LINE", trade: "BUNCHES   ·   STEMS", colour: "#415540" },
] as const;
export const BARISTA = fromGrid(PLAZAS[1].s, PLAZAS[1].e + 0.7);
