// Starts missions as a visitor would, by real clicks: menu, mission card, Launch.
//   node scripts/test-live.mjs https://space.ihusam.tech <folder for pictures> m1 m2 ...
import { mkdirSync } from "node:fs";
const { open, sleep } = await import("./chrome.mjs");
const [url, out, ...ids] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const p = await open(url, { width: 1280, height: 800, maxSeconds: 170 });
await p.send("Emulation.setFocusEmulationEnabled", { enabled: true });
await p.send("Page.bringToFront");
let failed = 0;
const click = async (sel) => {
  await p.until(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView({block:"center"}); const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width/2, r.y + r.height/2)); })()`, 10);
  await sleep(150);
  const b = await p.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView({block:"center"}); const r = e.getBoundingClientRect(); return [r.x + r.width/2, r.y + r.height/2]; })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await p.send("Input.dispatchMouseEvent", { type, x: b[0], y: b[1], button: "left", clickCount: 1 });
};
const vis = (id) => `!document.getElementById("${id}").classList.contains("hidden")`;
try {
  const t0 = Date.now();
  await p.until('document.querySelector(".bar .play, #menu")', 30);
  if (await p.ev('!!document.querySelector(".bar .play")')) await click(".bar .play");
  await p.until(vis("menu"), 60);
  console.log("menu after", ((Date.now() - t0) / 1000).toFixed(1), "s", await p.ev("[...document.scripts].map(s=>s.src.split('/').pop()).join(' ')"));
  for (const id of ids) {
    try {
      await click('#menu [data-action="missions"]');
      await p.until(vis("missions"), 5);
      await p.ev(`document.querySelector('[data-mission="${id}"]').disabled = false`);
      await sleep(250);
      await click(`[data-mission="${id}"]`);
      await p.until(vis("briefing"), 5);
      const title = await p.ev(`document.getElementById("b-title").textContent`);
      await sleep(250);
      await click('#briefing [data-action="launch"]');
      await p.until(`!(${vis("briefing")})`, 10);
      await p.until(`${vis("hud")} && document.getElementById("h-time").textContent !== "0:00.0"`, 60); // New York loads first
      await sleep(3500);
      const s = await p.ev(`({ hud: ${vis("hud")}, time: document.getElementById("h-time").textContent, pause: ${vis("pause")}, results: ${vis("results")} })`);
      const lum = await p.shot(`${out}/${id}.png`);
      const ok = s.hud && !s.pause && !s.results && s.time !== "0:00.0" && lum > 1;
      ok || failed++;
      console.log(ok ? "PASS" : "FAIL", id, title, JSON.stringify(s), "brightness", lum);
    } catch (e) { failed++; await p.shot(`${out}/${id}-fail.png`); console.log("FAIL", id, String(e).slice(0, 300)); }
    await p.send("Page.reload");
    await sleep(800);
    await p.until(vis("menu"), 60);
  }
  console.log(p.errors.length ? "ERRORS " + [...new Set(p.errors)].join("\n").slice(0, 1500) : "no page errors");
} catch (e) { failed++; console.log("FAIL", String(e).slice(0, 800)); }
await p.close();
process.exit(failed || p.errors.length ? 1 : 0);
