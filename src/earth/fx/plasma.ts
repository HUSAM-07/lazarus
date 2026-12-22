import {
  AddEquation,
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CustomBlending,
  Data3DTexture,
  DoubleSide,
  Group,
  HalfFloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  Matrix4,
  Mesh,
  NearestFilter,
  OneFactor,
  OneMinusSrcAlphaFactor,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  RGFormat,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type Object3D,
  type PerspectiveCamera,
  type WebGLRenderer,
} from "three";
import { Pass } from "postprocessing";
import { FX_LAYER } from "../../render/layers";
import { earthUniforms } from "../light";
import { findParts, type Part } from "./shells";

/**
 * Hot air and wet air round the ship, as one ray-marched volume.
 *
 * Everything is done in the FLOW frame: z runs downstream. Seen that way the
 * wake of a fuselage or a wing (its shape dragged along the airflow) is just a
 * 2D distance to the part's outline, so five line segments (the fuselage and
 * four leading edges, wherever the wings are swept) give a sheath that wraps
 * the real ship at any angle of attack.
 *
 * The gas has to pass both behind and in front of the hull (at 35° of attack
 * the wake streams up over the ship, towards the chase camera), which no
 * depth test can do for a volume. So each frame the ship's big parts are drawn
 * into a small distance picture first, and every ray stops where the hull is.
 *
 * Marched at half resolution (gas has no edges of its own) into its own
 * target, then laid over the scene by one full-screen triangle, which also
 * carries the glow at the edges of the view and the white-out. In the
 * cockpit that triangle sits 4.5 m away, so the ordinary depth test keeps the
 * plasma outside the canopy.
 */
const SEGMENTS = 5;
/** Pilot's eye in the ship's frame (chaseCamera.ts): the camera near it means first person. */
const EYE = new Vector3(0, 6.6, -26.7);

/** The near plane the flight deck is drawn with on the Earth (session.ts, DeckPass). */
const DECK_NEAR = 0.08;

/**
 * Sparks and veil, drawn over the finished picture. On the Earth the clouds
 * are laid over the scene by depth, and see-through things have none: drawn
 * with the scene, plasma against the sky would have the cloud deck painted
 * over it. While `active` the same two meshes in the scene stay hidden.
 */
class VeilPass extends Pass {
  readonly stage = new Scene();
  /** Set while this pass is in the composer's chain. */
  active = false;
  eye: PerspectiveCamera | null = null;
  private late: [Mesh, Mesh];
  constructor(private sparks: Mesh, private veil: Mesh) {
    super("EntryVeil");
    this.needsSwap = false;
    this.stage.matrixWorldAutoUpdate = false;
    this.late = [new Mesh(sparks.geometry, sparks.material), new Mesh(veil.geometry, veil.material)];
    for (const [i, m] of this.late.entries()) {
      m.matrixAutoUpdate = m.matrixWorldAutoUpdate = m.frustumCulled = false;
      m.renderOrder = i;
      this.stage.add(m);
    }
  }
  show(sparks: boolean, veil: boolean) {
    this.sparks.visible = sparks && !this.active;
    this.veil.visible = veil && !this.active;
    this.late[0].visible = sparks;
    this.late[1].visible = veil;
  }
  place(m: Matrix4) {
    this.sparks.matrixWorld.copy(m);
    this.late[0].matrixWorld.copy(m);
  }
  render(renderer: WebGLRenderer, input: WebGLRenderTarget) {
    if (!this.active || !this.late[1].visible || !this.eye) return;
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    // Into the plain texture, where the clouds left the picture (clouds/index.ts skips the multisampled buffer):
    // drawing into the samples would resolve an empty buffer over the whole world. Gas has no edges to smooth.
    const samples = input.samples;
    renderer.initRenderTarget(input);
    input.samples = 0;
    renderer.setRenderTarget(input);
    renderer.render(this.stage, this.eye);
    renderer.setRenderTarget(null);
    input.samples = samples;
    renderer.autoClear = auto;
  }
}

/** Tiling value noise, 32³, two independent channels. */
function noiseTexture() {
  const n = 32, d = new Uint8Array(n * n * n * 2);
  let s = 9127;
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < d.length; i++) d[i] = rand() * 255;
  const t = new Data3DTexture(d, n, n, n);
  t.format = RGFormat;
  t.minFilter = t.magFilter = LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

const NOISE_GLSL = /* glsl */ `
precision highp sampler3D;
uniform sampler3D uNoise;
// Three octaves, 0..1. p in lattice cells (period 32).
float gas(vec3 p) {
  return texture(uNoise, p / 32.0).r * 0.55 + texture(uNoise, p * 2.03 / 32.0 + 0.37).g * 0.29 + texture(uNoise, p * 4.1 / 32.0 + 0.11).r * 0.16;
}
// Interleaved gradient noise: the least visible dither there is.
float dither(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

/** `low`: a third of the resolution each way instead of half, and fewer rays at most, so under half the work. */
export function createPlasma(ship: Object3D, renderer: WebGLRenderer | null, low = false) {
  const SCALE = low ? 0.34 : 0.5, MOST = low ? 150_000 : 360_000, scale = { value: SCALE };
  const parts: Part[] = findParts(ship);
  const wings = parts.filter((p) => p.wing).slice(0, SEGMENTS - 1);
  const noise = noiseTexture();
  const uTime = { value: 0 };
  const shared = { uNoise: { value: noise }, uTime };

  // ------------------------------------------------------------ frame
  /** Flow frame → world, and back. */
  const flow = new Matrix4(), toFlow = new Matrix4();
  const a: Vector3[] = [], b: Vector3[] = [], radius = new Float32Array(SEGMENTS);
  for (let i = 0; i < SEGMENTS; i++) (a.push(new Vector3()), b.push(new Vector3(0, 0, 0.1)));
  const down = new Vector3(0, 0, 1), side = new Vector3(), up = new Vector3(), at = new Vector3();
  /** Where the skin was heated from (ship frame): the glow stays there while the ship turns. */
  const hotFrom = new Vector3(0, -0.5, -0.86), tmp = new Vector3();

  // ------------------------------------------------------------ distance picture + glow on the skin
  const rt = (format: typeof RedFormat | typeof RGBAFormat, depthBuffer: boolean) =>
    new WebGLRenderTarget(4, 4, { type: HalfFloatType, format, depthBuffer, generateMipmaps: false, minFilter: format === RedFormat ? NearestFilter : LinearFilter, magFilter: format === RedFormat ? NearestFilter : LinearFilter });
  const shipTarget = rt(RedFormat, true), gasTarget = rt(RGBAFormat, false);
  const depthScene = new Scene(), gasScene = new Scene();
  depthScene.matrixWorldAutoUpdate = gasScene.matrixWorldAutoUpdate = false;
  const depthMat = new ShaderMaterial({
    side: DoubleSide,
    vertexShader: /* glsl */ `varying vec3 vView; void main() { vec4 v = modelViewMatrix * vec4(position, 1.0); vView = v.xyz; gl_Position = projectionMatrix * v; }`,
    // 1 / distance: the cleared 0 means "nothing there", and half floats keep 10 cm at 150 m.
    fragmentShader: /* glsl */ `varying vec3 vView; void main() { gl_FragColor = vec4(1.0 / length(vView), 0.0, 0.0, 1.0); }`,
  });
  const skin = {
    ...shared,
    uToFlow: { value: toFlow },
    uHeat: { value: 0 },
    uSkin: { value: 0 },
    uHot: { value: new Vector3() },
  };
  const skinMat = new ShaderMaterial({
    uniforms: skin,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    vertexShader: /* glsl */ `
      uniform mat4 uToFlow;
      varying vec3 vN, vFlow, vFlowN, vTo;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vFlow = (uToFlow * w).xyz;
        vFlowN = mat3(uToFlow) * vN;
        vTo = cameraPosition - w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      ${NOISE_GLSL}
      uniform float uHeat, uSkin, uTime;
      uniform vec3 uHot;
      varying vec3 vN, vFlow, vFlowN, vTo;
      void main() {
        float into = max(-normalize(vFlowN).z, 0.0);          // 1 where the air hits square on
        float n = gas(vec3(vFlow.xy * 0.32, vFlow.z * 0.09 - uTime * 7.0));
        float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vTo))), 3.0);
        // Burning air against the skin: white-hot square on, orange as it slides past, a magenta edge.
        float h = uHeat * (pow(into, 1.35) * (0.55 + 0.9 * n) + 0.13 * n * n);
        vec3 c = vec3(1.0, 0.30, 0.07) * h * 2.4 + vec3(1.0, 0.78, 0.55) * pow(h, 2.6) * 7.0;
        c += vec3(0.95, 0.22, 0.42) * rim * uHeat * (0.25 + 0.5 * n);
        // The skin itself, still glowing after the air has let go: dull red first at the edges that took it.
        float t = uSkin * pow(max(dot(normalize(vN), uHot), 0.0), 2.2);
        c += vec3(1.0, 0.16, 0.03) * smoothstep(0.02, 0.5, t) * 1.1 + vec3(1.0, 0.5, 0.16) * smoothstep(0.35, 1.0, t) * 2.4;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const twins: { source: Mesh; depth: Mesh; skin: Mesh }[] = [];
  const skins = new Group();
  for (const p of parts) {
    const depth = new Mesh(p.source.geometry, depthMat), glow = new Mesh(p.source.geometry, skinMat);
    for (const m of [depth, glow]) {
      m.matrixAutoUpdate = m.matrixWorldAutoUpdate = false;
      m.frustumCulled = false;
    }
    glow.layers.set(FX_LAYER);
    glow.renderOrder = 1;
    depthScene.add(depth);
    skins.add(glow);
    twins.push({ source: p.source, depth, skin: glow });
  }

  // ------------------------------------------------------------ the volume
  const vol = {
    ...shared,
    uShip: { value: shipTarget.texture },
    uTexel: { value: new Vector2() },
    uCam: { value: new Vector3() },
    uMin: { value: new Vector3() },
    uMax: { value: new Vector3() },
    uA: { value: a },
    uB: { value: b },
    uR: { value: radius },
    uPlasma: { value: 0 },
    /** How much of the gas glow the eye gets: the pilot sits inside the shock layer, and has to see out. */
    uSeat: { value: 1 },
    uWake: { value: 60 },
    uVapour: { value: 0 },
    uCone: { value: 0 },
    eSunColor: earthUniforms.eSunColor,
    eSkyColor: earthUniforms.eSkyColor,
  };
  const volMat = new ShaderMaterial({
    uniforms: vol,
    side: BackSide,
    depthTest: false,
    depthWrite: false,
    // z = 0: never cut by the near plane (12 m out at height, with the box's roof 10 m over the pilot).
    vertexShader: /* glsl */ `varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = 0.0; }`,
    fragmentShader: /* glsl */ `
      ${NOISE_GLSL}
      uniform sampler2D uShip;
      uniform vec2 uTexel;
      uniform vec3 uCam, uMin, uMax, eSunColor, eSkyColor;
      uniform vec3 uA[${SEGMENTS}], uB[${SEGMENTS}];
      uniform float uR[${SEGMENTS}];
      uniform float uTime, uPlasma, uWake, uVapour, uCone, uSeat;
      varying vec3 vP;
      void main() {
        vec3 ro = uCam, rd = normalize(mix(uMin, uMax, vP) - ro);
        rd += vec3(equal(rd, vec3(0.0))) * 1e-5;              // no 0 → no inf·0 = NaN
        vec3 h0 = (uMin - ro) / rd, h1 = (uMax - ro) / rd;
        vec3 lo = min(h0, h1), hi = max(h0, h1);
        float t = max(max(max(lo.x, lo.y), lo.z), 0.0), end = min(min(hi.x, hi.y), hi.z);
        float ship = texture2D(uShip, gl_FragCoord.xy * uTexel).r;
        if (ship > 0.0) end = min(end, 1.0 / ship);
        vec3 glow = vec3(0.0);
        float clear = 1.0;                                    // what still gets through from behind
        vec3 white = (eSunColor * 0.8 + eSkyColor) * 0.3183;
        white = mix(vec3(dot(white, vec3(0.2126, 0.7152, 0.0722))), white, 0.3) * 1.3; // many bounces wash the colour out
        float d0 = dither(gl_FragCoord.xy + fract(uTime * 61.0) * 47.0);
        t += d0 * 2.5;
        for (int i = 0; i < 44; i++) {
          if (t >= end || clear < 0.02) break;
          vec3 p = ro + rd * t;
          float near = 1e3, shock = 0.0, core = 0.0, tail = 0.0, wet = 0.0;
          for (int k = 0; k < ${SEGMENTS}; k++) {
            vec3 e = uB[k] - uA[k], w = p - uA[k];
            float R = uR[k];
            // Distance to the part itself → the shock layer standing off its windward side.
            vec3 c = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
            float q = length(c), into = -c.z / max(q, 0.01);
            near = min(near, abs(q - R));
            float s = (q - R * 1.12) / (0.55 + R * 0.24);
            shock += exp(-s * s) * smoothstep(-0.25, 0.85, into);
            // Distance to its outline as the air sees it → the wake it drags.
            float m = clamp(dot(w.xy, e.xy) / max(dot(e.xy, e.xy), 2.0), 0.0, 1.0);
            float r = length(w.xy - e.xy * m), z = w.z - e.z * m;
            near = min(near, max(r - R, 0.0) + max(-z, 0.0));
            float open = smoothstep(-1.5, 2.0, z), wide = R * 0.95 + max(z, 0.0) * 0.045;
            float g = exp(-1.7 * r * r / (wide * wide)) * open;
            core += g * exp(-max(z, 0.0) / (uWake * 0.22));
            tail += g * exp(-max(z, 0.0) / uWake);
            if (k > 0) wet += exp(-1.2 * r * r / (R * R * 0.55 + max(z, 0.0) * 0.06)) * smoothstep(-0.5, 3.0, z) * exp(-max(z, 0.0) / 7.0);
          }
          // The Prandtl–Glauert cone: a thin skirt of cloud flaring back from the wings to a ragged cut edge.
          float cz = p.z - 4.0, cs = length(p.xy) - 7.0 - cz * 0.92, thick = 1.5 + max(cz, 0.0) * 0.11;
          float cloud = 0.0;
          if (uCone > 0.004) {
            float along = max(max(-6.0 - cz, cz - 28.0), 0.0);
            near = min(near, max(abs(cs) * 0.7 - thick, 0.0) + along + 2.2);
            float n = gas(vec3(p.xy * 0.26, p.z * 0.10 - uTime * 6.0));
            cloud = uCone * exp(-cs * cs / (thick * thick)) * smoothstep(-6.0, 6.0, cz) * smoothstep(27.0, 12.0, cz + (n - 0.5) * 16.0) * smoothstep(0.18, 0.72, n);
          }
          float ds = clamp(near * 0.45, 1.1, 6.5) * (0.8 + 0.4 * fract(d0 + float(i) * 0.618));
          if (uPlasma > 0.004) {
            // Long threads along the flow, racing downstream.
            float n = gas(vec3(p.xy * 0.42, p.z * 0.055 - uTime * 5.5));
            float threads = smoothstep(0.34, 0.74, n);
            vec3 e = vec3(1.0, 0.74, 0.50) * shock * (0.45 + 0.8 * n) * 1.05
                   + vec3(1.0, 0.27, 0.045) * core * (0.10 + 1.5 * threads * threads) * 0.62
                   + vec3(0.62, 0.05, 0.27) * tail * (0.02 + threads * threads) * 0.15;
            glow += e * uPlasma * uSeat * ds * 0.34 * clear;
            clear *= exp(-(shock * 0.05 + core * 0.02) * uPlasma * ds);
          }
          float wv = 0.0;
          if (uVapour > 0.004) wv += wet * uVapour * smoothstep(0.28, 0.62, gas(vec3(p.xy * 0.5, p.z * 0.16 - uTime * 9.0))) * 0.5;
          wv += cloud * 0.085;
          if (wv > 0.0) {
            float o = 1.0 - exp(-wv * ds);
            glow += white * o * clear;
            clear *= 1.0 - o;
          }
          t += ds;
        }
        gl_FragColor = vec4(min(glow, vec3(24.0)), 1.0 - clear);
      }`,
  });
  const cube = new BoxGeometry(1, 1, 1);
  cube.translate(0.5, 0.5, 0.5);
  const box = new Mesh(cube, volMat);
  box.matrixAutoUpdate = box.matrixWorldAutoUpdate = false;
  box.frustumCulled = false;
  gasScene.add(box);

  // ------------------------------------------------------------ sparks: bits of glowing air (and paint) torn off the edges
  const SPARKS = 260;
  const sparkGeo = new InstancedBufferGeometry();
  sparkGeo.setAttribute("position", new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0]), 3));
  sparkGeo.setIndex([0, 1, 2, 2, 1, 3]);
  const seeds = new Float32Array(SPARKS * 4);
  for (let i = 0; i < SPARKS; i++) seeds.set([i % SEGMENTS, Math.random(), Math.random(), Math.random()], i * 4);
  sparkGeo.setAttribute("seed", new InstancedBufferAttribute(seeds, 4));
  sparkGeo.instanceCount = SPARKS;
  const sparkMat = new ShaderMaterial({
    uniforms: { uTime, uA: vol.uA, uB: vol.uB, uR: vol.uR, uPlasma: vol.uPlasma, uWake: vol.uWake, uShip: vol.uShip, uTexel: vol.uTexel, uScale: scale },
    transparent: true,
    depthTest: false, // cut against the ship's distance picture, so they can also be drawn after the clouds
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 seed;
      uniform vec3 uA[${SEGMENTS}], uB[${SEGMENTS}];
      uniform float uR[${SEGMENTS}];
      uniform float uTime, uPlasma, uWake;
      varying vec2 vUv;
      varying float vHot;
      varying vec3 vView;
      void main() {
        int k = int(seed.x);
        float life = uTime * (0.9 + seed.z) + seed.w * 7.0, t = fract(life), id = floor(life);
        // A new place on the edge each time round.
        vec3 r = fract(sin(vec3(id, id + seed.y * 9.0, id + seed.z * 5.0) * vec3(12.98, 39.42, 73.15) + seed.yzw * 43.0) * 4375.85);
        vec3 p = mix(uA[k], uB[k], r.x);
        float a = r.y * 6.2832, out_ = uR[k] * (0.9 + 0.5 * r.z);
        p.xy += vec2(cos(a), sin(a)) * (out_ + t * (2.0 + 9.0 * r.z));
        p.z += t * uWake * (0.9 + seed.z) - uR[k];
        float len = 3.0 + 9.0 * seed.z;
        vec4 v = modelViewMatrix * vec4(p, 1.0), v2 = modelViewMatrix * vec4(p + vec3(0.0, 0.0, len), 1.0);
        vec3 along = normalize(v2.xyz - v.xyz), across = normalize(cross(along, normalize(v.xyz)));
        vec3 q = mix(v.xyz, v2.xyz, position.y) + across * position.x * (0.035 + 0.0011 * -v.z);
        vUv = position.xy;
        vHot = uPlasma * (1.0 - t) * (1.0 - t) * step(0.55 - uPlasma * 0.5, seed.y) * smoothstep(3.0, 14.0, -v.z);
        vView = q;
        gl_Position = projectionMatrix * vec4(q, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uShip;
      uniform vec2 uTexel;
      uniform float uScale;
      varying vec2 vUv;
      varying float vHot;
      varying vec3 vView;
      void main() {
        if (texture2D(uShip, gl_FragCoord.xy * uScale * uTexel).r * length(vView) > 1.0) discard;
        float a = (1.0 - vUv.x * vUv.x) * smoothstep(1.0, 0.0, vUv.y) * smoothstep(0.0, 0.12, vUv.y) * vHot;
        gl_FragColor = vec4(vec3(1.0, 0.52, 0.2) * a * 5.0 + vec3(1.0, 0.8, 0.6) * a * a * 6.0, 1.0);
      }`,
  });
  const sparks = new Mesh(sparkGeo, sparkMat);
  sparks.matrixAutoUpdate = sparks.matrixWorldAutoUpdate = false;
  sparks.frustumCulled = false;
  sparks.renderOrder = 3;
  sparks.layers.set(FX_LAYER);

  // ------------------------------------------------------------ laid over the view
  const veil = {
    ...shared,
    uGas: { value: gasTarget.texture },
    uPx: { value: new Vector2() },
    uHeat: vol.uPlasma,
    uFill: { value: 0 },
    uAspect: { value: 1.6 },
    uDepth: { value: -1 },
    /** Where the flow comes from on screen: the white-out streams away from it. */
    uFrom: { value: new Vector2() },
  };
  const tri = new BufferGeometry();
  tri.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const veilMat = new ShaderMaterial({
    uniforms: veil,
    transparent: true,
    depthWrite: false,
    blending: CustomBlending, // premultiplied: glow adds, vapour covers
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `uniform float uDepth; varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, uDepth, 1.0); }`,
    fragmentShader: /* glsl */ `
      ${NOISE_GLSL}
      uniform sampler2D uGas;
      uniform vec2 uPx, uFrom;
      uniform float uTime, uHeat, uFill, uAspect;
      varying vec2 vUv;
      void main() {
        // Four taps between texels: takes the dither out without softening the gas.
        vec4 c = 0.25 * (texture2D(uGas, vUv + uPx * vec2(0.7, 0.3)) + texture2D(uGas, vUv + uPx * vec2(-0.3, 0.7))
                       + texture2D(uGas, vUv + uPx * vec2(-0.7, -0.3)) + texture2D(uGas, vUv + uPx * vec2(0.3, -0.7)));
        vec2 q = (vUv * 2.0 - 1.0 - uFrom) * vec2(uAspect, 1.0);
        float r = length(q) + 0.02, edge = length((vUv * 2.0 - 1.0) * vec2(0.8, 0.85));
        if (uHeat + uFill > 0.01) {
          // Flames running outward past the eye: noise in (direction, log distance).
          vec2 dir = q / r;
          float n = gas(vec3(dir * 3.4, log(r) * 1.7 - uTime * 3.6)), n2 = gas(vec3(dir * 8.0 + 5.0, log(r) * 1.1 - uTime * 5.2));
          float lick = smoothstep(0.35, 0.8, n * 0.7 + n2 * 0.4);
          float hot = smoothstep(0.55, 1.0, uHeat) * smoothstep(0.62, 1.25, edge);
          c.rgb += vec3(1.0, 0.27, 0.10) * hot * lick * 0.55;
          if (uFill > 0.0) {
            // Closes in from the edges and opens the same way; at 1 nothing shows through anywhere.
            float cover = smoothstep(0.0, 0.35, uFill * 1.75 - 1.0 + min(edge, 1.0) * 0.55 + (n - 0.5) * 0.7 * (1.0 - uFill) + smoothstep(0.7, 1.0, uFill) * 0.6);
            float heart = exp(-r * r * 1.1);
            vec3 fire = mix(vec3(0.60, 0.10, 0.09), vec3(1.25, 0.42, 0.11), smoothstep(0.25, 0.62, n));
            fire = mix(fire, vec3(1.9, 1.25, 0.78), max(smoothstep(0.5, 0.95, n2 * 0.62 + n * 0.3 + heart * 0.5), smoothstep(0.3, 0.05, r))); // the pattern pinches at the source
            c = mix(c, vec4(fire, 1.0), cover);
          }
        }
        gl_FragColor = c;
      }`,
  });
  const overlay = new Mesh(tri, veilMat);
  overlay.frustumCulled = false;
  overlay.renderOrder = 60;
  overlay.layers.set(FX_LAYER);

  const object = new Group();
  object.name = "entry-plasma";
  object.add(skins, sparks, overlay);
  const pass = new VeilPass(sparks, overlay);
  const size = new Vector2(), eye = new Vector3(), from = new Vector3(), m4 = new Matrix4(), clearColor = new Color();
  let cleared = false;

  return {
    object,
    pass,
    parts,
    down,
    toFlow,
    /** For the shader warm-up: scenes that are only ever drawn off screen. */
    hidden: [depthScene, gasScene, pass.stage],
    /**
     * heat 0..1 (air), skin 0..1 (metal), vapour and cone 0..1, fill 0..1 (white-out).
     * `wind`: the ship's velocity through the air. The camera must already be where it will draw from.
     */
    update(heat: number, skinHeat: number, vapour: number, cone: number, fill: number, wind: Vector3, camera: PerspectiveCamera, dt: number, time: number) {
      pass.eye = camera;
      uTime.value = time % 512; // keep the noise coordinates small
      // Thin at first, gone below 0.1: a warm haze that never quite leaves would only look like bad weather.
      const lit = Math.max(0, Math.min(1, (heat - 0.07) / 0.3));
      heat *= lit * lit * (3 - 2 * lit);
      ship.updateWorldMatrix(true, true);
      camera.updateWorldMatrix(true, false);
      const inside = eye.copy(EYE).applyMatrix4(ship.matrixWorld).distanceToSquared(from.setFromMatrixPosition(camera.matrixWorld)) < 9;
      const gas = heat > 0.004 || vapour > 0.004 || cone > 0.004;
      // From the pilot's seat the hull glows on the outside only.
      skins.visible = !inside && (heat > 0.004 || skinHeat > 0.03);
      const veiled = gas || fill > 0;
      pass.show(heat > 0.02 && !inside, veiled);
      vol.uPlasma.value = heat;
      vol.uSeat.value = inside ? 0.4 : 1;
      vol.uVapour.value = vapour;
      vol.uCone.value = cone;
      vol.uWake.value = 26 + heat * 62;
      veil.uFill.value = fill;
      skin.uHeat.value = heat;
      skin.uSkin.value = skinHeat;
      if (!skins.visible && !veiled) return;

      // Flow frame: z downstream, x as near the ship's own right as it can be.
      const m = ship.matrixWorld.elements;
      if (wind.lengthSq() > 25) down.copy(wind).normalize().negate();
      else down.set(m[8], m[9], m[10]);
      side.set(m[0], m[1], m[2]).addScaledVector(down, -(m[0] * down.x + m[1] * down.y + m[2] * down.z)).normalize();
      up.crossVectors(down, side);
      at.setFromMatrixPosition(ship.matrixWorld);
      flow.makeBasis(side, up, down).setPosition(at);
      toFlow.copy(flow).invert();
      if (heat > 0.05) {
        tmp.copy(down).negate().transformDirection(m4.copy(ship.matrixWorld).invert());
        hotFrom.lerp(tmp, 1 - Math.exp(-dt * 2)).normalize();
      }
      skin.uHot.value.copy(hotFrom).transformDirection(ship.matrixWorld);

      // Fuselage, then the leading edges where the wings are now.
      a[0].set(0, 1.4, -38).applyMatrix4(ship.matrixWorld).applyMatrix4(toFlow);
      b[0].set(0, -0.6, 30).applyMatrix4(ship.matrixWorld).applyMatrix4(toFlow);
      radius[0] = 5.6;
      for (let i = 1; i < SEGMENTS; i++) {
        const w = wings[i - 1];
        if (!w) {
          a[i].copy(a[0]);
          b[i].copy(b[0]);
          radius[i] = 5.6;
          continue;
        }
        a[i].copy(w.wing!.root).applyMatrix4(w.source.matrixWorld).applyMatrix4(toFlow);
        b[i].copy(w.wing!.tip).applyMatrix4(w.source.matrixWorld).applyMatrix4(toFlow);
        radius[i] = 2.0;
      }
      for (const t of twins) {
        t.depth.matrixWorld.copy(t.source.matrixWorld);
        t.skin.matrixWorld.copy(t.source.matrixWorld);
      }
      pass.place(flow);

      if (inside) {
        // The depth a point 4.5 m ahead would have.
        const n = pass.active ? DECK_NEAR : Math.min(camera.near, 4), f = camera.far;
        veil.uDepth.value = (f + n) / (f - n) - (2 * f * n) / ((f - n) * 4.5);
      } else veil.uDepth.value = -1;
      veil.uAspect.value = camera.aspect;
      // The point of the sky the air comes from (behind the camera: straight ahead will do).
      from.addScaledVector(down, -1000).project(camera);
      if (from.z < 1 && from.z > -1) veil.uFrom.value.set(Math.max(-0.7, Math.min(0.7, from.x)), Math.max(-0.7, Math.min(0.7, from.y)));
      else veil.uFrom.value.set(0, 0);

      if (!gas || !renderer) {
        if (cleared || !renderer) return;
        cleared = true;
        const old = renderer.getRenderTarget();
        renderer.setRenderTarget(gasTarget);
        renderer.clear(true, false, false);
        renderer.setRenderTarget(old);
        return;
      }
      cleared = false;
      // Half of each axis up to about 1440×900, then a fixed number of rays: at 1440p all of them cost 9 ms.
      renderer.getDrawingBufferSize(size);
      scale.value = Math.min(SCALE, Math.sqrt(MOST / (size.x * size.y)));
      size.multiplyScalar(scale.value).floor();
      if (gasTarget.width !== size.x || gasTarget.height !== size.y) {
        gasTarget.setSize(size.x, size.y);
        shipTarget.setSize(size.x, size.y);
        vol.uTexel.value.set(1 / size.x, 1 / size.y);
        veil.uPx.value.copy(vol.uTexel.value);
      }
      // The smallest box in the flow frame that holds it all.
      const lo = vol.uMin.value.copy(a[0]), hi = vol.uMax.value.copy(a[0]);
      for (let i = 0; i < SEGMENTS; i++) (lo.min(a[i]).min(b[i]), hi.max(a[i]).max(b[i]));
      const wide = cone > 0.004 ? 34 : 9 + heat * 4;
      lo.x = Math.min(lo.x - 9, cone > 0.004 ? -wide : Infinity);
      lo.y = Math.min(lo.y - 9, cone > 0.004 ? -wide : Infinity);
      hi.x = Math.max(hi.x + wide * 0.8, cone > 0.004 ? wide : -Infinity);
      hi.y = Math.max(hi.y + wide * 0.8, cone > 0.004 ? wide : -Infinity);
      lo.z -= 9;
      hi.z += heat > 0.004 ? vol.uWake.value * 1.7 : 24;
      vol.uCam.value.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(toFlow);
      box.matrixWorld.copy(flow).multiply(m4.makeTranslation(lo)).scale(tmp.subVectors(hi, lo));

      const target = renderer.getRenderTarget(), auto = renderer.autoClear, alpha = renderer.getClearAlpha();
      renderer.getClearColor(clearColor);
      renderer.setClearColor(0x000000, 0);
      renderer.autoClear = true;
      renderer.setRenderTarget(shipTarget);
      // In the seat the hull is all round the eye: the cockpit's own depth cuts the gas instead.
      if (inside) renderer.clear();
      else renderer.render(depthScene, camera);
      renderer.setRenderTarget(gasTarget);
      renderer.render(gasScene, camera);
      renderer.setRenderTarget(target);
      renderer.setClearColor(clearColor, alpha);
      renderer.autoClear = auto;
    },
    dispose() {
      for (const x of [shipTarget, gasTarget, noise, depthMat, skinMat, volMat, sparkMat, veilMat, cube, sparkGeo, tri]) x.dispose();
    },
  };
}
