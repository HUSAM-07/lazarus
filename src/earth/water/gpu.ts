import {
  BufferAttribute, BufferGeometry, GLSL3, Mesh, NoBlending, OrthographicCamera, RawShaderMaterial, Scene,
  type IUniform, type WebGLRenderer, type WebGLRenderTarget,
} from "three";

/** One full-screen triangle, for drawing into textures (bakes, and the wave tiles every frame). */
const triangle = new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const scene = new Scene();
const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
const mesh = new Mesh(triangle);
mesh.frustumCulled = false;
scene.add(mesh);
scene.matrixWorldAutoUpdate = false;

/** A material for `drawTo`. `vUv` is 0..1; write to `outColor` (declare it, or several outputs, yourself). */
export function texturePass(fragmentShader: string, uniforms: Record<string, IUniform>) {
  return new RawShaderMaterial({
    glslVersion: GLSL3,
    depthTest: false,
    depthWrite: false,
    blending: NoBlending,
    uniforms,
    vertexShader: "in vec3 position; out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: `precision highp float; precision highp int; precision highp sampler2D; in vec2 vUv;\n${fragmentShader}`,
  });
}

/** Run a texture pass into a target (mipmaps follow if the target asks for them); leaves the renderer as it was. */
export function drawTo(renderer: WebGLRenderer, target: WebGLRenderTarget, material: RawShaderMaterial) {
  const before = renderer.getRenderTarget(), auto = renderer.autoClear;
  mesh.material = material;
  renderer.autoClear = false;
  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
  renderer.setRenderTarget(before);
  renderer.autoClear = auto;
}
