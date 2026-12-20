import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  RepeatWrapping,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  type Material,
} from "three";
import { WORLD } from "../config";
import { createDamageSet, weathered } from "../ship/hullMaterial";
import { Kit, lathe } from "../ship/parts";
import {
  HOOK_OPEN,
  HOOKS,
  MATS,
  harmonyVisitors,
  hookBase,
  hookPairGeo,
  idssPort,
  iRosa,
  kitSet,
  node,
  panelGeo,
  pmod,
  robotics,
  sortFromFore,
  russianSegment,
  trussHardware,
  usSegment,
  type Build,
  type KitSet,
  type MatName,
  type V3,
} from "./harborDetail";

/**
 * Harbor: an ISS-class station at three times the real thing's size (the
 * Lazarus is a 64 m ship; the real ISS is 109 m across its truss).
 *
 * Layout follows the ISS. Station-local axes: +Z is the "velocity vector"
 * the pressurised stack lies along, with the docking port (IDA on PMA, like
 * Harmony's forward port) at its +Z end; +X runs along the truss; +Y is
 * "zenith". From aft to fore:
 *   Progress → Zvezda (+ Poisk, Nauka/Prichal) → Zarya (+ Rassvet/Soyuz) →
 *   PMA-1 → Unity (+ Quest, Leonardo, Z1, Tranquility/Cupola/BEAM) →
 *   Destiny → Harmony (+ Kibo, Columbus, Dragon on PMA-3, Cygnus) → PMA-2 →
 *   IDA  ← you dock here
 * The integrated truss rides above Unity/Destiny on its S0 struts, with
 * radiators inboard, ELCs and ESP-3 on S3/P3, Solar Alpha Rotary Joints at
 * ±60 m and four photovoltaic modules (two wings each, 100 m blankets, iROSAs
 * on top) outboard. Canadarm2 and Dextre ride the Mobile Base.
 *
 * Three groups under `root`, each baked to one mesh per material:
 *  - `hull`: the pressurised shells, hidden while the player is inside,
 *  - the rest of `root`: truss, arrays, radiators, arms, port hardware,
 *  - `detail`: near-field detail, dropped beyond DETAIL_RANGE of the viewer.
 * The IDA's 12 hard-dock hook pairs are one InstancedMesh, posed only while
 * they move.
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

/** Fine detail shows within this range (m) of the station centre. */
const DETAIL_RANGE = 900;
/** Seconds for the hard-dock hooks to run from open to closed. */
const LATCH_TIME = 2.5;
/** Each hook pair's start, as a fraction of the latch travel: three gangs of four, staggered. */
const LATCH_DELAY = Array.from({ length: HOOKS }, (_, i) => (i % 3) * 0.11 + Math.floor(i / 3) * 0.035);
const LATCH_SPAN = 1 - Math.max(...LATCH_DELAY);

export interface Capsule {
  a: Vector3;
  b: Vector3;
  r: number;
}

export class Harbor {
  readonly root = new Group();
  /** Pressurised-module exteriors only (hide it while the player is inside). */
  readonly hull = new Group();
  /** Near-field detail: visible only within DETAIL_RANGE of the viewer passed to update(). */
  readonly detail = new Group();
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
  /** Hard-dock hooks, 0 open → 1 closed (they run over LATCH_TIME s toward latchTarget). */
  latch = 0;
  latchTarget = 0;
  readonly inverse = new Matrix4();
  /** Battle damage marks, in station-local coordinates (see world/harborDamage.ts). */
  readonly damage = createDamageSet("harbor", 16, true);
  /** Off when the station has lost power: no strobes, nav lights or guide lamps. */
  powered = true;
  /** Broken apart (world/harborDamage.ts draws the wreck): the station's own parts stay hidden. */
  wrecked = false;
  /** The white MLI material (torn-off panels use it). */
  readonly panelMaterial: Material;
  private guideMat: MeshBasicMaterial;
  private strobes: Sprite[] = [];
  private navLights: Mesh[] = [];
  private ringGroup = new Group();
  private hooks: InstancedMesh;
  private hookBases: Matrix4[] = [];
  private hookShown = -1;
  private hookRot = new Matrix4();
  private hookM = new Matrix4();

  constructor() {
    // Pose first (the solar wings gimbal toward the Sun in station space).
    // The docking axis faces the Sun: you approach with it at your back and
    // the port lit, never flying into the glare.
    const N = WORLD.sunDirection.clone().add(new Vector3(0.15, -0.2, 0.25)).normalize();
    const Y = new Vector3(0, 1, 0).addScaledVector(N, -N.y).normalize();
    const X = new Vector3().crossVectors(Y, N);
    this.root.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(X, Y, N));
    this.root.position.copy(HARBOR.position);
    this.root.add(this.hull, this.detail);
    this.root.updateMatrixWorld(true);
    this.inverse.copy(this.root.matrixWorld).invert();

    const rt = { skipShip: false, skipMoon: true };
    const steel = weathered({ color: 0x9aa1a8, roughness: 0.38, metalness: 0.8 }, 0.5, "harbor-steel", rt, this.damage);
    const mats: Record<MatName, Material> = {
      white: weathered({ color: 0xe4e2dc, roughness: 0.62, metalness: 0.05 }, 0.55, "harbor-mli", rt, this.damage),
      foil: weathered({ color: 0xc9a24e, roughness: 0.3, metalness: 0.95 }, 0.25, "harbor-foil", rt, this.damage),
      steel,
      dark: weathered({ color: 0x2c3036, roughness: 0.5, metalness: 0.6 }, 0.4, "harbor-dark", rt, this.damage),
      radiator: weathered({ color: 0xf2f2ee, roughness: 0.35, metalness: 0.1 }, 0.3, "harbor-rad", rt, this.damage),
      solar: solarMaterial(),
      glow: new MeshBasicMaterial({ color: new Color(2.2, 1.8, 1.2), toneMapped: false }),
      // Russian green-grey MLI (Soyuz, Progress).
      olive: weathered({ color: 0x7f846c, roughness: 0.7, metalness: 0.05 }, 0.5, "harbor-olive", rt, this.damage),
    };
    this.guideMat = new MeshBasicMaterial({ color: new Color(0, 0, 0), toneMapped: false });
    this.panelMaterial = mats.white;

    const b: Build = {
      hull: kitSet(),
      main: kitSet(),
      det: kitSet(),
      cap: (a: V3, c: V3, r: number) => this.colliders.push({ a: new Vector3(...a), b: new Vector3(...c), r }),
    };
    const H = b.hull, M = b.main;
    const cap = b.cap;
    const rotZ = [0, 0, Math.PI / 2] as [number, number, number];

    // ------------------------------------------------ pressurised stack (aft → fore)
    // Progress, Zvezda (with Poisk, Nauka, Prichal), Rassvet + Soyuz.
    russianSegment(b);
    // Zarya, then PMA-1 into Unity.
    pmod(b, [0, 0, -36], 30, 6.4, "z", { skip: [[-4.6, 4.6]], pdgf: [[6, 0]] });
    H.foil.add(lathe([[5.4, 0], [4.6, 2.5], [4.6, 4.5], [5.6, 6]], 24), [0, 0, -19]); // lathe() already runs along +Z
    node(b, 2); // Unity
    pmod(b, [0, 0, 25], 25, 6.8, "z", { skip: [[-2.6, 2.6]], pdgf: [[-6, 0]] }); // Destiny
    node(b, 48); // Harmony
    cap([0, 0, -110], [0, 0, 58], 7.2);

    // Tranquility on Unity's port side, the Cupola under it.
    pmod(b, [-19, 0, 2], 20, 6.6, "x", { skip: [[-6.5, 6.5]] });
    H.white.add(new CylinderGeometry(4.8, 5.4, 3.4, 8), [-19, -8.4, 2]);
    H.dark.add(new CylinderGeometry(2.4, 4.8, 1.4, 8), [-19, -10.6, 2]);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
      H.glow.add(new BoxGeometry(2.6, 1.2, 0.1), [-19 + Math.cos(a) * 4.95, -8.6, 2 + Math.sin(a) * 4.95], [0, -a + Math.PI / 2, 0]);
    }
    cap([-8, 0, 2], [-30, 0, 2], 7);
    cap([-19, -9, 2], [-19, -11, 2], 5.2);
    // Kibo (+X) with its exposed facility and logistics module; Columbus (−X).
    pmod(b, [25, 0, 48], 34, 6.6, "x", { skip: [[-11.5, 0.5]] });
    H.white.add(new CylinderGeometry(5, 5, 9, 24), [20, 9.5, 48]);
    M.steel.add(new BoxGeometry(14, 1.2, 12), [49, -1, 48]);
    for (let k = 0; k < 4; k++) M.dark.add(new BoxGeometry(2.6, 2.2, 2.6), [44 + k * 3.4, 0.8, 44 + (k % 2) * 7]);
    pmod(b, [-17, 0, 48], 16, 6.6, "x", {});
    cap([7, 0, 48], [56, 0, 48], 7);
    cap([-7, 0, 48], [-27, 0, 48], 7);
    // Quest, Leonardo, Z1, BEAM, Kibo's and Columbus's outfitting.
    usSegment(b);

    // PMA-2: a bent pressurised adapter (a frustum here), then the IDA.
    const pz = HARBOR.portZ;
    H.foil.add(lathe([[5.5, 0], [4.4, 3], [3.9, 7.5], [3.9, 10.5], [3.3, 11.6]], 28), [0, 0, 58.6]);
    cap([0, 0, 58], [0, 0, pz - 8], 5.2);
    // The IDA's IDSS face: hard-capture ring, guide pins, umbilicals, the
    // centreline target at 12 o'clock (read against its backplate through the
    // docking camera), reflector targets, and the guide lamps.
    const guide = new Kit();
    idssPort(b, new Matrix4().makeTranslation(0, 0, pz), { lamps: guide });
    // Approach "runway" bars either side, on brackets.
    for (const s of [-1, 1]) {
      guide.add(new BoxGeometry(0.3, 4, 0.3), [s * 6, 0, pz - 4]);
      for (const y of [-1.5, 1.5]) M.steel.rod([s * 5.85, y, pz - 4], [s * 3.4, y * 0.8, pz - 4], 0.1, 4);
    }
    this.root.add(new Mesh(guide.bake(), this.guideMat));
    // Docking camera on the PMA, low and to port.
    b.det.steel.rod([-1.9, -3.0, pz - 5.6], [-3.4, -5.3, pz - 4.6], 0.12, 5);
    b.det.dark.add(new BoxGeometry(0.9, 0.7, 1.2), [-3.4, -5.3, pz - 4.6]);
    b.det.steel.add(new CylinderGeometry(0.22, 0.26, 0.5, 8), [-3.4, -5.3, pz - 3.8], [Math.PI / 2, 0, 0]);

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

    // Hard-dock latches: 12 hook pairs on the hard-capture ring, one instanced draw.
    this.hooks = new InstancedMesh(hookPairGeo(), steel, HOOKS);
    const toPort = new Matrix4().makeTranslation(0, 0, pz);
    for (let i = 0; i < HOOKS; i++) this.hookBases.push(hookBase(i, new Matrix4()).premultiply(toPort));
    this.hooks.frustumCulled = false; // posed per instance; 12 tiny hooks cost nothing to draw
    this.poseHooks();
    this.detail.add(this.hooks);

    // Harmony zenith (PMA-3, IDA-3, Crew Dragon) and nadir (Cygnus).
    harmonyVisitors(b);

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
        M.foil.add(new CylinderGeometry(half * 1.5, half * 1.5, bay, 24), [x + bay / 2, ty, tz], rotZ);
        for (const e of [-1, 1]) b.det.steel.add(new TorusGeometry(half * 1.5, 0.22, 4, 24), [x + bay / 2 + (e * bay) / 2, ty, tz], [0, Math.PI / 2, 0]);
        continue;
      }
      const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      for (let i = 0; i < 4; i++) {
        const [y1, z1] = c[i];
        const [y2, z2] = c[(i + 1) % 4];
        M.steel.rod([x, ty + y1 * half, tz + z1 * half], [x2, ty + y1 * half, tz + z1 * half], 0.22, 5); // longeron
        M.steel.rod([x, ty + y1 * half, tz + z1 * half], [x, ty + y2 * half, tz + z2 * half], 0.14, 4); // batten
        M.steel.rod([x, ty + y1 * half, tz + z1 * half], [x2, ty + y2 * half, tz + z2 * half], 0.1, 4); // diagonal
      }
      // Avionics boxes and cable trays inboard.
      if (Math.abs(x) < 56 && (Math.round(x / bay) & 1)) M.dark.add(new BoxGeometry(bay * 0.7, 1.6, 2.2), [x + bay / 2, ty - half - 0.8, tz]);
      if (Math.abs(x) < 56) M.foil.add(new BoxGeometry(bay, 0.5, 1.2), [x + bay / 2, ty + half + 0.25, tz - 1.4]);
    }
    cap([-xEnd, ty, tz], [xEnd, ty, tz], 4.6);
    // S0: struts down onto Destiny.
    for (const [x, z] of [[-3, 14], [3, 14], [-3, 30], [3, 30]]) M.steel.rod([x, 6.6, z], [x * 0.6, ty - half, tz + (z - tz) * 0.4], 0.35, 6);
    // Mobile base, Canadarm2 parked across the stack, Dextre.
    robotics(b, ty, tz, half);
    // ELCs, ESP-3, ammonia/pump/nitrogen ORUs, antennas, fluid lines, lights and cameras.
    trussHardware(b, ty, tz, half);

    // Radiators (S1/P1): three white panels hanging under each side, angled edge-on to the Sun.
    for (const s of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const x = s * (24 + k * 10);
        M.radiator.add(new BoxGeometry(8, 26, 0.5), [x, ty - half - 14 - k * 0.4, tz + 4], [-0.35, 0, 0]);
        M.steel.rod([x, ty - half, tz], [x, ty - half - 2, tz + 0.4], 0.25, 6);
        cap([x, ty - half - 2, tz + 0.5], [x, ty - half - 26, tz + 9], 4.5);
        // Panel ribs: the fluid manifolds between the radiator's segments.
        for (let r = 1; r < 4; r++) {
          const y = ty - half - 14 - k * 0.4 + 13 - r * 6.5;
          b.det.steel.add(new BoxGeometry(8.2, 0.18, 0.62), [x, y, tz + 4 + Math.tan(0.35) * (ty - half - 14 - k * 0.4 - y)], [-0.35, 0, 0]);
        }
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
    const normal = new Vector3(0, 0, 1).applyQuaternion(q);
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
          M.solar.add(geo, [0, 0, 0]);
          cap([c.x, root.y, root.z], [c.x, tip.y, tip.z], 6.4);
        }
        // Mast, blanket boxes at root and tip, beta-gimbal drum.
        M.steel.rod([x, root.y, root.z], [x, tip.y, tip.z], 0.45, 6);
        for (const p of [root, tip]) M.dark.add(new BoxGeometry(30, 1.6, 2.2).applyQuaternion(q), [x, p.y, p.z]);
        M.foil.add(new CylinderGeometry(2.6, 2.6, 4.4, 16), [x, ty + s * 4.5, tz]);
        // Photovoltaic radiator: a small white panel on the module, edge-on.
        if (s > 0) M.radiator.add(new BoxGeometry(5, 0.4, 14), [x + 9, ty + 4, tz - 10], [0, 0, 0.2]);
        // The iROSA laid over this wing.
        iRosa(b, new Vector3(x, root.y, root.z), along, normal);
      }

    this.bake(H, this.hull, mats);
    this.bake(M, this.root, mats);
    // Detail glow carries per-vertex colours (warm floodlights, IDA-3's green lamps).
    this.bake(b.det, this.detail, { ...mats, glow: new MeshBasicMaterial({ vertexColors: true, toneMapped: false }) });

    // ------------------------------------------------ lights
    // Strobes at the truss tips and on the port; red/green nav lights.
    const strobeMat = new SpriteMaterial({ map: glowTexture(), color: new Color(3, 3, 3), blending: AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false });
    for (const p of [[-xEnd - 2, ty, tz], [xEnd + 2, ty, tz], [0, 0, -113.5], [0, 8, pz - 2]] as [number, number, number][]) {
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

  /** One mesh per non-empty material of a Kit set, into `into`. */
  private bake(set: KitSet, into: Group, mats: Record<MatName, Material>) {
    for (const name of MATS) if (!set[name].empty) into.add(new Mesh(sortFromFore(set[name].bake()), mats[name]));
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

  /** `viewer`: the camera's world position, for the detail LOD (omit to keep detail on). */
  update(time: number, dt: number, viewer?: Vector3) {
    // Strobes: two quick flashes every 1.6 s, staggered.
    this.strobes.forEach((s, i) => {
      const t = (time + i * 0.37) % 1.6;
      // Hidden between flashes rather than drawn transparent: no draw call while dark.
      s.visible = this.powered && (t < 0.06 || (t > 0.2 && t < 0.26));
    });
    for (const m of this.navLights) m.visible = this.powered;
    // Guide lamps: red/amber pulse while you're being talked in, steady green at capture.
    const pulse = this.guide === 3 ? 1 : 0.55 + 0.45 * Math.abs(Math.sin(time * 3));
    this.guideMat.color.copy(GUIDE[this.powered ? this.guide : 0]).multiplyScalar(pulse);
    this.ring += Math.sign(this.ringTarget - this.ring) * Math.min(Math.abs(this.ringTarget - this.ring), dt / 1.5);
    this.ringGroup.position.z = HARBOR.portZ - 1.2 + this.ring * 1.4;
    // Hard-dock hooks: linear travel; each pair eases through its own slice of it.
    this.latch += Math.sign(this.latchTarget - this.latch) * Math.min(Math.abs(this.latchTarget - this.latch), dt / LATCH_TIME);
    if (this.latch !== this.hookShown) this.poseHooks();
    // Detail LOD.
    this.detail.visible = !this.wrecked && (!viewer || viewer.distanceToSquared(this.root.position) < DETAIL_RANGE * DETAIL_RANGE);
  }

  private poseHooks() {
    for (let i = 0; i < HOOKS; i++) {
      const t = Math.min(1, Math.max(0, (this.latch - LATCH_DELAY[i]) / LATCH_SPAN));
      const e = t * t * (3 - 2 * t);
      this.hookRot.makeRotationY(HOOK_OPEN * (1 - e));
      this.hooks.setMatrixAt(i, this.hookM.multiplyMatrices(this.hookBases[i], this.hookRot));
    }
    this.hooks.instanceMatrix.needsUpdate = true;
    this.hookShown = this.latch;
  }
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
