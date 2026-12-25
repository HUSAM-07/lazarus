// What the Earth would otherwise work out on every visit, the same each time: public/earth/land.bin (the terrain, 17 s) and
// public/earth/car.bin (the car's body, 5 to 12 s).
//   node scripts/build-earth.mjs [land] [car]     writes what is out of date
//   node scripts/build-earth.mjs --check          only says so, and fails (npm run build asks)
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { rolldown } from "rolldown";

const root = fileURLToPath(new URL("..", import.meta.url)), check = process.argv.includes("--check"), only = process.argv.slice(2).filter((a) => !a.startsWith("--"));
// Escape native paths before embedding them in the virtual JavaScript module.
const source = (file) => JSON.stringify(join(root, file));
const JOBS = {
  land: `import { packLand, solveLandscape } from ${source("src/earth/terrain/landscape")}; export const make = (made) => packLand(solveLandscape(), made);`,
  car: `import { buildCar } from ${source("src/earth/car/build")}; import { packCar } from ${source("src/earth/car/mesh")}; export const make = (made) => packCar(buildCar(), made);`,
};
mkdirSync(join(root, "public/earth"), { recursive: true });
let old = false;
for (const [name, code] of Object.entries(JOBS)) {
  if (only.length && !only.includes(name)) continue;
  // All the code that has a say in it, as one text: when that changes, the file is out of date.
  const bundle = await rolldown({ input: "entry", platform: "node", plugins: [{ name: "entry", resolveId: (id) => (id === "entry" ? id : null), load: (id) => (id === "entry" ? { code, moduleType: "ts" } : null) }] });
  const text = (await bundle.generate({ format: "esm", minify: true })).output[0].code, made = createHash("sha1").update(text).digest("hex").slice(0, 12);
  const file = join(root, `public/earth/${name}.bin`);
  const had = existsSync(file) ? ((b) => JSON.parse(b.subarray(4, 4 + b.readUInt32LE(0)).toString()).meta.made)(gunzipSync(readFileSync(file))) : null;
  if (had === made) { console.log(`${name}: up to date`); continue; }
  old = true;
  if (check) { console.error(`public/earth/${name}.bin is out of date: node scripts/build-earth.mjs`); continue; }
  const t = Date.now(), tmp = join(tmpdir(), `lazarus-${name}-${made}.mjs`);
  writeFileSync(tmp, text);
  const packed = gzipSync((await import(pathToFileURL(tmp).href)).make(made), { level: 9 });
  rmSync(tmp);
  writeFileSync(file, packed);
  console.log(`${name}: ${(packed.length / 1e6).toFixed(2)} MB in ${((Date.now() - t) / 1000).toFixed(1)} s`);
}
if (check && old) process.exit(1);
