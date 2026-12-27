import { regularVoiceCues, type RegularCue, type RegularVoiceId } from "./regularVoiceCues";
import { passengerVoiceCues } from "./passengerVoiceCues";
import { passengers } from "../earth/helicopter/stories";
import { MarinaAmbience, type MarinaListener } from "./marina";
import { burst, filter, gain, thump } from "./synth";

/** The crowd bed is decoded once per audio context, only when there are people within earshot. */
const recordings = new WeakMap<AudioContext, Map<string, Promise<AudioBuffer>>>();
function recording(ctx: AudioContext, name = "plaza") {
  let cache = recordings.get(ctx);
  if (!cache) recordings.set(ctx, cache = new Map());
  let pending = cache.get(name);
  if (!pending) {
    pending = fetch(import.meta.env.BASE_URL + "earth/" + name + ".m4a").then(r => {
      if (!r.ok) throw new Error("Street ambience unavailable");
      return r.arrayBuffer();
    }).then(bytes => ctx.decodeAudioData(bytes));
    cache.set(name, pending);
    pending.catch(() => cache.delete(name));
  }
  return pending;
}

export class StreetAudio {
  private marina?: MarinaAmbience;
  private crowd: GainNode;
  private cutoff: BiquadFilterNode;
  private source: AudioBufferSourceNode | null = null;
  private voice: AudioBufferSourceNode | null = null;
  private speaker: GainNode;
  private voicePan: StereoPannerNode;
  private cue = 0;
  private mouth?: () => void;
  // Only the current and previous resident need decoded PCM. Keep long
  // speech takes out of the shared ambience cache when leaving the area.
  private locals = new Map<number, Promise<AudioBuffer>>();
  private live = true;
  private loading = false;
  private retryAt = 0;
  private active = true;
  private nextStep = 0;
  private side = 1;
  constructor(private ctx: AudioContext, private out: AudioNode) {
    this.crowd = gain(ctx, 0);
    this.cutoff = filter(ctx, "lowpass", 8000, 0.65);
    this.cutoff.connect(this.crowd).connect(out);
    this.speaker = gain(ctx, .85);
    this.voicePan = ctx.createStereoPanner();
    this.speaker.connect(this.voicePan).connect(out);
  }

  speak(line: "order" | "serve" | "return") {
    this.play("mara-" + line);
  }

  regular(id: RegularVoiceId, line: RegularCue) {
    const [start, duration] = regularVoiceCues[id][line];
    this.play("voices/" + id, start, duration);
    return duration;
  }

  passenger(id: number, line: number) {
    const [start,duration]=passengerVoiceCues[id][line];
    this.play("voices/crew-"+passengers[id].name.toLowerCase(),start,duration);
  }

  stageDoor() {
    const [start, duration] = regularVoiceCues.len.door;
    this.play("voices/len", start, duration);
    return duration;
  }

  hush() {
    this.cue++;
    this.mouth = undefined;
    this.voice?.stop();
    this.voice = null;
  }

  private localBuffer(id: number) {
    const cache = this.locals;
    let pending = cache.get(id);
    if (!pending) {
      pending = fetch(import.meta.env.BASE_URL + "earth/voices/dubai-" + id + ".m4a")
        .then(response => {
          if (!response.ok) throw new Error("Resident voice unavailable");
          return response.arrayBuffer();
        }).then(bytes => this.ctx.decodeAudioData(bytes));
      pending.catch(() => { if (cache.get(id) === pending) cache.delete(id); });
      if (cache.size >= 2) cache.delete(cache.keys().next().value!);
      cache.set(id, pending);
    }
    return pending;
  }

  prepareLocal(id: number) { void this.localBuffer(id); }

  localVoice(id: number, start: number, length: number,
             animate: (id: number, pcm: Float32Array, rate: number, seconds: number) => void) {
    this.hush();
    const cue = this.cue;
    void this.localBuffer(id).then(buffer => {
      if (!this.active || !this.live || cue !== this.cue) return;
      const source = this.voice = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.speaker);
      const at = this.ctx.currentTime;
      source.start(at, start, length);
      // Starting a source can detach previously acquired channel views.
      const pcm = buffer.getChannelData(0);
      this.mouth = () => animate(id, pcm, buffer.sampleRate, start + this.ctx.currentTime - at);
      source.onended = () => {
        source.disconnect();
        if (source === this.voice) {
          this.voice = null;
          this.mouth = undefined;
        }
      };
    }).catch(() => { /* Captions remain usable if audio is unavailable. */ });
  }

  private play(name: string, start = 0, duration?: number) {
    this.hush();
    const cue = this.cue;
    void recording(this.ctx, name).then(buffer => {
      if (!this.active || !this.live || cue !== this.cue) return;
      const source = this.voice = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.speaker);
      source.onended = () => { source.disconnect(); if (this.voice === source) this.voice = null; };
      source.start(0, start, duration ?? buffer.duration);
    }).catch(() => {}); // The on-screen line stays available if decoding fails.
  }

  placeSpeaker(dx: number, dz: number, rightX: number, rightZ: number) {
    if (!this.voice) return;
    const d = Math.hypot(dx, dz), t = this.ctx.currentTime;
    this.speaker.gain.setTargetAtTime(.85 / (1 + Math.max(0, d - 2) * .35), t, .065);
    this.voicePan.pan.setTargetAtTime(Math.max(-1, Math.min(1, (dx * rightX + dz * rightZ) / Math.max(1, d))), t, .08);
  }

  waterfront(listener: MarinaListener | null, live: boolean, exposure = 1, minute = 900) {
    if (!this.active || !listener || !live || exposure <= 0) {
      this.marina?.stop();
      return;
    }
    (this.marina ??= new MarinaAmbience(this.ctx, this.out)).update(listener, live, exposure, minute);
  }

  update(density: number, enclosure: number, live: boolean) {
    if (this.live && !live) this.hush();
    if (live) this.mouth?.();
    this.live = live;
    const now = this.ctx.currentTime, volume = live ? Math.min(1, density) * (1 - 0.9 * enclosure) * .48 : 0;
    this.crowd.gain.setTargetAtTime(this.mouth ? volume * .34 : volume, now, live ? .18 : .045);
    this.cutoff.frequency.setTargetAtTime(8500 - 7850 * enclosure, now, .2);
    if (volume < .002 || this.source || this.loading || now < this.retryAt) return;
    this.loading = true;
    void recording(this.ctx).then(buffer => {
      if (!this.active) return;
      const s = this.source = this.ctx.createBufferSource();
      s.buffer = buffer; s.loop = true; s.connect(this.cutoff);
      s.start(0, this.ctx.currentTime % buffer.duration);
    }).catch(() => { this.retryAt = this.ctx.currentTime + 30; }).finally(() => { this.loading = false; });
  }

  /** Two contacts per step: heel impact then the softer sole. Distant steps share a voice budget. */
  step(strength: number, pan: number, nearby: boolean, soft = false) {
    const t = this.ctx.currentTime;
    if (nearby && t < this.nextStep) return;
    if (nearby) this.nextStep = t + .095;
    else pan = (this.side *= -1) * .12;
    const v = Math.min(1.4, strength), variation = .88 + .24 * Math.random();
    thump(this.ctx, this.out, t, 135 * variation, 53, .08, v * (soft ? .065 : .105));
    burst(this.ctx, this.out, t, { color: "pink", freq: (soft ? 620 : 1600) * variation, peak: v * .14, decay: .055, pan });
    burst(this.ctx, this.out, t + .04 * variation, { color: "pink", freq: (soft ? 980 : 2400) * variation, peak: v * .05, decay: .08, pan });
  }

  splash(strength: number, entry: boolean) {
    const t = this.ctx.currentTime, v = Math.min(1.4, strength), pan = Math.random() * .32 - .16;
    burst(this.ctx, this.out, t, { color: "pink", freq: entry ? 830 : 1500, freqEnd: 540, peak: v * .22, attack: .014, decay: entry ? .34 : .18, pan });
    burst(this.ctx, this.out, t + .08, { color: "white", freq: 3200, freqEnd: 1450, peak: v * .085, decay: entry ? .42 : .22, pan: -pan });
    if (entry) thump(this.ctx, this.out, t, 125, 44, .17, v * .095);
  }

  hawkShot(missile: boolean, pan: number) {
    const t = this.ctx.currentTime;
    if (missile) {
      thump(this.ctx, this.out, t, 154, 52, .24, .22);
      burst(this.ctx, this.out, t, { color: "pink", freq: 580, freqEnd: 3100, q: 1.3, peak: .32, attack: .045, decay: .32, pan });
    } else {
      thump(this.ctx, this.out, t, 350, 110, .095, .13);
      burst(this.ctx, this.out, t, { color: "white", freq: 2500, freqEnd: 760, q: 3, peak: .24, decay: .11, pan });
    }
  }

  impact(distance: number, heavy: boolean) {
    const v = (heavy ? .52 : .19) / (1 + distance * .018);
    if (v < .006) return;
    const t = this.ctx.currentTime + Math.min(.7, distance / 343);
    thump(this.ctx, this.out, t, heavy ? 106 : 340, heavy ? 42 : 135, heavy ? .42 : .14, v);
    burst(this.ctx, this.out, t, { color: "pink", freq: heavy ? 1200 : 2400, freqEnd: 530, peak: v, decay: heavy ? .5 : .11 });
  }

  doorbell() {
    const ctx = this.ctx;
    for (const [frequency, delay] of [[1120, 0], [1510, .092]]) {
      const t = ctx.currentTime + delay, bell = ctx.createOscillator(), gain = ctx.createGain();
      bell.frequency.value = frequency;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(.044, t + .005);
      gain.gain.exponentialRampToValueAtTime(.0001, t + .78);
      bell.connect(gain).connect(this.out);
      bell.start(t);
      bell.stop(t + .8);
    }
  }

  coffee() {
    const t = this.ctx.currentTime;
    burst(this.ctx, this.out, t, { color: "pink", freq: 1560, freqEnd: 2900, peak: .13, attack: .22, decay: 1.2 });
    thump(this.ctx, this.out, t + 1.45, 720, 280, .085, .055);
  }

  stop() {
    this.active = false;
    this.marina?.stop();
    this.marina = undefined;
    this.hush();
    this.locals.clear();
    this.speaker.disconnect(); this.voicePan.disconnect();
    this.source?.stop(); this.source?.disconnect();
    this.cutoff.disconnect(); this.crowd.disconnect();
  }
}
