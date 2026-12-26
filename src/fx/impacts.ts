import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  PointLight,
  Points,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
  Vector3,
  type Scene,
} from "three";
import { FX_LAYER } from "../render/layers";

/**
 * Hit effects, built from pools so firing never allocates memory mid-game
 * (garbage-collection pauses = stutter).
 *
 *  - Flash: additive sprite that pops and fades (bloom turns it into a glow)
 *  - Sparks: one Points object holding every spark; dead sparks are parked
 *    with size 0, live ones fly outward and cool from white → orange → red
 *  - One shared PointLight jumps to the latest hit so nearby rock actually
 *    gets lit by the explosion
 */
const MAX_SPARKS = 900;
const MAX_FLASHES = 16;

export class ImpactFX {
  private sparkPos = new Float32Array(MAX_SPARKS * 3);
  private sparkVel = new Float32Array(MAX_SPARKS * 3);
  private sparkLife = new Float32Array(MAX_SPARKS); // remaining seconds
  private sparkMaxLife = new Float32Array(MAX_SPARKS);
  private sparkHeat = new Float32Array(MAX_SPARKS); // 0..1 for the shader
  private sparkSize = new Float32Array(MAX_SPARKS);
  private nextSpark = 0;
  private active = false;
  private geo = new BufferGeometry();

  private flashes: { sprite: Sprite; life: number; max: number; size: number }[] = [];
  private nextFlash = 0;
  private light = new PointLight(new Color(1, 0.55, 0.25), 0, 900, 1.6);

  constructor(scene: Scene) {
    this.geo.setDrawRange(0, 0);
    this.geo.setAttribute("position", new BufferAttribute(this.sparkPos, 3));
    this.geo.setAttribute("heat", new BufferAttribute(this.sparkHeat, 1));
    this.geo.setAttribute("size", new BufferAttribute(this.sparkSize, 1));
    const points = new Points(
      this.geo,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: { uScale: { value: innerHeight * 0.5 } },
        vertexShader: /* glsl */ `
          attribute float heat;
          attribute float size;
          uniform float uScale;
          varying float vHeat;
          void main() {
            vHeat = heat;
            if (heat <= 0.) { gl_Position = vec4(2.,2.,2.,1.); gl_PointSize=1.; return; }
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = size * uScale / max(1.0, -mv.z); // perspective size
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          varying float vHeat;
          void main() {
            float d = length(gl_PointCoord - 0.5);
            float a = smoothstep(0.5, 0.0, d) * vHeat;
            vec3 col = mix(vec3(1.0, 0.15, 0.03), vec3(1.0, 0.85, 0.6), vHeat) * 4.0;
            gl_FragColor = vec4(col * a, a);
          }`,
      }),
    );
    points.frustumCulled = false;
    points.layers.set(FX_LAYER);
    scene.add(points);

    const tex = flashTexture();
    for (let i = 0; i < MAX_FLASHES; i++) {
      const sprite = new Sprite(
        new SpriteMaterial({
          map: tex,
          color: new Color(1, 0.6, 0.3).multiplyScalar(5),
          blending: AdditiveBlending,
          depthWrite: false,
          transparent: true,
        }),
      );
      sprite.visible = false;
      sprite.layers.set(FX_LAYER);
      scene.add(sprite);
      this.flashes.push({ sprite, life: 0, max: 1, size: 1 });
    }
    scene.add(this.light);
  }

  /** big = rock destroyed (bigger flash, more sparks, longer light); scale grows it further (missile warheads). */
  spawn(at: Vector3, normal: Vector3, big: boolean, scale = 1) {
    this.active = true;
    const f = this.flashes[this.nextFlash++ % MAX_FLASHES];
    f.sprite.position.copy(at);
    f.sprite.visible = true;
    f.max = f.life = big ? 0.55 : 0.18;
    f.size = (big ? 90 : 18) * scale;

    const count = Math.round((big ? 90 : 18) * Math.min(scale, 3));
    const speed = (big ? 160 : 90) * Math.sqrt(scale);
    for (let i = 0; i < count; i++) {
      const s = this.nextSpark++ % MAX_SPARKS;
      // Random direction biased away from the surface we hit.
      const dx = Math.random() * 2 - 1, dy = Math.random() * 2 - 1, dz = Math.random() * 2 - 1;
      const bias = big ? 0 : 1.2;
      let vx = dx + normal.x * bias, vy = dy + normal.y * bias, vz = dz + normal.z * bias;
      const len = Math.hypot(vx, vy, vz) || 1;
      const sp = speed * (0.3 + Math.random());
      vx = (vx / len) * sp; vy = (vy / len) * sp; vz = (vz / len) * sp;
      const j = s * 3;
      this.sparkPos[j] = at.x; this.sparkPos[j+1] = at.y; this.sparkPos[j+2] = at.z;
      this.sparkVel[j] = vx; this.sparkVel[j+1] = vy; this.sparkVel[j+2] = vz;
      this.sparkMaxLife[s] = this.sparkLife[s] = (big ? 0.9 : 0.45) * (0.5 + Math.random());
      this.sparkSize[s] = big ? 3 + Math.random() * 4 : 1.5 + Math.random() * 2;
    }

    this.geo.attributes.size.needsUpdate = true;
    this.light.position.copy(at).addScaledVector(normal, 20);
    this.light.intensity = Math.max(this.light.intensity, (big ? 6e4 : 1.2e4) * scale);
  }

  update(dt: number) {
    if (!this.active || dt <= 0) return;
    let showing = false;
    for (const f of this.flashes) {
      if (!f.sprite.visible) continue;
      f.life -= dt;
      if (f.life <= 0) {
        f.sprite.visible = false;
        continue;
      }
      showing = true;
      const t = 1 - f.life / f.max; // 0 → 1
      f.sprite.scale.setScalar(f.size * (0.4 + t * 1.2));
      f.sprite.material.opacity = 1 - t;
    }

    let lastSpark = -1;
    const drag = Math.exp(-1.5 * dt);
    for (let i = 0; i < Math.min(this.nextSpark, MAX_SPARKS); i++) {
      if (this.sparkLife[i] <= 0) {
        this.sparkHeat[i] = 0;
        continue;
      }
      this.sparkLife[i] -= dt;
      const i3 = i * 3;
      if (this.sparkLife[i] > 0) lastSpark = i;
      this.sparkVel[i3] *= drag;
      this.sparkVel[i3 + 1] *= drag;
      this.sparkVel[i3 + 2] *= drag;
      this.sparkPos[i3] += this.sparkVel[i3] * dt;
      this.sparkPos[i3 + 1] += this.sparkVel[i3 + 1] * dt;
      this.sparkPos[i3 + 2] += this.sparkVel[i3 + 2] * dt;
      this.sparkHeat[i] = Math.max(0, this.sparkLife[i] / this.sparkMaxLife[i]);
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.heat.needsUpdate = true;
    this.geo.setDrawRange(0, lastSpark + 1);
    this.light.intensity *= Math.exp(-9 * dt);
    if (!showing && lastSpark < 0 && this.light.intensity < .01) this.clear();
  }

  clear() {
    this.active = false;
    this.light.intensity = 0;
    this.nextSpark = 0;
    this.sparkLife.fill(0);
    this.geo.setDrawRange(0, 0);
    for (const f of this.flashes) { f.life = 0; f.sprite.visible = false; }
  }
}

function flashTexture(): CanvasTexture {
  const s = 128;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = s;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.2, "rgba(255,210,150,0.8)");
  g.addColorStop(0.5, "rgba(255,110,40,0.25)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  return new CanvasTexture(canvas);
}
