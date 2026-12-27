import { poreNoise } from "./pores";
import { Vector3 } from "three";
import type { PersonAsset } from "./asset";
import { HEAD_AT, BONE_INDEX } from "./rig";

const PATCH = 6;
export interface AttributeData {
  array: Float32Array | Int16Array | Uint8Array | Int8Array;
  size: number;
  normalized: boolean;
}
const attr = (array:AttributeData["array"], size:number, normalized=false):AttributeData=>({array,size,normalized});

// Build every detail level once, without allocating any WebGL resources.
export function suitGeometry(a:PersonAsset) {
  // Skin: head, then hands, in one set of vertices.
  const skin = {
    position: attr(a.points("skin.pos"), 3), normal: attr(a.normals("skin.nor", 12), 4, true), skinIndex: attr(a.bytes("skin.bi"), 4), skinWeight: attr(a.bytes("skin.bw"), 4, true),
    aA: attr(a.bytes("skin.mA"), 4, true), aB: attr(a.bytes("skin.mB"), 4, true), aO: attr(a.bytes("skin.ao"), 1, true),
  };
  // Clothes: two drapes, blended by how far the joints are bent.
  const mm = a.meta("suit.mat").mats!, which = a.bytes("suit.mat"), ao = a.bytes("suit.ao"), n = which.length, col = new Uint8Array(n * 4), par = new Uint8Array(n * 4), uv = a.bytes("suit.uv");
  for (let i = 0; i < n; i++) {
    const m = mm[which[i]];
    for (let k = 0; k < 3; k++) col[i * 4 + k] = Math.sqrt(m.c[k]) * 255;
    col[i * 4 + 3] = ao[i];
    par[i * 4] = m.r * 255;
    par[i * 4 + 1] = m.m * 255;
    par[i * 4 + 2] = m.w * 255;
    par[i * 4 + 3] = which[i] === PATCH && uv[i * 2] + uv[i * 2 + 1] > 0 ? 255 : 0;
  }
  const suit = {
    position: attr(a.points("suit.pos"), 3), normal: attr(a.normals("suit.nor", 10), 4, true), aN1: attr(a.normals("suit.nor1", 9), 4, true), aD: attr(a.steps("suit.d"), 3),
    skinIndex: attr(a.bytes("suit.bi"), 4), skinWeight: attr(a.bytes("suit.bw"), 4, true), aFlex: attr(a.bytes("suit.flex"), 4, true), aCol: attr(col, 4, true), aPar: attr(par, 4, true), aUv: attr(uv, 2, true),
  };
  return {
    pores:poreNoise(),skin, suit, detail:a.index("suit.idx0"), medium:a.index("suit.idxM"), distant:a.index("suit.idx1"),
    face:a.index("skin.idx0"), farFace:a.index("skin.idx1"),
    hair:[cards(a,1,1),cards(a,3,1.7),cards(a,22,4.2)], info:a.meta("hair.info"),
  };
}
export type SuitGeometry=ReturnType<typeof suitGeometry>;

function cards(a: PersonAsset, step: number, fat: number) {
  const P = a.points("hair.pts"), N = a.normals("hair.n", 8), I = a.bytes("hair.info"), pos: number[] = [], nor: number[] = [], tan: number[] = [], par: number[] = [], bi: number[] = [], bw: number[] = [], idx: number[] = [];
  const t = new Vector3(), n = new Vector3(), side = new Vector3(), m = new Vector3(), HEAD = BONE_INDEX.head, LIDS = [HEAD, BONE_INDEX.lidL, BONE_INDEX.lidR];
  for (let l = 0, o = 0; l < I.length / 6; l++) {
    const [len, w20, rnd, kind, bone, share] = I.subarray(l * 6, l * 6 + 6), at = o;
    o += len;
    // Clipped hair stays single hairs across a room too, two for eight and wider: as ribbons it looks like scales.
    const short = !kind && step <= 3 && len < 6;
    if (kind === 0 ? !short && l % step : step > 1 && kind === 2) continue;
    const half = (w20 / 40000) * (kind ? 1 : fat);
    n.set(-N[l * 4], N[l * 4 + 1], -N[l * 4 + 2]).normalize();
    // Close up every lock is three, side by side, of different length and height; clipped hair is single hairs, six for one.
    const MANY = short ? (step === 1 ? 8 : 2) : 3, luck = (k: number) => ((Math.sin((l * 7 + k) * 12.9898) * 43758.5453) % 1 + 1) % 1 - 0.5;
    for (let c = 0; c < (kind || (step > 1 && !short) ? 1 : MANY); c++) {
    const twin = !kind && step === 1, MID = (MANY - 1) / 2, shift = short ? luck(c) * 0.0034 : twin ? (c - MID) * 0.8 * half : 0, slip = short ? luck(c + 40) * 0.0034 : 0, lift = twin ? ((c * 2) % MANY) * 0.0005 : 0, cutAt = twin ? 1 - 0.13 * ((c + rnd) % MANY) : 1;
    // Clipped hair is too short to bend: root and tip will do.
    for (let i = 0; i < len; i += short ? len - 1 : 1) {
      const p = (at + i) * 3, q0 = (at + Math.max(0, i - 1)) * 3, q1 = (at + Math.min(len - 1, i + 1)) * 3;
      t.set(P[q0] - P[q1], P[q1 + 1] - P[q0 + 1], P[q0 + 2] - P[q1 + 2]).normalize();
      side.crossVectors(t, n).normalize();
      m.crossVectors(side, t).normalize();
      // A lock is round: its edges face outwards.
      const v = i / (len - 1), taper = kind ? 1.05 - v ** 1.4 : 1 - v * v * 0.6, wide = short ? (step === 1 ? 0.00013 : 0.0003) * (1.08 - v) : half * taper * (twin ? 0.5 : 1), back = i && cutAt < 1 ? (1 - cutAt) * v : 0;
      for (const s of [-1, 1]) {
        const off = shift + s * wide;
        pos.push(-(P[p] + (P[at * 3] - P[p]) * back) / 1000 + side.x * off + n.x * lift * v + t.x * slip, HEAD_AT.y + (P[p + 1] + (P[at * 3 + 1] - P[p + 1]) * back) / 1000 + side.y * off + n.y * lift * v + t.y * slip, HEAD_AT.z - (P[p + 2] + (P[at * 3 + 2] - P[p + 2]) * back) / 1000 + side.z * off + n.z * lift * v + t.z * slip);
        const b = kind ? 0.2 : 0.45;
        nor.push(m.x + side.x * s * b, m.y + side.y * s * b, m.z + side.z * s * b);
        tan.push(t.x, t.y, t.z);
        par.push(v * 255, s > 0 ? 255 : 0, (rnd + c * 97) & 255, short ? 64 : kind * 127);
        bi.push(LIDS[bone], HEAD, 0, 0);
        bw.push(bone ? share : 255, bone ? 255 - share : 0, 0, 0);
      }
      if (i) { const w = pos.length / 3 - 2; idx.push(w - 2, w - 1, w, w - 1, w + 1, w); }
    }
    }
  }
  const unit = (v: number[]) => { const out = new Int8Array((v.length / 3) * 4); for (let i = 0; i < v.length / 3; i++) { const l = 127 / Math.hypot(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]); for (let k = 0; k < 3; k++) out[i * 4 + k] = v[i * 3 + k] * l; } return out; };
  return { attrs: {
    position: attr(new Float32Array(pos), 3), normal: attr(unit(nor), 4, true), aT: attr(unit(tan), 4, true), aH: attr(new Uint8Array(par), 4, true),
    skinIndex: attr(new Uint8Array(bi), 4), skinWeight: attr(new Uint8Array(bw), 4, true),
  }, index:new Uint32Array(idx) };
}
