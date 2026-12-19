import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PointLight,
  Shape,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  Vector2,
  Vector3,
  type Material,
  type MeshPhysicalMaterial,
  type Texture,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { mulberry32 } from "../engine/noise";
import { createShipMaterials } from "./hullMaterial";
import { createExhaust } from "./exhaust";
import { createMissileMesh } from "./missileMesh";

/**
 * The hero ship, modelled in code from the concept art (by Gabriel Björk
 * Stiernström): a long, faceted white fuselage with a dark smoked canopy up
 * front, a cannon running along the cockpit's flank, twin engines at the
 * tail, and four wings that fan out like a hand of cards — each a white frame
 * around a dark inset with a white stepped stripe.
 *
 * Fun detail borrowed from S-foil style ships: the wings FOLD back into a
 * slim cruise shape when the guns are stowed, and fan out to the concept
 * art's pose in combat.
 *
 * Convention: nose points down -Z, up is +Y. 1 unit = 1 metre; ~64 m long.
 */

export interface EngineControls {
  /** -1..1 stick/strafe values used to gimbal the nozzles. */
  pitch: number;
  yaw: number;
  roll: number;
  lift: number;
  strafe: number;
}

export interface ShipGuns {
  /** World-space barrel tips, for spawning bolts. */
  muzzles: Object3D[];
  /** 0 = cruise (wings folded, barrels retracted), 1 = combat. */
  setDeploy(t: number): void;
  /** Recoil + muzzle flash on barrel i. */
  fire(i: number): void;
  /** 0..1 barrel heat → glowing muzzle rings. */
  setHeat(h: number): void;
}

/**
 * Six missiles on swing-wing pylons under the upper wings. Like the pylons of
 * an F-14 or Tornado, they pivot as the wings sweep so the missiles always
 * point straight ahead.
 */
export interface MissileRack {
  /** The missile on each pylon, in firing order (alternating sides, inboard first). */
  slots: Object3D[];
  /** A new missile mesh for one in flight (shares geometry and materials). */
  create(): Group;
}

export interface ShipModel {
  root: Group;
  guns: ShipGuns;
  /** Lazarus only. */
  rack?: MissileRack;
  /** Lazarus only: the painted hull, for panels torn off in collisions. */
  hullMaterial?: Material;
  /** Bounding sphere radius used as the ship's shadow-casting proxy. */
  shadowRadius: number;
  /** Everything the reflection camera must not photograph (the ship + plumes). */
  hideFromReflections: Object3D[];
  update(time: number, dt: number, throttle: number, boosting: boolean, controls: EngineControls): void;
  setEnvMap(tex: Texture, intensity?: number): void;
}

// ---------------------------------------------------------------- geometry

interface Section {
  z: number;
  /** half width, half height, corner chamfer, vertical offset */
  a: number;
  b: number;
  c: number;
  y?: number;
}

/**
 * Loft: skin a series of chamfered-rectangle cross-sections into one solid —
 * the bread and butter of hard-surface ship modelling. Non-indexed + per-face
 * normals gives crisp, flat panels that catch the light one facet at a time.
 */
function loft(sections: Section[], vScale = 64): BufferGeometry {
  const ring = (s: Section) => {
    const { a, b, c } = s;
    const y = s.y ?? 0;
    // Counter-clockwise in XY so that, lofted toward +Z, faces point outward.
    return [
      [a, -b + c], [a, b - c], [a - c, b], [-a + c, b],
      [-a, b - c], [-a, -b + c], [-a + c, -b], [a - c, -b],
    ].map(([x, yy]) => [x, yy + y, s.z] as [number, number, number]);
  };
  const rings = sections.map(ring);
  const n = 8;
  const pos: number[] = [];
  const uv: number[] = [];
  const push = (p: number[], u: number, v: number) => {
    pos.push(p[0], p[1], p[2]);
    uv.push(u, v);
  };
  for (let k = 0; k < rings.length - 1; k++) {
    const r0 = rings[k], r1 = rings[k + 1];
    const v0 = r0[0][2] / vScale, v1 = r1[0][2] / vScale;
    for (let j = 0; j < n; j++) {
      const j1 = (j + 1) % n;
      const u0 = j / n, u1 = (j + 1) / n;
      push(r0[j], u0, v0); push(r0[j1], u1, v0); push(r1[j1], u1, v1);
      push(r0[j], u0, v0); push(r1[j1], u1, v1); push(r1[j], u0, v1);
    }
  }
  // End caps (fans)
  const cap = (r: number[][], front: boolean) => {
    const cx = r.reduce((s, p) => s + p[0], 0) / n, cy = r.reduce((s, p) => s + p[1], 0) / n;
    const c = [cx, cy, r[0][2]];
    for (let j = 0; j < n; j++) {
      const a = r[j], b = r[(j + 1) % n];
      if (front) { push(c, 0.5, 0); push(b, 0.5, 0); push(a, 0.5, 0); }
      else { push(c, 0.5, 1); push(a, 0.5, 1); push(b, 0.5, 1); }
    }
  };
  cap(rings[0], true);
  cap(rings[rings.length - 1], false);

  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}

/** Turn a lathe profile (radius, length) into a body of revolution along +Z. */
function lathe(profile: [number, number][], segments = 28) {
  const geo = new LatheGeometry(profile.map(([r, l]) => new Vector2(r, l)), segments);
  geo.rotateX(Math.PI / 2); // lathe axis +Y → +Z
  return geo;
}

/**
 * A wing panel: a long slab with clipped corners. Planform in (span, chord):
 * span runs outboard along +X, chord along +Z (trailing edge aft).
 * UVs are rewritten as (span / length, chord) to drive the wing texture.
 */
function wingGeometry(length: number, rootChord: number, tipChord: number) {
  const rc = rootChord / 2, tc = tipChord / 2;
  const shape = new Shape();
  // Shape Y becomes -Z after the rotation below, so negate chord here.
  const pts: [number, number][] = [
    [0, rc], [length - 3.2, tc + 0.3], [length, tc - 1.4],
    [length, -tc + 0.8], [length - 2.2, -tc], [0, -rc],
  ];
  shape.moveTo(pts[0][0], pts[0][1]);
  for (const [x, y] of pts.slice(1)) shape.lineTo(x, y);
  shape.closePath();
  const thick = 0.55;
  const geo = new ExtrudeGeometry(shape, {
    depth: thick,
    bevelEnabled: true,
    bevelThickness: 0.22,
    bevelSize: 0.22,
    bevelSegments: 1,
  });
  geo.rotateX(-Math.PI / 2); // extrusion → +Y (thickness), shape Y → -Z
  geo.translate(0, -thick / 2, 0);
  const p = geo.getAttribute("position");
  const uv = geo.getAttribute("uv");
  for (let i = 0; i < p.count; i++) {
    uv.setXY(i, p.getX(i) / length, (p.getZ(i) + rc) / (2 * rc));
  }
  geo.computeVertexNormals();
  return geo;
}

function makeFlashTexture(): CanvasTexture {
  const s = 128;
  const c = document.createElement("canvas");
  c.width = c.height = s;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.25, "rgba(255,200,140,0.7)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  return new CanvasTexture(c);
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * A bag of small parts that all share one material, baked into a single
 * mesh. The Lazarus is ~150 little boxes, pipes and fins; as separate meshes
 * that's ~150 draw calls, merged it's a handful, with identical pixels.
 */
class Kit {
  private parts: BufferGeometry[] = [];
  private t = new Object3D();
  /** Add `geo` placed at `pos`, rotated by Euler `rot` (radians, XYZ). */
  add(geo: BufferGeometry, pos: [number, number, number], rot: [number, number, number] = [0, 0, 0]) {
    this.t.position.set(...pos);
    this.t.rotation.set(...rot);
    this.t.updateMatrix();
    this.parts.push(geo.applyMatrix4(this.t.matrix));
    return this;
  }
  /** A rod (cylinder) from a to b. */
  rod(a: [number, number, number], b: [number, number, number], r: number, sides = 8) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    const geo = new CylinderGeometry(r, r, len, sides);
    geo.translate(0, len / 2, 0);
    // Point the cylinder's +Y along (dx, dy, dz).
    this.t.position.set(...a);
    this.t.quaternion.setFromUnitVectors(UP, this.dir.set(dx / len, dy / len, dz / len));
    this.t.updateMatrix();
    this.parts.push(geo.applyMatrix4(this.t.matrix));
    this.t.quaternion.identity();
    return this;
  }
  private dir = new Vector3();
  bake(): BufferGeometry {
    const out = mergeGeometries(this.parts.map((g) => (g.index ? g.toNonIndexed() : g)));
    for (const g of this.parts) g.dispose();
    this.parts.length = 0;
    return out;
  }
  get empty() {
    return this.parts.length === 0;
  }
}
const UP = new Vector3(0, 1, 0);

/**
 * Wing hardware, in the wing's own frame (span +X, chord +Z, leading edge -Z):
 * a raised leading-edge rail, the flap hinge line, root actuators, a tip fin
 * and a few inspection hatches. Built for the starboard wing; mirrored by
 * the same scale.x = -1 as the panel itself.
 */
function wingKit(length: number, rootChord: number, tipChord: number, upper: boolean): BufferGeometry {
  const rc = rootChord / 2, tc = tipChord / 2;
  const k = new Kit();
  const leadZ = (x: number) => -(rc + (tc + 0.3 - rc) * (x / (length - 3.2)));
  const trailZ = (x: number) => rc + (tc - rc) * (x / (length - 2.2));
  // Leading-edge rail, set just behind the edge on the top skin.
  k.rod([1.5, 0.52, leadZ(1.5) + 0.55], [length - 3.6, 0.52, leadZ(length - 3.6) + 0.55], 0.16, 6);
  // Flap hinge line, with fairings every few metres.
  k.rod([2, 0.38, trailZ(2) - 1.3], [length - 3, 0.38, trailZ(length - 3) - 1.3], 0.13, 6);
  for (let x = 4; x < length - 3; x += 5.5) k.add(new BoxGeometry(0.5, 0.32, 1.6), [x, 0.5, trailZ(x) - 1.1]);
  // Root actuators: hydraulic rams from the knuckle into the panel.
  for (const z of [-rc * 0.45, rc * 0.35]) {
    k.rod([0.4, 0.7, z], [6.5, 0.62, z * 0.92], 0.3, 8);
    k.rod([0.4, 0.7, z], [3.4, 0.68, z * 0.96], 0.42, 8);
  }
  // Tip fin: a stubby vertical vane, up on the top wings, down on the bottom.
  const fy = upper ? 1.1 : -1.1;
  k.add(new BoxGeometry(0.22, 1.7, tc * 1.1), [length - 1.6, fy, 0.3]);
  // Inspection hatches, slightly proud of the skin.
  const rand = mulberry32(upper ? 7 : 8);
  for (let i = 0; i < 5; i++) {
    const x = 7 + rand() * (length - 12);
    k.add(new BoxGeometry(1 + rand() * 1.4, 0.07, 0.7 + rand() * 0.8), [x, 0.53, (rand() - 0.5) * tc]);
  }
  return k.bake();
}

// Wing poses, measured off the concept art (degrees swept back from straight out).
const WINGS = [
  // upper pair: nearly perpendicular; lower pair: raked back
  { root: [3.9, 0.9, 1.5], length: 31, rootChord: 9.5, tipChord: 7.4, combat: 24, cruise: 58, dihedral: 3 },
  { root: [3.7, -1.5, 8.5], length: 28, rootChord: 8.6, tipChord: 6.8, combat: 58, cruise: 76, dihedral: -5 },
] as const;

const BLUE = new Color(0.35, 0.62, 1.0);

export function createShipModel(): ShipModel {
  const root = new Group();
  root.name = "ship";
  const mats = createShipMaterials();
  const add = <T extends Object3D>(o: T, parent: Object3D = root) => {
    parent.add(o);
    return o;
  };
  const mesh = (geo: BufferGeometry, mat: Material, parent: Object3D = root) => add(new Mesh(geo, mat), parent);

  // --- Fuselage: chunky faceted cockpit → narrow neck → body → tail
  mesh(
    loft([
      { z: -35.5, a: 0.7, b: 0.8, c: 0.3, y: 0.6 },
      { z: -32.5, a: 2.5, b: 2.0, c: 0.8, y: 0.8 },
      { z: -26, a: 4.2, b: 3.1, c: 1.5, y: 1.2 },
      { z: -18, a: 4.6, b: 3.5, c: 1.6, y: 1.3 },
      { z: -11.5, a: 3.9, b: 2.9, c: 1.3, y: 0.9 },
    ]),
    mats.hull,
  );
  // Dark mechanical neck behind the cockpit, like the concept's exposed frame
  mesh(
    loft([
      { z: -12, a: 3.1, b: 2.4, c: 1.0, y: 0.6 },
      { z: -5, a: 2.7, b: 2.1, c: 0.9, y: 0.4 },
      { z: -1.5, a: 3.0, b: 2.3, c: 0.9, y: 0.3 },
    ]),
    mats.metal,
  );
  mesh(
    loft([
      { z: -2, a: 3.4, b: 2.6, c: 1.0, y: 0.3 },
      { z: 5, a: 4.5, b: 3.0, c: 1.2, y: 0.3 },
      { z: 14, a: 4.3, b: 2.9, c: 1.2, y: 0.1 },
      { z: 22, a: 3.6, b: 2.5, c: 1.0, y: 0 },
      { z: 26.5, a: 3.0, b: 2.1, c: 0.9, y: 0 },
    ]),
    mats.hull,
  );
  // Spine ridge with vents
  const spine = mesh(loft([
    { z: -1, a: 0.6, b: 0.3, c: 0.2, y: 3.2 },
    { z: 3, a: 1.4, b: 0.8, c: 0.4, y: 3.5 },
    { z: 18, a: 1.3, b: 0.8, c: 0.4, y: 3.2 },
    { z: 23, a: 0.8, b: 0.4, c: 0.2, y: 2.6 },
  ]), mats.hull);
  spine.name = "spine";

  // Greebles: the little boxes that make a model read as a machine. All the
  // small static parts go into two kits (metal, paint), baked at the end.
  const metalKit = new Kit();
  const hullKit = new Kit();
  const greebleRand = mulberry32(11);
  for (let i = 0; i < 22; i++) {
    const z = -11 + greebleRand() * 10;
    const side = greebleRand() < 0.5 ? -1 : 1;
    const geo = new BoxGeometry(0.5 + greebleRand() * 1.4, 0.4 + greebleRand() * 0.9, 0.6 + greebleRand() * 2.2);
    const kit = greebleRand() < 0.7 ? metalKit : hullKit;
    const top = greebleRand() < 0.5;
    kit.add(geo, [top ? (greebleRand() - 0.5) * 3.4 : side * 2.9, top ? 2.6 : 0.4 + (greebleRand() - 0.5) * 2.4, z]);
  }
  for (let i = 0; i < 4; i++) metalKit.add(new BoxGeometry(1.8, 0.2, 0.5), [0, 4.3, 6 + i * 1.6]);

  // Conduits: bundles of pipe running down the exposed neck, clamped.
  for (const side of [-1, 1]) {
    for (const [y, r] of [[0.15, 0.22], [0.7, 0.17], [-0.4, 0.14]] as const) {
      metalKit.rod([side * 2.95, y, -11.2], [side * 2.85, y, -2.2], r, 7);
    }
    for (let z = -10.5; z < -2; z += 2.1) metalKit.add(new BoxGeometry(0.35, 1.7, 0.28), [side * 3.0, 0.15, z]);
  }
  // Sensor dish on a short mast behind the canopy, tipped forward-up.
  metalKit.rod([0, 2.6, -9.6], [0, 3.9, -9.8], 0.14, 6);
  const dish = new LatheGeometry([new Vector2(0.05, 0), new Vector2(0.55, 0.12), new Vector2(0.95, 0.38), new Vector2(1.0, 0.42)], 18);
  metalKit.add(dish, [0, 3.9, -9.8], [-0.6, 0, 0]);
  // Comms masts on the spine: a tall whip and a short blade.
  metalKit.rod([0.55, 4.1, 14], [0.75, 7.6, 15.2], 0.07, 5);
  metalKit.rod([-0.5, 4.1, 10], [-0.6, 5.7, 10.8], 0.05, 5);
  metalKit.add(new BoxGeometry(0.12, 1.1, 1.6), [0, 4.7, 19.2], [0.35, 0, 0]);
  // Reaction-control quads: little nozzle clusters at the nose and tail corners.
  const rcs = (x: number, y: number, z: number, side: number, aft: boolean) => {
    metalKit.add(new BoxGeometry(0.7, 0.9, 1.1), [x, y, z]);
    metalKit.rod([x + side * 0.3, y, z], [x + side * 0.75, y, z], 0.14, 6); // out
    metalKit.rod([x, y + 0.4, z], [x, y + 0.85, z], 0.14, 6); // up
    metalKit.rod([x, y - 0.4, z], [x, y - 0.85, z], 0.14, 6); // down
    metalKit.rod([x, y, z + (aft ? 0.5 : -0.5)], [x, y, z + (aft ? 0.95 : -0.95)], 0.14, 6); // fore/aft
  };
  for (const side of [-1, 1]) {
    rcs(side * 3.7, 1.3, -27.5, side, false);
    rcs(side * 6.35, 1.4, 22.4, side, true);
  }

  // --- Canopy: dark smoked glass, a faceted gem on top of the nose
  mesh(
    loft([
      { z: -31.6, a: 0.45, b: 0.3, c: 0.15, y: 2.85 },
      { z: -28, a: 2.2, b: 1.1, c: 0.9, y: 3.9 },
      { z: -23, a: 3.0, b: 1.5, c: 1.2, y: 4.55 },
      { z: -18, a: 2.8, b: 1.5, c: 1.2, y: 4.75 },
      { z: -15, a: 1.6, b: 1.0, c: 0.7, y: 4.3 },
      { z: -13.4, a: 0.6, b: 0.4, c: 0.2, y: 3.9 },
    ]),
    mats.glass,
  );
  // White canopy frame: centre ridge + two hoops
  const ridge = mesh(new BoxGeometry(0.35, 0.3, 17), mats.hull);
  ridge.position.set(0, 6.0, -22.5);
  ridge.rotation.x = -0.04;
  for (const z of [-25, -19.5]) {
    const hoop = mesh(new BoxGeometry(6.4, 0.35, 0.45), mats.hull);
    hoop.position.set(0, 5.75, z);
  }
  // Nose prongs (sensor antennae)
  for (const [x, len] of [[-0.6, 3.6], [0.55, 5]] as const) {
    const prong = mesh(new CylinderGeometry(0.08, 0.14, len, 6), mats.metal);
    prong.rotation.x = Math.PI / 2;
    prong.position.set(x, 1.8, -35.2 - len / 2);
  }

  // --- Engines: twin bodies of revolution with banded casings
  const enginePts: [number, number][] = [
    [0, 0], [1.3, 0.3], [2.3, 1.1], [2.85, 2.6], [3.1, 4.8], [3.15, 14], [3.05, 18.5], [2.7, 21.2], [2.55, 22],
  ];
  const nozzles: Group[] = [];
  const plumes: ReturnType<typeof createExhaust>[] = [];
  for (const side of [-1, 1]) {
    const eng = mesh(lathe(enginePts), mats.hull);
    eng.position.set(side * 3.9, -1.3, 3);
    for (const z of [9, 15.5]) metalKit.add(new TorusGeometry(3.14, 0.22, 6, 28), [side * 3.9, -1.3, 3 + z]);
    // Heat-sink fins between the bands, on the outboard half only (the
    // inboard half is buried in the fuselage).
    for (const deg of [-75, -40, -5, 30, 65, 100]) {
      const a = (deg * Math.PI) / 180;
      const ox = Math.cos(a) * side, oy = Math.sin(a);
      metalKit.add(new BoxGeometry(0.16, 0.6, 4.6), [side * 3.9 + ox * 3.35, -1.3 + oy * 3.35, 15.2], [0, 0, Math.atan2(oy, ox) - Math.PI / 2]);
    }
    // Gimballed nozzle assembly: bell, glowing throat, plume
    const nozzle = add(new Group());
    nozzle.position.set(side * 3.9, -1.3, 25);
    nozzles.push(nozzle);
    const bellGeo = new CylinderGeometry(1.9, 2.5, 3.6, 24, 1, true);
    bellGeo.rotateX(Math.PI / 2);
    bellGeo.translate(0, 0, 1.8);
    mesh(bellGeo, mats.metal, nozzle).material = mats.metal;
    const bellInner = mesh(bellGeo, new MeshBasicMaterial({ color: new Color(0.03, 0.05, 0.09), side: DoubleSide }), nozzle);
    bellInner.scale.setScalar(0.96);
    const throat = mesh(new CircleGeometry(1.85, 24), new MeshBasicMaterial({ color: BLUE.clone().multiplyScalar(5) }), nozzle);
    throat.position.z = 0.5;
    const lip = mesh(new TorusGeometry(2.45, 0.16, 6, 28), new MeshBasicMaterial({ color: BLUE.clone().multiplyScalar(2.2) }), nozzle);
    lip.position.z = 3.6;
    const plume = createExhaust(2.2);
    plume.mesh.position.z = 3.4;
    nozzle.add(plume.mesh);
    plumes.push(plume);
  }
  // Engine block bridging the nacelles
  const block = mesh(new BoxGeometry(12.5, 4.6, 5), mats.metal);
  block.position.set(0, -0.6, 23.5);
  for (let i = 0; i < 10; i++) {
    const geo = new BoxGeometry(0.6 + greebleRand() * 1.6, 0.4 + greebleRand() * 1, 0.5 + greebleRand() * 1.5);
    metalKit.add(geo, [(greebleRand() - 0.5) * 11, -0.6 + (greebleRand() - 0.5) * 4.6, 26 + greebleRand() * 0.6]);
  }
  const engineLight = add(new PointLight(BLUE, 0, 160, 2));
  engineLight.position.set(0, -1, 36);

  // --- Wings: four fanned panels on hinges
  const wings: { hinge: Group; side: number; spec: (typeof WINGS)[number] }[] = [];
  for (const spec of WINGS) {
    const geo = wingGeometry(spec.length, spec.rootChord, spec.tipChord);
    const kitGeo = wingKit(spec.length, spec.rootChord, spec.tipChord, spec === WINGS[0]);
    for (const side of [-1, 1]) {
      const hinge = add(new Group());
      hinge.position.set(side * spec.root[0], spec.root[1], spec.root[2]);
      hinge.rotation.z = side * (spec.dihedral * Math.PI) / 180;
      const w = mesh(geo, mats.wing, hinge);
      w.scale.x = side; // mirror for the port side (three flips the winding for us)
      mesh(kitGeo, mats.metal, hinge).scale.x = side;
      // Hinge knuckle
      const knuckle = mesh(new CylinderGeometry(1.1, 1.1, 2.2, 10), mats.metal, hinge);
      knuckle.position.set(side * 0.6, 0, 0);
      // Wingtip nav light: red to port, green to starboard
      const navColor = side < 0 ? new Color(7, 0.25, 0.2) : new Color(0.2, 6, 0.5);
      const nav = mesh(new BoxGeometry(0.6, 0.6, 0.9), new MeshBasicMaterial({ color: navColor }), hinge);
      nav.position.set(side * (spec.length - 0.4), 0, spec.tipChord / 2 - 1.8);
      wings.push({ hinge, side, spec });
    }
  }

  // --- Missile pylons under the upper wings: three a side.
  const pivots: { pivot: Group; hinge: Group }[] = [];
  const bySide: Object3D[][] = [[], []];
  for (const w of wings) {
    if (w.spec !== WINGS[0]) continue;
    for (const span of [9.5, 15, 20.5]) {
      const pivot = add(new Group(), w.hinge);
      pivot.position.set(w.side * span, -0.5, 0.8);
      const pylon = mesh(new BoxGeometry(0.24, 0.62, 3.2), mats.metal, pivot);
      pylon.position.y = -0.3;
      const missile = add(createMissileMesh(mats.hull, mats.metal), pivot);
      missile.position.y = -0.98;
      pivots.push({ pivot, hinge: w.hinge });
      bySide[w.side < 0 ? 0 : 1].push(missile);
    }
  }
  const rack: MissileRack = {
    slots: [0, 1, 2].flatMap((i) => [bySide[0][i], bySide[1][i]]),
    create: () => createMissileMesh(mats.hull, mats.metal),
  };

  // --- Cannons along the cockpit flanks (the concept shows one firing from
  // the right; we mount a twin on the left so shots can alternate).
  const heatMat = new MeshBasicMaterial({ color: new Color(1, 0.3, 0.1) });
  const flashTex = makeFlashTexture();
  const guns: { barrel: Group; muzzle: Object3D; flash: Sprite; recoil: number }[] = [];
  for (const side of [-1, 1]) {
    const housing = mesh(new BoxGeometry(1.5, 1.7, 13), mats.metal);
    housing.position.set(side * 4.85, 0.7, -17);
    const cap = mesh(new BoxGeometry(1.7, 0.4, 9), mats.hull);
    cap.position.set(side * 4.9, 1.7, -17.5);
    const barrel = add(new Group());
    barrel.position.set(side * 4.85, 0.9, -23);
    const tubeGeo = new CylinderGeometry(0.3, 0.38, 18, 10);
    tubeGeo.rotateX(Math.PI / 2);
    tubeGeo.translate(0, 0, -9);
    mesh(tubeGeo, mats.metal, barrel);
    const brake = mesh(new CylinderGeometry(0.5, 0.5, 1.6, 10), mats.metal, barrel);
    brake.rotation.x = Math.PI / 2;
    brake.position.z = -17.6;
    const ring = mesh(new TorusGeometry(0.42, 0.12, 6, 14), heatMat, barrel);
    ring.position.z = -18.45;
    const muzzle = add(new Object3D(), barrel);
    muzzle.position.z = -18.8;
    const flash = new Sprite(
      new SpriteMaterial({
        map: flashTex,
        color: new Color(1, 0.45, 0.2).multiplyScalar(6),
        blending: AdditiveBlending,
        depthWrite: false,
        transparent: true,
      }),
    );
    flash.visible = false;
    muzzle.add(flash);
    guns.push({ barrel, muzzle, flash, recoil: 0 });
  }

  // --- Lights: strobe on the spine, cockpit glow
  const strobe = mesh(new BoxGeometry(0.5, 0.5, 0.5), new MeshBasicMaterial({ color: new Color(9, 9, 9) }));
  strobe.position.set(0, 4.5, 20);
  // Red anti-collision beacons: whip-antenna tip and belly, out of phase with the strobe.
  const beaconMat = new MeshBasicMaterial({ color: new Color(8, 0.35, 0.2) });
  const beaconGeo = new BoxGeometry(0.34, 0.34, 0.34);
  const beacons = [mesh(beaconGeo, beaconMat), mesh(beaconGeo, beaconMat)];
  beacons[0].position.set(0.75, 7.7, 15.2);
  beacons[1].position.set(0, -3.05, 6);

  mesh(metalKit.bake(), mats.metal).name = "detail-metal";
  mesh(hullKit.bake(), mats.hull).name = "detail-hull";

  let deploy = 1;
  const coolColor = new Color(0.15, 0.04, 0.02);
  const hotColor = new Color(6, 1.6, 0.4);
  const shaded: MeshPhysicalMaterial[] = [mats.hull, mats.wing, mats.metal, mats.glass];

  const shipGuns: ShipGuns = {
    muzzles: guns.map((g) => g.muzzle),
    setDeploy(t) {
      deploy = t;
    },
    fire(i) {
      const g = guns[i % guns.length];
      g.recoil = 1;
      g.flash.visible = true;
    },
    setHeat(h) {
      heatMat.color.copy(coolColor).lerp(hotColor, Math.min(1, h * 1.2));
    },
  };

  return {
    root,
    guns: shipGuns,
    rack,
    hullMaterial: mats.hull,
    shadowRadius: 15,
    hideFromReflections: [root],
    setEnvMap(tex, intensity = 1) {
      for (const m of shaded) {
        m.envMap = tex;
        m.envMapIntensity = m === mats.glass ? 2.4 * intensity : intensity;
        m.needsUpdate = true;
      }
    },
    update(time, dt, throttle, boosting, c) {
      // Wings: fan out (combat) or fold back (cruise). The lower pair lags the
      // upper a little so the motion reads as mechanical, not a morph. Turning
      // splays the outer-side wings a touch, like air-brakes.
      for (const w of wings) {
        const lag = w.spec === WINGS[0] ? smooth(0, 0.8, deploy) : smooth(0.2, 1, deploy);
        const sweep = lerp(w.spec.cruise, w.spec.combat, lag) + w.side * c.yaw * 4;
        w.hinge.rotation.y = (-w.side * sweep * Math.PI) / 180;
      }

      // Swing pylons: cancel the wing's sweep so missiles stay aligned with the hull.
      for (const p of pivots) p.pivot.quaternion.copy(p.hinge.quaternion).invert();

      // Thrust vectoring: nozzles gimbal with the stick.
      const k = 1 - Math.exp(-8 * dt);
      nozzles.forEach((n, i) => {
        const side = i === 0 ? -1 : 1;
        const tx = c.pitch * 0.14 + c.lift * 0.1 + side * c.roll * 0.08;
        const ty = -c.yaw * 0.14 + c.strafe * 0.1;
        n.rotation.x += (tx - n.rotation.x) * k;
        n.rotation.y += (ty - n.rotation.y) * k;
      });

      // Barrels telescope out after the wings are open; recoil kicks them back.
      for (const g of guns) {
        g.recoil = Math.max(0, g.recoil - dt * 9);
        g.barrel.scale.z = 0.62 + 0.38 * smooth(0.5, 1, deploy);
        g.barrel.position.z = -23 + g.recoil * 1.6;
        g.flash.visible = g.recoil > 0.55;
        g.flash.scale.setScalar(4 + Math.random() * 3);
        g.flash.material.rotation = Math.random() * Math.PI;
      }

      const power = Math.min(1.6, 0.12 + throttle * (boosting ? 1.4 : 0.9));
      for (const p of plumes) p.update(time, power, boosting);
      engineLight.intensity = 600 + power * 2600;
      strobe.visible = time % 1.5 < 0.08;
      const b = (time + 0.75) % 1.5;
      beaconMat.color.setRGB(8, 0.35, 0.2).multiplyScalar(b < 0.35 ? Math.sin((b / 0.35) * Math.PI) : 0.04);
    },
  };
}
