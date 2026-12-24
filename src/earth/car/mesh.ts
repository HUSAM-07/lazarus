import { type Numbers, pack, type Shape, type unpack } from "../pack";
import type { Part } from "./bag";
import type { CarMesh } from "./build";

/** The car as a file (public/earth/car.bin, by scripts/build-earth.mjs). Places to 1/50 mm. */
const SHAPES: Record<keyof Part, Shape> = {
  p: { stride: 3, row: 0, step: 1 / 65536 }, n: { stride: 4, row: 0, step: 0 }, look: { stride: 4, row: 0, step: 0 }, par: { stride: 4, row: 0, step: 0 }, uv: { stride: 2, row: 0, step: 1 / 65536 }, i: { stride: 3, row: 0, step: 0 },
};
export function packCar(car: CarMesh, made: string) {
  const all: Record<string, [Numbers, Shape]> = {};
  for (const [name, part] of Object.entries(car)) for (const [k, a] of Object.entries(part as Part)) all[`${name}.${k}`] = [a as Numbers, SHAPES[k as keyof Part]];
  return pack({ made }, all);
}
export function unpackCar({ arrays }: ReturnType<typeof unpack>): CarMesh {
  const car: Record<string, Record<string, Numbers>> = {};
  for (const [k, a] of Object.entries(arrays)) { const [name, part] = k.split("."); (car[name] ??= {})[part] = a; }
  return car as unknown as CarMesh;
}
