import { dubaiSpeech } from "./face";
import { voiceCues } from "./voiceCues";
import type { StreetAudio } from "../../audio/street";

const unit = (x: number) => Math.min(1, Math.max(0, x));

/**
 * Estimate mouth shapes from the actual decoded samples at the audio clock.
 * Two one-pole filters split energy into low, mid and sibilant bands. Strong
 * low vowels round the lips, brighter vowels spread them. A short lookahead
 * compensates for jaw easing without running an extra audio processing node.
 */
export function articulate(id: number, pcm: Float32Array, rate: number, seconds: number) {
  const begin = Math.max(0, Math.floor((seconds + .007) * rate));
  const end = Math.min(pcm.length, begin + Math.ceil(rate * .028));
  if (end <= begin) { dubaiSpeech(-1, 0, 0, 0); return; }
  const alpha = 1 - Math.exp(-2 * Math.PI * 460 / rate);
  const beta = 1 - Math.exp(-2 * Math.PI * 2100 / rate);
  let bass = 0, body = 0, lo = 0, mid = 0, hi = 0;
  for (let j = begin; j < end; j++) {
    const x = pcm[j];
    bass += alpha * (x - bass);
    body += beta * (x - body);
    lo += bass * bass;
    mid += (body - bass) ** 2;
    hi += (x - body) ** 2;
  }
  const energy = lo + mid + hi + 1e-8;
  const amplitude = unit((Math.sqrt(energy / (end - begin)) - .006) * 6.8);
  const vowel = unit(1 - 1.2 * hi / energy);
  const round = unit((lo / energy - .48) * 3.5);
  const spread = unit((mid / energy - .16) * 2.8);
  dubaiSpeech(id, Math.sqrt(amplitude) * (.23 + .77 * vowel) * (1 - .36 * round),
    amplitude * round, amplitude * spread);
}

export function speakLocal(audio: StreetAudio, id: number, line: number) {
  const [start, length] = voiceCues[id][line];
  audio.localVoice(id, start, length, articulate);
}
