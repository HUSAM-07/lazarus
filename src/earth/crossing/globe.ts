import { Quaternion, Vector3 } from "three";
import { EARTH } from "../layout";

/**
 * Two cities, each with its own flat map, on one planet. Everything here is in the ROUTE's axes: x through New York,
 * z the pole of the great circle to Dubai. A place is then (a, b): radians along the way, and to the left of it.
 */
const RAD = Math.PI / 180;
const globe = (lon: number, lat: number) => new Vector3(Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.cos(lon * RAD));
const X = globe(-73.97, 40.75), end = globe(55.27, 25.2);
const Z = new Vector3().crossVectors(X, end).normalize(), Y = new Vector3().crossVectors(Z, X);
const pole = new Vector3(0, 1, 0);

/** The whole way (rad), and as the crow flies on the real Earth (km). */
export const ARC = X.angleTo(end);
export const ROUTE_KM = 6371 * ARC;

const route = (p: Vector3) => new Vector3(p.dot(X), p.dot(Y), p.dot(Z));
export function along(lon: number, lat: number): [number, number] {
  const p = route(globe(lon, lat));
  return [Math.atan2(p.y, p.x), Math.asin(Math.max(-1, Math.min(1, p.z)))];
}
/** Back from (a, b) to longitude and latitude. */
export function lonLat(a: number, b: number): [number, number] {
  const u = Math.cos(b) * Math.cos(a), v = Math.cos(b) * Math.sin(a), w = Math.sin(b);
  const y = u * X.y + v * Y.y + w * Z.y;
  return [Math.atan2(u * X.x + v * Y.x + w * Z.x, u * X.z + v * Y.z + w * Z.z) / RAD, Math.asin(y) / RAD];
}

/** The planet under one point of a flat map: `c` straight down, `e` and `s` the map's +x and +z. */
export class Under {
  readonly c = new Vector3();
  readonly e = new Vector3();
  readonly s = new Vector3();
  get a() { return Math.atan2(this.c.y, this.c.x); }
  get b() { return Math.asin(Math.max(-1, Math.min(1, this.c.z))); }

  /** Which way the route runs on the map here (rad clockwise from −z). `way`: 1 to Dubai, −1 to New York. */
  course(way: number) {
    const a = this.a, x = -Math.sin(a) * way, y = Math.cos(a) * way;
    return Math.atan2(x * this.e.x + y * this.e.y, -(x * this.s.x + y * this.s.y));
  }

  /** Between the cities there is no map: turn it so that flying the route means flying `heading` on it. */
  onRoute(a: number, b: number, heading: number, way: number) {
    const ca = Math.cos(a), sa = Math.sin(a), sb = Math.sin(b), cb = Math.cos(b), ch = Math.cos(heading), sh = Math.sin(heading);
    this.c.set(cb * ca, cb * sa, sb);
    const fx = -sa * way, fy = ca * way, rx = sb * ca * way, ry = sb * sa * way, rz = -cb * way;
    this.e.set(fx * sh + rx * ch, fy * sh + ry * ch, rz * ch);
    this.s.set(-fx * ch + rx * sh, -fy * ch + ry * sh, rz * sh);
    return this;
  }
}

/** A city's flat map laid on the planet: `north` is the true bearing of its −z axis (rad). */
export class CityMap {
  private c: Vector3;
  private e: Vector3;
  private s: Vector3;
  private dir = new Vector3();
  private q = new Quaternion();

  constructor(lon: number, lat: number, north: number) {
    const c = globe(lon, lat), n = pole.clone().addScaledVector(c, -c.y).normalize(), e = new Vector3().crossVectors(n, c);
    this.c = route(c);
    this.e = route(e.clone().multiplyScalar(Math.cos(north)).addScaledVector(n, -Math.sin(north)));
    this.s = route(n.multiplyScalar(-Math.cos(north)).addScaledVector(e, -Math.sin(north)));
  }

  under(x: number, z: number, out: Under) {
    const d = Math.hypot(x, z), t = d / EARTH.curveRadius;
    if (d < 1) return out.c.copy(this.c), out.e.copy(this.e), out.s.copy(this.s), out;
    this.dir.copy(this.e).multiplyScalar(x / d).addScaledVector(this.s, z / d);
    out.c.copy(this.c).multiplyScalar(Math.cos(t)).addScaledVector(this.dir, Math.sin(t));
    this.q.setFromAxisAngle(this.dir.crossVectors(this.c, this.dir).normalize(), t);
    out.e.copy(this.e).applyQuaternion(this.q);
    out.s.copy(this.s).applyQuaternion(this.q);
    return out;
  }
}

export const NEW_YORK = new CityMap(-73.97, 40.75, 0);
/** Dubai's map runs along its coast: "north" on it is north-east. */
export const DUBAI = new CityMap(55.27, 25.2, 45 * RAD);
