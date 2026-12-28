import { HalfFloatType, Mesh, PlaneGeometry, Scene, type PerspectiveCamera, type WebGLRenderer } from "three";
import {
  BloomEffect,
  BrightnessContrastEffect,
  EffectComposer,
  EffectPass,
  HueSaturationEffect,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
  type Pass,
} from "postprocessing";
import { SunRays } from "../render/sunRays";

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
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const godRays = new SunRays(camera, sun, {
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
  // AgX greys strong colour on purpose; under a blue sky and a low sun that reads as haze. Neutral in space.
  const saturation = new HueSaturationEffect({ saturation: 0 });
  const contrast = new BrightnessContrastEffect({ brightness: 0, contrast: 0 });
  const vignette = new VignetteEffect({ offset: 0.32, darkness: 0.62 });

  const pass = new EffectPass(camera, godRays, bloom, tone, saturation, contrast, vignette);
  composer.addPass(pass);

  // The final grade renders to the display, unlike the HDR scene. Link
  // both variants before the first frame without drawing a dummy frame.
  function prepareFinishingPasses() {
    const geometry = new PlaneGeometry(2,2);
    const previous = renderer.getRenderTarget();
    const screen = new Scene(), hdr = new Scene();
    screen.add(new Mesh(geometry,pass.fullscreenMaterial));
    hdr.add(new Mesh(geometry,bloom.luminancePass.fullscreenMaterial));
    try {
      renderer.setRenderTarget(null);
      const grade = renderer.compileAsync(screen,camera);
      renderer.setRenderTarget(composer.inputBuffer);
      const luminance = renderer.compileAsync(hdr,camera);
      return Promise.all([grade,luminance]).finally(()=>geometry.dispose());
    } finally { renderer.setRenderTarget(previous); }
  }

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
  const setIndoors = (on: boolean) => setGrade(on ? "indoors" : "space");
  /**
   * The Earth's own light replaces the space sun (no god rays), and a lit sky is bright everywhere:
   * only what's brighter than the sky itself (the sun, glints, engines, plasma) should glow.
   */
  let grade: Grade = "space";
  const setGrade = (g: Grade) => {
    if (grade === g) return;
    grade = g;
    // Indoors (Harbor's modules, the lunar habitat) the sun is behind a wall.
    godRays.shaded = g !== "space";
    bloom.luminanceMaterial.threshold = GRADES[g].threshold;
    bloom.intensity = GRADES[g].bloom;
    vignette.darkness = GRADES[g].vignette;
    saturation.saturation = GRADES[g].saturation;
    contrast.contrast = GRADES[g].contrast;
    contrast.brightness = GRADES[g].brightness;
  };
  /** Draw another world: its scene, plus full-screen passes of its own between the scene and the finishing pass. */
  let extra: Pass[] = [];
  const setWorld = (next: Scene, passes: Pass[] = []) => {
    renderPass.mainScene = next;
    for (const p of extra) composer.removePass(p);
    extra = passes;
    passes.forEach((p, i) => composer.addPass(p, 1 + i));
    // The composer copies the resolved 32-bit depth a second time for passes that draw where they read. Ours don't:
    // they take the scene's from the buffer it was drawn in. What later passes draw has depth nobody reads at all.
    renderPass.needsDepthBlit = false;
    composer.outputBuffer.resolveDepthBuffer = false;
  };
  return Object.assign(composer, { prepareFinishingPasses, fx: { pass, godRays, bloom, tone, vignette }, setQuality, setIndoors, setGrade, setWorld });
}

export type Grade = "space" | "indoors" | "earth";
const GRADES: Record<Grade, Record<"threshold" | "bloom" | "vignette" | "saturation" | "contrast" | "brightness", number>> = {
  space: { threshold: 0.75, bloom: 1.3, vignette: 0.62, saturation: 0, contrast: 0, brightness: 0 },
  indoors: { threshold: 1.6, bloom: 0.5, vignette: 0.3, saturation: 0.15, contrast: 0.12, brightness: 0.02 },
  earth: { threshold: 1.6, bloom: 0.7, vignette: 0.42, saturation: 0.2, contrast: 0.12, brightness: 0.02 },
};

export interface PostQuality {
  /** MSAA samples on the scene render (0 = off). */
  msaa: number;
  /** God-ray buffer size relative to the render resolution. */
  godRaysScale: number;
}
