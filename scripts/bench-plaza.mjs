// Live frame pacing on the same walk toward Café Meridian. The test server runs on 5198.
// node scripts/bench-plaza.mjs [width height pixelRatio]  (CSS pixels, default 1512 945 2)
import { open, sleep } from "./chrome.mjs";

const [width = 1512, height = 945, ratio = 2] = process.argv.slice(2).map(Number);
if (![width, height, ratio].every(v => Number.isFinite(v) && v > 0)) throw new Error("Expected positive width, height and pixel ratio.");
const page = await open("http://localhost:5198/?bench&mission=m11", { width, height, maxSeconds: 150 });
try {
  await page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: ratio, mobile: false });
  await page.until("window.__saad?.earthSide?.tele.landed", 90);
  await page.ev('__saad.input.press("KeyG")');
  await sleep(150);
  await page.ev('__saad.input.release("KeyG")');
  await page.until('__saad.earthSide.walk.state === "walking"', 35);
  // Enter through the normal ramp sequence, then place the walker at a repeatable starting point.
  const report = await page.ev(`(async () => {
    const S = __saad, e = S.earthSide, w = e.walk, vendor = e.world.square.vendor;
    const { GRID } = await import("/src/earth/layout.ts");
    const at = vendor.clone();
    // Arrival lane on Seventh Avenue. Leave the car behind the walker.
    at.x -= 29 * GRID.cos;
    at.z -= 29 * GRID.sin;
    const cx = at.x - 3 * GRID.sin, cz = at.z + 3 * GRID.cos;
    e.car.placeAt(cx, cz, e.world.terrain.heightAt(cx, cz) + 1, -GRID.sin, GRID.cos);
    at.y = e.world.terrain.heightAt(at.x, at.z) + .2 + 1e7;
    const ahead = at.clone(); ahead.x += GRID.cos; ahead.z += GRID.sin;
    w.astro.place(at, ahead);
    w.astro.firstPerson = true;
    w.astro.camPitch = .02;
    S.renderer.setPixelRatio(${ratio});
    S.composer.setSize(innerWidth, innerHeight);
    await new Promise(r => setTimeout(r, 1200));
    const gaps = [], start = w.position.clone(), begin = performance.now();
    let last = begin;
    S.input.press("KeyW");
    while (last - begin < 11000) {
      await new Promise(r => requestAnimationFrame(r));
      const now = performance.now(); gaps.push(now - last); last = now;
    }
    S.input.release("KeyW");
    gaps.sort((a, b) => a - b);
    return {
      pixels: [S.renderer.domElement.width, S.renderer.domElement.height],
      metres: +w.position.distanceTo(start).toFixed(1),
      fps: +(1000 * gaps.length / (last - begin)).toFixed(1),
      medianMs: +gaps[gaps.length >> 1].toFixed(1),
      p95Ms: +gaps[Math.floor(.95 * gaps.length)].toFixed(1),
    };
  })()`);
  console.log(report);
  if (page.errors.length) throw new Error([...new Set(page.errors)].join("\n"));
  if (report.metres < 5) throw new Error("Walker failed to clear the starting position.");
} finally {
  await page.close();
}
