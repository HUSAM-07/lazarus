import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, UnsignedByteType } from "three";
import { GRID, PARK_LAND } from "../layout";
import { PARK_H, PARK_W } from "./park";

/** The park's surface map (see `ParkBake.map`), filled when the ground is baked. */
export const parkMap = new Uint8Array(PARK_W * PARK_H * 4);
export const parkTexture = new DataTexture(parkMap, PARK_W, PARK_H, RGBAFormat, UnsignedByteType);
parkTexture.magFilter = LinearFilter;
parkTexture.minFilter = LinearMipmapLinearFilter;
parkTexture.generateMipmaps = true;
parkTexture.anisotropy = 4;

const f = (v: number) => v.toFixed(6);
/** `tParkUv(p)`: where p is on the map; inside the park when both are within 0..1. Reads need `uniform sampler2D tPark`. */
export const PARK_GLSL = /* glsl */ `
#ifndef T_PARK
#define T_PARK
uniform sampler2D tPark;
vec2 tParkUv(vec2 p) {
  vec2 q = p - vec2(${f(GRID.x)}, ${f(GRID.z)});
  return vec2((q.x * ${f(GRID.cos)} + q.y * ${f(GRID.sin)} - ${f(PARK_LAND.e0)}) / ${f(PARK_LAND.e1 - PARK_LAND.e0)}, (q.x * ${f(GRID.sin)} - q.y * ${f(GRID.cos)} - ${f(PARK_LAND.s0)}) / ${f(PARK_LAND.s1 - PARK_LAND.s0)});
}
bool tInPark(vec2 uv) { return max(abs(uv.x - 0.5), abs(uv.y - 0.5)) < 0.5; }
#endif
`;
