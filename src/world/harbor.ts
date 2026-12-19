import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
} from "three";
import { WORLD } from "../config";
import { weathered } from "../ship/hullMaterial";
import { Kit, lathe } from "../ship/parts";

/**
 * Harbor: an ISS-class station at three times the real thing's size (the
 * Lazarus is a 64 m ship; the real ISS is 109 m across its truss).
 *
 * Layout follows the ISS. Station-local axes: +Z is the "velocity vector"
 * the pressurised stack lies along, with the docking port (IDA on PMA, like
 * Harmony's forward port) at its +Z end; +X runs along the truss; +Y is
 * "zenith". From aft to fore:
 *   Progress → Zvezda → Zarya → PMA-1 → Unity (+ Tranquility & Cupola) →
 *   Destiny → Harmony (+ Kibo, Columbus) → PMA-2 → IDA  ← you dock here
 * The integrated truss rides above Unity/Destiny on its S0 struts, with
 * radiators inboard, Solar Alpha Rotary Joints at ±60 m and four
 * photovoltaic modules (two wings each, 100 m blankets) outboard.
 *
 * The station holds attitude (no spin, no drift) — the procedure, not the
 * station, is the challenge here.
 */

/** Station geometry and the docking procedure's numbers (station-local metres). */
export const HARBOR = {
  /** Where it hangs: between the Moon and the Earth, 5 km out, clear of the debris ring. */
  position: new Vector3(-2700, 1100, -4200),
  /** Docking port face (IDA soft-capture ring), on the +Z axis. */
  portZ: 74,
  /** Approach ellipsoid semi-axes: 1.8 km along the docking axis, 1 km across. */
  ellipsoid: new Vector3(1000, 1000, 1800),
  /** Keep-out sphere around the station centre: only inside the corridor, only when GO. */
  keepOut: 260,
  /** Hold points, as range from the port face along the axis. */
  holdA: 250,
  holdB: 30,
  /** Approach corridor half-angle (°). */
  corridor: 10,
};

export interface Capsule {
  a: Vector3;
  b: Vector3;
  r: number;
}

export class Harbor {
  readonly root = new Group();
  /** World pose of the port: face centre, outward axis, and 12 o'clock. */
  readonly port = new Vector3();
  readonly axis = new Vector3();
  readonly up = new Vector3();
  /** Hull capsules in station-local space (the docking code tests the ship against them). */
  readonly colliders: Capsule[] = [];
  /** 0 off, 1 red (wave off), 2 amber (proceed), 3 green (capture / docked). */
  guide = 0;
  /** Soft-capture ring travel, 0 retracted → 1 extended (it reaches out at capture). */
  ring = 0;
  ringTarget = 0;
  readonly inverse = new Matrix4();
  private guideMat: MeshBasicMaterial;
  private strobes: Sprite[] = [];
  private navLights: Mesh[] = [];
  private ringGroup = new Group();

  constructor() {
    // Pose first (the solar wings gimbal toward the Sun in station space).
    // The docking axis faces the Sun: you approach with it at your back and
    // the port lit, never flying into the glare.
    const N = WORLD.sunDirection.clone().add(new Vector3(0.15, -0.2, 0.25)).normalize();
    const Y = new Vector3(0, 1, 0).addScaledVector(N, -N.y).normalize();
    const X = new Vector3().crossVectors(Y, N);
    this.root.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(X, Y, N));
    this.root.position.copy(HARBOR.position);
    this.root.updateMatrixWorld(true);
    this.inverse.copy(this.root.matrixWorld).invert();

    const rt = { skipShip: false, skipMoon: true };
    const white = weathered({ color: 0xe4e2dc, roughness: 0.62, metalness: 0.05 }, 0.55, "harbor-mli", rt);
    const foil = weathered({ color: 0xc9a24e, roughness: 0.3, metalness: 0.95 }, 0.25, "harbor-foil", rt);
    const steel = weathered({ color: 0x9aa1a8, roughness: 0.38, metalness: 0.8 }, 0.5, "harbor-steel", rt);
    const dark = weathered({ color: 0x2c3036, roughness: 0.5, metalness: 0.6 }, 0.4, "harbor-dark", rt);
    const radiator = weathered({ color: 0xf2f2ee, roughness: 0.35, metalness: 0.1 }, 0.3, "harbor-rad", rt);
    const solar = solarMaterial();
    const glow = new MeshBasicMaterial({ color: new Color(2.2, 1.8, 1.2), toneMapped: false });
    this.guideMat = new MeshBasicMaterial({ color: new Color(0, 0, 0), toneMapped: false });

    const kits = { white: new Kit(), foil: new Kit(), steel: new Kit(), dark: new Kit(), radiator: new Kit(), solar: new Kit(), glow: new Kit() };
    const rotX = [Math.PI / 2, 0, 0] as [number, number, number];
    const rotZ = [0, 0, Math.PI / 2] as [number, number, number];
    const cap = (a: [number, number, number], b: [number, number, number], r: number) =>
      this.colliders.push({ a: new Vector3(...a), b: new Vector3(...b), r });

    /** A pressurised module along an axis, with end cones, ribbing, MMOD bands and handrails. */
    const module = (at: [number, number, number], len: number, r: number, axis: "x" | "z", sign = 1) => {
      const rot = axis === "z" ? rotX : rotZ;
      kits.white.add(new CylinderGeometry(r, r, len, 28, 1, true), at, rot);
      // Berthing-ring bands and MMOD shield seams.
      for (let k = 0; k <= 4; k++) {
        const t = -len / 2 + (len * k) / 4;
        const p: [number, number, number] = axis === "z" ? [at[0], at[1], at[2] + t] : [at[0] + t * sign, at[1], at[2]];
        kits.steel.add(new CylinderGeometry(r + 0.18, r + 0.18, k === 0 || k === 4 ? 1.1 : 0.35, 28, 1, true), p, rot);
      }
      // Ends: shallow cones.
      for (const e of [-1, 1]) {
        const cone = new CylinderGeometry(e > 0 ? r * 0.55 : r, e > 0 ? r : r * 0.55, 2.4, 28, 1, true);
        const off = e * (len / 2 + 1.2);
        const p: [number, number, number] = axis === "z" ? [at[0], at[1], at[2] + off] : [at[0] + off * sign, at[1], at[2]];
        kits.white.add(cone, p, axis === "z" ? [e > 0 ? -Math.PI / 2 : Math.PI / 2, 0, 0] : [0, 0, e > 0 ? -Math.PI / 2 : Math.PI / 2]);
      }
      // Handrails along the top.
      for (const s of [-1, 1]) {
        const off = r + 0.45;
        if (axis === "z") kits.foil.rod([at[0] + s * 1.4, at[1] + off, at[2] - len / 2 + 1], [at[0] + s * 1.4, at[1] + off, at[2] + len / 2 - 1], 0.09, 5);
        else kits.foil.rod([at[0] - len / 2 + 1, at[1] + off, at[2] + s * 1.4], [at[0] + len / 2 - 1, at[1] + off, at[2] + s * 1.4], 0.09, 5);
      }
    };
    /** A node: a short module with berthing rings on its sides. */
    const node = (z: number) => {
      module([0, 0, z], 20, 6.8, "z");
      for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) kits.steel.add(new CylinderGeometry(3.4, 3.4, 1.4, 24), [x * 7.1, y * 7.1, z], x ? rotZ : [0, 0, 0]);
    };

    // ------------------------------------------------ pressurised stack (aft → fore)
    // Progress, docked aft (a little ship of its own, with its own small arrays).
    module([0, 0, -104], 14, 4.4, "z");
    for (const s of [-1, 1]) kits.solar.add(panelGeo(12, 3.2, 3, 1), [s * 11.5, 0, -104], [0, 0, 0]);
    // Zvezda: service module, wider aft section, its own wings.
    module([0, 0, -86], 16, 8.4, "z");
    module([0, 0, -64], 22, 6.6, "z");
    for (const s of [-1, 1]) {
      kits.steel.rod([s * 8.5, 0, -88], [s * 14, 0, -88], 0.3, 6);
      kits.solar.add(panelGeo(30, 7.5, 12, 3), [s * 30, 0, -88], [0, 0, 0]);
    }
    // Zarya, then PMA-1 into Unity.
    module([0, 0, -36], 30, 6.4, "z");
    kits.foil.add(lathe([[5.4, 0], [4.6, 2.5], [4.6, 4.5], [5.6, 6]], 24), [0, 0, -19]); // lathe() already runs along +Z
    node(2); // Unity
    module([0, 0, 25], 25, 6.8, "z"); // Destiny
    node(48); // Harmony
    cap([0, 0, -110], [0, 0, 58], 7.2);

    // Tranquility on Unity's port side, the Cupola under it.
    module([-19, 0, 2], 20, 6.6, "x", 1);
    kits.white.add(new CylinderGeometry(4.8, 5.4, 3.4, 8), [-19, -8.4, 2]);
    kits.dark.add(new CylinderGeometry(2.4, 4.8, 1.4, 8), [-19, -10.6, 2]);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
      kits.glow.add(new BoxGeometry(2.6, 1.2, 0.1), [-19 + Math.cos(a) * 4.95, -8.6, 2 + Math.sin(a) * 4.95], [0, -a + Math.PI / 2, 0]);
    }
    cap([-8, 0, 2], [-30, 0, 2], 7);
    cap([-19, -9, 2], [-19, -11, 2], 5.2);
    // Kibo (+X) with its exposed facility and logistics module; Columbus (−X).
    module([25, 0, 48], 34, 6.6, "x", 1);
    kits.white.add(new CylinderGeometry(5, 5, 9, 24), [20, 9.5, 48]);
    kits.steel.add(new BoxGeometry(14, 1.2, 12), [49, -1, 48]);
    for (let k = 0; k < 4; k++) kits.dark.add(new BoxGeometry(2.6, 2.2, 2.6), [44 + k * 3.4, 0.8, 44 + (k % 2) * 7]);
    module([-17, 0, 48], 16, 6.6, "x", 1);
    cap([7, 0, 48], [56, 0, 48], 7);
    cap([-7, 0, 48], [-27, 0, 48], 7);

    // PMA-2: a bent pressurised adapter (a frustum here), then the IDA's grey ring.
    const pz = HARBOR.portZ;
    kits.foil.add(lathe([[5.5, 0], [4.4, 3], [3.9, 7.5], [3.9, 10.5], [3.3, 11.6]], 28), [0, 0, 58.6]);
    kits.steel.add(new CylinderGeometry(3.5, 3.5, 2.2, 32), [0, 0, pz - 3.3], rotX);
    kits.dark.add(new CylinderGeometry(2.1, 2.1, 0.3, 24), [0, 0, pz - 0.6], rotX); // hatch
    cap([0, 0, 58], [0, 0, pz - 8], 5.2);
    // The centreline docking target: a black-and-white cross on a standoff at
    // 12 o'clock, read against the backplate through the docking camera.
    kits.dark.add(new BoxGeometry(2.6, 2.6, 0.1), [0, 5.6, pz - 2.6]);
    kits.radiator.add(new BoxGeometry(2.1, 0.26, 0.12), [0, 5.6, pz - 2.5]);
    kits.radiator.add(new BoxGeometry(0.26, 2.1, 0.12), [0, 5.6, pz - 2.5]);
    kits.radiator.add(new CylinderGeometry(0.16, 0.16, 1.6, 8), [0, 5.6, pz - 1.7], rotX);
    kits.steel.add(new BoxGeometry(0.4, 1.6, 0.4), [0, 4.5, pz - 2.6]);

    // Soft-capture ring: three petals on an extendable ring, driven by the docking code.
    const ringMesh = new Mesh(
      (() => {
        const k = new Kit();
        k.add(new TorusGeometry(2.75, 0.32, 10, 40), [0, 0, 0]);
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
          k.add(new BoxGeometry(1.3, 0.25, 1.6), [Math.cos(a) * 2.35, Math.sin(a) * 2.35, 0.7], [0.35 * Math.sin(a), -0.35 * Math.cos(a), a - Math.PI / 2]);
        }
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          k.rod([Math.cos(a) * 2.6, Math.sin(a) * 2.6, 0], [Math.cos(a + 0.5) * 2.9, Math.sin(a + 0.5) * 2.9, -1.6], 0.12, 5);
        }
        return k.bake();
      })(),
      steel,
    );
    this.ringGroup.add(ringMesh);
    this.ringGroup.position.set(0, 0, pz - 1.2);
    this.root.add(this.ringGroup);
    // Approach lights: a ring of guide lamps around the port, plus two "runway" bars.
    const guide = new Kit();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      guide.add(new SphereGeometry(0.32, 8, 6), [Math.cos(a) * 4.3, Math.sin(a) * 4.3, pz - 3.2]);
    }
    for (const s of [-1, 1]) guide.add(new BoxGeometry(0.3, 4, 0.3), [s * 6, 0, pz - 4]);
    this.root.add(new Mesh(guide.bake(), this.guideMat));

    // ------------------------------------------------ the integrated truss
    const ty = 17;
    const tz = 22;
    const half = 3.2;
    const bay = 6;
    const xEnd = 172;
    for (let x = -xEnd; x < xEnd - 0.1; x += bay) {
      const x2 = x + bay;
      const sarj = Math.abs(Math.abs(x + bay / 2) - 62) < bay; // rotary joint: a solid drum, not lattice
      if (sarj) {
        kits.foil.add(new CylinderGeometry(half * 1.5, half * 1.5, bay, 24), [x + bay / 2, ty, tz], rotZ);
        continue;
      }
      const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      for (let i = 0; i < 4; i++) {
        const [y1, z1] = c[i];
        const [y2, z2] = c[(i + 1) % 4];
        kits.steel.rod([x, ty + y1 * half, tz + z1 * half], [x2, ty + y1 * half, tz + z1 * half], 0.22, 5); // longeron
        kits.steel.rod([x, ty + y1 * half, tz + z1 * half], [x, ty + y2 * half, tz + z2 * half], 0.14, 4); // batten
        kits.steel.rod([x, ty + y1 * half, tz + z1 * half], [x2, ty + y2 * half, tz + z2 * half], 0.1, 4); // diagonal
      }
      // Avionics boxes and cable trays inboard.
      if (Math.abs(x) < 56 && (Math.round(x / bay) & 1)) kits.dark.add(new BoxGeometry(bay * 0.7, 1.6, 2.2), [x + bay / 2, ty - half - 0.8, tz]);
      if (Math.abs(x) < 56) kits.foil.add(new BoxGeometry(bay, 0.5, 1.2), [x + bay / 2, ty + half + 0.25, tz - 1.4]);
    }
    cap([-xEnd, ty, tz], [xEnd, ty, tz], 4.6);
    // S0: struts down onto Destiny.
    for (const [x, z] of [[-3, 14], [3, 14], [-3, 30], [3, 30]]) kits.steel.rod([x, 6.6, z], [x * 0.6, ty - half, tz + (z - tz) * 0.4], 0.35, 6);
    // Mobile base and the arm (Canadarm2), folded along Destiny.
    kits.dark.add(new BoxGeometry(8, 2, 6), [0, ty + half + 1.2, tz + 2]);
    const arm = [[2, ty + half + 2.4, tz + 2], [2, ty + half + 5.8, tz + 6], [8, ty + 12, tz + 30], [4, ty + 4, tz + 46]] as [number, number, number][];
    for (let i = 0; i < arm.length - 1; i++) {
      kits.white.rod(arm[i], arm[i + 1], 0.85, 12);
      kits.steel.add(new SphereGeometry(1.25, 12, 8), arm[i + 1]);
    }
    kits.steel.add(new CylinderGeometry(1, 1, 2.4, 12), [4, ty + 2.6, tz + 47]);

    // Radiators (S1/P1): three white panels hanging under each side, angled edge-on to the Sun.
    for (const s of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const x = s * (24 + k * 10);
        kits.radiator.add(new BoxGeometry(8, 26, 0.5), [x, ty - half - 14 - k * 0.4, tz + 4], [0.35, 0, 0]);
        kits.steel.rod([x, ty - half, tz], [x, ty - half - 2, tz + 0.4], 0.25, 6);
        cap([x, ty - half - 2, tz + 0.5], [x, ty - half - 26, tz + 9], 4.5);
      }
    }

    // ------------------------------------------------ photovoltaic modules
    // Four PV modules (two per side), each with two 100 m wings opposite each
    // other along ±Y, two blankets per wing either side of a lattice mast. The
    // beta gimbal tips every wing to face the Sun.
    const sun = WORLD.sunDirection.clone().applyQuaternion(this.root.quaternion.clone().invert());
    // A blanket in the XY plane faces +Z; turning it by β about X faces it (0, −sinβ, cosβ).
    const beta = Math.atan2(-sun.y, sun.z);
    const q = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), beta);
    const wingLen = 100;
    for (const x of [-150, -96, 96, 150])
      for (const s of [-1, 1]) {
        const along = new Vector3(0, s, 0).applyQuaternion(q);
        const root = new Vector3(x, ty, tz).addScaledVector(along, 6);
        const tip = root.clone().addScaledVector(along, wingLen);
        for (const side of [-1, 1]) {
          const c = root.clone().lerp(tip, 0.5);
          c.x += side * 7.6;
          const geo = panelGeo(13.5, wingLen, 6, 34);
          geo.applyMatrix4(new Matrix4().compose(c, q, new Vector3(1, 1, 1)));
          kits.solar.add(geo, [0, 0, 0]);
          cap([c.x, root.y, root.z], [c.x, tip.y, tip.z], 6.4);
        }
        // Mast, blanket boxes at root and tip, beta-gimbal drum.
        kits.steel.rod([x, root.y, root.z], [x, tip.y, tip.z], 0.45, 6);
        for (const p of [root, tip]) kits.dark.add(new BoxGeometry(30, 1.6, 2.2).applyQuaternion(q), [x, p.y, p.z]);
        kits.foil.add(new CylinderGeometry(2.6, 2.6, 4.4, 16), [x, ty + s * 4.5, tz]);
        // Photovoltaic radiator: a small white panel on the module, edge-on.
        if (s > 0) kits.radiator.add(new BoxGeometry(5, 0.4, 14), [x + 9, ty + 4, tz - 10], [0, 0, 0.2]);
      }

    const meshes: [Kit, Material][] = [
      [kits.white, white],
      [kits.foil, foil],
      [kits.steel, steel],
      [kits.dark, dark],
      [kits.radiator, radiator],
      [kits.solar, solar],
      [kits.glow, glow],
    ];
    for (const [k, m] of meshes) if (!k.empty) this.root.add(new Mesh(k.bake(), m));

    // ------------------------------------------------ lights
    // Strobes at the truss tips and on the port; red/green nav lights.
    const strobeMat = new SpriteMaterial({ map: glowTexture(), color: new Color(3, 3, 3), blending: AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false });
    for (const p of [[-xEnd - 2, ty, tz], [xEnd + 2, ty, tz], [0, 0, -112], [0, 8, pz - 2]] as [number, number, number][]) {
      const s = new Sprite(strobeMat.clone());
      s.position.set(...p);
      s.scale.setScalar(14);
      this.root.add(s);
      this.strobes.push(s);
    }
    for (const [x, c] of [[-xEnd - 1, new Color(6, 0.3, 0.2)], [xEnd + 1, new Color(0.3, 6, 0.8)]] as [number, Color][]) {
      const m = new Mesh(new SphereGeometry(0.6, 8, 6), new MeshBasicMaterial({ color: c, toneMapped: false }));
      m.position.set(x, ty + half + 0.8, tz);
      this.root.add(m);
      this.navLights.push(m);
    }

    // World pose of the port.
    this.port.set(0, 0, pz).applyMatrix4(this.root.matrixWorld);
    this.axis.set(0, 0, 1).applyQuaternion(this.root.quaternion);
    this.up.set(0, 1, 0).applyQuaternion(this.root.quaternion);
  }

  /** Port pose in world space. */
  portPose(P: Vector3, N: Vector3, U: Vector3) {
    P.copy(this.port);
    N.copy(this.axis);
    U.copy(this.up);
  }

  /** World point at `range` m out along the docking axis. */
  axisPoint(range: number, out: Vector3) {
    return out.copy(this.port).addScaledVector(this.axis, range);
  }

  update(time: number, dt: number) {
    // Strobes: two quick flashes every 1.6 s, staggered.
    this.strobes.forEach((s, i) => {
      const t = (time + i * 0.37) % 1.6;
      const on = t < 0.06 || (t > 0.2 && t < 0.26);
      (s.material as SpriteMaterial).opacity = on ? 1 : 0;
    });
    // Guide lamps: red/amber pulse while you're being talked in, steady green at capture.
    const pulse = this.guide === 3 ? 1 : 0.55 + 0.45 * Math.abs(Math.sin(time * 3));
    this.guideMat.color.copy(GUIDE[this.guide]).multiplyScalar(pulse);
    this.ring += Math.sign(this.ringTarget - this.ring) * Math.min(Math.abs(this.ringTarget - this.ring), dt / 1.5);
    this.ringGroup.position.z = HARBOR.portZ - 1.2 + this.ring * 1.4;
  }
}

/** Solar blanket: a quad with UVs tiled so the cell texture repeats `u` × `v` times. */
function panelGeo(w: number, h: number, u: number, v: number): BufferGeometry {
  const g = new PlaneGeometry(w, h);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v);
  return g;
}

let solarMat: MeshStandardMaterial | null = null;
/** Dark blue cells with silver bus bars and a gold frame: drawn once on a canvas, tiled. */
function solarMaterial() {
  if (solarMat) return solarMat;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#b08a3a";
  g.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++) {
      const v = 18 + ((x * 7 + y * 13) % 5) * 3;
      g.fillStyle = `rgb(${v}, ${v + 14}, ${v + 52})`;
      g.fillRect(x * 32 + 2, y * 32 + 2, 28, 28);
      g.fillStyle = "rgba(190, 200, 215, 0.55)";
      g.fillRect(x * 32 + 2, y * 32 + 15, 28, 1);
      g.fillRect(x * 32 + 15, y * 32 + 2, 1, 28);
    }
  const tex = new CanvasTexture(c);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  solarMat = new MeshStandardMaterial({ map: tex, metalness: 0.55, roughness: 0.28, side: DoubleSide, envMapIntensity: 0.9 });
  return solarMat;
}

const GUIDE = [new Color(0, 0, 0), new Color(7, 0.4, 0.2), new Color(7, 4, 0.6), new Color(0.4, 6, 1.4)];

function glowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.2, "rgba(255,255,255,0.5)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}
