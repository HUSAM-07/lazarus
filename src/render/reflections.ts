import {
  CubeCamera,
  HalfFloatType,
  LinearFilter,
  PMREMGenerator,
  WebGLCubeRenderTarget,
  type Material,
  type Object3D,
  type PerspectiveCamera,
  type Scene,
  type Texture,
  type Vector3,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three";

/**
 * Live reflections for the ship's paint and canopy glass.
 *
 * A static sky cube map reflects stars, but not the moon you're skimming or
 * the lava glowing under your wings. So a CubeCamera sits at the ship and
 * photographs the real scene in all six directions. Then PMREM (pre-filtered,
 * mip-mapped radiance) blurs it per roughness level, so rough paint gets a
 * blurry reflection and glossy glass a sharp one, from the same texture.
 *
 * Both halves are AMORTISED so no frame pays for a whole refresh:
 * - capture: one cube face per frame, round-robin (6 frames per cube);
 * - filter: three's PMREM runs 256 GGX samples per texel over five mip
 *   levels, ~7 ms in a single frame, which on a 60 Hz Retina screen dropped
 *   every sixth frame (a 10 Hz judder). Here the same filter runs one step
 *   per frame: copy the finished cube, then one mip level at a time. Same
 *   maths, same result; it just arrives spread over the next six frames.
 */

/** three r187 PMREMGenerator internals used for the step-by-step filter (checked at runtime). */
interface PmremInternals {
  _cubeSize: number;
  _sourceTarget: WebGLRenderTarget | null;
  _ggxMaterial: (Material & { uniforms: Record<string, { value: unknown }> }) | null;
  _integrationMaterial: (Material & { uniforms: Record<string, { value: unknown }> }) | null;
  _textureToCubemap(texture: Texture): void;
  _renderCube(target: WebGLRenderTarget, lod: number, material: Material): void;
}
// Mirrors PMREMGenerator.js (r187).
const GGX_SAMPLES = 256;
const INTEGRATION_SIZE = 16;
const INTEGRATION_LEVELS = 3;

export class LiveReflections {
  /** The pre-filtered (PMREM) texture: give this to materials as their envMap. */
  readonly texture: Texture;
  enabled = true;
  private rt: WebGLCubeRenderTarget;
  private cam: CubeCamera;
  private face = 0;
  private primed = false;
  private pmrem: PMREMGenerator;
  private out: WebGLCubeRenderTarget;
  /** Filter step: -1 idle, 0 = copy the cube, 1..levels = filter mip level (step - 1). */
  private step = -1;
  private amortised: boolean;

  constructor(
    private renderer: WebGLRenderer,
    private scene: Scene,
    /** Objects to hide while photographing (the ship itself, its FX). */
    private hide: Object3D[],
    size = 128,
  ) {
    this.rt = new WebGLCubeRenderTarget(size, {
      type: HalfFloatType, // HDR: the sun and lava stay brighter than white
      generateMipmaps: false,
      minFilter: LinearFilter,
    });
    this.cam = new CubeCamera(2, 400000, this.rt);
    this.pmrem = new PMREMGenerator(renderer);
    // One full filter of the (still empty) cube allocates the output, the source target and the materials.
    const prev = renderer.getRenderTarget();
    this.out = this.pmrem.fromCubemap(this.rt.texture) as WebGLCubeRenderTarget;
    renderer.setRenderTarget(prev);
    this.texture = this.out.texture;
    const p = this.pmrem as unknown as PmremInternals;
    this.amortised =
      typeof p._textureToCubemap === "function" &&
      typeof p._renderCube === "function" &&
      p._ggxMaterial !== null &&
      p._integrationMaterial !== null &&
      p._sourceTarget !== null;
  }

  /** Swap what the reflection camera must not photograph (on a vehicle change). */
  setHidden(objects: Object3D[]) {
    this.hide = objects;
  }

  update(at: Vector3) {
    if (!this.enabled && this.primed) return;
    const renderer = this.renderer;
    const prevTarget = renderer.getRenderTarget();

    // 1. Capture: one face per frame (all six on the very first frame).
    this.cam.position.copy(at);
    this.cam.updateMatrixWorld();
    const visible = this.hide.map((o) => o.visible);
    for (const o of this.hide) o.visible = false;
    let cubeDone: boolean;
    if (!this.primed) {
      this.cam.update(renderer, this.scene);
      this.primed = true;
      cubeDone = true;
    } else {
      const faceCam = this.cam.children[this.face] as PerspectiveCamera;
      renderer.setRenderTarget(this.rt, this.face);
      renderer.render(this.scene, faceCam);
      this.face = (this.face + 1) % 6;
      cubeDone = this.face === 0;
    }
    this.hide.forEach((o, i) => (o.visible = visible[i]));

    // 2. Filter.
    if (!this.amortised) {
      if (cubeDone) this.pmrem.fromCubemap(this.rt.texture, this.out);
    } else {
      if (cubeDone) this.step = 0;
      if (this.step >= 0) this.filterStep();
    }
    renderer.setRenderTarget(prevTarget);
  }

  /** One slice of PMREMGenerator._applyPMREM (r187): identical uniforms, one mip level per call. */
  private filterStep() {
    const p = this.pmrem as unknown as PmremInternals;
    const levels = this.out.texture.mipmaps.length; // maxLod + 1
    if (this.step === 0) {
      p._textureToCubemap(this.rt.texture); // copy into the mip-mapped source target
    } else {
      const lod = this.step - 1;
      const maxLod = levels - 1;
      const size = p._cubeSize;
      const roughness = maxLod > 0 ? 1 - Math.sqrt(1 - lod / maxLod) : 0; // PMREMGenerator.lodToRoughness
      const source = p._sourceTarget!.texture;
      if (lod > maxLod - INTEGRATION_LEVELS) {
        const m = p._integrationMaterial!;
        m.uniforms.envMap.value = source;
        m.uniforms.sourceLod.value = Math.log2(size / INTEGRATION_SIZE);
        m.uniforms.roughness.value = roughness;
        p._renderCube(this.out, lod, m);
      } else {
        const m = p._ggxMaterial!;
        m.uniforms.envMap.value = source;
        m.uniforms.roughness.value = roughness;
        m.uniforms.lodBias.value = roughness > 0 ? Math.log2(size) + 0.5 * Math.log2(6 / (GGX_SAMPLES * Math.pow(roughness, 4))) + 0.5 : 0;
        p._renderCube(this.out, lod, m);
      }
    }
    this.step = this.step >= levels ? -1 : this.step + 1;
  }
}
