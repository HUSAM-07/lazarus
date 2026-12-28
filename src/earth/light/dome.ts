import {
  AdditiveBlending, CubeCamera, Group, Mesh, Points, PMREMGenerator, Quaternion, Scene, ShaderMaterial, Vector3, type CubeTexture, type Texture, type WebGLCubeRenderTarget, type WebGLRenderer,
} from "three";
import { WORLD } from "../../config";
import { bakedSkies, createSky } from "../../world/sky";
import { EARTH } from "../layout";
import { horizonY, skySlice } from "./atmosphere";
import { earthUniforms, SKY_GLSL } from "./glsl";
import { compiled, nextFrame, offscreen, screenTriangle } from "./gpu";

/** What lights things from outside the picture: the sky above, sunlit country below (seen from low down), hazy sea (from high up). */
export const ENV_GLSL = /* glsl */ `
${SKY_GLSL}
vec3 eEnvLight(vec3 d, float yh, float w) {
  vec3 sky = eSkyTable(d, yh, w);
  vec3 land = vec3(0.085, 0.078, 0.066);
  return mix(sky, land, smoothstep(0.0, 0.25, yh - d.y) * (1.0 - smoothstep(0.1, 0.45, w)));
}
`;

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  // On the far plane: behind everything, tested against everything.
  gl_Position = vec4(position.xy, 1.0, 1.0);
  vec4 v = inverse(projectionMatrix) * vec4(position.xy, 1.0, 1.0);
  vDir = (v.xyz / v.w) * mat3(viewMatrix);
}`;

export class Dome {
  readonly group = new Group();
  private uniforms = {
    eSunDir: earthUniforms.eSunDir, eAirAt: earthUniforms.eAirAt, eSkyTex: earthUniforms.eSkyTex,
    uDisc: { value: new Vector3() }, uGlare: { value: 1 }, uSpace: { value: null as CubeTexture | null }, uTurn: { value: null as unknown }, uNight: { value: 0 },
  };
  private stars: Points;
  private starUniforms = { ...this.uniforms, uTime: { value: 0 }, uPixel: { value: 1 } };

  /** `space`: the stars and nebula you came from, already baked. They're turned so that their sun is ours. */
  private constructor(space: ReturnType<typeof createSky>,private shared=false) {
    const turn = new Quaternion().setFromUnitVectors(WORLD.sunDirection, EARTH.sun);
    this.uniforms.uSpace.value = (space.backdrop.material as ShaderMaterial).uniforms.uSky.value;
    const back = turn.clone().invert();
    this.uniforms.uTurn.value = back;

    const dome = new Mesh(screenTriangle, new ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VERT,
      depthWrite: false,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        uniform vec3 uDisc;
        uniform float uGlare;
        uniform samplerCube uSpace;
        uniform vec4 uTurn;
        uniform float uNight;
        ${SKY_GLSL}
        void main() {
          vec3 d = normalize(vDir);
          vec3 col = eSkyTable(d, eAirAt.x, eAirAt.y);
          if (uNight > 0.0) {
            vec3 s = d + 2.0 * cross(uTurn.xyz, cross(uTurn.xyz, d) + uTurn.w * d);
            // Less the glow the space sky paints round its sun: ours has its own.
            vec3 far = max(textureCube(uSpace, s).rgb - vec3(0.1375, 0.0935, 0.055) * pow(max(dot(d, eSunDir), 0.0), 18.0), 0.0);
            col += far * uNight * exp(-dot(col, vec3(30.0))) * smoothstep(0.0, 0.03, d.y - eAirAt.x);
          }
          // The sun: a disc 0.9° across (true: 0.53°, lost at this field of view), darker at its rim, and the glare round it.
          vec3 k = d - eSunDir;
          float a = sqrt(dot(k, k)), r = a / 0.0078;
          float rim = 1.0 - 0.55 * (1.0 - sqrt(max(1.0 - r * r, 0.0)));
          float edge = fwidth(r);
          col += uDisc * ((1.0 - smoothstep(1.0 - edge, 1.0 + edge, r)) * rim + vec3(1.0, 0.84, 0.6) * uGlare * (0.016 * exp(-a * 24.0) + 0.0035 * exp(-a * 6.0)));
          // Break up 8-bit banding in the gradients.
          float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
          gl_FragColor = vec4(max(col * (1.0 + n * 0.02), 0.0), 1.0);
        }`,
    }));
    dome.frustumCulled = false;
    // After everything solid: only pixels nobody covered are shaded.
    dome.renderOrder = 1000;

    const points = space.group.children.find((o) => (o as Points).isPoints) as Points;
    this.stars = new Points(points.geometry, new ShaderMaterial({
      uniforms: this.starUniforms,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float size;
        attribute vec3 color;
        uniform float uTime;
        uniform float uPixel;
        uniform float uNight;
        varying vec3 vColor;
        ${SKY_GLSL}
        void main() {
          vec3 d = normalize(mat3(modelMatrix) * position);
          vec4 c = projectionMatrix * vec4(mat3(viewMatrix) * d, 1.0);
          gl_Position = vec4(c.xy, c.w * 0.999999, c.w);
          // A star shows where the sky behind it is dark, and nowhere below the horizon.
          float seen = uNight * exp(-dot(eSkyTable(d, eAirAt.x, eAirAt.y), vec3(22.0))) * smoothstep(0.005, 0.03, d.y - eAirAt.x);
          vColor = color * seen * (0.85 + 0.15 * sin(uTime * 2.0 + position.x * 0.01 + position.y * 0.013));
          gl_PointSize = size * uPixel;
          if (seen < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        void main() {
          float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5));
          gl_FragColor = vec4(vColor * a, a);
        }`,
    }));
    this.stars.quaternion.copy(turn);
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -1000;
    this.group.add(dome, this.stars);
    if(!shared){
      (points.material as ShaderMaterial).dispose();
      space.backdrop.geometry.dispose();
    }
  }

  static async create(renderer: WebGLRenderer, breathe: () => Promise<void>): Promise<Dome> {
    // The flight menu has already rendered the same stars and nebula at
    // twice the resolution. Only standalone Earth viewers need a new sky.
    const existing=bakedSkies.get(renderer);
    if(existing)return new Dome(existing,true);
    const space = createSky();
    await breathe();
    await compiled(renderer, breathe, [space.backdrop.material as ShaderMaterial]);
    offscreen(renderer, () => space.bake(renderer, 512));
    await nextFrame();
    await breathe();
    return new Dome(space);
  }

  update(height: number, time: number, sun: Vector3, pixelRatio: number) {
    // Bright enough to flare through bloom, not so bright that it swims in it.
    this.uniforms.uDisc.value.copy(sun).multiplyScalar(14);
    // The glare is dust in the air: up high the sun is a hard point in a black sky.
    this.uniforms.uGlare.value = 0.25 + 0.75 * Math.exp(-height / 7000);
    const night = Math.min(1, Math.max(0, (height - 9000) / 16000));
    this.uniforms.uNight.value = night;
    this.stars.visible = night > 0;
    this.starUniforms.uTime.value = time;
    this.starUniforms.uPixel.value = Math.min(2, pixelRatio);
  }

  dispose() {
    this.group.traverse((o) => ((o as Mesh).material as ShaderMaterial | undefined)?.dispose());
    if(!this.shared){
      this.stars.geometry.dispose();
      this.uniforms.uSpace.value?.dispose();
    }
  }
}

type Uniforms = Record<string, { value: unknown }>;
/** three r187 PMREMGenerator internals (checked at run time; without them each map is made in one go). */
interface PmremInternals {
  _setSize(size: number): void;
  _allocateTarget(): WebGLCubeRenderTarget;
  _getSourceTarget(depth: boolean): WebGLCubeRenderTarget;
  _applyPMREM(target: WebGLCubeRenderTarget): void;
  _renderCube(target: WebGLCubeRenderTarget, lod: number, material: ShaderMaterial): void;
}

/**
 * PMREMGenerator.fromScene in slices. The generator lists its own passes: we let it run with the drawing step swapped
 * for a note-taker, then replay the notes one mip level at a time.
 */
async function filtered(renderer: WebGLRenderer, gen: PMREMGenerator, scene: Scene, breathe: () => Promise<void>, fast?:()=>boolean): Promise<WebGLCubeRenderTarget> {
  const p = gen as unknown as PmremInternals;
  if (![p._setSize, p._allocateTarget, p._getSourceTarget, p._applyPMREM, p._renderCube].every((f) => typeof f === "function"))
    return offscreen(renderer, () => gen.fromScene(scene, 0, 0.1, 100));
  p._setSize(256);
  const out = p._allocateTarget(), source = p._getSourceTarget(false);
  offscreen(renderer, () => new CubeCamera(0.1, 100, source).update(renderer, scene));
  await breathe();
  const jobs: { lod: number; material: ShaderMaterial; values: [string, unknown][] }[] = [];
  p._renderCube = (_t, lod, material) => void jobs.push({ lod, material, values: Object.entries(material.uniforms as Uniforms).map(([k, u]) => [k, u.value]) });
  p._applyPMREM(out);
  delete (p as Partial<PmremInternals>)._renderCube; // back to the prototype's
  await compiled(renderer, breathe, [...new Set(jobs.map((j) => j.material))]);
  for (const j of jobs) {
    for (const [k, v] of j.values) j.material.uniforms[k].value = v;
    offscreen(renderer, () => p._renderCube(out, j.lod, j.material));
    if (j.lod % 2 && !fast?.()) await nextFrame();
    await breathe();
  }
  return out;
}

/** One pre-filtered sky per altitude band. A direct city start needs only
 * the ground map. Prepare the flight maps one mip at a time on ascent. */
export class SkyReflections {
  private maps: { from: number; rt: WebGLCubeRenderTarget }[] = [];
  private band = 0;
  private climb?: () => Promise<void>;
  private disposed = false;

  async bake(renderer: WebGLRenderer, heights: number[], breathe: () => Promise<void>, fast?:()=>boolean, surfaceStart = false) {
    const gen = new PMREMGenerator(renderer);
    const at = { value: new Vector3() };
    const mesh = new Mesh(screenTriangle, new ShaderMaterial({
      uniforms: { eSunDir: earthUniforms.eSunDir, eAirAt: earthUniforms.eAirAt, eSkyTex: earthUniforms.eSkyTex, uAt: at },
      vertexShader: VERT,
      depthWrite: false,
      fragmentShader: `varying vec3 vDir; uniform vec3 uAt; ${ENV_GLSL} void main() { gl_FragColor = vec4(eEnvLight(normalize(vDir), uAt.x, uAt.y), 1.0); }`,
    }));
    mesh.frustumCulled = false;
    const scene = new Scene();
    scene.add(mesh);
    await compiled(renderer, breathe, [mesh.material]);
    try {
      for (const h of heights) {
        if(this.disposed) break;
        at.value.set(horizonY(h), skySlice(h), 0);
        const rt = await filtered(renderer, gen, scene, breathe, fast);
        if(this.disposed) rt.dispose();
        else this.maps.push({ from: h, rt });
        if (surfaceStart && heights.length > 1) {
          this.climb = () => this.bake(renderer, heights.slice(1), nextFrame);
          break;
        }
      }
    } finally {
      gen.dispose();
      mesh.material.dispose();
    }
  }

  get ground(): Texture | null {
    return this.maps[0]?.rt.texture ?? null;
  }
  /** The map for a height; a little stickiness so it doesn't flicker at a boundary. */
  at(height: number): Texture | null {
    if (!this.maps.length) return null;
    if (this.climb && height > 45) {
      const start = this.climb;
      this.climb = undefined;
      void start().catch(error=>console.warn("Altitude reflections unavailable",error));
    }
    const mid = (i: number) => (i <= 0 ? -Infinity : i >= this.maps.length ? Infinity : Math.sqrt(Math.max(this.maps[i - 1].from, 200) * this.maps[i].from));
    while (height > mid(this.band + 1) * 1.05) this.band++;
    while (height < mid(this.band) * 0.95) this.band--;
    return this.maps[this.band].rt.texture;
  }
  dispose() {
    this.disposed=true;
    this.climb=undefined;
    for (const m of this.maps) m.rt.dispose();
    this.maps = [];
  }
}
