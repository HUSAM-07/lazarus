import { Color, Frustum, HalfFloatType, Matrix4, Sphere, type Mesh, type PerspectiveCamera, type Scene, type WebGLRenderer, type WebGLRenderTarget } from "three";
import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  GodRaysEffect,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from "postprocessing";

/**
 * Post-processing turns a "correct" render into a cinematic one.
 *
 * We render the scene into a half-float (HDR) buffer so colours can exceed
 * 1.0 (the sun is 12× white, engine rings 4×). Then:
 *  - God rays: light shafts streaming from the sun past the moon's edge
 *  - Bloom: anything brighter than ~white bleeds light → glowing engines/lava
 *  - Tone mapping (AgX): squeezes HDR back into displayable range, filmically
 *  - Vignette: darkens corners, focuses the eye
 * pmndrs/postprocessing merges all of these into ONE fullscreen shader pass,
 * which is much cheaper than three's built-in one-pass-per-effect composer.
 */
export function createPostFX(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, sun: Mesh) {
  const composer = new EffectComposer(renderer, {
    frameBufferType: HalfFloatType,
    multisampling: Math.min(4, renderer.capabilities.maxSamples),
  });
  composer.addPass(new RenderPass(scene, camera));

  const godRays = new GodRaysEffect(camera, sun, {
    samples: 60,
    density: 0.97,
    decay: 0.93,
    weight: 0.35,
    exposure: 0.6,
    clampMax: 1,
    resolutionScale: 0.5,
    blur: true,
  });
  // Indoors (Harbor's modules, the lunar habitat) the sun is behind a wall: no god rays.
  const state = { indoors: false };
  skipWhenOffscreen(godRays, sun, camera, state);
  const bloom = new BloomEffect({
    intensity: 1.3,
    luminanceThreshold: 0.75,
    luminanceSmoothing: 0.3,
    mipmapBlur: true,
    radius: 0.7,
  });
  const tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
  const vignette = new VignetteEffect({ offset: 0.32, darkness: 0.62 });

  const pass = new EffectPass(camera, godRays, bloom, tone, vignette);
  composer.addPass(pass);

  // Quality knobs, set from the render resolution (see setQuality's caller).
  const setQuality = (q: Partial<PostQuality>) => {
    if (q.msaa !== undefined) {
      const n = Math.min(q.msaa, renderer.capabilities.maxSamples);
      if (composer.multisampling !== n) composer.multisampling = n;
    }
    if (q.godRaysScale !== undefined) godRays.resolution.scale = q.godRaysScale;
  };
  /**
   * Indoor exposure: the 0.75 bloom threshold suits a sunlit Moon, but indoors
   * every white wall crosses it and the room drowns in glow. Inside, only the
   * light fixtures (HDR, unlit materials above 1) bloom.
   */
  const setIndoors = (on: boolean) => {
    if (state.indoors === on) return;
    state.indoors = on;
    bloom.luminanceMaterial.threshold = on ? 1.05 : 0.75;
    bloom.intensity = on ? 0.7 : 1.3;
  };
  return Object.assign(composer, { fx: { pass, godRays, bloom, tone, vignette }, setQuality, setIndoors });
}

export interface PostQuality {
  /** MSAA samples on the scene render (0 = off). */
  msaa: number;
  /** God-ray buffer size relative to the render resolution. */
  godRaysScale: number;
}

/**
 * God rays start from a mask of the sun drawn over the scene's depth. When
 * the sun is outside the view frustum that mask is entirely black, so the
 * 60-sample radial blur produces exactly nothing, yet the effect still runs
 * it every frame: about 11 ms on a Retina screen. Here the effect is skipped
 * while the sun is off-screen (its output is cleared once, so nothing stale
 * lingers). The picture is identical; the work is not done.
 */
function skipWhenOffscreen(godRays: GodRaysEffect, sun: Mesh, camera: PerspectiveCamera, state: { indoors: boolean }) {
  const frustum = new Frustum();
  const viewProj = new Matrix4();
  const sphere = new Sphere();
  const black = new Color(0, 0, 0);
  const prevColor = new Color();
  const update = godRays.update.bind(godRays);
  let cleared = false;
  if (!sun.geometry.boundingSphere) sun.geometry.computeBoundingSphere();
  godRays.update = (renderer, inputBuffer, deltaTime) => {
    sun.updateWorldMatrix(true, false);
    viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(viewProj);
    sphere.copy(sun.geometry.boundingSphere!).applyMatrix4(sun.matrixWorld);
    if (!state.indoors && (frustum.intersectsSphere(sphere) || (godRays as unknown as { alwaysUpdate?: boolean }).alwaysUpdate)) {
      cleared = false;
      update(renderer, inputBuffer, deltaTime);
    } else if (!cleared) {
      const target = (godRays as unknown as { renderTargetB: WebGLRenderTarget }).renderTargetB;
      const alpha = renderer.getClearAlpha();
      renderer.getClearColor(prevColor);
      renderer.setClearColor(black, 0);
      renderer.setRenderTarget(target);
      renderer.clear(true, false, false);
      renderer.setClearColor(prevColor, alpha);
      cleared = true;
    }
  };
}
