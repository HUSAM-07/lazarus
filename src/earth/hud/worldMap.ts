import { LAND, WATER } from "../crossing/geography";
import { ARC, lonLat, ROUTE_KM } from "../crossing/globe";

/** Pixels, for a panel half as wide: sharp on a 2× screen. */
const W = 680, H = 430;
const RAD = Math.PI / 180;
/** The middle of the picture, and the size of a radian on it: both cities in, with room for their names. */
const LON = -9, LAT = 36, K = 268;

export const CITIES = {
  newYork: { name: "New York", mark: "N", lon: -73.97, lat: 40.75 },
  dubai: { name: "Dubai", mark: "D", lon: 55.27, lat: 25.2 },
};
export type City = (typeof CITIES)[keyof typeof CITIES];

/** As flown between them, in the map's own words. */
export const ROUTE_LABEL = `${(Math.round(ROUTE_KM / 10) * 10).toLocaleString("en")} km`;

/** The flight's own coasts stop where she can't see them. The rest of this map: Africa, Arabia, the top of South America. */
const FAR: readonly (readonly number[])[] = [
  [-6,35.8,-2,35.1,3,36.9,10,37.3,11,35,10,34,15,32.3,20,31,20,32.8,23,32.7,29,31,32.3,31.2,34,28,35.5,24,37.2,21,38.5,18,43,12,51,12,48,4,40,-3,40,-15,35,-24,28,-33,18,-34,12,-17,13,-6,9,1,9,4.5,4,6.3,-4,5.2,-8,4.5,-13,9,-17,14.7,-16,20,-13,27.5,-10,30],
  [35,29.5,39,21.5,43,13,45,13,52,16,57,19,59.8,22.5,56.6,24.5,56.3,26.3,54,24.2,51.5,24.5,51,26,50,27,48,30,40,33],
  [-80,8,-72,12,-62,10.7,-50,1,-35,-6,-38,-14,-80,-14],
];

/** Lambert's equal-area map about the middle. */
function at(lon: number, lat: number): [number, number] {
  const l = (lon - LON) * RAD, p = lat * RAD, q = LAT * RAD;
  const s = K * Math.sqrt(2 / (1 + Math.sin(q) * Math.sin(p) + Math.cos(q) * Math.cos(p) * Math.cos(l)));
  return [W / 2 + s * Math.cos(p) * Math.sin(l), H / 2 - s * (Math.cos(q) * Math.sin(p) - Math.sin(q) * Math.cos(p) * Math.cos(l))];
}

/** The real coasts between New York and Dubai, the way she flies, and which of the two you are in. Drawn once for each. */
export class WorldMap {
  readonly canvas = document.createElement("canvas");
  private from?: City;

  constructor() {
    this.canvas.width = W;
    this.canvas.height = H;
  }

  draw(from: City, to: City) {
    if (this.from === from) return;
    this.from = from;
    const g = this.canvas.getContext("2d")!;
    g.fillStyle = "#16323e";
    g.fillRect(0, 0, W, H);
    const trace = (points: readonly number[]) => {
      g.beginPath();
      for (let i = 0; i < points.length; i += 2) g.lineTo(...at(points[i], points[i + 1]));
    };
    g.strokeStyle = "rgba(170,201,212,.13)";
    g.lineWidth = 1.5;
    for (let lon = -120; lon <= 90; lon += 15) trace(Array.from({ length: 34 }, (_, i) => i % 2 ? (i - 1) * 2.5 : lon)), g.stroke();
    for (let lat = 0; lat <= 75; lat += 15) trace(Array.from({ length: 86 }, (_, i) => i % 2 ? lat : -120 + i * 2.5)), g.stroke();
    g.lineJoin = g.lineCap = "round";
    g.strokeStyle = "#9db9ae";
    g.fillStyle = "#4d6a62";
    g.lineWidth = 3;
    for (const land of [...LAND, ...FAR]) trace(land), g.closePath(), g.stroke();
    for (const land of [...LAND, ...FAR]) trace(land), g.closePath(), g.fill();
    g.lineWidth = 1.5;
    g.fillStyle = "#16323e";
    for (const sea of WATER) trace(sea), g.closePath(), g.fill(), g.stroke();

    const way: number[] = [];
    for (let i = 0; i <= 60; i++) way.push(...lonLat((ARC * i) / 60, 0));
    trace(way);
    g.strokeStyle = "#0e202a"; g.lineWidth = 10; g.stroke();
    g.strokeStyle = "#ffce8b"; g.lineWidth = 4.5; g.setLineDash([12, 10]); g.stroke(); g.setLineDash([]);

    g.textBaseline = "middle";
    for (const city of [from, to]) {
      const [x, y] = at(city.lon, city.lat), goal = city === to;
      g.beginPath(); g.arc(x, y, 14, 0, 2 * Math.PI);
      g.fillStyle = goal ? "#ffca79" : "#fff"; g.fill();
      g.strokeStyle = "#0e202a"; g.lineWidth = 4; g.stroke();
      g.fillStyle = "#14242b"; g.textAlign = "center"; g.font = "bold 18px system-ui"; g.fillText(city.mark, x, y + 1);
      g.font = "600 28px system-ui";
      g.lineWidth = 7; g.strokeStyle = "#0e202a"; g.fillStyle = goal ? "#ffca79" : "#fff";
      g.strokeText(city.name, x, y + 38); g.fillText(city.name, x, y + 38);
    }
  }
}
