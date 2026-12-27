import {
  GLSL3, HalfFloatType, LinearFilter, Matrix4, NearestFilter, RedFormat, RGBAFormat, ShaderMaterial, UnsignedByteType, Vector2, Vector3, Vector4,
  WebGLRenderTarget, type PerspectiveCamera, type Texture, type WebGLRenderer,
} from "three";
import { Pass } from "postprocessing";
import { EARTH } from "../layout";
import { earthUniforms } from "../light";
import type { EarthCtx, EarthFrame, EarthModule } from "../types";
import { bakeNoise } from "./bake";
import { COMPOSITE_FRAG, FULL_VERT, marchFrag, RESOLVE_FRAG, SHADOW_FRAG, SHAPE } from "./shaders";
import {startWeather} from "./prepare";
import { cellTexture, regionTexture, blueTexture, bakeBlueNoise, bakeCells, bakeRegion, CELL_RES, DECK, REGION_RES, smooth } from "./weather";

export interface EarthClouds extends EarthModule {
  /** 0..1: how much of the deck shows. At 0 nothing is marched. */
  fade: number;
  /** How thick the cloud is at a point: 0 clear … 1 solid (the white-out). Cheap; call it every frame. */
  densityAt(x: number, y: number, z: number): number;
}

/** The shadow map: metres across, and one of its TILES² tiles is redrawn per frame. */
const SHADOW_SIZE = 81920, TILES = 4;

/** Sample offsets (in march pixels) that visit the four resolve pixels under each ray in turn. */
const OFFSETS = [[-0.25, -0.25], [0.25, 0.25], [0.25, -0.25], [-0.25, 0.25]];

class CloudPass extends Pass {
  private march!: ShaderMaterial;
  private resolve!: ShaderMaterial;
  private composite!: ShaderMaterial;
  private shadow!: ShaderMaterial;
  private marchRT: WebGLRenderTarget;
  private hist: [WebGLRenderTarget, WebGLRenderTarget];
  private shadowRT: [WebGLRenderTarget, WebGLRenderTarget];
  private depth: Texture | null = null;
  private built = false;
  private reset = true;
  private frame = 0;
  private flip = 0;
  private tile = 0;
  private readonly shadowRes: number;
  private readonly rect = new Vector4(0, 0, 1 / SHADOW_SIZE, 0);
  private readonly prevPos = new Vector3();
  private readonly prevDir = new Vector3();
  private readonly dir = new Vector3();
  private readonly prevViewProj = new Matrix4();
  private readonly rotation = new Matrix4();
  readonly wind = new Vector2();
  readonly u: Record<string, { value: unknown }> = {
    tBase: { value: null }, tDetail: { value: null }, tCells: { value: null }, tRegion: { value: null }, tBlue: { value: null }, tCirrus: { value: null },
    tDepth: { value: null }, tColor: { value: null }, tAux: { value: null }, tHistColor: { value: null }, tHistAux: { value: null }, tScene: { value: null },
    uWind: { value: this.wind }, uMarch: { value: new Vector2(1, 1) }, uHist: { value: new Vector2(1, 1) }, uFull: { value: new Vector2(1, 1) },
    uJitter: { value: new Vector2() }, uProjInv: { value: new Matrix4() }, uCamera: { value: new Matrix4() }, uPrevViewProj: { value: this.prevViewProj },
    uProj: { value: new Vector4() }, uMove: { value: new Vector3() }, uFrame: { value: 0 }, uFrameFoot: { value: 0.003 }, uReset: { value: 1 },
    uFade: { value: 1 }, uCurveK: { value: 1 / (2 * EARTH.curveRadius) }, uRect: { value: this.rect.clone() }, uRes: { value: 1 },
  };

  constructor(private eye: PerspectiveCamera, private low: boolean) {
    super("EarthClouds");
    this.needsDepthTexture = true;
    const two = () => {
      const rt = new WebGLRenderTarget(1, 1, { count: 2, format: RGBAFormat, type: HalfFloatType, depthBuffer: false });
      return rt;
    };
    this.marchRT = two();
    for (const t of this.marchRT.textures) t.minFilter = t.magFilter = NearestFilter;
    this.hist = [two(), two()];
    this.shadowRes = low ? 512 : 1024;
    const map = () => new WebGLRenderTarget(this.shadowRes, this.shadowRes, { format: RedFormat, type: UnsignedByteType, depthBuffer: false, minFilter: LinearFilter });
    this.shadowRT = [map(), map()];
    this.u.uRes.value = this.shadowRes;
  }

  async build(ctx: EarthCtx) {
    const make = (fragmentShader: string) =>
      new ShaderMaterial({ glslVersion: GLSL3, vertexShader: FULL_VERT, fragmentShader, uniforms: { ...earthUniforms, ...this.u }, depthTest: false, depthWrite: false });
    this.march = make(this.low ? marchFrag(56, 4) : marchFrag(88, 5));
    this.resolve = make(RESOLVE_FRAG);
    this.composite = make(COMPOSITE_FRAG);
    this.shadow = make(SHADOW_FRAG);
    const r = ctx.renderer;
    const programs=[];
    for (const [m, rt] of [[this.march, this.marchRT], [this.resolve, this.hist[0]], [this.composite, this.marchRT], [this.shadow, this.shadowRT[0]]] as const) {
      this.fullscreenMaterial = m;
      const prev = r.getRenderTarget();
      r.setRenderTarget(rt);
      const done = r.compileAsync(this.scene, this.eye);
      r.setRenderTarget(prev);
      programs.push(done);
    }
    await Promise.all(programs);
    this.built = true;
  }

  override setDepthTexture(t: Texture | null) {
    this.depth = t;
  }

  override setSize(w: number, h: number) {
    // At most 0.4 of each axis, but never more than 230,000 rays (640×360: a quarter of 1440p). Low: half as many.
    const k = Math.min(this.low ? 0.27 : 0.4, Math.sqrt((this.low ? 105_000 : 230_400) / (w * h)));
    const mw = Math.max(8, Math.round(w * k)), mh = Math.max(8, Math.round(h * k));
    this.marchRT.setSize(mw, mh);
    for (const t of this.hist) t.setSize(mw * 2, mh * 2);
    (this.u.uMarch.value as Vector2).set(mw, mh);
    (this.u.uHist.value as Vector2).set(mw * 2, mh * 2);
    (this.u.uFull.value as Vector2).set(w, h);
    this.reset = true;
  }

  private draw(r: WebGLRenderer, m: ShaderMaterial, rt: WebGLRenderTarget | null) {
    this.fullscreenMaterial = m;
    r.setRenderTarget(rt);
    // With the real camera, so `cameraPosition` in the shared light code is true.
    r.render(this.scene, this.eye);
  }

  private drawShadow(r: WebGLRenderer) {
    const rect = this.u.uRect.value as Vector4, n = this.shadowRes / TILES, texel = SHADOW_SIZE / this.shadowRes, p = this.eye.position;
    if (this.tile === 0) {
      // Centre on what the camera sees most of: a little ahead of it at height. Snapped, so edges don't crawl.
      this.eye.getWorldDirection(this.dir);
      const ahead = Math.min(24000, p.y * 1.2 + 4000), s = Math.max(0.2, Math.hypot(this.dir.x, this.dir.z));
      rect.x = Math.round((p.x + (this.dir.x / s) * ahead - SHADOW_SIZE / 2) / texel) * texel;
      rect.y = Math.round((p.z + (this.dir.z / s) * ahead - SHADOW_SIZE / 2) / texel) * texel;
    }
    const back = this.shadowRT[1 - this.flip];
    // The first map all at once: there is nothing to show meanwhile.
    const all = this.rect.w === 0;
    back.scissorTest = !all;
    if (!all) back.scissor.set((this.tile % TILES) * n, Math.floor(this.tile / TILES) * n, n, n);
    this.draw(r, this.shadow, back);
    this.tile = all ? 0 : (this.tile + 1) % (TILES * TILES);
    if (this.tile === 0) {
      this.flip = 1 - this.flip;
      this.rect.set(rect.x, rect.y, 1 / SHADOW_SIZE, 1);
      publish("eCloudShadow", back.texture);
      publish("eCloudShadowRect", this.rect);
    }
  }

  override render(r: WebGLRenderer, input: WebGLRenderTarget, output: WebGLRenderTarget | null) {
    const u = this.u, cam = this.eye;
    // The scene's own depth, straight from the buffer it was drawn in: we draw into the other one, so it can be read as it is.
    const depth = input.depthTexture ?? this.depth;
    if (!this.built || !depth) return;
    cam.updateMatrixWorld();
    if (this.u.uFade.value === 0) {
      // Over the globe between the cities: hand the picture on as it is, and start afresh when the deck is back.
      u.tDepth.value = depth;
      u.tScene.value = input.texture;
      this.draw(r, this.composite, this.renderToScreen ? null : output);
      this.reset = true;
      return;
    }
    this.drawShadow(r);

    const e = cam.projectionMatrix.elements;
    (u.uProjInv.value as Matrix4).copy(cam.projectionMatrixInverse);
    (u.uCamera.value as Matrix4).copy(cam.matrixWorld);
    // Depth back to eye space: z = uProj.y / (ndc + uProj.x).
    (u.uProj.value as Vector4).set(e[10], -e[14], 0, 0);
    u.uFrameFoot.value = 2 / (e[5] * (u.uMarch.value as Vector2).y) / 2;
    const o = OFFSETS[this.frame & 3];
    (u.uJitter.value as Vector2).set(o[0], o[1]);
    u.uFrame.value = this.frame & 1023;
    this.frame++;

    // A cut (or a jump of the player): start over rather than drag the old picture along.
    cam.getWorldDirection(this.dir);
    const move = (u.uMove.value as Vector3).copy(cam.position).sub(this.prevPos);
    if (move.lengthSq() > 600 * 600 || this.dir.dot(this.prevDir) < 0.86) this.reset = true;
    u.uReset.value = this.reset ? 1 : 0;

    u.tDepth.value = depth;
    this.draw(r, this.march, this.marchRT);
    const now = this.hist[this.frame & 1], old = this.hist[1 - (this.frame & 1)];
    u.tColor.value = this.marchRT.textures[0];
    u.tAux.value = this.marchRT.textures[1];
    u.tHistColor.value = old.textures[0];
    u.tHistAux.value = old.textures[1];
    this.draw(r, this.resolve, now);
    u.tColor.value = now.textures[0];
    u.tAux.value = now.textures[1];
    u.tScene.value = input.texture;
    // Straight into the plain texture: a full-screen picture gains nothing from multisampling, and filling and
    // resolving those samples cost 1.2 ms at 1440p. (Initialised first with its real sample count, for whoever is next.)
    const to = this.renderToScreen ? null : output, samples = to?.samples ?? 0;
    if (to) {
      r.initRenderTarget(to);
      to.samples = 0;
    }
    this.draw(r, this.composite, to);
    if (to) to.samples = samples;

    this.prevPos.copy(cam.position);
    this.prevDir.copy(this.dir);
    this.rotation.extractRotation(cam.matrixWorld).transpose();
    this.prevViewProj.multiplyMatrices(cam.projectionMatrix, this.rotation);
    this.reset = false;
  }

  override dispose() {
    for (const m of [this.march, this.resolve, this.composite, this.shadow]) m?.dispose();
    for (const t of [this.marchRT, ...this.hist, ...this.shadowRT]) t.dispose();
  }
}

/** The light module declares these; keep its uniform objects (materials already hold them) and change only the value. */
function publish(name: string, value: unknown) {
  if (earthUniforms[name]) earthUniforms[name].value = value;
  else earthUniforms[name] = { value };
}

export function createClouds(): EarthClouds {
  let pass: CloudPass | null = null;
  const passes: Pass[] = [];
  let cells: Uint8Array | null = null, regions: Uint8Array | null = null, noise: Uint8Array | null = null;
  const owned: { dispose(): void }[] = [];

  /** One channel of a two-channel map at texel coordinates, bilinear. */
  const bilinear = (d: Uint8Array, n: number, x: number, y: number, ch: number, wrap: boolean) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const at = (i: number) => (wrap ? i & (n - 1) : Math.max(0, Math.min(n - 1, i)));
    const x0 = at(xi), x1 = at(xi + 1), y0 = at(yi) * n, y1 = at(yi + 1) * n;
    return ((d[(y0 + x0) * 2 + ch] * (1 - fx) + d[(y0 + x1) * 2 + ch] * fx) * (1 - fy) + (d[(y1 + x0) * 2 + ch] * (1 - fx) + d[(y1 + x1) * 2 + ch] * fx) * fy) / 255;
  };

  return {
    name: "clouds",
    passes,
    get fade() { return (pass?.u.uFade.value as number | undefined) ?? 1; },
    set fade(v) { if (pass) pass.u.uFade.value = v; },
    async init(ctx) {
      pass = new CloudPass(ctx.camera, ctx.quality === "low");
      const [maps,n]=await Promise.all([
        startWeather(),bakeNoise(ctx.renderer,ctx.breathe,ctx.fastStart),pass.build(ctx),
      ]);
      const c=cellTexture(maps?.[0]??await bakeCells(ctx.breathe));
      const g=regionTexture(maps?.[1]??await bakeRegion(ctx.breathe));
      const blue=blueTexture(maps?.[2]??await bakeBlueNoise(ctx.breathe));
      const u = pass.u;
      u.tCells.value = c.tex;
      u.tRegion.value = g.tex;
      u.tBlue.value = blue;
      u.tBase.value = n.base.texture;
      u.tDetail.value = n.detail.texture;
      u.tCirrus.value = n.cirrus.texture;
      (cells = c.data), (regions = g.data), (noise = n.cpu);
      owned.push(c.tex, g.tex, blue, n.base, n.detail, n.cirrus);
      passes.push(pass);
    },
    update(f: EarthFrame) {
      // Start 9 minutes in: the field and most of the city then stay in sunshine for the first half hour.
      const t = f.time + 540;
      pass?.wind.set(DECK.wind.x * t, DECK.wind.z * t);
    },
    // The same recipe as DENSITY in shaders.ts, without the fine erosion.
    densityAt(x, y, z) {
      if (y <= DECK.bottom || y >= DECK.top || !pass || !cells || !regions || !noise) return 0;
      const wx = x - pass.wind.x, wz = z - pass.wind.y;
      const cu = (wx / DECK.cellTile) * CELL_RES - 0.5, cv = (wz / DECK.cellTile) * CELL_RES - 0.5;
      const ru = (x / DECK.regionSize + 0.5) * REGION_RES - 0.5, rv = (z / DECK.regionSize + 0.5) * REGION_RES - 0.5;
      let k = Math.max(0, Math.min(1, (bilinear(cells, CELL_RES, cu, cv, 0, true) - 1 + bilinear(regions, REGION_RES, ru, rv, 0, false)) / 0.34));
      if (k <= 0) return 0;
      const cover = bilinear(regions, REGION_RES, ru, rv, 0, false);
      const grown = Math.max(0, Math.min(1, (bilinear(cells, CELL_RES, cu, cv, 1, true) - 0.86 + cover) / 0.5));
      k *= smooth(0, 0.16, grown);
      if (k <= 0) return 0;
      const top = 300 + (DECK.top - DECK.bottom - 300) * bilinear(regions, REGION_RES, ru, rv, 1, false) * grown * (0.45 + 0.55 * k);
      const h = (y - DECK.bottom) / top;
      if (h >= 1) return 0;
      const s = (0.4 + 0.6 * k + 0.2 * (1 - smooth(60, 420, y - DECK.bottom)) * smooth(0.25, 0.8, k)) * smooth(0, 0.2, k) * smooth(0, 90, y - DECK.bottom) * (1 - h * h * h);
      const q = 32 / SHAPE.base, px = wx * q - 0.5, py = y * q - 0.5, pz = wz * q - 0.5;
      const xi = Math.floor(px), yi = Math.floor(py), zi = Math.floor(pz), fx = px - xi, fy = py - yi, fz = pz - zi;
      let n = 0;
      for (let i = 0; i < 8; i++) {
        const a = i & 1, b = (i >> 1) & 1, c = i >> 2;
        n += noise[(((zi + c) & 31) * 32 + ((yi + b) & 31)) * 32 + ((xi + a) & 31)] * (a ? fx : 1 - fx) * (b ? fy : 1 - fy) * (c ? fz : 1 - fz);
      }
      return Math.max(0, Math.min(1, (n / 255 - 1 + s) / 0.42 - 0.15));
    },
    dispose() {
      pass?.dispose();
      for (const o of owned) o.dispose();
    },
  };
}
