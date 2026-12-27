import assert from "node:assert/strict";
import {resolve} from "node:path";
import {rolldown} from "rolldown";

const files = [
  ["audio/marina", "MarinaAmbience, marinaMix, terraceMurmur"],
  ["audio/street", "StreetAudio"],
  ["earth/dubai/marinaLayout", "quayX"],
];
const entry = files.map(([path, exports]) =>
  `export {${exports}} from ${JSON.stringify(resolve("src", path + ".ts"))};`
).join("\n");
const bundle = await rolldown({
  input: "marina-audio-test",
  logLevel: "silent",
  plugins: [{
    name: "marina-audio-test",
    resolveId: id => id === "marina-audio-test" ? id : null,
    load: id => id === "marina-audio-test" ? entry : null,
  }],
});
const code = (await bundle.generate({format: "esm"})).output[0].code;
await bundle.close();
const {MarinaAmbience, marinaMix, terraceMurmur, StreetAudio, quayX} =
  await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));

class Param {
  value = 0;
  changes = 0;
  setTargetAtTime(value) { this.value = value; this.changes++; }
  setValueAtTime(value) { this.value = value; }
  exponentialRampToValueAtTime(value) { this.value = value; }
  cancelScheduledValues() {}
}
class Node {
  outputs = new Set();
  gain = new Param();
  frequency = new Param();
  pan = new Param();
  Q = new Param();
  stoppedAt = Infinity;
  constructor(kind) { this.kind = kind; }
  connect(out) { this.outputs.add(out); return out; }
  disconnect() { this.outputs.clear(); }
  start(at = 0) { assert.equal(this.startedAt, undefined); this.startedAt = at; }
  stop(at = 0) { this.stoppedAt = at; }
}
class Context {
  currentTime = 0;
  sampleRate = 48000;
  state = "running";
  nodes = [];
  destination = new Node("device");
  make(kind) { const node = new Node(kind); this.nodes.push(node); return node; }
  createGain() { return this.make("gain"); }
  createBiquadFilter() { return this.make("filter"); }
  createStereoPanner() { return this.make("pan"); }
  createBufferSource() { return this.make("buffer"); }
  createOscillator() { return this.make("oscillator"); }
  createBuffer(channels, length, sampleRate) {
    const pcm = Array.from({length: channels}, () => new Float32Array(length));
    return {duration: length / sampleRate, sampleRate, getChannelData: i => pcm[i]};
  }
  seek(time) {
    this.currentTime = time;
    for (const node of this.nodes) {
      if (node.ended || node.stoppedAt > time) continue;
      node.ended = true;
      node.onended?.();
    }
  }
}

const listener = (x, y, z, right = 1) => ({position: {x, y, z}, matrixWorld: {elements: [right, 0, 0]}});
const z = 7051, x = quayX(z),walk = listener(x + 4.4, 4.18, z), terrace = listener(x + 15, 4.16, z);
const coast = marinaMix(walk), cafe = marinaMix(terrace);
assert.ok(coast[0] > .9 && coast[1] < -.3, "Water is audible and panned toward the basin");
assert.ok(coast[2] > .45, "Palms are audible from promenade");
assert.ok(cafe[4] > coast[4] && cafe[4] > .7, "Conversation strengthens near the terrace");
assert.ok(marinaMix(terrace, 1, 70)[4] < cafe[4] * .2, "Night is quieter");
assert.equal(marinaMix(listener(x + 4.4, 4.18, z, -1))[1], -coast[1], "Free look reverses stereo pan");
assert.ok(marinaMix(walk, .28)[0] < coast[0] * .3, "Enclosed vehicle muffling");
assert.deepEqual(marinaMix(listener(x, 400, z)), [0, 0, 0, 0, 0, 0]);
assert.deepEqual(marinaMix(listener(x, 4.18, 4210)), [0, 0, 0, 0, 0, 0]);

const ctx = new Context(),out = new Node("world mix");
const first = terraceMurmur(ctx),pcm = first.getChannelData(0);
assert.equal(first, terraceMurmur(ctx), "Murmur is cached per context");
assert.equal(first.duration, 9);
assert.equal(pcm[0], 0);
assert.equal(pcm.at(-1), 0);
let sum = 0, peak = 0;
for (const p of pcm) {
  assert.ok(Number.isFinite(p), "Generated chatter sample is finite");
  sum += p * p;
  peak = Math.max(peak, Math.abs(p));
}
const rms = Math.sqrt(sum / pcm.length);
assert.ok(rms > .004 && rms < .13 && peak < .55, "Murmur has a quiet, unclipped envelope");
assert.deepEqual(pcm, terraceMurmur(new Context()).getChannelData(0), "Murmur generation is repeatable");

const amb = new MarinaAmbience(ctx, out);
amb.update(listener(x, 4.18, 4210), true);
assert.equal(ctx.nodes.length, 0, "No graph is created away from the Marina");
ctx.seek(.25);
amb.update(walk, true);
const sources = ctx.nodes.filter(n => n.loop);
assert.equal(sources.length, 3, "Water, rustling palms and voices share three looping sources");
const pan = ctx.nodes.find(n => n.kind === "pan");
assert.ok(pan.pan.value < 0);
const changes = pan.pan.changes;
amb.update(terrace, true);
assert.equal(pan.pan.changes, changes, "Audio controls are rate limited");
for (let t = .33; t < 15; t += .13) {
  ctx.seek(t); amb.update(walk, true);
}
assert.equal(ctx.nodes.filter(n => n.loop).length, 3, "Walking does not rebuild the graph");
assert.ok(ctx.nodes.some(n => n.kind === "oscillator") && ctx.nodes.some(n => n.kind === "buffer" && !n.loop), "One-shot weather and dock sounds play");
const master = ctx.nodes.find(n => n.outputs.has(out));
assert.ok(master && !ctx.nodes.some(n => n.outputs.has(ctx.destination)), "All layers use the game's existing mix");
amb.update(walk, false);
const count = ctx.nodes.length;
ctx.seek(16);
assert.ok(sources.every(s => s.ended));
assert.equal(master.outputs.size, 0, "Outgoing stack disconnects after pause fade");
amb.update(walk, false);
assert.equal(ctx.nodes.length, count);
amb.update(walk, true);
assert.equal(ctx.nodes.filter(n => n.loop && !n.ended).length, 3);
amb.update(null, true);
ctx.seek(17);
assert.ok(ctx.nodes.filter(n => n.loop).every(s => s.ended), "Changing scene releases all loops");

const street = new StreetAudio(ctx, out);
street.waterfront(walk, true);
const near = ctx.nodes.filter(n => n.loop && !n.ended);
assert.equal(near.length, 3);
street.stop();
street.waterfront(walk, true);
ctx.seek(18);
assert.ok(near.every(n => n.ended) && ctx.nodes.filter(n => n.loop && !n.ended).length === 0, "Street audio disposal shuts down the Marina scene");
console.log("PASS Marina panning, distance, night mix, procedural PCM, source budget, pause, transitions and disposal");
