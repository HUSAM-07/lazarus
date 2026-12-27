import { takes } from "./captureData";

// CMU 02_01, 02_02 and 02_03. Each pose starts with rise, sway, hip and
// shoulder yaw, forward lean and nod, then four channels per limb pair
// (shoulder pitch, elbow flexion, shoe pitch and ankle clearance). Right
// and left really are different. Frame 0 is the left heel strike.
export const TRACKS = 14;
const frames = 32, period = frames * TRACKS;

export function capture(out: Float32Array, cycle: number, brisk: number, run: number) {
  const t = (cycle-Math.floor(cycle))*frames;
  const first = Math.floor(t), f = t-first;
  const i = first*TRACKS, j = ((first+1)%frames)*TRACKS;
  const walk = (1-brisk)*(1-run), fast = brisk*(1-run);
  for(let k=0;k<TRACKS;k++){
    const a = i+k, b = j+k;
    const from = walk*takes[a] + fast*takes[a+period] + run*takes[a+2*period];
    const to = walk*takes[b] + fast*takes[b+period] + run*takes[b+2*period];
    out[k] = (from + (to-from)*f)*.0001;
  }
}
