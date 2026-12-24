import { DepthTexture, Group, LessEqualCompare, Matrix4, OrthographicCamera, Scene, UnsignedIntType, Vector3, WebGLRenderTarget, type SkinnedMesh, type WebGLRenderer } from "three";

/**
 * His own shadow map: nose on lip, chin on neck, arm on chest. The world's
 * baked shadows know nothing so small, and a low sun shows every bit of it.
 * Drawn in his own frame between the scene's, tight round what the camera sees.
 */
const SIZE = 1024;
export class SelfShadow {
  readonly scene = new Scene();
  readonly uniforms = {
    pShadow: { value: null as DepthTexture | null },
    /** Root frame → map (xyz, 0..1). */
    pShadowMat: { value: new Matrix4() },
    /** x: 1 while the map is good, y: metres per texel. */
    pShadowOn: { value: new Vector3() },
  };
  private target: WebGLRenderTarget | null = null;
  private cam = new OrthographicCamera(-1, 1, 1, -1, 0.1, 6);
  private at = new Vector3();
  private bias = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

  constructor() {
    this.scene.matrixWorldAutoUpdate = false;
    this.scene.add(this.near, this.far);
  }
  private near = new Group();
  private far = new Group();
  /** close: for the full figure's map, else for the plain one's. */
  add(m: SkinnedMesh, close: boolean) {
    (close ? this.near : this.far).add(m);
  }
  /** sun, eye: in the root's frame. */
  render(r: WebGLRenderer, sun: Vector3, eye: Vector3, close: boolean) {
    this.near.visible = close;
    this.far.visible = !close;
    if (!this.target) {
      const d = new DepthTexture(SIZE, SIZE, UnsignedIntType);
      d.compareFunction = LessEqualCompare;
      this.target = new WebGLRenderTarget(SIZE, SIZE, { depthTexture: d });
      this.uniforms.pShadow.value = d;
    }
    // Close up, spend the texels on the head and shoulders.
    // Seen with his own eyes: his arms, which reach ahead of him. Round his head, the map would end at his elbows.
    const d = Math.hypot(eye.x, eye.y - Math.min(1.6, Math.max(0.3, eye.y)), eye.z), own = d < 0.3, half = own ? 0.56 : Math.min(1.12, Math.max(0.24, d * 0.42));
    if (own) this.at.set(0, eye.y - 0.42, eye.z - 0.28);
    else this.at.set(0, half > 1.1 ? 0.92 : Math.min(1.8 - half * 0.55, Math.max(half * 0.8, eye.y)), 0);
    const c = this.cam;
    c.left = c.bottom = -half;
    c.right = c.top = half;
    c.position.copy(this.at).addScaledVector(sun, 3);
    // Whole texels, or the edges crawl.
    c.up.set(0, 1, 0);
    c.lookAt(this.at);
    c.updateMatrixWorld();
    c.updateProjectionMatrix();
    const texel = (2 * half) / SIZE;
    this.uniforms.pShadowMat.value.multiplyMatrices(this.bias, c.projectionMatrix).multiply(c.matrixWorldInverse);
    this.uniforms.pShadowOn.value.set(1, texel, half);
    const old = r.getRenderTarget(), auto = r.autoClear;
    r.autoClear = true;
    r.setRenderTarget(this.target);
    r.render(this.scene, c);
    r.setRenderTarget(old);
    r.autoClear = auto;
  }
  off() {
    this.uniforms.pShadowOn.value.x = 0;
  }
  dispose() {
    this.target?.dispose();
    this.uniforms.pShadow.value?.dispose();
  }
}
/** pLit(p, spread): 0..1, sun reaching a point of the root's frame; spread = blur radius (m). */
export const SHADOW_GLSL = /* glsl */ `
uniform highp sampler2DShadow pShadow;
uniform mat4 pShadowMat;
uniform vec3 pShadowOn;
varying vec3 vRootP;
varying vec3 vRootN;
float pLit(vec3 p, vec3 n, float spread) {
  if (pShadowOn.x < 0.5) return 1.0;
  // Stand off by as much as the blur reaches, or a low sun ripples over every flat cheek.
  float reach = max(spread, pShadowOn.y * 1.1);
  vec3 q = (pShadowMat * vec4(p + n * (0.0004 + reach * 0.8 + pShadowOn.y * 1.2), 1.0)).xyz;
  if (max(abs(q.x - 0.5), abs(q.y - 0.5)) > 0.49 || q.z > 1.0) return 1.0;
  q.z -= 0.00015;
  // Turning the taps from pixel to pixel hides their steps while the blur is a few pixels wide. An arm's length from the eye
  // it is thirty, and the turns themselves are seen, as fine stripes: there the taps stand still, a texel apart at most.
  float turn = smoothstep(0.12, 0.3, length(fwidth(p)) / reach);
  if (turn < 1.0) reach = mix(min(reach, pShadowOn.y * 2.3), reach, turn);
  float r = reach / (2.0 * pShadowOn.z), a = turn * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853, s = 0.0;
  for (int i = 0; i < 8; i++) {
    float t = (float(i) + 0.5) / 8.0, b = a + float(i) * 2.399963;
    s += texture(pShadow, vec3(q.xy + r * sqrt(t) * vec2(cos(b), sin(b)), q.z));
  }
  return s * 0.125;
}
`;
