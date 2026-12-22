// The same frozen Earth frame at different pixel ratios, shown on a 2x display (a MacBook's panel), cropped 1:1.
//   node scripts/earth-ab.mjs <outDir> [ratios=2,1.6]
import { mkdirSync, writeFileSync } from "node:fs";
import { open, sleep } from "./chrome.mjs";
const out = process.argv[2], ratios = (process.argv[3] ?? "2,1.6").split(",").map(Number);
mkdirSync(out, { recursive: true });
const W = 1512, H = 945;
// name: camera, look, and the piece to compare (CSS pixels)
const VIEWS = {
  terrain: ["-1500,700,3500", "-1500,500,-4500", [500, 330, 512, 320]],
  city: ["200,420,1100", "700,60,-1500", [500, 330, 512, 320]],
  forest: ["-3000,g60,-6500", "-2000,g40,-9500", [500, 400, 512, 320]],
  field: ["-4300,g2,-650", "-4500,g8,-1400", [500, 400, 512, 320]],
};
const p = await open(`http://localhost:5198/earth-lab.html?msaa=2`, { width: W, height: H, maxSeconds: 170 });
await p.send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 2, mobile: false });
await p.until("window.__lab?.ready", 90);
for (const [name, [cam, look, [x, y, width, height]]] of Object.entries(VIEWS)) {
  for (const r of ratios) {
    await p.ev(`(() => { const L = __lab; L.renderer.setPixelRatio(${r}); L.composer.setSize(innerWidth, innerHeight); L.view("${cam}", "${look}"); for (let i = 0; i < 40; i++) L.frame(0); })()`);
    // Drawn again in the animation frame that gets captured (no preserved buffer).
    await p.ev(`new Promise((r) => requestAnimationFrame(() => { __lab.frame(0); requestAnimationFrame(r); }))`);
    await sleep(60);
    const shot = await p.send("Page.captureScreenshot", { format: "png", clip: { x, y, width, height, scale: 1 } });
    writeFileSync(`${out}/${name}-${r}.png`, Buffer.from(shot.result.data, "base64"));
  }
}
console.log("errors", p.errors.length);
await p.close();
process.exit(0);
