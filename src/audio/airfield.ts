import type { Camera } from "three";
import type { AirlineJet } from "../earth/airport/operations";
import { filter, gain, noise } from "./synth";

/** Nearby civil traffic on the Earth effects bus. Each audible aircraft has a fan tone and a broad exhaust roar. */
function engine(ctx: BaseAudioContext, out: AudioNode, distance: number) {
  const pan = ctx.createStereoPanner(), volume = gain(ctx), band = filter(ctx, "lowpass", 1200);
  const fan = ctx.createOscillator(), exhaust = noise(ctx, "pink");
  fan.type = "triangle";
  fan.connect(gain(ctx, .13)).connect(band);
  exhaust.connect(band);
  band.connect(volume).connect(pan).connect(out);
  fan.start();
  return { fan, exhaust, pan, volume, band, distance };
}

export class AirfieldAudio {
  private voices = new Map<AirlineJet, ReturnType<typeof engine>>();
  private last = -1;

  constructor(private ctx: BaseAudioContext, private out: AudioNode) {}

  update(jets: readonly AirlineJet[], camera: Camera, live: boolean, outside: boolean) {
    if (!live) { if (this.voices.size) this.stop(); return; }
    const now = this.ctx.currentTime, dt = now - this.last;
    if (dt < .1) return;
    this.last = now;
    const right = camera.matrixWorld.elements, eye = camera.position;
    for (const jet of jets) {
      const c = Math.cos(jet.angle), s = Math.sin(jet.angle);
      const dx = jet.x - 23*c - eye.x, dy = jet.y + 4 - eye.y, dz = jet.z + 23*s - eye.z;
      const distance = Math.max(1, Math.hypot(dx, dy, dz));
      let voice = this.voices.get(jet);
      if (jet.phase === "parked" || distance > (voice ? 2700 : 2400)) {
        if (voice) this.release(jet, voice);
        continue;
      }
      if (!voice) { voice = engine(this.ctx, this.out, distance); this.voices.set(jet, voice); }
      const power = jet.phase === "takeoff" || jet.phase === "go-around" ? 1
        : jet.phase === "climb" ? .85 : jet.phase === "circuit" ? .62 : jet.phase === "approach" ? .47
        : jet.phase === "landing" && jet.speed > 25 ? .65 : .16;
      // A receding source has a lower pitch. Ignore discontinuities from a camera cut.
      const rate = (distance - voice.distance) / dt;
      const doppler = Math.abs(rate) < 190 ? 343 / (343 + rate) : 1;
      voice.distance = distance;
      const behind = (dx*c - dz*s) / distance;
      const level = (.12 + .63*power) * (1 + .28*behind) / (1 + distance / 75);
      voice.fan.frequency.setTargetAtTime((jet.kind === "wide" ? 72 : 93) * (1 + 3.6*power) * doppler, now, .28);
      voice.band.frequency.setTargetAtTime((outside ? 3400 : 850) * (1 + power) / (1 + distance / 850), now, .3);
      voice.volume.gain.setTargetAtTime(level * (outside ? 1 : .35), now, .22);
      voice.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, (dx*right[0] + dy*right[1] + dz*right[2]) / distance)), now, .13);
    }
  }

  private release(jet: AirlineJet, voice: ReturnType<typeof engine>) {
    const now = this.ctx.currentTime;
    voice.volume.gain.setTargetAtTime(0, now, .045);
    voice.fan.stop(now + .24); voice.exhaust.stop(now + .24);
    voice.fan.onended = () => voice.pan.disconnect();
    this.voices.delete(jet);
  }

  stop() { for (const [jet, voice] of this.voices) this.release(jet, voice); }
}
