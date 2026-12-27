import { type Camera, BufferAttribute, BufferGeometry, Mesh, NoBlending, OrthographicCamera, Scene, ShaderMaterial, type IUniform, WebGLRenderTarget, type Material, type Object3D, type WebGLRenderer } from "three";

/** Full-screen GPU passes for the bakes: one triangle, no state left behind. */
const triangle = new BufferGeometry();
triangle.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const camera = new OrthographicCamera();
const mesh = new Mesh(triangle);
mesh.frustumCulled = false;
const scene = new Scene();
scene.add(mesh);
scene.matrixWorldAutoUpdate = false;

export const screenTriangle = triangle;

export function passMaterial(fragmentShader: string, uniforms: Record<string, IUniform>): ShaderMaterial {
  return new ShaderMaterial({
    uniforms,
    vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    blending: NoBlending,
  });
}

/** Run something that draws to other targets, then put the renderer back as it was. */
export function offscreen<T>(renderer: WebGLRenderer, job: () => T): T {
  const target = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel(), auto = renderer.autoClear;
  renderer.autoClear = false;
  try {
    return job();
  } finally {
    renderer.autoClear = auto;
    renderer.setRenderTarget(target, face, mip);
  }
}

/** Draw `material` over a target (or one layer of it). Call inside `offscreen`. */
export function pass(renderer: WebGLRenderer, material: ShaderMaterial, target: WebGLRenderTarget, layer = 0) {
  mesh.material = material;
  renderer.setRenderTarget(target, layer);
  renderer.render(scene, camera as Camera);
}

let probe: WebGLRenderTarget | null = null;
/**
 * Compile programs in the driver's own threads and wait without blocking: a bake shader's first use would otherwise
 * freeze the game for 10–40 ms. Compiled as for an off-screen target (that is part of three's program key).
 * `on`: the kind of object it will be drawn on, when that isn't a plain mesh (instancing and batching are other programs).
 */
export async function compiled<M extends Material>(renderer: WebGLRenderer, breathe: () => Promise<void>, materials: M[], on: (m: M) => Object3D[] = (m) => [new Mesh(triangle, m)], targetScene?:Scene) {
  const all = new Scene();
  for (const m of materials) all.add(...on(m));
  probe ??= new WebGLRenderTarget(1, 1, { depthBuffer: false });
  let done = false;
  const job = offscreen(renderer, () => {
    renderer.setRenderTarget(probe);
    return renderer.compileAsync(all, camera as Camera, targetScene);
  }).then(() => (done = true));
  while (!done) {
    await Promise.race([job, new Promise((r) => setTimeout(r, 4))]);
    await breathe();
  }
  // three reads a program's log and uniforms back on its first use, ~10 ms each on a cold start: one at a time, here.
  const read=new Set<unknown>();
  for (const m of materials) {
    const programs = (renderer.properties.get(m) as { programs?: Map<string, { getUniforms(): unknown }> }).programs;
    for (const p of programs?.values() ?? []) {
      if(read.has(p))continue;
      read.add(p);
      p.getUniforms();
      await breathe();
    }
  }
}

/** Let a frame go by. `breathe` only counts CPU time; a bake that is cheap to ask for can still queue 50 ms of GPU work. */
export const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
