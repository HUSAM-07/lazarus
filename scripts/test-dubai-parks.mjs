import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {resolve} from "node:path";
import {rolldown} from "rolldown";
import {MeshStandardMaterial,PerspectiveCamera,Raycaster,Vector3} from "three";

const files = {
  parks: ["createParks"],
  atlas: ["Survey", "connector"],
  city: ["CitySolids", "forRoads"],
  layout: ["mainlandHeight", "shoreDistance", "protectedSite"],
  commuteSites: ["commuteClearance"],
};
const entry = Object.entries(files).map(([file, symbols]) =>
  `export { ${symbols.join(", ")} } from ${JSON.stringify(resolve("src/earth/dubai", file + ".ts"))};`
).join("\n");
const bundle = await rolldown({
  input: "parks-test",
  logLevel: "silent",
  plugins: [{name: "parks-test", resolveId: id => id === "parks-test" ? id : null,
    load: id => id === "parks-test" ? entry : null}],
});
const source = (await bundle.generate({format: "esm"})).output[0].code;
await bundle.close();
const {createParks, Survey, connector, CitySolids, forRoads, mainlandHeight, shoreDistance, protectedSite, commuteClearance} =
  await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));

const parks = JSON.parse(await readFile("public/earth/dubai-parks.json", "utf8"));
assert.equal(parks.version, 1);
assert.ok(parks.parks.length > 1000);
const names = new Set(parks.parks.map(p => p[1]));
for (const name of ["Safa Park", "Zabeel Park", "Creek Park", "Dubai Hills Park", "Dubai Miracle Garden", "Al Barsha Pond Park"]) {
  assert.ok(names.has(name), name + " is mapped");
}
for (const [, , , , x, z, outlines, paths] of parks.parks) {
  assert.ok(Number.isInteger(x) && Number.isInteger(z));
  assert.ok(outlines.length > 0);
  for (const outline of outlines) for (const ring of outline)
    assert.ok(ring.length >= 6 && ring.length % 2 === 0 && ring.every(Number.isInteger));
  for (const [width, line] of paths)
    assert.ok(width > 0 && line.length >= 4 && line.length % 2 === 0 && line.every(Number.isInteger));
}

// Use the same surveyed roads and building solids as the game, without a WebGL context.
const packed = Uint8Array.from(await readFile("public/earth/dubai-atlas.bin")).buffer;
const [magic, links, plots, namesLength] = new Uint32Array(packed, 0, 4);
assert.equal(magic, 0x31425844);
const byteOffset = 16 + 12 * (links + plots);
assert.equal(packed.byteLength, byteOffset + namesLength);
const survey = new Survey({
  links, plots, cover: new Int16Array(),
  words: new Int16Array(packed, 16, 6 * (links + plots)),
  bytes: new Uint8Array(packed, 16),
  labels: JSON.parse(new TextDecoder().decode(new Uint8Array(packed, byteOffset))),
});
const material = new MeshStandardMaterial(), solids = new CitySolids(), service = [];
forRoads(road => {if (connector(road)) service.push(road);});
const ctx = {quality: "high", breathe: async () => {}};
await survey.build(ctx, material, solids, service, []);
// The complete spatial index remains available for collision while renderer
// buffers follow the camera. Simulate a teleport with road jobs outstanding.
const streaming=survey.group.userData;
const checkBuffers=()=>{
  for(const group of [survey.group,survey.reflection])group.traverse(m=>{
    if(!m.isInstancedMesh)return;
    assert.ok(m.count<=m.instanceMatrix.count,m.name+" has too few matrices");
    if(m.instanceColor)assert.ok(m.count<=m.instanceColor.count,m.name+" has too few colours");
  });
};
const downtown=new Vector3(0,7,270);
survey.update(downtown,false);
assert.ok(streaming.roadTiles>0 && streaming.roadTiles<streaming.tiles);
assert.ok(streaming.residentFootprints>0 && streaming.residentFootprints<streaming.houses);
const initial=streaming.roadTiles;
checkBuffers();
for(let k=0;k<streaming.tiles;k++)survey.streamStep();
const arrived=streaming.roadTiles;
assert.ok(arrived>initial);
survey.update(new Vector3(-500,7,7100),true);
checkBuffers();
survey.update(new Vector3(50000,5000,50000),true);
survey.streamStep();
assert.equal(streaming.roadTiles,0);
checkBuffers();
survey.update(downtown,false);
for(let k=0;k<streaming.tiles;k++)survey.streamStep();
assert.equal(streaming.roadTiles,arrived);
checkBuffers();
console.log("GPU residency",streaming);
const layer = await createParks(ctx, solids, survey, parks);
assert.ok(layer.stats.parks > 1100 && layer.stats.mappedPaths > 3900 && layer.stats.trees > 6000);
assert.ok(layer.stats.names > 80 && layer.stats.tiles < 380);

// Check that the starting point lands on the real path mesh and that the
// measured route through park terrain stays clear of solids and reserved land.
const spawn = new Vector3(-662, 6, 1018.5);
assert.ok(layer.routes.length > 500);
assert.ok(layer.routes.some(r => r.stops.some(s => Math.hypot(s.x - spawn.x, s.z - spawn.z) < 15)));
for (const {stops} of layer.routes) {
  assert.ok(stops.length >= 2 && stops[0].wait > 0 && stops.at(-1).wait > 0);
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i-1], b = stops[i];
    assert.ok(Number.isFinite(b.y) && Math.hypot(b.x - a.x, b.z - a.z) < 12);
  }
}
const camera = new PerspectiveCamera(55, 16/9);
camera.position.copy(spawn).setY(7.63);
camera.lookAt(-625,7,1008);
camera.updateMatrixWorld();
layer.update({camera});
for (const trees of layer.reflection.children) {
  assert.ok(trees.visible && trees.count > 0 && trees.count <= trees.instanceMatrix.count);
}
const down = new Raycaster(spawn.clone().setY(8), new Vector3(0, -1, 0), 0, 2);
const surface = down.intersectObject(layer.group, true)[0];
assert.ok(surface && surface.object.name.includes("mapped paths") && surface.point.y > 6.04 && surface.point.y < 6.10);

const shortlist = [];
for (let i = 0; i <= 25; i++) {
  const t = i / 25, x = -661.5 + (-643 + 661.5) * t, z = 1018.5 + (1014.5 - 1018.5) * t;
  const y = mainlandHeight(x, z);
  assert.ok(shoreDistance(x, z) > 58 && y >= 5.99 && !survey.onRoad(x, z, .8));
  assert.ok(!protectedSite(x, z, 3) && !commuteClearance(x, z, .8));
  const n = solids.query(x, z, .36, shortlist);
  for (let j = 0; j < n; j++) {
    const b = shortlist[j], dx = x - b.x, dz = z - b.z, s = Math.sin(b.angle), c = Math.cos(b.angle);
    if (b.y1 < y + .30 || b.y0 > y + 1.8) continue;
    assert.ok(Math.abs(c * dx - s * dz) >= b.hx + .27 || Math.abs(s * dx + c * dz) >= b.hz + .27);
  }
}
const near = layer.group.children.filter(g => g.visible).length;
assert.ok(near > 0 && near < layer.stats.tiles / 3);
camera.position.y = 10000;
layer.update({camera});
assert.ok(layer.group.children.every(g => !g.visible));
layer.dispose();
assert.equal(layer.group.children.length, 0);
const fallback = await createParks({...ctx,quality:"low"}, solids, survey, null);
fallback.update({camera});
assert.equal(fallback.routes.length, 0);
fallback.dispose();
survey.dispose();
material.dispose();
console.log("PASS mapped park data, real-road avoidance, Safa path and foothold, distance culling and disposal", layer.stats);
