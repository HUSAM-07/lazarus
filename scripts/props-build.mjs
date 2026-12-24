// node scripts/props-build.mjs [--stage photo|art|shape] [--only camera,torch] [--draft]
// The things to pick up aboard (docs/station/props.md), in three stages: `photo` renders two pictures in Blender, `art` draws all
// print on one sheet in Chrome (scripts/props-art.mjs), `shape` builds the objects in Blender. Writes public/station/props.webp and
// props.bin. Between stages things lie in a folder of the system's temporary directory; without --stage all of it runs, the
// pictures only if they are missing.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url)), args = process.argv.slice(2);
const blender = process.env.BLENDER ?? "/Applications/Blender.app/Contents/MacOS/Blender", work = join(tmpdir(), "lazarus-props");
const stage = args.includes("--stage") ? args[args.indexOf("--stage") + 1] : null, rest = args.filter((a, i) => a !== "--stage" && args[i - 1] !== "--stage");
if (!existsSync(blender)) throw new Error(`no Blender at ${blender} (set BLENDER)`);
mkdirSync(work, { recursive: true });

// The same lock as scripts/station/build.mjs: whoever renders with the graphics card has it to himself.
const LOCK = join(tmpdir(), "lazarus-blender.lock"), pid = join(LOCK, "pid"), wait = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const mine = () => existsSync(pid) && readFileSync(pid, "utf8") === String(process.pid), unlock = () => mine() && rmSync(LOCK, { recursive: true, force: true });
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
process.on("exit", unlock);
function run(cmd, argv, name) {
  const t = Date.now(), r = spawnSync(cmd, argv, { encoding: "utf8", maxBuffer: 1 << 28 });
  for (const l of (r.stdout + r.stderr).split("\n")) if (/^\[props|Error|error:|Traceback|^  File|^    /.test(l)) console.log(l);
  if (r.status) process.exit(r.status);
  console.log(`${name}: ${((Date.now() - t) / 1000).toFixed(1)} s`);
}
const python = (file, ...a) => [blender, ["-b", "--factory-startup", "--python-exit-code", "1", "-P", join(here, "station", file), "--", ...a, work]];
if (stage === "photo" || (!stage && !existsSync(join(work, "lake.png")))) lock(), run(...python("props_photo.py", ...rest), "photo"), unlock();
if (stage === "art" || !stage) run(process.execPath, [join(here, "props-art.mjs"), work], "art");
if (stage === "shape" || !stage) run(...python("props_build.py", ...rest), "shape");
