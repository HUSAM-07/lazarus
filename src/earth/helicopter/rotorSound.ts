import { filter, gain, noise } from "../../audio/synth";
import { MAIN_BLADE_COUNT, NOMINAL_OMEGA } from "./site";

const bladePassHz = NOMINAL_OMEGA * MAIN_BLADE_COUNT / (2 * Math.PI);

/** Blade-passage pressure pulses modulate a broad downwash band. The turbine spools with the rotor. */
export function rotorSound(ctx: AudioContext, out: AudioNode) {
  const bed = noise(ctx, "pink"), air = filter(ctx, "lowpass", 640), pulse = ctx.createOscillator();
  const turbine = ctx.createOscillator(), mix = gain(ctx), chop = gain(ctx, .54);
  pulse.connect(gain(ctx, .43)).connect(chop.gain);
  bed.connect(air).connect(chop).connect(mix);
  turbine.type = "triangle"; turbine.connect(gain(ctx, .065)).connect(mix);
  mix.connect(out); pulse.start(); turbine.start();
  return {
    update(rpm: number, load: number, inside: boolean) {
      const t = ctx.currentTime;
      pulse.frequency.setTargetAtTime(Math.max(0, bladePassHz * rpm), t, .08);
      turbine.frequency.setTargetAtTime(85 + 585 * rpm, t, .12);
      air.frequency.setTargetAtTime((inside ? 490 : 1120) * (.5 + rpm), t, .12);
      mix.gain.setTargetAtTime(rpm * (.20 + .32 * load) * (inside ? .72 : 1), t, .12);
    },
    stop() {
      mix.gain.setTargetAtTime(0, ctx.currentTime, .025);
      for (const n of [bed, pulse, turbine]) n.stop(ctx.currentTime + .15);
      bed.onended = () => mix.disconnect();
    },
  };
}
