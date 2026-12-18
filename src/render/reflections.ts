import {
  CubeCamera,
  HalfFloatType,
  LinearFilter,
  WebGLCubeRenderTarget,
  type Object3D,
  type PerspectiveCamera,
  type Scene,
  type Texture,
  type Vector3,
  type WebGLRenderer,
} from "three";

/**
 * Live reflections for the ship's paint and canopy glass.
 *
 * A static sky cube map reflects stars, but not the moon you're skimming or
 * the lava glowing under your wings. So a CubeCamera sits at the ship and
 * photographs the real scene in all six directions. three.js then runs PMREM
 * (pre-filtered, mip-mapped radiance) on it, so rough paint gets a blurry
 * reflection and glossy glass a sharp one — from the same texture.
 *
 * Six renders per frame would be expensive, so we AMORTISE: one face per
 * frame, round-robin. The whole cube refreshes every 6 frames (10× a second at
 * 60 fps); nobody can tell, and it costs about 1/6 of a tiny 128² render.
 */
export class LiveReflections {
  readonly texture: Texture;
  enabled = true;
  private rt: WebGLCubeRenderTarget;
  private cam: CubeCamera;
  private face = 0;
  private primed = false;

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
    this.texture = this.rt.texture;
  }

  /** Swap what the reflection camera must not photograph (on a vehicle change). */
  setHidden(objects: Object3D[]) {
    this.hide = objects;
  }

  update(at: Vector3) {
    if (!this.enabled && this.primed) return;
    this.cam.position.copy(at);
    this.cam.updateMatrixWorld();

    const visible = this.hide.map((o) => o.visible);
    for (const o of this.hide) o.visible = false;
    const prevTarget = this.renderer.getRenderTarget();

    if (!this.primed) {
      // First frame: all six faces (also sets up the cube camera's axes).
      this.cam.update(this.renderer, this.scene);
      this.primed = true;
    } else {
      const faceCam = this.cam.children[this.face] as PerspectiveCamera;
      this.renderer.setRenderTarget(this.rt, this.face);
      this.renderer.render(this.scene, faceCam);
      this.face = (this.face + 1) % 6;
    }
    this.renderer.setRenderTarget(prevTarget);
    this.hide.forEach((o, i) => (o.visible = visible[i]));

    // Ask three to re-run the PMREM blur on the next frame that uses it.
    if (this.face === 0) this.texture.needsPMREMUpdate = true;
  }
}
