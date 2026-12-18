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
  type Material,
  type MeshPhysicalMaterial,
  type Texture,
} from "three";
import { mulberry32 } from "../engine/noise";
import { createShipMaterials } from "./hullMaterial";
import { createExhaust } from "./exhaust";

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

export interface ShipModel {
  root: Group;
  guns: ShipGuns;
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

  // Greebles: the little boxes that make a model read as a machine
  const greebleRand = mulberry32(11);
  for (let i = 0; i < 22; i++) {
    const z = -11 + greebleRand() * 10;
    const side = greebleRand() < 0.5 ? -1 : 1;
    const g = mesh(new BoxGeometry(0.5 + greebleRand() * 1.4, 0.4 + greebleRand() * 0.9, 0.6 + greebleRand() * 2.2), greebleRand() < 0.7 ? mats.metal : mats.hull);
    const top = greebleRand() < 0.5;
    g.position.set(top ? (greebleRand() - 0.5) * 3.4 : side * 2.9, top ? 2.6 : 0.4 + (greebleRand() - 0.5) * 2.4, z);
  }
  for (let i = 0; i < 4; i++) {
    const vent = mesh(new BoxGeometry(1.8, 0.2, 0.5), mats.metal);
    vent.position.set(0, 4.3, 6 + i * 1.6);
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
    for (const z of [9, 15.5]) {
      const band = mesh(new TorusGeometry(3.14, 0.22, 6, 28), mats.metal, eng);
      band.position.z = z;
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
    const g = mesh(new BoxGeometry(0.6 + greebleRand() * 1.6, 0.4 + greebleRand() * 1, 0.5 + greebleRand() * 1.5), mats.metal);
    g.position.set((greebleRand() - 0.5) * 11, -0.6 + (greebleRand() - 0.5) * 4.6, 26 + greebleRand() * 0.6);
  }
  const engineLight = add(new PointLight(BLUE, 0, 160, 2));
  engineLight.position.set(0, -1, 36);

  // --- Wings: four fanned panels on hinges
  const wings: { hinge: Group; side: number; spec: (typeof WINGS)[number] }[] = [];
  for (const spec of WINGS) {
    const geo = wingGeometry(spec.length, spec.rootChord, spec.tipChord);
    for (const side of [-1, 1]) {
      const hinge = add(new Group());
      hinge.position.set(side * spec.root[0], spec.root[1], spec.root[2]);
      hinge.rotation.z = side * (spec.dihedral * Math.PI) / 180;
      const w = mesh(geo, mats.wing, hinge);
      w.scale.x = side; // mirror for the port side (three flips the winding for us)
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
    },
  };
}
