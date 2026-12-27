import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { rolldown } from "rolldown";

const bundle = await rolldown({
  input: "player",
  plugins: [{
    name: "player",
    resolveId: id => id === "player" ? id : null,
    load: id => id === "player" ? `
      export { createPerson } from ${JSON.stringify(resolve("src/person/index.ts"))};
      export { PersonAsset } from ${JSON.stringify(resolve("src/person/asset.ts"))};
      export { Mover, GRIP } from ${JSON.stringify(resolve("src/person/gait.ts"))};
      export { createBones } from ${JSON.stringify(resolve("src/person/skeleton.ts"))};
      export { depthMaterial } from ${JSON.stringify(resolve("src/person/shade.ts"))};
      export { Group, Vector3, ShaderLib } from "three";
    ` : null,
    transform: (code, id) => id.includes("/src/person/")
      ? code.replaceAll("import.meta.env.BASE_URL", '"/"')
      : null,
  }],
});
const { code } = (await bundle.generate({ format: "esm" })).output[0];
await bundle.close();
const { createPerson, PersonAsset, Mover, GRIP, createBones, depthMaterial, Group, Vector3, ShaderLib } =
  await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));

// Exercise the actual runtime asset decoder and mesh assembly without WebGL.
const canvas = new Proxy({}, { get: () => () => {} });
globalThis.document = {
  createElement: () => ({ getContext: () => canvas }),
  createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }),
};
globalThis.fetch = async path => {
  assert.equal(path, "/person.bin");
  return new Response(readFileSync(resolve("public/person.bin")));
};
const asset = await PersonAsset.load();
const positions = asset.points("skin.pos"), skin = asset.bytes("skin.mA");
assert.ok(positions.every(Number.isFinite));
let edges = 0, palms = 0;
for (let i = 0; i < positions.length / 3; i++) {
  if (positions[i*3+1] >= 1.3) continue;
  if (skin[i*4] > 0) edges++;
  if (skin[i*4+2] > 0) palms++;
}
assert.ok(edges > 0 && palms > 0, "The generated skin includes the nail edges and palmar masks");

const person = createPerson();
await person.ready;
const meshes = [];
person.root.traverse(object => { if (object.isSkinnedMesh) meshes.push(object); });
const hair = meshes.filter(mesh => mesh.geometry.hasAttribute("aH"));
const body = meshes.filter(mesh => mesh.geometry.hasAttribute("aFlex"));
const hands = meshes.filter(({geometry}) => geometry.hasAttribute("aA") &&
  geometry.getAttribute("position").getY(geometry.index.getX(0)) < 1.35);
assert.equal(hair.length, 3);
assert.equal(body.length, 3);
assert.equal(hands.length, 3);
person.setHeadVisible(false);
assert.ok(hair.every(mesh => !mesh.visible) && body.every(mesh => mesh.visible) && hands.every(mesh => mesh.visible));
person.setHeadVisible(true);
assert.ok(hair.every(mesh => mesh.visible));
person.setArms(false);
assert.ok(hands.every(mesh => !mesh.visible) && body.every(mesh => mesh.visible));
person.setArms(true);
assert.ok(hands.every(mesh => mesh.visible));

// Near meshes and shadow casters receive the same hair motion.
const shader = lib => ({ vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, uniforms: {} });
const colour = shader(ShaderLib.standard), shadow = shader(ShaderLib.basic);
hair[0].material.onBeforeCompile(colour);
depthMaterial("hair", colour.uniforms).onBeforeCompile(shadow);
assert.match(colour.vertexShader, /transformed \+= uHairFlex \* tip/);
assert.match(shadow.vertexShader, /transformed \+= uHairFlex \* tip/);
for(const program of [colour,shadow])assert.match(program.vertexShader,/expressionOffset\(position\)/);
assert.equal(colour.uniforms.uExpression.value,shadow.uniforms.uExpression.value);

// Gait, gripping and seat transitions must stay finite even with long frames.
const root = new Group(), bones = createBones(root), mover = new Mover(root, bones);
const pose = { mode: "idle", speed: 0, phase: NaN, turn: 0, steer: 0, look: { yaw: .2, pitch: .05 } };
function step(mode, speed, frames, dt = 1/60) {
  pose.mode = mode;
  pose.speed = speed;
  for (let i = 0; i < frames; i++) {
    root.position.z -= speed * dt;
    mover.update(pose, dt);
    assert.ok(Object.values(bones).every(bone => bone.quaternion.toArray().every(Number.isFinite)));
    assert.ok(mover.hairFlex.length() < .005);
    assert.ok(mover.expression.toArray().every(Number.isFinite));
  }
}
step("idle", 0, 40);
const relaxed = Math.abs(bones.idx2R.rotation.z);
step("walk", 1.45, 130);
step("run", 4, 80);
assert.ok(Math.abs(bones.idx2R.rotation.z) > relaxed + .35);
assert.ok(mover.expression.z>.8,"expression follows exertion");
step("idle",0,180);
assert.ok(mover.expression.z<.17,"breathing settles after running");
for (const mode of ["swim", "climb", "air", "idle", "sit", "drive"]) step(mode, 0, 28, .1);
assert.ok(Math.abs(bones.idx2R.rotation.z + GRIP.bend.idx[1]) < 1e-6);
assert.ok(Math.abs(bones.idx2L.rotation.z - GRIP.bend.idx[1]) < 1e-6);
pose.controls = { left: new Vector3(-.2, 1.27, -.47), right: new Vector3(.2, 1.27, -.47) };
step("sit", 0, 18);
assert.ok(Math.abs(bones.idx2R.rotation.z + GRIP.bend.idx[1]) < 1e-6);
person.dispose();
console.log("PASS player asset, first-person visibility, moving hair/shadow and free-hand/seated motion");
