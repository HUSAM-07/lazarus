import {
  Color, DoubleSide, GLSL3, LinearFilter, LinearMipmapLinearFilter, Mesh, NoBlending, NoColorSpace, OrthographicCamera, RedFormat, RGBAFormat, RGFormat, Scene,
  ShaderMaterial, UnsignedByteType, Vector3, WebGLRenderTarget, type Texture, type WebGLRenderer,
} from "three";
import { compiled, nextFrame, screenTriangle } from "../light/gpu";
import { drawTo, texturePass } from "../water/gpu";
import type { TreeModel } from "./trees";

/**
 * Hemi-octahedral impostors (after Ryan Brucks): each tree photographed from
 * 8 × 8 directions over the upper half-sphere, colour and normal, so one quad
 * can stand in for it from any side and still be lit live. The shader blends
 * the three nearest photographs.
 */
export const FRAMES = 8;
/** Half-size of a photograph, as a share of the tree's height; its centre is half-way up. */
export const FRAME_RADIUS = 0.6;
export const ATLAS_COLUMNS = 3, ATLAS_ROWS = 2;

/**
 * A direction in two bytes, equal areas for equal angles (Lambert): straight down is the rim, where no leaf worth lighting looks, and
 * everywhere else neighbours average as they should, in the filter and in the mipmaps.
 */
export const NORMAL_GLSL = /* glsl */ `
vec2 normalTo(vec3 n) { return n.xz / sqrt(2.0 * max(1.0 + n.y, 0.02)) * 0.5 + 0.5; }
vec3 normalFrom(vec2 e) {
  vec2 p = e * 2.0 - 1.0;
  float r = min(dot(p, p), 1.0);
  return vec3(p * 2.0 * sqrt(1.0 - r), 1.0 - 2.0 * r).xzy;
}
`;

/** Leaf colour from the ingredients in the foliage texture; bark is drawn right here. */
export const ALBEDO_GLSL = /* glsl */ `
uniform sampler2D uLeaves;
uniform vec3 uDark;
uniform vec3 uBright;
uniform vec3 uYellow;
vec4 leafAlbedo(vec2 uv, vec4 aux) {
  if (aux.z < 0.5) {
    // Plates of bark: long ridges that wander and break.
    float a = uv.x * 75.4, y = uv.y * 9.0;
    #ifdef PLAIN
      // Low quality: the ridges alone, two waves for nine.
      return vec4(mix(vec3(0.05, 0.043, 0.037), vec3(0.14, 0.121, 0.105), smoothstep(0.05, 0.7, abs(sin(a * 0.5 + 0.9 * sin(y + a * 0.3))))), 1.0);
    #endif
    float ridge = abs(sin(a * 0.5 + 0.9 * sin(y + a * 0.3) + 0.5 * sin(y * 2.7 - a)));
    float crack = smoothstep(0.1, 0.5, abs(sin(y * 1.3 + 2.0 * sin(a * 0.5) + 1.3 * sin(a * 0.17))));
    ridge = smoothstep(0.05, 0.6, ridge) * crack * (0.75 + 0.25 * sin(a * 3.0 + y * 5.0));
    return vec4(mix(vec3(0.045, 0.039, 0.034), vec3(0.15, 0.13, 0.112), ridge), 1.0);
  }
  vec4 t = texture2D(uLeaves, uv);
  vec3 c = mix(uDark, uBright, clamp(t.r * (0.75 + 0.5 * aux.w), 0.0, 1.0));
  c = mix(c, uYellow * (0.35 + t.r), t.g * 0.55);
  c = mix(vec3(0.05, 0.038, 0.028), c, smoothstep(0.3, 0.7, t.b));
  // Small mipmaps average the holes away: give the cover back, or trees go bald with distance.
  vec2 px = max(abs(dFdx(uv)), abs(dFdy(uv))) * 1024.0;
  float lod = max(log2(max(px.x, px.y)), 0.0);
  return vec4(c, t.a * (1.0 + 0.28 * lod));
}
`;

/** GLSL twin of the direction ↔ frame maths below. */
export const OCTA_GLSL = /* glsl */ `
vec3 frameDirection(vec2 f) {
  vec2 e = f / ${(FRAMES - 1).toFixed(1)} * 2.0 - 1.0;
  vec2 p = vec2(e.x + e.y, e.x - e.y) * 0.5;
  return normalize(vec3(p.x, 1.0 - abs(p.x) - abs(p.y), p.y));
}
vec2 directionToFrame(vec3 d) {
  vec2 p = d.xz / (abs(d.x) + abs(d.y) + abs(d.z));
  return (vec2(p.x + p.y, p.x - p.y) * 0.5 + 0.5) * ${(FRAMES - 1).toFixed(1)};
}
void frameAxes(vec3 d, out vec3 right, out vec3 up) {
  right = abs(d.y) > 0.999 ? vec3(1.0, 0.0, 0.0) : normalize(vec3(d.z, 0.0, -d.x));
  up = cross(d, right);
}
`;
function frameDirection(i: number, j: number, out: Vector3) {
  const ex = (i / (FRAMES - 1)) * 2 - 1, ey = (j / (FRAMES - 1)) * 2 - 1, x = (ex + ey) / 2, z = (ex - ey) / 2;
  return out.set(x, 1 - Math.abs(x) - Math.abs(z), z).normalize();
}

export function leafUniforms(m: TreeModel, leaves: Texture) {
  return { uLeaves: { value: leaves }, uDark: { value: new Vector3(...m.dark) }, uBright: { value: new Vector3(...m.bright) }, uYellow: { value: new Vector3(...m.yellow) } };
}

/** All six tree models share the camera program and supply their own uniforms. */
export function treeCapture() {
  return new ShaderMaterial({
    glslVersion: GLSL3, side: DoubleSide, blending: NoBlending, alphaToCoverage: true,
    vertexShader: "in vec4 aux; out vec2 vUv; out vec3 vN; out vec4 vAux; void main() { vUv = uv; vN = normal; vAux = aux; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }",
    fragmentShader: /* glsl */ `
      layout(location = 0) out vec4 outAlbedo; layout(location = 1) out vec4 outNormal;
      in vec2 vUv; in vec3 vN; in vec4 vAux;
      ${ALBEDO_GLSL.replaceAll("texture2D", "texture")}
      void main() {
        vec4 c = leafAlbedo(vUv, vAux);
        if (c.a < 0.35) discard;
        float a = clamp((c.a - 0.5) / max(fwidth(c.a), 0.001) + 0.5, 0.0, 1.0);
        outAlbedo = vec4(sqrt(c.rgb), a);
        outNormal = vec4(normalize(vN) * 0.5 + 0.5, vAux.x);
      }`,
  });
}

/** Photograph every model. `frame`: pixels per photograph. Returns the atlases: colour + cover, normal, openness (half the size: it is smooth). */
export async function bakeImpostors(renderer: WebGLRenderer, models: TreeModel[], leaves: Texture, frame: number, breathe: () => Promise<void>, fast?:()=>boolean) {
  const side = frame * FRAMES;
  const shot = new WebGLRenderTarget(side, side, { count: 2, samples: 4, type: UnsignedByteType, format: RGBAFormat, colorSpace: NoColorSpace, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false });
  const atlas = (side: number, format: typeof RGBAFormat | typeof RGFormat | typeof RedFormat) =>
    new WebGLRenderTarget(side * ATLAS_COLUMNS, side * ATLAS_ROWS, { type: UnsignedByteType, format, colorSpace: NoColorSpace, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: false, depthBuffer: false });
  const albedo = atlas(side, RGBAFormat), normal = atlas(side, RGFormat), open = atlas(side / 2, RedFormat), clear = new Color();
  // Where nothing was photographed the background shows; take it back out of the normals, or every tree gets a dark rim.
  const copy = texturePass(/* glsl */ `
    uniform sampler2D uFrom, uCover; uniform vec3 uBack; uniform int uPart; out vec4 outColor;
    ${NORMAL_GLSL}
    void main() {
      outColor = texture(uFrom, vUv);
      if (uPart == 0) return;
      float c = texture(uCover, vUv).a;
      outColor = c > 0.02 ? vec4((outColor.rgb - uBack * (1.0 - c)) / c, outColor.a / c) : vec4(0.5, 0.95, 0.5, 0.8);
      outColor = uPart == 1 ? vec4(normalTo(normalize(outColor.xyz * 2.0 - 1.0 + vec3(0.0, 0.001, 0.0))), 0.0, 1.0) : vec4(outColor.a);
    }`, { uFrom: { value: null }, uCover: { value: null }, uBack: { value: clear }, uPart: { value: 0 } });
  const scene = new Scene(), camera = new OrthographicCamera(-1, 1, 1, -1, 0, 4), dir = new Vector3(), mesh = new Mesh();
  mesh.frustumCulled = false;
  scene.add(mesh);
  const before = new Color();
  const done: ShaderMaterial[] = [];
  for (let m = 0; m < models.length; m++) {
    const model = models[m], r = model.height * FRAME_RADIUS;
    const material = treeCapture();
    material.uniforms = leafUniforms(model, leaves);
    mesh.geometry = model.close;
    mesh.material = material;
    camera.left = camera.bottom = -r;
    camera.right = camera.top = r;
    camera.far = r * 4;
    camera.updateProjectionMatrix();
    if (m === 0) {
      // Fetch both programs' uniforms before the multisample targets
      // and leaf texture are in the GPU queue. All six trees reuse them.
      await compiled(renderer, breathe, [copy, material],
        m => [new Mesh(m === copy ? screenTriangle : model.close, m)]);
      renderer.initTexture(leaves);
      await breathe();
    }
    // One row of photographs a slice; the renderer is handed back clean in between.
    for (let j = 0; j < FRAMES; j++) {
      const auto = renderer.autoClear, was = renderer.getRenderTarget();
      renderer.autoClear = false;
      if (j === 0) {
        shot.viewport.set(0, 0, side, side);
        renderer.setRenderTarget(shot);
        // Behind the leaves: their own mean colour, no cover. Mipmaps then blend like with like.
        renderer.getClearColor(before);
        const alpha = renderer.getClearAlpha();
        renderer.setClearColor(clear.setRGB(...(model.bright.map((b, i) => Math.sqrt((b + model.dark[i]) / 2)) as [number, number, number])), 0);
        renderer.clear();
        renderer.setClearColor(before, alpha);
      }
      for (let i = 0; i < FRAMES; i++) {
        frameDirection(i, j, dir);
        camera.position.set(0, model.height / 2, 0).addScaledVector(dir, r * 2);
        // Same axes as frameAxes(): right = up × direction.
        camera.up.set(0, 1, 0);
        if (Math.abs(dir.y) > 0.999) camera.up.set(0, 0, -1);
        camera.lookAt(0, model.height / 2, 0);
        shot.viewport.set(i * frame, j * frame, frame, frame);
        renderer.setRenderTarget(shot);
        renderer.render(scene, camera);
      }
      renderer.setRenderTarget(was);
      renderer.autoClear = auto;
      // Generating the atlas is GPU-bound. A CPU timer alone can submit
      // all 384 views in one frame and block the pilot's next draw.
      if(!fast?.())await nextFrame();
      await breathe();
    }
    for (const [i, target] of [albedo, normal, open].entries()) {
      const s = i === 2 ? side / 2 : side;
      target.viewport.set((m % ATLAS_COLUMNS) * s, Math.floor(m / ATLAS_COLUMNS) * s, s, s);
      target.texture.generateMipmaps = m === models.length - 1;
      copy.uniforms.uFrom.value = shot.textures[Math.min(i, 1)];
      copy.uniforms.uCover.value = shot.textures[0];
      copy.uniforms.uPart.value = i;
      drawTo(renderer, target, copy);
    }
    done.push(material);
    await breathe();
  }
  // Only now: the six share one program, which goes with the last of them.
  for (const d of [...done, shot, copy]) d.dispose();
  return { albedo, normal, open };
}
