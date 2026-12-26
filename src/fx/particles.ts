import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearMipmapLinearFilter,
  Mesh,
  NormalBlending,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
  type Camera,
  type Scene,
} from "three";
import { FX_LAYER } from "../render/layers";

/**
 * Billboard particles for smoke and fire.
 *
 * Each puff is a camera-facing quad, and every puff of one kind is drawn by a
 * SINGLE instanced draw call: positions, sizes and fades live in typed arrays
 * that are rewritten each frame, and only the live ones are uploaded.
 *
 * Two tricks make flat sprites read as volume:
 * - Fake sphere lighting. A puff has no normals, but a point at (x, y) on a
 *   disc can pretend to be on a sphere: z = sqrt(1 - x² - y²). Dot that with
 *   the sun direction (in view space) and the sunward side of the smoke is
 *   bright while the far side falls into shade.
 * - Internal glow. Fresh smoke near a fire is lit from inside: a "heat" value
 *   adds emissive orange that decays in the first fraction of a second.
 *
 * Particles live in a ring buffer and are drawn newest-first. Trails usually
 * stream away from the camera, so that draws far puffs before near ones,
 * the correct order for alpha blending, without sorting.
 */

export interface PuffSpec {
  life: number;
  size0: number;
  size1: number;
  alpha: number;
  heat?: number;
  /** How fast heat fades (1/s). */
  cool?: number;
  /** Velocity damping (1/s). */
  drag?: number;
  /** Atlas cell: 0-2 cloud shapes, 3 = shock ring. */
  cell?: number;
  /** Smoke brightness 0..1: white exhaust ~0.8, sooty blast smoke ~0.3. */
  shade?: number;
  spin?: number;
}

export class Billboards {
  readonly mesh: Mesh;
  private cap: number;
  private next = 0;
  private span = 0; // distance back through the ring to the oldest live puff
  private px: Float32Array;
  private py: Float32Array;
  private pz: Float32Array;
  private vx: Float32Array;
  private vy: Float32Array;
  private vz: Float32Array;
  private age: Float32Array;
  private life: Float32Array;
  private s0: Float32Array;
  private s1: Float32Array;
  private a0: Float32Array;
  private h0: Float32Array;
  private cool: Float32Array;
  private drag: Float32Array;
  private rot: Float32Array;
  private spin: Float32Array;
  private cell: Float32Array;
  private shade: Float32Array;
  private iPos: InstancedBufferAttribute;
  private iData: InstancedBufferAttribute;
  private geo: InstancedBufferGeometry;
  private material: ShaderMaterial;
  private sunView = new Vector3();

  constructor(scene: Scene, max: number, kind: "smoke" | "fire", private sunDir: Vector3) {
    this.cap = max;
    const f = () => new Float32Array(max);
    [this.px, this.py, this.pz, this.vx, this.vy, this.vz] = [f(), f(), f(), f(), f(), f()];
    [this.age, this.life, this.s0, this.s1, this.a0, this.h0] = [f(), f(), f(), f(), f(), f()];
    [this.cool, this.drag, this.rot, this.spin, this.cell, this.shade] = [f(), f(), f(), f(), f(), f()];

    const quad = new PlaneGeometry(1, 1);
    this.geo = new InstancedBufferGeometry();
    this.geo.index = quad.index;
    this.geo.setAttribute("position", quad.getAttribute("position"));
    this.geo.setAttribute("uv", quad.getAttribute("uv"));
    this.iPos = new InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.iData = new InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.iPos.setUsage(DynamicDrawUsage);
    this.iData.setUsage(DynamicDrawUsage);
    this.geo.setAttribute("iPos", this.iPos);
    this.geo.setAttribute("iData", this.iData);
    this.geo.instanceCount = 0;

    const smoke = kind === "smoke";
    this.material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: smoke ? NormalBlending : AdditiveBlending,
      uniforms: {
        uTex: { value: atlas() },
        uSunView: { value: this.sunView },
        uSunColor: { value: new Color(1.0, 0.95, 0.88).multiplyScalar(1.15) },
        uAmbient: { value: new Color(0.06, 0.075, 0.1) },
      },
      vertexShader: /* glsl */ `
        attribute vec4 iPos;  // xyz, atlas cell + shade (integer part, fraction)
        attribute vec4 iData; // size, alpha, rotation, heat
        varying vec2 vUv;
        varying vec2 vDisc;
        varying float vAlpha;
        varying float vHeat;
        varying float vRing;
        varying float vShade;
        void main() {
          float cellId = floor(iPos.w);
          vShade = fract(iPos.w);
          float c = cos(iData.z), s = sin(iData.z);
          vec2 p = position.xy; // -0.5..0.5
          vec2 r = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
          vec4 mv = viewMatrix * vec4(iPos.xyz, 1.0);
          // Puffs the camera is inside of would fill the screen with invisible,
          // expensive overdraw: fade them as they close in, and drop the ones
          // closer than half their size before they reach the rasteriser.
          float near = smoothstep(0.5, 1.4, -mv.z / max(iData.x, 0.001));
          mv.xy += r * iData.x;
          gl_Position = near > 0.0 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
          // Canvas row 0 is the TOP of the texture (flipY), so rows count down from v = 1.
          vec2 cell = vec2(mod(cellId, 2.0), 1.0 - floor(cellId / 2.0));
          vUv = (uv + cell) * 0.5;
          vDisc = p * 2.0;       // view-aligned disc coordinate for the lighting
          vAlpha = iData.y * near;
          vHeat = iData.w;
          vRing = step(2.5, cellId);
        }`,
      fragmentShader: smoke
        ? /* glsl */ `
        uniform sampler2D uTex;
        uniform vec3 uSunView;
        uniform vec3 uSunColor;
        uniform vec3 uAmbient;
        varying vec2 vUv;
        varying vec2 vDisc;
        varying float vAlpha;
        varying float vHeat;
        varying float vShade;
        void main() {
          vec4 t = texture2D(uTex, vUv);
          float a = t.a * vAlpha;
          if (a < 0.003) discard;
          vec3 n = vec3(vDisc, sqrt(max(0.0, 1.0 - dot(vDisc, vDisc))));
          // Wrapped diffuse: smoke scatters light, so the shaded side isn't black.
          float lit = clamp(dot(n, uSunView) * 0.65 + 0.35, 0.0, 1.0);
          float density = t.r;
          vec3 albedo = vec3(vShade) * mix(0.75, 1.15, density);
          vec3 col = albedo * (uAmbient + uSunColor * lit * mix(0.7, 1.0, density));
          col += vHeat * vHeat * vec3(3.6, 1.2, 0.3) * density;
          gl_FragColor = vec4(col, a);
        }`
        : /* glsl */ `
        uniform sampler2D uTex;
        varying vec2 vUv;
        varying float vAlpha;
        varying float vHeat;
        varying float vRing;
        void main() {
          vec4 t = texture2D(uTex, vUv);
          float a = t.a * vAlpha;
          if (a < 0.003) discard;
          float h = clamp(vHeat, 0.0, 1.0);
          // Black-body ramp: deep red → orange → yellow-white as it gets hotter.
          vec3 col = mix(vec3(0.8, 0.1, 0.02), vec3(1.0, 0.45, 0.1), smoothstep(0.0, 0.45, h));
          col = mix(col, vec3(1.0, 0.86, 0.62), smoothstep(0.45, 1.0, h));
          float intensity = mix(0.8, 10.0, h * h) * mix(0.55, 1.1, t.r);
          col = mix(col * intensity, vec3(0.7, 0.85, 1.0) * 3.0, vRing);
          gl_FragColor = vec4(col, a);
        }`,
    });
    this.mesh = new Mesh(this.geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = smoke ? 2 : 3;
    this.mesh.layers.set(FX_LAYER);
    scene.add(this.mesh);
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, p: PuffSpec) {
    const i = this.next;
    this.next = (this.next + 1) % this.cap;
    this.span = Math.min(this.span + 1, this.cap);
    this.px[i] = x;
    this.py[i] = y;
    this.pz[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.age[i] = 0;
    this.life[i] = p.life;
    this.s0[i] = p.size0;
    this.s1[i] = p.size1;
    this.a0[i] = p.alpha;
    this.h0[i] = p.heat ?? 0;
    this.cool[i] = p.cool ?? 4;
    this.drag[i] = p.drag ?? 0.4;
    this.rot[i] = Math.random() * Math.PI * 2;
    this.spin[i] = p.spin ?? (Math.random() - 0.5) * 0.6;
    this.cell[i] = p.cell ?? Math.floor(Math.random() * 3);
    this.shade[i] = Math.min(0.99, p.shade ?? 0.45);
  }

  update(dt: number, camera: Camera) {
    if (!this.span) return;
    this.sunView.copy(this.sunDir).transformDirection(camera.matrixWorldInverse);
    const pos = this.iPos.array as Float32Array;
    const data = this.iData.array as Float32Array;
    let n = 0;
    // Newest first: see the note at the top.
    let oldest = 0;
    for (let k = 1; k <= this.span; k++) {
      const i = (this.next - k + this.cap) % this.cap;
      if (this.life[i] <= 0) continue;
      const age = (this.age[i] += dt);
      const life = this.life[i];
      if (age >= life) {
        this.life[i] = 0;
        continue;
      }
      oldest = k;
      const d = Math.exp(-this.drag[i] * dt);
      this.vx[i] *= d;
      this.vy[i] *= d;
      this.vz[i] *= d;
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.pz[i] += this.vz[i] * dt;
      this.rot[i] += this.spin[i] * dt;
      const t = age / life;
      // Grow fast, then slow down (smoke billows out and stalls).
      const size = this.s0[i] + (this.s1[i] - this.s0[i]) * (1 - Math.exp(-4 * t)) / (1 - Math.exp(-4));
      // Fade in over the first 6 %, hold, then fade out late (smoke lingers).
      const alpha = this.a0[i] * Math.min(1, t / 0.06) * (1 - t * t);
      const heat = this.h0[i] * Math.exp(-this.cool[i] * age);
      const o = n * 4;
      pos[o] = this.px[i];
      pos[o + 1] = this.py[i];
      pos[o + 2] = this.pz[i];
      pos[o + 3] = this.cell[i] + this.shade[i];
      data[o] = size;
      data[o + 1] = alpha;
      data[o + 2] = this.rot[i];
      data[o + 3] = heat;
      n++;
    }
    this.span = oldest;
    this.geo.instanceCount = n;
    if (n > 0) {
      this.iPos.clearUpdateRanges();
      this.iData.clearUpdateRanges();
      this.iPos.addUpdateRange(0, n * 4);
      this.iData.addUpdateRange(0, n * 4);
      this.iPos.needsUpdate = true;
      this.iData.needsUpdate = true;
    }
  }

  /** Remove every particle (mission restart). */
  clear() {
    this.span = 0;
    this.life.fill(0);
    this.geo.instanceCount = 0;
  }
}

let atlasTex: CanvasTexture | null = null;

/**
 * 2×2 atlas: three cloud shapes and a shock ring. Each cloud is a cluster of
 * soft blobs inside a round falloff; the red channel carries density for
 * lighting, the alpha channel the shape.
 */
function atlas(): CanvasTexture {
  if (atlasTex) return atlasTex;
  const S = 256;
  const C = S / 2;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext("2d")!;
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let cell = 0; cell < 3; cell++) {
    const ox = (cell % 2) * C;
    const oy = Math.floor(cell / 2) * C;
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, C, C);
    ctx.clip();
    for (let b = 0; b < 46; b++) {
      const ang = rand() * Math.PI * 2;
      const rad = Math.pow(rand(), 0.7) * C * 0.26;
      const x = ox + C / 2 + Math.cos(ang) * rad;
      const y = oy + C / 2 + Math.sin(ang) * rad;
      const r = C * (0.1 + rand() * 0.16);
      const shade = Math.round(150 + rand() * 105);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${shade},${shade},${shade},0.55)`);
      g.addColorStop(0.6, `rgba(${shade},${shade},${shade},0.22)`);
      g.addColorStop(1, `rgba(${shade},${shade},${shade},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(ox, oy, C, C);
    }
    // Round falloff so no puff ever shows a square edge.
    ctx.globalCompositeOperation = "destination-in";
    const fall = ctx.createRadialGradient(ox + C / 2, oy + C / 2, C * 0.12, ox + C / 2, oy + C / 2, C * 0.5);
    fall.addColorStop(0, "rgba(255,255,255,1)");
    fall.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = fall;
    ctx.fillRect(ox, oy, C, C);
    ctx.restore();
  }
  // Shock ring.
  const ring = ctx.createRadialGradient(C * 1.5, C * 1.5, C * 0.3, C * 1.5, C * 1.5, C * 0.5);
  ring.addColorStop(0, "rgba(255,255,255,0)");
  ring.addColorStop(0.75, "rgba(255,255,255,0.9)");
  ring.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = ring;
  ctx.fillRect(C, C, C, C);

  atlasTex = new CanvasTexture(canvas);
  atlasTex.minFilter = LinearMipmapLinearFilter;
  atlasTex.generateMipmaps = true;
  return atlasTex;
}
