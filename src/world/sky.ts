import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  Points,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  CanvasTexture,
  CubeCamera,
  LinearFilter,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLCubeRenderTarget,
  type Camera,
  type WebGLRenderer,
} from "three";
import { GLSL_NOISE, mulberry32 } from "../engine/noise";
import { WORLD } from "../config";

/**
 * Everything "infinitely far away": nebula backdrop, stars, Milky Way, sun.
 * The trick: this group re-centres on the camera every frame, so you can fly
 * forever and never get closer to the stars — that's what sells "space".
 */
export const bakedSkies=new WeakMap<WebGLRenderer,ReturnType<typeof createSky>>();
export function createSky() {
  const group = new Group();
  const D = WORLD.skyDistance;
  // Milky Way: a tilted great circle across the sky.
  const galacticNormal = new Vector3(0.3, 1, 0.45).normalize();

  // --- Nebula / galactic glow backdrop
  const backdrop = new Mesh(
    new SphereGeometry(D * 1.05, 64, 32),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      uniforms: { uGal: { value: galacticNormal }, uSun: { value: WORLD.sunDirection } },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uGal;
        uniform vec3 uSun;
        varying vec3 vDir;
        ${GLSL_NOISE}
        void main() {
          vec3 d = normalize(vDir);
          // NOTE: pow(x, y) is undefined for x < 0 in GLSL (→ NaN), so square by hand.
          float g = dot(d, uGal) / 0.16;
          float band = exp(-g * g);
          float dust = fbm(d * 3.0);
          float lanes = smoothstep(0.1, 0.5, fbm(d * 7.0 + 4.0)); // dark dust lanes
          vec3 col = vec3(0.0);
          col += vec3(0.16, 0.13, 0.2) * band * (0.6 + dust) * (1.0 - 0.7 * lanes);
          // Colourful nebula clouds
          float neb = smoothstep(0.15, 0.7, fbm(d * 1.6 + 10.0));
          float neb2 = smoothstep(0.2, 0.8, fbm(d * 2.3 - 3.0));
          col += vec3(0.02, 0.07, 0.12) * neb;      // teal
          col += vec3(0.10, 0.025, 0.12) * neb2;    // magenta
          // Faint glow around the sun's direction
          col += vec3(0.25, 0.17, 0.1) * pow(max(dot(d, uSun), 0.0), 18.0);
          gl_FragColor = vec4(col * 0.55, 1.0);
        }`,
    }),
  );
  group.add(backdrop);

  // --- Stars: points with per-star size and colour temperature.
  const rand = mulberry32(WORLD.seed + 11);
  const count = 16000;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const v = new Vector3();
  const c = new Color();
  for (let i = 0; i < count; i++) {
    v.set(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1).normalize();
    // 45% of stars get pulled into the galactic band.
    if (i < count * 0.45) {
      const off = galacticNormal.dot(v);
      v.addScaledVector(galacticNormal, -off * (0.85 + rand() * 0.15)).normalize();
    }
    v.multiplyScalar(D);
    positions.set([v.x, v.y, v.z], i * 3);
    const temp = rand();
    if (temp < 0.15) c.setRGB(0.65, 0.75, 1.0);
    else if (temp < 0.8) c.setRGB(1.0, 0.97, 0.92);
    else if (temp < 0.95) c.setRGB(1.0, 0.85, 0.6);
    else c.setRGB(1.0, 0.6, 0.45);
    const bright = Math.pow(rand(), 6);
    c.multiplyScalar(0.4 + bright * 2.5);
    colors.set([c.r, c.g, c.b], i * 3);
    sizes[i] = 0.8 + bright * 3.2;
  }
  const starGeo = new BufferGeometry();
  starGeo.setAttribute("position", new BufferAttribute(positions, 3));
  starGeo.setAttribute("color", new BufferAttribute(colors, 3));
  starGeo.setAttribute("size", new BufferAttribute(sizes, 1));
  const starUniforms = { uTime: { value: 0 }, uPixelRatio: { value: Math.min(devicePixelRatio, 2) } };
  const stars = new Points(
    starGeo,
    new ShaderMaterial({
      uniforms: starUniforms,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float size;
        attribute vec3 color;
        uniform float uTime;
        uniform float uPixelRatio;
        varying vec3 vColor;
        void main() {
          // Subtle twinkle, different phase per star
          float tw = 0.85 + 0.15 * sin(uTime * 2.0 + position.x * 0.01 + position.y * 0.013);
          vColor = color * tw;
          gl_PointSize = size * uPixelRatio;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.0, d);
          gl_FragColor = vec4(vColor * a, a);
        }`,
    }),
  );
  stars.frustumCulled = false;
  group.add(stars);

  // --- The sun: a bright disc (also the light source for god rays) + halo sprite
  const sunPos = WORLD.sunDirection.clone().multiplyScalar(D * 0.9);
  const sun = new Mesh(
    new SphereGeometry(D * 0.012, 32, 16),
    new MeshBasicMaterial({ color: new Color(1, 0.92, 0.8).multiplyScalar(12) }),
  );
  sun.position.copy(sunPos);
  group.add(sun);

  const halo = new Sprite(
    new SpriteMaterial({
      map: radialTexture(),
      color: new Color(1, 0.8, 0.55).multiplyScalar(2.2),
      blending: AdditiveBlending,
      depthWrite: false,
      transparent: true,
    }),
  );
  halo.position.copy(sunPos);
  halo.scale.setScalar(D * 0.22);
  group.add(halo);

  return {
    group,
    sun,
    backdrop,
    procedural: null as ShaderMaterial | null,
    /**
     * Bake the nebula once into a cube map. The procedural shader runs four
     * octave-stacked noise functions per pixel; on a Retina screen that is
     * ~5 M pixels × 4 fbm every frame, the single most expensive thing we
     * drew. The nebula never changes, so we render it once into six 1024²
     * faces (sRGB 8-bit: the hardware stores it gamma-encoded, so dark
     * gradients keep their precision) and from then on the sky is one
     * texture lookup per pixel. Same picture, ~20 ms/frame cheaper at 2×.
     */
    bake(renderer: WebGLRenderer, size = 1024) {
      const rt = new WebGLCubeRenderTarget(size, { generateMipmaps: false, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
      rt.texture.colorSpace = SRGBColorSpace;
      const cam = new CubeCamera(1, D * 2, rt);
      const bakeScene = new Scene();
      const procedural = new Mesh(backdrop.geometry, backdrop.material);
      bakeScene.add(procedural);
      const prev = renderer.getRenderTarget();
      cam.update(renderer, bakeScene);
      renderer.setRenderTarget(prev);
      // Dev keeps the procedural material so ?bench can A/B the two (__skyCompare).
      if (import.meta.env.DEV) this.procedural = backdrop.material as ShaderMaterial;
      else (backdrop.material as ShaderMaterial).dispose();
      backdrop.material = new ShaderMaterial({
        side: BackSide,
        depthWrite: false,
        uniforms: { uSky: { value: rt.texture } },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform samplerCube uSky;
          varying vec3 vDir;
          void main() {
            gl_FragColor = vec4(textureCube(uSky, vDir).rgb, 1.0);
          }`,
      });
      if(size>=1024)bakedSkies.set(renderer,this);
    },
    update(camera: Camera, time: number) {
      group.position.copy(camera.position);
      starUniforms.uTime.value = time;
    },
  };
}

function radialTexture(): CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.08, "rgba(255,240,220,0.6)");
  g.addColorStop(0.3, "rgba(255,200,150,0.12)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new CanvasTexture(canvas);
}
