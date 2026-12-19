import {
  MixOperation,
  BackSide,
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PointLight,
  Shape,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  Vector2,
  type Material,
  type MeshPhysicalMaterial,
  type Texture,
} from "three";
import { mulberry32 } from "../engine/noise";
import { Kit, lathe, lerp, loft, makeFlashTexture, smooth } from "./parts";
import { createShipMaterials } from "./hullMaterial";
import { createExhaust } from "./exhaust";
import { createMissileMesh } from "./missileMesh";
import { createTurret, type Turret } from "./turret";
import { createBellyHardware, type BellyHardware } from "./gear";
import { createSuit, seatedPose, type Suit } from "../eva/suit";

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
  /** The missile in each cell, in firing order (alternating sides, inboard first). */
  slots: Object3D[];
  /** A new missile mesh for one in flight (shares geometry and materials). */
  create(): Group;
  /** Command a cell's bay doors open or shut. */
  setDoor(slot: number, open: boolean): void;
  /** How far a cell's doors are open, 0..1. */
  door(slot: number): number;
}

export interface ShipModel {
  root: Group;
  guns: ShipGuns;
  /** Lazarus only. */
  rack?: MissileRack;
  /** Lazarus only: the painted hull, for panels torn off in collisions. */
  hullMaterial?: Material;
  /** Lazarus only: dorsal and ventral gun turrets. */
  turrets?: Turret[];
  /** Lazarus only: landing legs and the boarding ramp. */
  belly?: BellyHardware;
  /** Lazarus only: first person from the pilot's seat. Swaps the low-detail deck seen from outside for the canopy seen from inside. */
  flightDeck?(on: boolean): void;
  /** Lazarus only: the pilot (sits in the cockpit until they go outside). */
  crew?: Suit;
  /** Lazarus only: put the pilot back in the seat (after an EVA). */
  seatCrew?(): void;
  /** Bounding sphere radius used as the ship's shadow-casting proxy. */
  shadowRadius: number;
  /** Everything the reflection camera must not photograph (the ship + plumes). */
  hideFromReflections: Object3D[];
  update(time: number, dt: number, throttle: number, boosting: boolean, controls: EngineControls): void;
  setEnvMap(tex: Texture, intensity?: number): void;
}

// ---------------------------------------------------------------- geometry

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
/** The hull is modelled at 1:1 and built 20 % larger (64 m → 77 m long). */
export const SHIP_SCALE = 1.2;

/** Instrument displays: a dark glass panel with glowing cyan graphics. */
function cockpitScreens(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#03070c";
  g.fillRect(0, 0, 512, 128);
  g.strokeStyle = "rgba(90,200,255,0.9)";
  g.fillStyle = "rgba(90,200,255,0.9)";
  g.lineWidth = 2;
  for (let k = 0; k < 4; k++) {
    const x = 8 + k * 126;
    g.strokeRect(x, 8, 116, 112);
    g.beginPath();
    if (k === 0) g.arc(x + 58, 64, 40, 0, Math.PI * 2);
    else if (k === 1) for (let i = 0; i < 9; i++) g.fillRect(x + 10 + i * 11, 110 - (20 + ((i * 37) % 70)), 7, 20 + ((i * 37) % 70));
    else if (k === 2) {
      g.moveTo(x + 6, 64);
      for (let i = 0; i < 104; i += 4) g.lineTo(x + 6 + i, 64 + Math.sin(i * 0.15) * 30);
    } else for (let i = 0; i < 6; i++) g.fillRect(x + 10, 18 + i * 16, 40 + ((i * 53) % 60), 8);
    g.stroke();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

export function createShipModel(): ShipModel {
  const root = new Group();
  root.name = "ship";
  // Everything below is modelled in the hull frame and scaled up as one.
  const hullGroup = new Group();
  hullGroup.scale.setScalar(SHIP_SCALE);
  root.add(hullGroup);
  const mats = createShipMaterials();
  const add = <T extends Object3D>(o: T, parent: Object3D = hullGroup) => {
    parent.add(o);
    return o;
  };
  const mesh = (geo: BufferGeometry, mat: Material, parent: Object3D = hullGroup) => add(new Mesh(geo, mat), parent);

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
  const canopy = mesh(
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
  // Canopy frame: slim dark struts that follow the glass (a centre spine and
  // two hoops traced along the octagonal section), so the pilot shows between them.
  const lip = 0.07;
  // The spine starts behind the pilot's head: ahead of it, it would run down the middle of their view.
  const ridgePts: [number, number, number][] = [[0, 6.14, -22.2], [0, 6.3, -18], [0, 5.35, -15], [0, 4.35, -13.6]];
  for (let i = 1; i < ridgePts.length; i++) metalKit.rod(ridgePts[i - 1], ridgePts[i], 0.09, 6);
  for (const h of [{ z: -25, a: 2.68, b: 1.34, c: 1.08, y: 4.29 }, { z: -19.5, a: 2.86, b: 1.5, c: 1.2, y: 4.69 }]) {
    const { a, b, c, y, z } = h;
    const pts: [number, number, number][] = [[-a - lip, y, z], [-a - lip, y + b - c, z], [-a + c, y + b + lip, z], [a - c, y + b + lip, z], [a + lip, y + b - c, z], [a + lip, y, z]];
    for (let i = 1; i < pts.length; i++) metalKit.rod(pts[i - 1], pts[i], 0.09, 6);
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

  // --- Missile cells under the upper wings: three a side. Each is an
  // enclosed launch cell on a swing pylon with clamshell doors underneath:
  // on the trigger they swing open, the ejector kicks the missile down
  // through the gap, and they shut again behind it.
  const pivots: { pivot: Group; hinge: Group }[] = [];
  const bySide: Object3D[][] = [[], []];
  const cellDoors: { left: Group; right: Group; open: number; target: number }[][] = [[], []];
  const cellGeo = (() => {
    const k = new Kit();
    k.add(new BoxGeometry(1.9, 0.14, 7.6), [0, -0.38, 0]); // roof
    for (const x of [-0.92, 0.92]) k.add(new BoxGeometry(0.12, 1.62, 7.6), [x, -1.12, 0]); // walls
    k.add(new BoxGeometry(1.9, 1.7, 0.12), [0, -1.12, 3.8]); // aft bulkhead
    // Faceted nose fairing in front of the cell.
    k.add(loft([
      { z: -5.2, a: 0.2, b: 0.2, c: 0.08, y: -1.0 },
      { z: -3.8, a: 0.98, b: 0.86, c: 0.3, y: -1.12 },
    ]), [0, 0, 0]);
    return k.bake();
  })();
  const cellInner = (() => {
    const k = new Kit();
    k.add(new BoxGeometry(1.7, 0.04, 7.4), [0, -0.47, 0]);
    for (const x of [-0.85, 0.85]) k.add(new BoxGeometry(0.03, 1.5, 7.4), [x, -1.12, 0]);
    for (let z = -3; z <= 3; z += 1.5) k.add(new BoxGeometry(1.7, 0.1, 0.08), [0, -0.52, z]); // frames
    k.add(new BoxGeometry(0.18, 0.22, 6.4), [0, -0.6, 0]); // launch rail
    return k.bake();
  })();
  const doorGeo = new BoxGeometry(0.92, 0.1, 7.5);
  doorGeo.translate(0.46, 0, 0);
  for (const w of wings) {
    if (w.spec !== WINGS[0]) continue;
    for (const span of [9.5, 15, 20.5]) {
      const pivot = add(new Group(), w.hinge);
      pivot.position.set(w.side * span, -0.5, 0.8);
      const pylon = mesh(new BoxGeometry(0.3, 0.5, 3.6), mats.metal, pivot);
      pylon.position.y = -0.1;
      mesh(cellGeo, mats.hull, pivot);
      mesh(cellInner, mats.metal, pivot);
      const left = add(new Group(), pivot);
      left.position.set(-0.94, -1.98, 0);
      mesh(doorGeo, mats.hull, left);
      const right = add(new Group(), pivot);
      right.position.set(0.94, -1.98, 0);
      mesh(doorGeo, mats.hull, right).scale.x = -1;
      const missile = add(createMissileMesh(mats.hull, mats.metal), pivot);
      missile.position.y = -1.18;
      pivots.push({ pivot, hinge: w.hinge });
      bySide[w.side < 0 ? 0 : 1].push(missile);
      cellDoors[w.side < 0 ? 0 : 1].push({ left, right, open: 0, target: 0 });
    }
  }
  const doors = [0, 1, 2].flatMap((i) => [cellDoors[0][i], cellDoors[1][i]]);
  const rack: MissileRack = {
    slots: [0, 1, 2].flatMap((i) => [bySide[0][i], bySide[1][i]]),
    create: () => {
      const m = createMissileMesh(mats.hull, mats.metal);
      m.scale.setScalar(SHIP_SCALE);
      return m;
    },
    setDoor(slot, open) {
      doors[slot].target = open ? 1 : 0;
    },
    door: (slot) => doors[slot].open,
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

  // --- Turrets: a dorsal twin on a raised pedestal behind the canopy (high
  // enough to fire over it), and a ventral twin slung under the nose.
  const turrets = [createTurret("dorsal", mats, flashTex), createTurret("ventral", mats, flashTex)];
  turrets[0].root.position.set(0, 3.1, 0.6);
  turrets[1].root.position.set(0, -2.1, -16);
  hullGroup.add(turrets[0].root, turrets[1].root);

  // --- Landing legs and the boarding ramp.
  const belly = createBellyHardware(mats, SHIP_SCALE);
  hullGroup.add(belly.group);

  // --- Cockpit: seat, consoles and the pilot, seen through the canopy.
  const SEAT = { y: 4.62, z: -22.4 };
  const seatKit = new Kit();
  seatKit.add(new BoxGeometry(0.75, 0.16, 0.7), [0, SEAT.y, SEAT.z]);
  seatKit.add(new BoxGeometry(0.75, 0.95, 0.16), [0, SEAT.y + 0.5, SEAT.z + 0.38], [0.18, 0, 0]);
  seatKit.add(new BoxGeometry(0.4, 0.3, 0.14), [0, SEAT.y + 1.08, SEAT.z + 0.52], [0.18, 0, 0]);
  for (const side of [-1, 1]) {
    seatKit.add(new BoxGeometry(0.12, 0.12, 0.6), [side * 0.42, SEAT.y + 0.32, SEAT.z]);
    seatKit.add(new BoxGeometry(0.55, 0.5, 1.4), [side * 1.05, SEAT.y + 0.05, SEAT.z - 0.3], [0, 0, side * 0.3]); // side console
  }
  // Main panel: low and raked back toward the pilot, so it sits under the view out of the canopy.
  const PANEL = { y: SEAT.y + 0.1, z: SEAT.z - 1.45, tilt: -0.9 };
  seatKit.add(new BoxGeometry(2.1, 0.55, 0.5), [0, PANEL.y, PANEL.z], [PANEL.tilt, 0, 0]);
  // The outside view's stand-in for the flight deck (first person swaps in ship/cockpit.ts).
  const simpleCockpit = add(new Group());
  simpleCockpit.name = "simple-cockpit";
  mesh(seatKit.bake(), mats.metal, simpleCockpit);
  const screenMat = new MeshBasicMaterial({ map: cockpitScreens(), color: new Color(1.6, 1.6, 1.6) });
  const screens = mesh(new BoxGeometry(1.8, 0.4, 0.01), screenMat, simpleCockpit);
  // On the panel's face (its +Z normal, tipped up toward the pilot).
  screens.position.set(0, PANEL.y + 0.26 * Math.sin(-PANEL.tilt), PANEL.z + 0.26 * Math.cos(PANEL.tilt));
  screens.rotation.x = PANEL.tilt;
  for (const side of [-1, 1]) {
    const side_ = mesh(new BoxGeometry(0.4, 0.01, 0.5), screenMat, simpleCockpit);
    side_.position.set(side * 1.02, SEAT.y + 0.33, SEAT.z - 0.35);
    side_.rotation.z = side * 0.3;
  }
  const crew = createSuit();
  const seatCrew = () => {
    seatedPose(crew);
    root.add(crew.root);
    crew.root.position.set(0, SEAT.y * SHIP_SCALE + 0.1 - crew.dims.pelvis, SEAT.z * SHIP_SCALE + 0.02);
    crew.root.rotation.set(0, 0, 0);
    crew.setLamps(0);
  };
  seatCrew();

  // --- Lights: strobe on the spine, cockpit glow
  const strobe = mesh(new BoxGeometry(0.5, 0.5, 0.5), new MeshBasicMaterial({ color: new Color(9, 9, 9) }));
  strobe.position.set(0, 4.5, 20);
  // Red anti-collision beacons: whip-antenna tip and belly, out of phase with the strobe.
  const beaconMat = new MeshBasicMaterial({ color: new Color(8, 0.35, 0.2) });
  const beaconGeo = new BoxGeometry(0.34, 0.34, 0.34);
  const beacons = [mesh(beaconGeo, beaconMat), mesh(beaconGeo, beaconMat)];
  beacons[0].position.set(0.75, 7.7, 15.2);
  beacons[1].position.set(0, -2.95, 13);

  mesh(metalKit.bake(), mats.metal).name = "detail-metal";
  mesh(hullKit.bake(), mats.hull).name = "detail-hull";

  let deploy = 1;
  const coolColor = new Color(0.15, 0.04, 0.02);
  const hotColor = new Color(6, 1.6, 0.4);
  const shaded: MeshPhysicalMaterial[] = [mats.hull, mats.wing, mats.metal, mats.glass];
  // See-through canopy: smoked, so the pilot and the lit consoles show.
  mats.glass.transparent = true;
  mats.glass.opacity = 0.55;
  mats.glass.depthWrite = false;
  // From the pilot's seat the canopy is seen from inside, where one-sided glass draws nothing and
  // the deck looks open to space. An inner face: the same reflections, far less smoke, so the
  // view out stays clear but you can tell you are under glass. Unlit (it fills the screen, so a
  // physical shader here costs milliseconds), its reflections from the environment map.
  const innerGlass = new MeshBasicMaterial({ color: 0x2a3440, transparent: true, opacity: 0.16, side: BackSide, depthWrite: false, combine: MixOperation, reflectivity: 0.5 });
  const canopyInner = mesh(canopy.geometry, innerGlass);
  canopyInner.visible = false;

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
    turrets,
    belly,
    crew,
    seatCrew,
    flightDeck(on) {
      simpleCockpit.visible = !on;
      canopyInner.visible = on;
    },
    shadowRadius: 15 * SHIP_SCALE,
    hideFromReflections: [root],
    setEnvMap(tex, intensity = 1) {
      crew.setEnvMap(tex);
      innerGlass.envMap = tex;
      innerGlass.needsUpdate = true;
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
      // Bay doors: ~0.3 s to swing open, a touch slower to shut.
      for (const d of doors) {
        d.open += Math.sign(d.target - d.open) * Math.min(Math.abs(d.target - d.open), dt * (d.target > d.open ? 3.4 : 2.4));
        const a = smooth(0, 1, d.open) * 1.9;
        d.left.rotation.z = -a;
        d.right.rotation.z = a;
      }
      for (const t of turrets) t.update(dt);
      belly.update(dt);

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
