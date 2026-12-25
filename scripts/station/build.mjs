// node scripts/station/build.mjs <cell…> [--draft] [--no-bake] [--size 2048] [--samples 256] [--out <folder>]
// Runs the module's Python in a headless Blender; writes public/station/<cell>.bin and <cell>.webp. See docs/station/kit.md.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const here = fileURLToPath(new URL(".", import.meta.url));
const blender = process.env.BLENDER ?? "/Applications/Blender.app/Contents/MacOS/Blender";
const args = process.argv.slice(2), first = args.findIndex((a) => a.startsWith("--"));
const cells = first < 0 ? args : args.slice(0, first), flags = first < 0 ? [] : args.slice(first);
if (!cells.length) throw new Error("which module? node scripts/station/build.mjs lab [--draft]");
if (!existsSync(blender)) throw new Error(`no Blender at ${blender} (set BLENDER)`);
// Bakes take turns (two at once would share the GPU and the memory, and both would be slower). Shapes only (--no-bake) never wait.
const LOCK = join(tmpdir(), "lazarus-blender.lock"), pid = join(LOCK, "pid"), wait = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const mine = () => existsSync(pid) && readFileSync(pid, "utf8") === String(process.pid);
function lock() {
  for (let i = 0; ; i++) {
    try {
      mkdirSync(LOCK);
      return writeFileSync(pid, String(process.pid));
    } catch {
      let dead = false;
      try {
        process.kill(Number(readFileSync(pid, "utf8")), 0);
      } catch (e) {
        dead = e.code === "ESRCH" || (e.code === "ENOENT" && i > 6);
      }
      if (dead) rmSync(LOCK, { recursive: true, force: true });
      else if (i === 0) console.log("waiting for another bake");
      wait(500);
    }
  }
}
process.on("exit", () => mine() && rmSync(LOCK, { recursive: true, force: true }));
if (!flags.includes("--no-bake")) lock();
for (const c of cells) {
  const t = Date.now();
  const r = spawnSync(blender, ["-b", "--factory-startup", "--python-exit-code", "1", "-P", join(here, "run.py"), "--", c, ...flags], { encoding: "utf8", maxBuffer: 1 << 28 });
  for (const l of (r.stdout + r.stderr).split("\n")) if (/^\[station|Error|error:|Traceback|^  File|^    |Warning: /.test(l)) console.log(l);
  if (r.status) process.exit(r.status);
  console.log(`${c}: ${((Date.now() - t) / 1000).toFixed(1)} s`);
}
