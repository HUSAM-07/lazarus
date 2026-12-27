import { stageTexture, streamPhoto } from "../../engine/textureStream";
import { Color, type Texture, Vector4 } from "three";

// Body scales relative to the 1.76 m base mesh. The camera uses the same eye line.
export const residentScale = [.953, 1.032, .994, .971, .989, .94, .928, 1.008];

const speech = { id: -1, open: 0, round: 0, smile: 0 };
const unit = (v: number) => Math.min(1, Math.max(0, v));

/** Speech envelopes are normalized: jaw opening, vowel rounding, and lip spreading. */
export function dubaiSpeech(id: number, open: number, round: number, smile: number): void {
  speech.id = id;
  speech.open = unit(open);
  speech.round = unit(round);
  speech.smile = unit(smile);
}

export const DUBAI_PERSON = { aPos: 4, aSet: 4, aExpression: 4, aLook: 4 };

/** Update the small per-instance buffer. The mesh and texture are static for all eight residents. */
export function residentExpressions() {
  const pose = new Float32Array(references.length * 7);
  const targets = new Float32Array(7);
  return (data: Float32Array, offset: number, id: number, time: number, dt: number, yaw: number, pitch: number, talking: boolean, nearby: number, warmth: number) => {
    const i = id * 7;
    const voiced = talking && speech.id === id;
    const weight = talking ? 1 : .46 * nearby;
    // Let an accent in the recording carry through to a nod. Return to
    // listening during pauses rather than nodding on a fixed metronome.
    const accent = voiced ? Math.max(0, speech.open-pose[i+5]) : 0;
    const nod = talking ? .012*Math.sin(time*1.81+id) - .082*accent + .016*pose[i+5] : 0;
    targets[0] = voiced ? speech.open : 0;
    targets[1] = voiced ? speech.round : 0;
    targets[2] = (voiced ? .41 * speech.smile : 0) + (talking ? warmth : .09 * nearby);
    targets[3] = yaw * weight;
    targets[4] = pitch * weight + nod;
    targets[5] = targets[0];
    targets[6] = weight;
    for (let j = 0; j < targets.length; j++) {
      const speed = j < 3 ? (targets[j] > pose[i + j] ? 29 : 24) : j === 5 ? 4 : 9;
      pose[i + j] += (targets[j] - pose[i + j]) * (1 - Math.exp(-dt * speed));
    }
    // An asymmetric blink lasts a fraction of a second. Vary the interval and occasionally double-blink.
    const t = time + id * .613, span = 4.0 + id * .196, cycle = Math.floor(t / span);
    const since = t - cycle * span - .62 - (.5 + .5 * Math.sin(cycle * 17.19 + id * 4.51)) * 1.55;
    const blinkAt = (s: number) => {
      const x = unit(s / .061) * unit((.215-s) / .127);
      return x*x*(3-2*x);
    };
    const blink = Math.max(blinkAt(since), (cycle + id) % 6 === 0 ? blinkAt(since - .255) : 0);

    data[offset] = id;
    data[offset + 1] = pose[i];
    data[offset + 2] = pose[i + 1];
    data[offset + 3] = pose[i + 2];
    data[offset + 4] = pose[i + 3];
    data[offset + 5] = pose[i + 4];
    data[offset + 6] = pose[i + 6];
    data[offset + 7] = blink;
  };
}

// Landmarks in each 384 × 512 tile, from left to right and top to bottom.
const references = [
  { eye: [138,246,252,245], lip: [147,374,194,378,242,374], nose: [195,315,335], chin: 455, hairline: [194,106], skin: 0xc7907d, hair: 0x211d1d }, // Mariam
  { eye: [134,238,253,237], lip: [142,369,193,372,244,369], nose: [194,309,326], chin: 457, hairline: [195,103], skin: 0xa17458, hair: 0x191719 }, // Omar
  { eye: [131,238,253,239], lip: [140,369,193,370,246,370], nose: [192,310,332], chin: 452, hairline: [193,112], skin: 0xa06d4d, hair: 0x1b191a }, // Ravi
  { eye: [143,246,257,245], lip: [155,375,200,377,249,374], nose: [199,319,339], chin: 454, hairline: [199,102], skin: 0xbf8b76, hair: 0x2e2524 }, // Noor
  { eye: [138,239,261,240], lip: [147,371,197,372,249,372], nose: [198,315,336], chin: 471, hairline: [190,104], skin: 0xa17056, hair: 0x775c52 }, // Salim
  { eye: [137,246,254,246], lip: [148,377,195,382,246,377], nose: [195,315,333], chin: 454, hairline: [195,94], skin: 0xba8669, hair: 0x211d1d }, // Leila
  { eye: [134,246,254,246], lip: [145,374,196,378,245,374], nose: [194,317,345], chin: 454, hairline: [194,91], skin: 0x986045, hair: 0x1c191c }, // Asha
  { eye: [142,244,254,244], lip: [147,374,198,369,249,374], nose: [197,310,328], chin: 465, hairline: [201,111], skin: 0xca947f, hair: 0x1c191a }, // Dani
] as const;

const rgb = (hex: number) => {
  const { r, g, b } = new Color(hex);
  return new Vector4(r, g, b, 0);
};

const visitorReferences: readonly FaceReference[] = [
  { eye:[139,264,250,263], lip:[151,385,198,386,245,384], nose:[195,324,347], chin:468, hairline:[205,130], skin:0xb78d77, hair:0x261e1a },
  { eye:[143,235,255,235], lip:[149,364,200,366,243,364], nose:[199,311,333], chin:465, hairline:[199,149], skin:0xa17c66, hair:0x231e1b },
  { eye:[130,244,253,242], lip:[143,372,195,375,245,371], nose:[193,317,336], chin:462, hairline:[192,103], skin:0x876451, hair:0x201a18 },
  { eye:[145,258,268,256], lip:[163,381,207,381,250,379], nose:[205,320,345], chin:467, hairline:[204,136], skin:0xb79182, hair:0x34271f },
  { eye:[139,255,257,251], lip:[153,375,199,378,243,375], nose:[200,316,341], chin:469, hairline:[192,109], skin:0xa7826b, hair:0x796b62 },
  { eye:[136,252,254,253], lip:[146,382,196,382,245,380], nose:[195,321,345], chin:462, hairline:[199,128], skin:0xc29c8a, hair:0x59412d },
  { eye:[140,260,249,259], lip:[151,379,197,381,245,379], nose:[195,326,346], chin:460, hairline:[192,143], skin:0x9b6a50, hair:0x211b18 },
  { eye:[146,255,258,252], lip:[156,376,203,377,248,374], nose:[199,324,347], chin:469, hairline:[197,140], skin:0xb88d76, hair:0x231c18 },
];
type FaceReference = {eye:readonly number[]; lip:readonly number[]; nose:readonly number[];
  chin:number; hairline:readonly number[]; skin:number; hair:number};
export const visitorScale = [.912,1.06,1.038,.966,.958,.986,.942,1.012];

// All LODs share each sheet. Request it only for a crowd that has a draw.
export function crowdTexture(file:string){
  const map={value:null as Texture|null},ready={value:0};
  let retryAfter=0, loading=false;
  function request(){
    if(loading||map.value||performance.now()<retryAfter)return;
    loading=true;
    void streamPhoto(file).then(async texture=>{
      try{await stageTexture(texture);map.value=texture;ready.value=1;}
      catch(error){texture.dispose();throw error;}
    }).catch(()=>{retryAfter=performance.now()+15000;}).finally(()=>{loading=false;});
  }
  return {map,ready,request};
}

function loadPortraits(url: string, faces: readonly FaceReference[], scales: readonly number[]) {
  const {map,ready,request}=crowdTexture(url);
  const rows = (get: (face: FaceReference, id: number) => Vector4) => ({ value: faces.map(get) });
  return {
    request,
    uDubaiPortrait: map,
    uDubaiPortraitReady: ready,
    uDubaiEyes: rows(f => new Vector4(f.eye[0] / 384, f.eye[1] / 512, f.eye[2] / 384, f.eye[3] / 512)),
    uDubaiMouth: rows(f => new Vector4(f.lip[2] / 384, f.lip[3] / 512, f.lip[0] / 384, f.lip[4] / 384)),
    uDubaiProfile: rows(f => new Vector4(f.nose[0] / 384, f.nose[1] / 512, f.chin / 512, f.hairline[1] / 512)),
    uDubaiDetail: rows(f => new Vector4(f.nose[2] / 512, f.lip[1] / 512, f.lip[5] / 512, f.hairline[0] / 384)),
    uDubaiSkin: rows((f,id) => rgb(f.skin).setW(scales[id])),
    uDubaiHair: rows(f => rgb(f.hair)),
  };
}

let portraits: ReturnType<typeof loadPortraits> | undefined;
let visitors: ReturnType<typeof loadPortraits> | undefined;
export const dubaiPortraits = (crowd = false) => crowd
  ? visitors ??= loadPortraits("dubai-visitors.jpg", visitorReferences, visitorScale)
  : portraits ??= loadPortraits("dubai-faces.jpg", references, residentScale);
