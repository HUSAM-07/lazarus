import { Camera, type Material, Matrix4, type Mesh, type Scene, type Texture, type Object3D, Vector3, Vector4, WebGLRenderTarget, type WebGLRenderer } from "three";
import type { Person } from "../../person";
import { Arms } from "../../station/hands/arms";
import { FINGERS, pose } from "../../station/hands/model";
import { INDOOR_GLSL, indoorUniforms } from "../airport/indoor";
import { EARTH } from "../layout";
import { EARTH_LIGHT_GLSL, earthUniforms } from "../light";
import { offscreen } from "../light/gpu";
import type { CarModel } from "./model";

/** What the light in the cabin is made of, for one point of an arm: as in paint.glsl.ts (`day`), and as the station's shader wants it (what white paper gives back). */
const VERT = /* glsl */ `
{ vec3 at = (modelMatrix * vec4(transformed, 1.0)).xyz, roof = uCarAt + vec3(0.0, 1.5, 0.0);
  const vec3 UP = vec3(0.0, 1.0, 0.0);
  float hall = hInside(at), open = hall < 1.0 ? eLand(roof) * eClouds(roof) : 0.0;
  vec3 sky = mix(eAmbient(UP), hall > 0.0 ? hAmbient(at, UP) : vec3(0.0), hall), up = eSunAt(at.y) * (max(eSunDir.y, 0.0) * open * (1.0 - hall));
  vCabSky = (sky + up * 0.16) * 0.27;
  vCabLow = (sky * 0.8 + up * 0.26) * 0.27;
  vCabSun = eSunAt(at.y) * mix(hall < 1.0 ? eLand(at) * eClouds(at) : 0.0, hall > 0.0 ? hSun(at) : 0.0, hall);
  // By way of the eye: a world position is only good to half a millimetre out here.
  vCarP = (uToCar * mvPosition).xyz + normalize(mat3(uToCar) * transformedNormal) * 0.012; }`;
const VARY = "varying vec3 vCabSky; varying vec3 vCabLow; varying vec3 vCabSun; varying vec3 vCarP;";
const LAMPS = "uniform vec3 hLampCol[3];\nuniform vec3 hSky;\nuniform vec3 hGround;";
/** Eight places round a point of the car's own shadow map: roof, pillars and wheel between the hands and the sun. */
const TAPS = Array.from({ length: 8 }, (_, i) => { const r = Math.sqrt((i + 0.5) / 8) * 0.0026, w = i * 2.39996; return `textureLod(uSelf, q + vec3(${(r * Math.cos(w)).toFixed(6)}, ${(r * Math.sin(w)).toFixed(6)}, 0.0), 0.0)`; }).join(" + ");
/** Sundown is near (EARTH.sun): eight minutes to six by the watch when he lands. */
const LANDED = 17 * 3600 + 52 * 60;

/**
 * The driver's hands as he sees them: the ones sculpted for the space station (src/station/hands), on the same bones, so
 * they hold the wheel as his own do; lit by what lights the cabin. From outside, and until their file is in, he keeps his own.
 */
export class DriverArms {
  private arms: Arms;
  private ready = false;
  /** Pictures in, and frames he has looked out of the car's windows. */
  private loaded = false;
  private frames = 0;
  private shown = false;
  private pose = pose();
  private frame = -1;
  private sun = new Vector3();
  private lamps = {
    hLampDir: { value: [new Vector3(0, 1, 0), new Vector3(0, 1, 0), new Vector3(0, 1, 0)] }, hLampCol: { value: [new Vector3(), new Vector3(), new Vector3()] },
    hSky: { value: new Vector3() }, hGround: { value: new Vector3() }, hUp: { value: new Vector3(0, 1, 0) },
  };
  private uToCar = { value: new Matrix4() };

  constructor(private renderer: WebGLRenderer, private person: Person, private car: CarModel) {
    this.arms = new Arms(person.root, person.bones, this.lamps);
    Promise.all([this.arms.ready, person.ready]).then(() => this.dress()).then(() => (this.loaded = true)).catch(sorry);
  }

  /** Give their materials the cabin's light. */
  private dress() {
    const { mats, pictures } = this;
    this.arms.group.traverse((o) => {
      const m = (o as Mesh).material as Material | undefined;
      if (!m) return;
      o.onBeforeRender = (r, _s, cam) => this.look(r, cam);
      if (mats.has(m)) return;
      mats.add(m);
      const inner = m.onBeforeCompile, key = m.customProgramCacheKey();
      m.onBeforeCompile = (sh, r) => {
        inner.call(m, sh, r);
        if (!sh.fragmentShader.includes(LAMPS)) throw new Error("the station's hands take their light differently now");
        // Never in one of the station's rooms, wherever they were last.
        const nowhere = (sh.uniforms.sBoxLo.value as unknown[]).map(() => new Vector4(0, 0, 0, -1));
        Object.assign(sh.uniforms, earthUniforms, indoorUniforms, this.car.sunlight, { uToCar: this.uToCar, uCarAt: { value: this.car.object.position }, sBoxLo: { value: nowhere } });
        sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>\n${EARTH_LIGHT_GLSL}\n${INDOOR_GLSL}\nuniform mat4 uToCar; uniform vec3 uCarAt; ${VARY}`).replace("#include <project_vertex>", `#include <project_vertex>\n${VERT}`);
        sh.fragmentShader = sh.fragmentShader.replace(LAMPS, `vec3 hLampCol[3]; vec3 hSky; vec3 hGround; uniform highp sampler2DShadow uSelf; uniform mat4 uSelfAt; ${VARY}`).replace("void main() {", `void main() {
          vec3 q = (uSelfAt * vec4(vCarP, 1.0)).xyz - vec3(0.0, 0.0, 0.0006);
          hLampCol[0] = vCabSun * (0.7 * 0.125 * (${TAPS})); hLampCol[1] = hLampCol[2] = vec3(0.0);
          hSky = vCabSky; hGround = vCabLow;`)
          // One low sun in place of a room full of lamps: red would run as wide a ring round every shadow as on a burn.
          .replace("aboardLight(L, nR, 0.42)", "aboardLight(L, nR, 0.24)").replace("aboardLight(L, nG, 0.2)", "aboardLight(L, nG, 0.14)");
        for (const t of [...Object.values(m), ...Object.values(sh.uniforms).map((u) => u.value)]) if ((t as Texture | null)?.isTexture && (t as Texture).image instanceof HTMLImageElement) pictures.add(t as Texture);
      };
      m.customProgramCacheKey = () => `${key}-car`;
    });
  }
  private mats = new Set<Material>();
  private pictures = new Set<Texture>();

  /** The game draws the cabin in a scene of its own, and a program belongs to a scene's lamps: so not before he sits in it. */
  private async compile() {
    const { renderer } = this, probe = new WebGLRenderTarget(1, 1);
    let scene: Object3D = this.car.object;
    while (scene.parent) scene = scene.parent;
    await offscreen(renderer, () => (renderer.setRenderTarget(probe), renderer.compileAsync(this.arms.group, EYE, scene as Scene)));
    probe.dispose();
    // three reads a program's log and uniforms back on its first use: one at a time, here.
    for (const m of this.mats) await tick(), (renderer.properties.get(m) as { currentProgram?: { getUniforms(): unknown } }).currentProgram?.getUniforms();
    for (const t of this.pictures) await (t.image as HTMLImageElement).decode().catch(() => {}), await tick(), renderer.initTexture(t);
    this.ready = true;
  }

  /** The eye's frame, once per picture. */
  private look(r: WebGLRenderer, cam: Camera) {
    if (r.info.render.frame === this.frame) return;
    this.frame = r.info.render.frame;
    this.uToCar.value.copy(this.car.object.matrixWorld).invert().multiply(cam.matrixWorld);
    this.lamps.hLampDir.value[0].copy(this.sun.copy(EARTH.sun).transformDirection(cam.matrixWorldInverse));
    this.lamps.hUp.value.set(0, 1, 0).transformDirection(cam.matrixWorldInverse);
  }

  /** Once a frame, after he is posed: `on` while the camera is his eyes. */
  show(on: boolean, time = 0) {
    // (On his third frame in there: the first may still find the car in the street's scene.)
    if (on && this.loaded && ++this.frames === 3) this.compile().catch(sorry);
    const now = on && this.ready && !this.arms.broken;
    if (now !== this.shown) {
      this.shown = this.arms.group.visible = now;
      this.person.setArms(!now);
    }
    if (!now) return;
    const b = this.person.bones, p = this.pose;
    for (const side of SIDES) {
      for (let f = 0; f < 5; f++) {
        const [one, two, three] = JOINTS[side][f], o = f * 5;
        p[o] = Math.abs(b[one].rotation.z);
        p[o + (f ? 2 : 3)] = Math.abs(b[two].rotation.z);
        p[o + (f ? 3 : 4)] = Math.abs(b[three].rotation.z);
      }
      this.arms.fingers(side, p);
    }
    this.arms.update(LANDED + time);
  }

  dispose() {
    this.show(false);
    this.arms.dispose();
  }
}
const tick = () => new Promise((r) => setTimeout(r, 0)), sorry = (e: unknown) => console.warn("car: the driver keeps his plain hands", e);
const EYE = new Camera(), SIDES = ["L", "R"] as const, names = (s: string) => FINGERS.map((f) => [`${f}1${s}`, `${f}2${s}`, `${f}3${s}`] as const), JOINTS = { L: names("L"), R: names("R") };
