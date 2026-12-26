// Verify the GPU's in-place city shadows against a new full bake from the current geometry.
import assert from "node:assert/strict";
import { open } from "./chrome.mjs";

const page = await open((process.env.GAME_URL ?? "http://localhost:5198") + "/favicon.svg", {
  width: 480,
  height: 320,
  maxSeconds: 180,
});
try {
  const result = await page.ev(`(${compare.toString()})()`);
  assert.ok(result.changed > 100, "the moving building must change actual sampled shadow heights");
  assert.ok(result.slabPixels > 0, "the settled slabs must change the sampled horizon");
  for (const [name, diff] of Object.entries(result.errors)) {
    assert.ok(diff.worst < .08, name + " shadow height diverged from the full bake: " + JSON.stringify(diff));
    assert.ok(diff.pixels === 0, name + " significant ray-height errors: " + JSON.stringify(diff));
  }
  assert.deepEqual(page.errors, []);
  console.log(
    "PASS live and full GPU bakes agree through partial collapse, overlapping neighbours, rubble and reset",
    JSON.stringify(result),
  );
} finally {
  await page.close();
}

async function compare() {
  const { passMaterial, pass, offscreen } = await import("/src/earth/light/gpu.ts");
  const three = performance.getEntriesByType("resource").find((e) => e.name.includes("/deps/three.js"))?.name;
  if (!three) throw Error("Vite's Three.js module is unavailable");
  const T = await import(three);
  const { StaticShadows } = await import("/src/earth/light/shadows.ts");
  const { fromGrid, EARTH } = await import("/src/earth/layout.ts");
  const n = 448, m = 560;
  const renderer = new T.WebGLRenderer({ antialias: false });
  const data = Float32Array.from(
    { length: 64 * 64 },
    (_, i) => 8 + 4 * Math.sin(i % 64 * .19) + 2 * Math.cos(Math.floor(i / 64) * .31),
  );
  const land = new T.DataTexture(data, 64, 64, T.RedFormat, T.FloatType);
  land.minFilter = land.magFilter = T.LinearFilter;
  land.needsUpdate = true;
  const ctx = { renderer, height: { inner: land, outer: land }, breathe: async () => {} };
  // A receiver straddles the original bake's 256-row border and an incremental strip edge.
  const origin = fromGrid(2261, 140), sun = EARTH.sun, sunLength = Math.hypot(sun.x, sun.z);
  const position = (u, v) => ({
    x: origin.x + (sun.x * u - sun.z * v) / sunLength,
    z: origin.z + (sun.z * u + sun.x * v) / sunLength,
  });
  const base = 14;
  const up = position(0, 0), down = position(-74, 0), corner = position(-44, 45);
  const geom = new T.BoxGeometry(2, 1, 2).translate(0, .5, 0),
    mat = new T.MeshBasicMaterial(),
    matrix = new T.Matrix4(),
    size = new T.Vector3();
  const parts = [
    { p: up, y: 0, h: 66, hx: 30, hz: 29, a: .18, id: 0 },
    { p: up, y: 66, h: 66, hx: 23, hz: 21, a: .18, id: 0 },
    { p: down, y: 0, h: 57, hx: 26, hz: 20, a: -.15, id: 1 },
  ];
  const slabLocation = position(-8, 10),
    slab = { x: slabLocation.x, z: slabLocation.z, hx: 13, hz: 12, angle: .21, y0: base + 4, y1: base + 10 };
  let rubble = [];
  const write = (mesh, i, p, y, h, hx, hz, a) => {
    matrix.makeRotationY(a).scale(size.set(hx, h, hz)).setPosition(p.x, y, p.z);
    mesh.setMatrixAt(i, matrix);
  };
  const moving = (scale, withSlab, marked, neighborScale = 1) => {
    const mesh = new T.InstancedMesh(geom, mat, 3 + (withSlab ? 1 : 0));
    for (const [i, part] of parts.entries()) {
      const f = part.id === 0 ? scale : neighborScale;
      write(mesh, i, part.p, base + part.y * f, part.h * f, part.hx, part.hz, part.a);
    }
    if (withSlab) write(mesh, 3, slab, slab.y0, slab.y1 - slab.y0, slab.hx, slab.hz, slab.angle);
    if (marked) {
      mesh.userData.shadowBuildings = new Int32Array([0, 0, 1]);
      mesh.userData.shadowFeet = new Float32Array([base, base]);
      mesh.userData.shadowRubble = (id) => id === 0 ? rubble : [];
    }
    mesh.frustumCulled = false;
    return mesh;
  };
  const fixed = new T.Mesh(geom, mat);
  fixed.matrix.makeRotationY(.25).scale(size.set(24, 69, 26)).setPosition(corner.x, base, corner.z);
  fixed.matrixAutoUpdate = false;
  const target = new T.WebGLRenderTarget(n, m, { type: T.FloatType, format: T.RGBAFormat, depthBuffer: false });
  const sample = passMaterial(
    "uniform highp sampler2DArray shadowMapArray; uniform int layer; void main(){ vec2 s=texelFetch(shadowMapArray,ivec3(ivec2(gl_FragCoord.xy),layer),0).rg; gl_FragColor=vec4(s,0.,1.); }",
    { shadowMapArray: { value: null }, layer: { value: 0 } },
  );
  const read = (shadows) => {
    const out = new Float32Array(n * m * 4), buffer = new Float32Array(n * m * 4);
    for (let layer = 0; layer < 4; layer++) {
      sample.uniforms.shadowMapArray.value = shadows.texture;
      sample.uniforms.layer.value = layer;
      offscreen(renderer, () => pass(renderer, sample, target));
      renderer.readRenderTargetPixels(target, 0, 0, n, m, buffer);
      for (let i = 0; i < n * m; i++) out[layer * n * m + i] = buffer[4 * i];
    }
    return out;
  };
  const bake = async (mesh) => {
    const shadow = new StaticShadows(renderer, [n, m]);
    await shadow.bake(
      ctx,
      [mesh, fixed],
      Array.from({ length: 6 }, () => new T.Vector4()),
      Array.from({ length: 6 }, () => new T.Vector4()),
    );
    return shadow;
  };
  const diff = (a, b) => {
    let worst = 0, pixels = 0, changed = 0, where = -1;
    for (let i = 0; i < a.length; i++) {
      const error = Math.abs(a[i] - b[i]);
      if (error > worst) {
        worst = error;
        where = i;
      }
      if (error > .08) pixels++;
      if (error > .01) changed++;
    }
    return { worst, pixels, changed, where };
  };
  const source = moving(1, false, true), live = await bake(source), original = read(live);
  const errors = {}, durations = [];
  let previousNeighbor = 1;
  async function stage(tag, scale, slabs, neighborScale = 1) {
    rubble = slabs ? [slab] : [];
    live.buildingChanged(0, scale);
    if (previousNeighbor !== neighborScale) live.buildingChanged(1, neighborScale);
    previousNeighbor = neighborScale;
    let frames = 0, pending;
    // Only active rows consume draw calls. Drain through the same two-strip budget as the game.
    do {
      const t = performance.now();
      pending = live.update();
      renderer.getContext().finish();
      durations.push(performance.now() - t);
      if (++frames > 100) throw Error("shadow queue did not drain");
    } while (pending);
    const updated = read(live), reference = moving(scale, slabs, false, neighborScale), second = await bake(reference);
    errors[tag] = diff(updated, read(second));
    second.dispose();
    reference.dispose();
    return updated;
  }
  await stage("falling", .55, false);
  const crushed = await stage("settled", .025, false);
  const debris = await stage("slabs", .025, true);
  await stage("bothMoving", .23, false, .58);
  const restored = await stage("reset", 1, false);
  errors.original = diff(restored, original);
  const result = {
    errors,
    slabPixels: diff(crushed, debris).changed,
    changed: diff(original, crushed).changed,
    updateMilliseconds: durations.map((v) => +v.toFixed(2)),
  };
  live.dispose();
  source.dispose();
  geom.dispose();
  mat.dispose();
  sample.dispose();
  target.dispose();
  land.dispose();
  renderer.dispose();
  return result;
}
