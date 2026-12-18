import { HalfFloatType, type Mesh, type PerspectiveCamera, type Scene, type WebGLRenderer } from "three";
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
  const bloom = new BloomEffect({
    intensity: 1.3,
    luminanceThreshold: 0.75,
    luminanceSmoothing: 0.3,
    mipmapBlur: true,
    radius: 0.7,
  });
  const tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
  const vignette = new VignetteEffect({ offset: 0.32, darkness: 0.62 });

  composer.addPass(new EffectPass(camera, godRays, bloom, tone, vignette));
  return composer;
}
