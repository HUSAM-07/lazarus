import { Color, Frustum, GLSL3, HalfFloatType, Matrix4, NoBlending, ShaderMaterial, Sphere, Vector3, WebGLRenderTarget, type Mesh, type PerspectiveCamera, type Texture, type WebGLRenderer } from "three";
import { EffectAttribute, GodRaysEffect, ShaderPass, type KawaseBlurPass } from "postprocessing";

/**
 * God rays without a depth buffer.
 *
 * The stock effect redraws the sun over the scene's depth to find out how much
 * of it is hidden. That needs the multisampled float depth resolved and copied
 * every frame at full resolution, sun in view or not: ~4 ms at 6 MP. But the
 * picture already says it: the sun is 12× white and nothing else in space is
 * brighter than ~5, so where its disc should be and the pixel isn't that
 * bright, something is in front. The mask is drawn straight at the size the
 * blur works at, from the resolved (so antialiased) colour. The blur and the
 * 60-step march after it are the stock ones.
 */
export class SunRays extends GodRaysEffect {
  /** Off: the sun is behind a wall, or this isn't space at all. */
  shaded = false;
  private mask: ShaderPass;
  private cleared = false;
  private frustum = new Frustum();
  private viewProj = new Matrix4();
  private sphere = new Sphere();
  private black = new Color(0, 0, 0);
  private prevColor = new Color();
  private at = new Vector3();

  constructor(private eye: PerspectiveCamera, private sun: Mesh, options: ConstructorParameters<typeof GodRaysEffect>[2]) {
    super(eye, sun, options);
    this.setAttributes(EffectAttribute.NONE);
    // The stock effect made the disc transparent to draw it a second time. Drawn once, it stays that way (same order as before).
    if (!sun.geometry.boundingSphere) sun.geometry.computeBoundingSphere();
    const material = new ShaderMaterial({
      glslVersion: GLSL3,
      uniforms: {
        inputBuffer: { value: null },
        uColor: { value: (sun.material as unknown as { color: Color }).color },
        uSun: { value: new Vector3() },
        uTan: { value: new Vector3() },
        uCos: { value: 0 },
        uTexel: { value: new Vector3() },
      },
      vertexShader: /* glsl */ `
        out vec2 vUv;
        void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 1.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D inputBuffer;
        uniform vec3 uColor, uSun, uTan, uTexel;
        uniform float uCos;
        in vec2 vUv;
        out vec4 outColor;
        void main() {
          // View space: is this pixel on the sun's disc (soft over about a pixel)?
          vec3 d = normalize(vec3((vUv * 2.0 - 1.0) * uTan.xy, -1.0));
          float c = dot(d, uSun);
          float w = max(fwidth(c), 1e-7);
          float disc = smoothstep(uCos - w * 0.5, uCos + w * 0.5, c);
          if (disc <= 0.0) { outColor = vec4(0.0); return; }
          vec2 e = uTexel.xy;
          float lum = texture(inputBuffer, vUv + e).g + texture(inputBuffer, vUv - e).g
            + texture(inputBuffer, vUv + vec2(e.x, -e.y)).g + texture(inputBuffer, vUv + vec2(-e.x, e.y)).g;
          outColor = vec4(uColor * disc * clamp((lum * 0.25 - 5.0) / (uColor.g - 5.5), 0.0, 1.0), 1.0);
        }`,
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.mask = new ShaderPass(material, "inputBuffer");
  }

  private get targets() {
    return this as unknown as { renderTargetA: WebGLRenderTarget; renderTargetB: WebGLRenderTarget; renderTargetLight: WebGLRenderTarget; blurPass: KawaseBlurPass; godRaysPass: ShaderPass; screenPosition: { set(x: number, y: number): void } };
  }

  override setDepthTexture(_depth: Texture | null) {}

  override setSize(width: number, height: number) {
    super.setSize(width, height);
    // Its mask buffer was full resolution (72 MB at 6 MP); ours is the blur's size.
    this.targets.renderTargetLight.setSize(this.resolution.width, this.resolution.height);
  }

  override initialize(renderer: WebGLRenderer, alpha: boolean, type: number) {
    super.initialize(renderer, alpha, type);
    const light = this.targets.renderTargetLight;
    light.depthBuffer = false;
    light.depthTexture?.dispose();
    light.depthTexture = null;
    light.texture.type = HalfFloatType;
  }

  override update(renderer: WebGLRenderer, input: WebGLRenderTarget) {
    const { eye, sun, sphere } = this;
    const { renderTargetA, renderTargetB, renderTargetLight, blurPass, godRaysPass, screenPosition } = this.targets;
    let on = !this.shaded;
    if (on) {
      sun.updateWorldMatrix(true, false);
      this.frustum.setFromProjectionMatrix(this.viewProj.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse));
      on = this.frustum.intersectsSphere(sphere.copy(sun.geometry.boundingSphere!).applyMatrix4(sun.matrixWorld));
    }
    if (!on) {
      // Off screen the mask is black and so are the rays: clear them once and do nothing.
      if (this.cleared) return;
      this.cleared = true;
      const alpha = renderer.getClearAlpha();
      renderer.getClearColor(this.prevColor);
      renderer.setClearColor(this.black, 0);
      renderer.setRenderTarget(renderTargetB);
      renderer.clear(true, false, false);
      renderer.setClearColor(this.prevColor, alpha);
      return;
    }
    this.cleared = false;
    const u = (this.mask.fullscreenMaterial as ShaderMaterial).uniforms;
    const v = this.at.copy(sphere.center).applyMatrix4(eye.matrixWorldInverse);
    const sin = Math.min(1, sphere.radius / v.length());
    u.uSun.value.copy(v).normalize();
    u.uCos.value = Math.sqrt(1 - sin * sin);
    u.uTan.value.set(1 / eye.projectionMatrix.elements[0], 1 / eye.projectionMatrix.elements[5], 0);
    u.uTexel.value.set(0.25 / renderTargetLight.width, 0.25 / renderTargetLight.height, 0);
    this.mask.render(renderer, input, renderTargetLight);
    // The clamps are the stock effect's.
    v.copy(sphere.center).project(eye);
    screenPosition.set(Math.min(Math.max((v.x + 1) * 0.5, -1), 2), Math.min(Math.max((v.y + 1) * 0.5, -1), 2));
    blurPass.render(renderer, renderTargetLight, renderTargetA);
    godRaysPass.render(renderer, renderTargetA, renderTargetB);
  }
}
