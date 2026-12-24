// node scripts/hands-build.mjs [--draft] [--look <path-prefix>] [--stage shape]
// Sculpts and bakes the first-person hands in a headless Blender (scripts/hands/build.py); writes public/hands.bin and hands.*.webp.
// Its bakes take turns with the station's (the lock of scripts/station/build.mjs, taken in scripts/hands/mesh.py). See docs/station/hands.md.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const here = fileURLToPath(new URL(".", import.meta.url));
const blender = process.env.BLENDER ?? "/Applications/Blender.app/Contents/MacOS/Blender";
if (!existsSync(blender)) throw new Error(`no Blender at ${blender} (set BLENDER)`);
const t = Date.now();
const r = spawnSync(blender, ["-b", "--factory-startup", "--python-exit-code", "1", "-P", join(here, "hands/build.py"), "--", ...process.argv.slice(2)], { encoding: "utf8", maxBuffer: 1 << 28 });
for (const l of (r.stdout + r.stderr).split("\n")) if (/^\[hands|Error|error:|Traceback|^  File|^    |Warning: /.test(l)) console.log(l);
console.log(`hands: ${((Date.now() - t) / 1000).toFixed(1)} s`);
process.exit(r.status ?? 1);
