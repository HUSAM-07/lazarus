import { TextureLoader } from "three";

// One linear data map for the whole cast. See scripts/person/bake-scan.mjs.
// R = registered depth, G = high-pass displacement, B = specular response.
function loadScan() {
  const ready = { value: 0 };
  const texture = new TextureLoader().load(import.meta.env.BASE_URL + "earth/skin-relief.png", () => ready.value = 1);
  return { uScan: { value: texture }, uScanReady: ready };
}
let shared: ReturnType<typeof loadScan> | undefined;
export const scanSurface = () => shared ??= loadScan();

export const SCAN_COMMON = /* glsl */ `
uniform sampler2D uScan;
uniform float uScanReady;

// Surface coordinates are millimetres from the line between the pupils.
vec2 scanUV(vec2 mm){
  return (vec2(192.5,311.5)+mm*2.4)/vec2(384.,528.);
}
float maskScan(vec2 mm,float forward){
  vec2 q=vec2(abs(mm.x),mm.y);
  // The scan ends at the cheek. Fade before its grazing angle (the
  // silhouette moves inwards near the jaw) to avoid folding the skin.
  float jaw = 1.-smoothstep(-112.,-40.,q.y);
  float mask=smoothstep(44.,79.,forward)*(1.-smoothstep(27.,53.,q.x+jaw*14.));
  mask*=smoothstep(-121.,-98.,q.y)*(1.-smoothstep(43.,76.,q.y));
  // Preserve the animated lid rims, lip opening and independent eyeballs.
  float orbit=length((q-vec2(32.,0.))/vec2(18.,9.));
  float seal=length((q-vec2(0.,-76.))/vec2(34.,12.));
  return mask*smoothstep(.8,2.13,orbit)*smoothstep(.65,1.65,seal);
}
`;

export const SCAN_VERTEX = /* glsl */ `
${SCAN_COMMON}
// Fit the captured mesh to a rig without changing topology or skin weights.
// Clamp the outer contour so the transition into the original ears and
// hairline remains smooth. Sample once, with a hand-selected mip for geometry.
float scanFit(vec2 mm,float z,float bias,float strength){
  if(uScanReady<.5 || z<33. || abs(mm.x)>65. || mm.y < -121. || mm.y>76.)return 0.;
  float surface=textureLod(uScan,scanUV(mm),1.9).r*102.+21.;
  float w=maskScan(mm,z)*smoothstep(46.,70.,surface);
  float delta=surface+bias-z;
  return strength*w*delta*inversesqrt(1.+delta*delta*.009);
}
`;

export const SCAN_FRAGMENT = /* glsl */ `
${SCAN_COMMON}
// Return relief in millimetres and measured variation in surface oil.
vec2 skinRelief(vec2 mm,float z,float pixelMM){
  if(uScanReady<.5 || pixelMM>2.8 || z<33.)return vec2(0.);
  float w=maskScan(mm,z)*(1.-smoothstep(.72,2.8,pixelMM));
  vec3 sampleData=texture2D(uScan,scanUV(mm)).rgb;
  return w*vec2((sampleData.g-.5)*.63, sampleData.b-.40);
}
`;
