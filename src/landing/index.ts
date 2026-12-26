import "./index.css";
import soundtrack from "./art/homebound.mp3?url";
import { save } from "../game/save";

// Preserve links used by the game's dev tools and flight regression tests.
if (import.meta.env.DEV) {
  const params = new URLSearchParams(location.search);
  if (["bench", "mission", "autostart", "earth", "screen", "demo", "audiocheck", "autopilot", "warp", "pos", "view", "cruise"].some(key => params.has(key))) {
    location.replace("/play/" + location.search + location.hash);
  }
}

const select = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const frame = select(".frame");
const menu = select<HTMLDialogElement>("#directory");
const links = document.querySelectorAll<HTMLAnchorElement>("nav a");
const chapters = ["start", "story", "flight", "earth", "missions"].map(id => document.getElementById(id)!);

// Keep the same fixed-width label, even while the letters decode on rollover.
for (const link of links) {
  if (!link.closest(".links")) continue;
  const label = link.textContent;
  link.setAttribute("aria-label", label);
  let timer: number;
  link.onpointerenter = event => {
    if (reduced.matches || event.pointerType !== "mouse") return;
    let step = 0;
    timer = window.setInterval(() => {
      const noise = "01LZR/".repeat(3);
      link.textContent = label.slice(0, step) + noise.slice(step * 2, step + label.length);
      if (++step > label.length) clearInterval(timer);
    }, 36);
  };
  link.onpointerleave = () => {
    clearInterval(timer);
    link.textContent = label;
  };
}

select(".menu-toggle").onclick = () => menu.showModal();
menu.querySelector("button")!.onclick = () => menu.close();
menu.addEventListener("click", event => {
  if ((event.target as Element).closest("a")) menu.close();
  if (event.target === menu) {
    const b = menu.getBoundingClientRect();
    if (event.clientX < b.left || event.clientX > b.right || event.clientY < b.top || event.clientY > b.bottom) menu.close();
  }
});

// Only start downloading the soundtrack on explicit input. Pages in the back
// cache keep their playhead but never play over the game.
const sound = select<HTMLButtonElement>(".sound");
const soundLabel = select(".sound span");
let track: HTMLAudioElement | undefined;
let enabled = false;
function music(on: boolean) {
  enabled = on;
  sound.setAttribute("aria-pressed", String(on));
  soundLabel.textContent = on ? "Sound on" : "Sound off";
  if (!on || document.hidden) {
    track?.pause();
    return;
  }
  if (!track) {
    track = new Audio(soundtrack);
    track.loop = true;
    track.volume = Math.min(1, Math.max(0, save.settings.volume * save.settings.musicVolume || 0));
    document.body.append(track);
  }
  track.play().catch(error => {
    if (error.name === "AbortError") return;
    music(false);
    soundLabel.textContent = "Retry sound";
  });
}
sound.onclick = () => music(!enabled);
document.addEventListener("keydown", event => {
  if (!event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey && event.code === "KeyM") music(!enabled);
});
document.addEventListener("visibilitychange", () => music(enabled));
window.addEventListener("pagehide", () => track?.pause());
window.addEventListener("pageshow", () => { if (enabled) music(true); });

function choices(group: string, paragraph: string, descriptions: string[]) {
  const copy = select(paragraph);
  const options = document.querySelectorAll<HTMLButtonElement>(group + " button");
  const text = [copy.textContent, ...descriptions];
  options.forEach((button, index) => {
    button.onclick = () => {
      options.forEach(b => b.setAttribute("aria-pressed", String(b === button)));
      copy.textContent = text[index];
    };
  });
}

choices(".modes", ".flight-info p", [
  "Fan the wings with G to arm the cannons. Break up the smaller rocks and save your missiles for a clear lock.",
  "Lower the gear with L. Stay level and ease onto the pad before the hover jets run out of fuel.",
]);
choices(".cities", ".earth-copy p:not(.index)", [
  "Fly in over the Gulf. Walk beneath the Burj Khalifa or head to the Marina and ask Leila about her boat.",
]);

// Short editorial summaries, independent of the simulation and its Three.js dependencies.
const missions = [
  [select("h3").textContent, select(".brief p").textContent],
  ["Black Box", "Follow five faint beacons into the shadows of the Moon. Bring back the probes’ data cores."],
  ["Clear the Lane", "An evacuation convoy is inbound. Break up the ten rocks drifting across its path."],
  ["Heart of the Moon", "Dive into the blast crater. Hold still long enough to scan the burning core, then get out."],
  ["No Time for Caution", "The Endurance is spinning out of control. Match its rotation in the Ranger, dock and steady the station."],
  ["Touchdown", "A single relay pad survived on the far side. Land the Ranger before the hover jets run dry."],
  ["Magnificent Desolation", "Set the Lazarus down at Tranquility Base. Climb out and plant a flag on the crater floor."],
  ["Harbor", "Request clearance and bring the ship into Harbor station at walking pace."],
  ["Workday", "Float inside Harbor. Restore power, fix the air scrubber and isolate a leak before pressure drops."],
  ["Homecoming", "Ride the plasma through the atmosphere. Follow New York Harbor to Idlewild and set her down."],
  ["City Lights", "Your car is still in the hangar. Cross the Queensboro Bridge and drive into Times Square."],
];
let mission = 0;
document.querySelectorAll<HTMLButtonElement>(".pager button").forEach((button, i) => {
  button.onclick = () => {
    mission = (mission + (i ? 1 : -1) + missions.length) % missions.length;
    select("#number").textContent = String(mission + 1).padStart(2, "0") + " / " + missions.length;
    [select("h3").textContent, select(".brief p").textContent] = missions[mission];
  };
});

const poster = select(".poster");
const pilot = select(".pilot");
const embers = select(".embers");
const opening = select(".opening");
const title = select("h1");
const story = select(".story");
const target = select(".pilot-panel");
const eva = select(".eva");
const progress = select(".progress");
const compass = select(".dial");
const dial = document.querySelector<SVGGElement>(".orbit")!;
const scenes = document.querySelectorAll<HTMLImageElement>(".backdrop");
const clamp = (x: number) => Math.max(0, Math.min(1, x));

if (!reduced.matches) {
  for (let i = 0; i < 20; i++) {
    const spark = document.createElement("i");
    spark.style.cssText = `left:${Math.random() * 100}%; top:${Math.random() * 90}%; animation-delay:-${Math.random() * 8}s; animation-duration:${6 + Math.random() * 5}s`;
    embers.append(spark);
  }
}

let offsets: number[], limit: number, height: number, width: number, panel: DOMRect;
let current = -1;
let lastFold = -1;
let pending = false;
function measure() {
  height = poster.offsetHeight;
  width = poster.offsetWidth;
  offsets = chapters.map(el => el.getBoundingClientRect().top + scrollY);
  limit = document.documentElement.scrollHeight - innerHeight;
  // The panel is positioned within the sticky stage. Measure only on resize.
  panel = new DOMRect(target.offsetLeft, target.offsetTop, target.offsetWidth, target.offsetHeight);
  lastFold = -1;
  update();
}

function fold(t: number) {
  if (t === lastFold) return;
  lastFold = t;
  // Crop in the poster's own coordinate system so the portrait never stretches.
  const scale = 1 + t * (Math.max(panel.width / width, panel.height / height) - 1);
  const w = (width + t * (panel.width - width)) / scale;
  const h = (height + t * (panel.height - height)) / scale;
  const x = (width - w) * .34, y = (height - h) * .37, corner = t * 24 / scale;
  poster.style.transform = `translate3d(${panel.x*t - x*scale}px,${panel.y*t - y*scale}px,0) scale(${scale})`;
  poster.style.clipPath = t === 0 ? "none" :
    `polygon(${x}px ${y}px,${x+w-corner}px ${y}px,${x+w}px ${y+corner}px,${x+w}px ${y+h}px,${x}px ${y+h}px)`;
  opening.style.opacity = String(clamp(1 - t * 4));
  opening.inert = t > .24;
  story.inert = t < .65;
  story.style.opacity = String(clamp(t * 2.5 - .75));
  eva.style.transform = `translateY(${(1-t)*32}%)`;
  title.style.transform = `translateY(${t*55}%)`;
  embers.hidden = t > .25;
}

function update() {
  pending = false;
  const y = Math.max(scrollY, 0);
  const fraction = clamp(y / limit);
  const amount = clamp(y / offsets[1]);
  const t = reduced.matches ? Number(amount >= .5) : amount * amount * (3 - 2 * amount);
  fold(t);
  progress.style.transform = `scaleX(${fraction})`;
  dial.style.transform = reduced.matches ? "" : `rotate(${fraction * 360}deg)`;
  // The soundtrack control can be over the next chapter while the header
  // still sits on the previous one. Set their contrast independently.
  const paper = (v: number) => (t > .15 && v < offsets[2]) || (v >= offsets[3] && v < offsets[4]);
  frame.classList.toggle("light", paper(y + height * .07));
  compass.classList.toggle("light", paper(y + height * .53));
  sound.classList.toggle("light", paper(y + height * .9));
  const active = offsets.filter(top => top <= y + height * .48).length - 1;
  if (current !== active) {
    current = active;
    for (const link of links) {
      if (link.hash === "#" + chapters[current].id) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    }
  }
  scenes.forEach((scene, i) => {
    const offset = (offsets[i ? 4 : 2] - y) / height;
    scene.style.transform = reduced.matches ? "" : `translate3d(0,${(clamp(offset + .5)-.5)*-12}%,0) scale(1.13)`;
  });
}

window.addEventListener("scroll", () => {
  if (!pending) requestAnimationFrame(update);
  pending = true;
}, { passive: true });
window.addEventListener("resize", measure);
window.addEventListener("pointermove", event => {
  if (event.pointerType !== "mouse" || reduced.matches || scrollY > height) return;
  pilot.style.transform = `translate3d(${(.5 - event.clientX / width) * 1.9}%,${(.5 - event.clientY / height) * 1.9}%,0) scale(1.035)`;
}, { passive: true });
reduced.addEventListener("change", () => {
  pilot.style.transform = "";
  update();
});
measure();
