// Run against a production build. Chrome stays muted while testing audio playback.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { open, sleep } from "./chrome.mjs";

const [url = "http://localhost:4173/", out] = process.argv.slice(2);
if (out) mkdirSync(out, {recursive:true});
const p = await open(url, { width: 1440, height: 900 });
async function click(selector) {
  const [x, y] = await p.ev(`(() => {
    const e = document.querySelector('${selector}');
    const b = e.getBoundingClientRect();
    return [b.left + b.width/2, b.top + b.height/2];
  })()`);
  for (const type of ["mousePressed", "mouseReleased"]) {
    await p.send("Input.dispatchMouseEvent", { type, x, y, clickCount: 1, button: "left" });
  }
}
const snap = async name => { if (out) await p.shot(out + "/" + name + ".png"); };
const visible = id => `Math.abs(document.querySelector('#${id}').getBoundingClientRect().top) <= 1`;
const ch = ["story", "flight", "earth", "missions"];
try {
  await p.until("document.querySelector('.pilot')?.naturalWidth > 0 && document.querySelector('nav a[aria-current]')");
  await sleep(1350);
  const requests = await p.ev("performance.getEntriesByType('resource').map(e=>new URL(e.name).pathname)");
  console.log("Initial requests", requests);
  assert(!requests.some(path => /mp3|vendor-|play-|session-|\.bin/.test(path)));
  await snap("start");
  await click(".sound");
  await p.until("document.querySelector('audio')?.currentTime > .15 && document.querySelector('.sound').ariaPressed==='true'", 15);
  assert(await p.ev("document.querySelector('audio').loop"));
  await p.send("Input.dispatchKeyEvent", {type:"keyDown",code:"KeyM",key:"m"});
  await p.send("Input.dispatchKeyEvent", {type:"keyUp",code:"KeyM",key:"m"});
  assert(await p.ev("document.querySelector('audio').paused && document.querySelector('.sound').ariaPressed==='false'"));
  await click(".menu-toggle");
  await sleep(500);
  await snap("nav");
  await click("dialog a[href=\"#story\"]");
  for (const id of ch) {
    if (id !== "story") await click('.links a[href="#'+id+'"]');
    await p.until(visible(id), 5);
    await sleep(380);
    await snap(id);
    assert(await p.ev(`!!document.querySelector('.links [aria-current][href="#${id}"]')`));
    if (id === "flight") {
      await click(".modes button:last-child");
      assert(await p.ev("document.querySelector('.flight-info p').textContent.includes('gear')"));
    }
    if (id === "earth") {
      await click(".cities button:last-child");
      await sleep(650);
      assert(await p.ev("document.querySelector('.earth-copy p:last-of-type').textContent.includes('Marina')"));
      await snap("dubai");
    }
  }
  await click(".pager button:first-of-type");
  assert.equal(await p.ev("document.querySelector('h3').textContent"), "City Lights");
  await click(".pager button:last-child");
  assert.equal(await p.ev("document.querySelector('h3').textContent"), "First Light");
  await click(".missions .scroll");
  await p.until(visible("start"), 5);
  const performance = await p.ev(`new Promise(resolve=>{
    const times = [];
    requestAnimationFrame(function step(t) {
      times.push(t);
      const fraction = Math.min(1,(t-times[0])/3000);
      window.scrollTo({top:(document.documentElement.scrollHeight-innerHeight)*fraction,behavior:"instant"});
      if(fraction<1) requestAnimationFrame(step);
      else {
        const intervals = times.slice(1).map((time,i)=>time-times[i]).sort((a,b)=>a-b);
        resolve({frames:intervals.length,ms:t-times[0],p95:intervals[Math.floor(.95*intervals.length)]});
      }
    });
  })`);
  console.log("Warm desktop scroll (requestAnimationFrame)", performance);
  await p.send("Emulation.setEmulatedMedia", {features: [{name:"prefers-reduced-motion", value:"reduce"}]});
  for (const [width, height] of [[390,844], [844,390], [768,1024], [320,568], [1024,768]]) {
    await p.send("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: 1, mobile: true});
    for (const id of ["start", ...ch]) {
      await p.ev(`document.getElementById('${id}').scrollIntoView()`);
      await p.until(visible(id), 4);
      await sleep(180);
      assert(await p.ev("document.documentElement.scrollWidth <= innerWidth"));
      assert(await p.ev(`document.querySelector('.bar .play').getBoundingClientRect().right <= innerWidth`));
      if (id === "start") assert(await p.ev("[...document.querySelectorAll('h1 span')].every(e => e.getBoundingClientRect().right < innerWidth - 8)"));
      if (id === "missions") {
        for (let i=0; i<11; i++) {
          await p.ev("document.querySelector('.pager button:last-child').click()");
          assert(await p.ev("document.querySelector('.campaign .play').getBoundingClientRect().bottom < innerHeight - 8"), "Play button cropped at " + width);
        }
      }
      await snap(width + "-" + id);
    }
  }
  assert.deepEqual(p.errors, []);
  console.log("PASS navigation, music request, cities, controls, missions, mobile and reduced motion");
} finally {
  await p.close();
}
