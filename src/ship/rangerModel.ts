import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  PointLight,
  Shape,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  type MeshPhysicalMaterial,
  type Texture,
} from "three";
import { mulberry32 } from "../engine/noise";
import { createExhaust } from "./exhaust";
import { weathered } from "./hullMaterial";
import type { EngineControls, ShipGuns, ShipModel } from "./shipModel";

/**
 * The Ranger: a docking/landing craft modelled from the arrowhead concept
 * (image 4). Read from the art:
 *  - a long arrowhead body, pale blue-grey, whose outer edges fold DOWN like a
 *    skirt (you see them as darker bevels from above);
 *  - the rear splits into two long "legs" (with big 96 markings) either side
 *    of a narrow central tail;
 *  - two chunky engine pods sit on the wing roots — grey on top with a yellow
 *    band, dark aft halves with grilles and red lights;
 *  - yellow trim lines along the spine and the nose;
 *  - warm orange-pink exhaust.
 * Added for gameplay: a docking collar on the nose, four landing legs,
 * 24 RCS nozzles that puff when the flight computer fires them, and ventral
 * hover jets.
 *
 * Nose points -Z, up +Y, 1 unit = 1 m. ~49 m long, ~28 m span.
 */

const HALF_PLAN: [number, number][] = [
  [0, -24],
  [1.5, -20],
  [3.3, -12],
  [6.6, -2],
  [10.2, 6],
  [13, 12],
  [14, 16],
  [13.7, 21.5],
  [11.8, 24],
  [9.4, 22.6],
  [8.8, 14],
  [6.6, 10.6],
  [3.8, 11],
  [3.1, 23],
  [0, 24.6],
];

function planShape() {
  const pts = [...HALF_PLAN, ...HALF_PLAN.slice(1, -1).reverse().map(([x, z]) => [-x, z] as [number, number])];
  const shape = new Shape();
  // Shape is drawn in (x, -z) so that after rotateX(-π/2) it lands on the XZ plane correctly.
  pts.forEach(([x, z], i) => (i ? shape.lineTo(x, -z) : shape.moveTo(x, -z)));
  shape.closePath();
  return shape;
}

/** Re-map UVs to plan coordinates: u across [-15, 15], v along [-25, 25]. */
function planUV(geo: BufferGeometry) {
  const pos = geo.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = (pos.getX(i) + 15) / 30;
    uv[i * 2 + 1] = 1 - (pos.getZ(i) + 25) / 50;
  }
  geo.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  return geo;
}

/** Top plating: panel grid, darker service panels, yellow trims and the 96s. */
function planTexture(): Texture {
  const rand = mulberry32(96);
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 1707; // 30 × 50 m at the same pixel density
  const g = c.getContext("2d")!;
  const X = (x: number) => ((x + 15) / 30) * c.width;
  const Z = (z: number) => ((z + 25) / 50) * c.height;
  g.fillStyle = "#b4bcc5";
  g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 160; i++) {
    const l = 160 + rand() * 40;
    g.fillStyle = `rgb(${l},${l + 6},${l + 13})`;
    const x = Math.floor(rand() * 16) * 64;
    const y = Math.floor(rand() * 40) * 42;
    g.fillRect(x, y, 64 * (1 + Math.floor(rand() * 2)), 42 * (1 + Math.floor(rand() * 2)));
  }
  g.strokeStyle = "rgba(50,56,64,0.6)";
  g.lineWidth = 1.5;
  for (let x = 0; x <= c.width; x += 64) g.strokeRect(x, 0, 0.1, c.height);
  for (let y = 0; y <= c.height; y += 42) g.strokeRect(0, y, c.width, 0.1);
  // Dark recessed panels on the legs (where the 96 sits) and along the spine.
  g.fillStyle = "rgba(70,78,88,0.55)";
  for (const sx of [-1, 1]) g.fillRect(X(sx * 11.3) - 50, Z(16.5), 100, Z(23) - Z(16.5));
  g.fillRect(X(-1.2), Z(-14), X(1.2) - X(-1.2), Z(9) - Z(-14));
  // Yellow trims: twin spine lines + a nose chevron + leg edges.
  g.fillStyle = "#e2b23a";
  for (const sx of [-1, 1]) g.fillRect(X(sx * 1.6) - 3, Z(-20), 6, Z(10) - Z(-20));
  g.fillRect(X(-2.8), Z(-17.5), X(2.8) - X(-2.8), 12);
  for (const sx of [-1, 1]) g.fillRect(X(sx * 9.1) - 3, Z(15), 6, Z(22) - Z(15));
  // The 96 markings, reading along each leg.
  g.fillStyle = "rgba(28,32,38,0.85)";
  g.font = "bold 120px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  for (const sx of [-1, 1]) {
    g.save();
    g.translate(X(sx * 11.3), Z(19.8));
    g.rotate((sx * Math.PI) / 2);
    g.fillText("96", 0, 0);
    g.restore();
  }
  g.font = "bold 22px sans-serif";
  for (const sx of [-1, 1]) g.fillText("RNG-1", X(sx * 6.5), Z(2));
  // Grime toward the trailing edges.
  for (let i = 0; i < 400; i++) {
    g.fillStyle = `rgba(40,40,40,${rand() * 0.05})`;
    g.fillRect(rand() * c.width, c.height * (0.4 + rand() * 0.6), 2 + rand() * 30, 1 + rand() * 8);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function makeGlowTex() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(0.3, "rgba(255,255,255,0.45)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}

export interface RangerModel extends ShipModel {
  /** Docking probe tip in the ship's local frame. */
  readonly probe: Vector3;
  /** Landing-gear foot positions (local), valid when the gear is down. */
  readonly feet: Vector3[];
  /** 0 = gear stowed, 1 = down. */
  gear: number;
  gearTarget: number;
  /** Fire the RCS jets: -1..1 linear (local x, y, z) and angular (pitch, yaw, roll) commands. */
  setThrusters(lin: Vector3, ang: Vector3): void;
}

export function createRangerModel(): RangerModel {
  const root = new Group();
  const hull = weathered(
    { color: 0xffffff, map: planTexture(), roughness: 0.5, metalness: 0.18, clearcoat: 0.35, clearcoatRoughness: 0.35 },
    0.85,
    "ranger-hull",
  );
  const skirt = weathered({ color: 0x8f98a2, roughness: 0.5, metalness: 0.25 }, 0.8, "ranger-skirt");
  const pale = weathered({ color: 0xc2c9d1, roughness: 0.45, metalness: 0.2, clearcoat: 0.3 }, 0.7, "ranger-pale");
  const dark = weathered({ color: 0x2c3036, roughness: 0.42, metalness: 0.7 }, 0.4, "ranger-dark");
  const yellow = weathered({ color: 0xe2b23a, roughness: 0.5, metalness: 0.1 }, 0.5, "ranger-yellow");
  const glass = weathered({ color: 0x05080c, roughness: 0.05, metalness: 0, clearcoat: 1, envMapIntensity: 2.2 }, 0.1, "ranger-glass");
  const shaded: MeshPhysicalMaterial[] = [hull, skirt, pale, dark, yellow, glass];

  // ---- arrowhead body: a bevelled slab in plan shape
  const body = new ExtrudeGeometry(planShape(), { depth: 1.4, bevelEnabled: true, bevelThickness: 0.35, bevelSize: 0.35, bevelSegments: 2, curveSegments: 1 });
  body.rotateX(-Math.PI / 2); // extrude along +Y
  body.translate(0, -0.7, 0);
  root.add(new Mesh(planUV(body), [hull, skirt]));

  // ---- folded skirt along the outer edges (nose → leg tip), angled down and out
  {
    const edge = HALF_PLAN.slice(0, 9);
    const pos: number[] = [];
    for (const sx of [-1, 1]) {
      for (let i = 0; i < edge.length - 1; i++) {
        const [x0, z0] = edge[i];
        const [x1, z1] = edge[i + 1];
        const dx = x1 - x0;
        const dz = z1 - z0;
        const len = Math.hypot(dx, dz);
        const nx = dz / len; // outward normal of the right-hand edge
        const nz = -dx / len;
        const drop = Math.min(2.2, 0.6 + Math.abs(z0 + 24) * 0.06);
        const a = [sx * x0, -0.5, z0];
        const b = [sx * x1, -0.5, z1];
        const c = [sx * (x1 + nx * 0.9), -0.5 - drop, z1 + nz * 0.9];
        const d = [sx * (x0 + nx * 0.9), -0.5 - drop, z0 + nz * 0.9];
        const quad = sx > 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
        for (const p of quad) pos.push(...p);
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    root.add(new Mesh(geo, skirt));
  }

  // ---- spine: raised fuselage with a canopy strip and nose cone
  {
    const spineShape = new Shape();
    spineShape.moveTo(-2.4, 0);
    spineShape.lineTo(-1.7, 1.6);
    spineShape.lineTo(1.7, 1.6);
    spineShape.lineTo(2.4, 0);
    spineShape.closePath();
    const spine = new ExtrudeGeometry(spineShape, { depth: 38, bevelEnabled: false });
    spine.translate(0, 0.5, -19);
    root.add(new Mesh(spine, pale));
    const canopy = new Mesh(new BoxGeometry(2.6, 0.5, 6), glass);
    canopy.position.set(0, 2.3, -15);
    root.add(canopy);
    for (const sx of [-1, 1]) {
      const trim = new Mesh(new BoxGeometry(0.18, 0.08, 34), yellow);
      trim.position.set(sx * 1.75, 2.13, 0);
      root.add(trim);
    }
    // Hatches/vents along the spine (the white dots in the art).
    for (let i = 0; i < 3; i++) {
      const hatch = new Mesh(new CylinderGeometry(0.45, 0.45, 0.1, 16), dark);
      hatch.position.set(-0.8 + i * 0.8, 2.15, -2 - (i % 2) * 1.2);
      root.add(hatch);
    }
  }

  // ---- docking collar on the nose
  const probe = new Vector3(0, 0.2, -26.4);
  {
    const neck = new Mesh(new CylinderGeometry(1.5, 2.1, 2.6, 16), dark);
    neck.rotation.x = Math.PI / 2;
    neck.position.set(0, 0.2, -24.6);
    root.add(neck);
    const ring = new Mesh(new TorusGeometry(1.7, 0.32, 8, 24), yellow);
    ring.position.set(0, 0.2, -25.9);
    root.add(ring);
    const tip = new Mesh(new CylinderGeometry(0.5, 0.9, 0.8, 12), pale);
    tip.rotation.x = Math.PI / 2;
    tip.position.copy(probe).setZ(-26);
    root.add(tip);
  }

  // ---- engine pods (twin, on the wing roots)
  const nozzles: Vector3[] = [];
  {
    const podShape = new Shape();
    const w = 2.1;
    const h = 1.6;
    const r = 0.8;
    podShape.moveTo(-w + r, -h);
    podShape.lineTo(w - r, -h);
    podShape.quadraticCurveTo(w, -h, w, -h + r);
    podShape.lineTo(w, h - r);
    podShape.quadraticCurveTo(w, h, w - r, h);
    podShape.lineTo(-w + r, h);
    podShape.quadraticCurveTo(-w, h, -w, h - r);
    podShape.lineTo(-w, -h + r);
    podShape.quadraticCurveTo(-w, -h, -w + r, -h);
    for (const sx of [-1, 1]) {
      const x = sx * 5.6;
      const front = new ExtrudeGeometry(podShape, { depth: 6.5, bevelEnabled: true, bevelThickness: 0.5, bevelSize: 0.3, bevelSegments: 3 });
      front.translate(x, 2.0, -1.5);
      root.add(new Mesh(front, pale));
      const aft = new ExtrudeGeometry(podShape, { depth: 5.2, bevelEnabled: true, bevelThickness: 0.3, bevelSize: 0.2, bevelSegments: 2 });
      aft.translate(x, 2.0, 5.4);
      root.add(new Mesh(aft, dark));
      const band = new Mesh(new BoxGeometry(4.5, 3.5, 0.45), yellow);
      band.position.set(x, 2.0, 5.3);
      root.add(band);
      const intake = new Mesh(new BoxGeometry(2.4, 0.3, 2.8), dark);
      intake.position.set(x, 3.75, 1.2);
      root.add(intake);
      // Grille + red tail lights on the aft face.
      const grille = new Mesh(new BoxGeometry(3.2, 1.2, 0.2), new MeshBasicMaterial({ color: 0x0c0d10 }));
      grille.position.set(x, 2.5, 11.0);
      root.add(grille);
      for (const lx of [-1.4, 1.4]) {
        const lamp = new Mesh(new SphereGeometry(0.22, 8, 6), new MeshBasicMaterial({ color: new Color(5, 0.3, 0.2), toneMapped: false }));
        lamp.position.set(x + lx, 1.2, 11.0);
        root.add(lamp);
      }
      nozzles.push(new Vector3(x, 1.4, 11.2));
    }
  }

  // ---- exhaust: main engines (aft) + hover jets (down)
  const warmCore = new Color(1.0, 0.78, 0.6);
  const warmSheath = new Color(1.0, 0.36, 0.22);
  const mains = nozzles.map((p) => {
    const ex = createExhaust(1.15, { core: warmCore, sheath: warmSheath, lengthScale: 0.55 });
    ex.mesh.position.copy(p);
    root.add(ex.mesh);
    return ex;
  });
  const hovers = [new Vector3(0, -1.2, -9), new Vector3(-7.5, -1.2, 9), new Vector3(7.5, -1.2, 9)].map((p) => {
    const ex = createExhaust(0.9, { core: warmCore, sheath: warmSheath, lengthScale: 0.32 });
    ex.mesh.position.copy(p);
    ex.mesh.rotation.x = Math.PI / 2; // +Z → -Y
    root.add(ex.mesh);
    return ex;
  });
  const engineLight = new PointLight(new Color(1, 0.55, 0.3), 0, 140, 2);
  engineLight.position.set(0, 1, 20);
  root.add(engineLight);

  // ---- landing gear: four legs that swing down
  const legs: Group[] = [];
  const feet: Vector3[] = [];
  for (const [x, z] of [
    [-5.5, -8],
    [5.5, -8],
    [-8.5, 13],
    [8.5, 13],
  ]) {
    const leg = new Group();
    leg.position.set(x, -0.6, z);
    const strut = new Mesh(new CylinderGeometry(0.28, 0.35, 3.6, 8), dark);
    strut.position.y = -1.8;
    leg.add(strut);
    const pad = new Mesh(new CylinderGeometry(0.9, 1.1, 0.3, 14), pale);
    pad.position.y = -3.6;
    leg.add(pad);
    root.add(leg);
    legs.push(leg);
    feet.push(new Vector3(x, -0.6 - 3.75, z));
  }

  // ---- RCS: 4 jet clusters × 6 nozzle directions
  const glowTex = makeGlowTex();
  const jetMat = new MeshBasicMaterial({ color: new Color(0.9, 0.95, 1), map: glowTex, transparent: true, blending: AdditiveBlending, depthWrite: false, opacity: 0.85 });
  const jetGeo = new ConeGeometry(0.55, 3.2, 10, 1, true);
  jetGeo.translate(0, -1.6, 0); // apex at the nozzle, cone opening outward along -Y
  const clusters = [new Vector3(-2.2, 0.6, -18), new Vector3(2.2, 0.6, -18), new Vector3(-13, 0, 19), new Vector3(13, 0, 19)];
  const dirs = [new Vector3(1, 0, 0), new Vector3(-1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, -1, 0), new Vector3(0, 0, 1), new Vector3(0, 0, -1)];
  const jets: { mesh: Mesh; at: Vector3; dir: Vector3 }[] = [];
  for (const at of clusters) {
    const block = new Mesh(new BoxGeometry(1.1, 0.9, 1.1), dark);
    block.position.copy(at);
    root.add(block);
    for (const dir of dirs) {
      const m = new Mesh(jetGeo, jetMat);
      m.position.copy(at).addScaledVector(dir, 0.6);
      m.quaternion.setFromUnitVectors(new Vector3(0, -1, 0), dir); // plume points along the nozzle direction
      m.visible = false;
      root.add(m);
      jets.push({ mesh: m, at, dir });
    }
  }

  // ---- nav lights at the leg tips + a white strobe
  const navRed = new Mesh(new SphereGeometry(0.35, 8, 6), new MeshBasicMaterial({ color: new Color(5, 0.2, 0.15), toneMapped: false }));
  navRed.position.set(-12.2, 0.4, 23.4);
  const navGreen = new Mesh(new SphereGeometry(0.35, 8, 6), new MeshBasicMaterial({ color: new Color(0.2, 5, 0.6), toneMapped: false }));
  navGreen.position.set(12.2, 0.4, 23.4);
  const strobe = new Mesh(new SphereGeometry(0.3, 8, 6), new MeshBasicMaterial({ color: new Color(8, 8, 8), toneMapped: false }));
  strobe.position.set(0, 2.4, 9);
  root.add(navRed, navGreen, strobe);

  const noGuns: ShipGuns = { muzzles: [], setDeploy() {}, fire() {}, setHeat() {} };
  const lin = new Vector3();
  const ang = new Vector3();

  const model: RangerModel = {
    root,
    guns: noGuns,
    shadowRadius: 12,
    hideFromReflections: [root],
    probe,
    feet,
    gear: 0,
    gearTarget: 0,
    setThrusters(l, a) {
      lin.copy(l);
      ang.copy(a);
    },
    setEnvMap(tex, intensity = 1) {
      for (const m of shaded) {
        m.envMap = tex;
        m.envMapIntensity = intensity * (m === glass ? 2.2 : 1);
        m.needsUpdate = true;
      }
    },
    update(time, dt, throttle, boosting, _c: EngineControls) {
      // Gear: legs swing from stowed (folded back flat) to straight down.
      model.gear += (model.gearTarget - model.gear) * (1 - Math.exp(-2.5 * dt));
      for (const leg of legs) leg.rotation.x = (1 - model.gear) * (Math.PI / 2 - 0.05);

      // Main engines: throttle 1 = main burn; a faint idle glow otherwise.
      const mainPower = boosting ? 1.1 : throttle * 0.25;
      for (const m of mains) m.update(time, mainPower, boosting);
      const hover = Math.max(0, lin.y);
      for (const h of hovers) {
        h.update(time, hover * 0.9, false);
        h.mesh.visible = hover > 0.02;
      }
      engineLight.intensity = 80 + mainPower * 900 + hover * 300;

      // RCS jets. Each nozzle lights up if the commanded force or torque needs it.
      // Force from a nozzle pointing `dir` is -dir; torque = r × force.
      for (const j of jets) {
        const f = -1;
        const fx = f * j.dir.x;
        const fy = f * j.dir.y;
        const fz = f * j.dir.z;
        let k = Math.max(0, fx * lin.x + fy * lin.y + fz * lin.z);
        // Torque (r × F) components: x = y·Fz − z·Fy, y = z·Fx − x·Fz, z = x·Fy − y·Fx.
        const tx = j.at.y * fz - j.at.z * fy;
        const ty = j.at.z * fx - j.at.x * fz;
        const tz = j.at.x * fy - j.at.y * fx;
        const tl = Math.hypot(tx, ty, tz) || 1;
        k += Math.max(0, (tx * ang.x + ty * ang.y + tz * ang.z) / tl);
        k = Math.min(1, k);
        j.mesh.visible = k > 0.04;
        if (j.mesh.visible) {
          const flick = 0.8 + Math.random() * 0.35;
          j.mesh.scale.set(0.6 + k * 0.6, (0.5 + k) * flick, 0.6 + k * 0.6);
        }
      }

      navRed.visible = navGreen.visible = (time % 1.4) < 0.9;
      strobe.visible = time % 1.2 < 0.06;
    },
  };
  return model;
}
