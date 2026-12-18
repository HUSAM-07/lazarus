import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Group,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  Object3D,
  Quaternion,
  SphereGeometry,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  Vector2,
  Vector3,
  type Material,
  type Texture,
} from "three";
import { mulberry32 } from "../engine/noise";
import { withRayTracedShadows } from "../render/raytrace";
import { weathered } from "../ship/hullMaterial";

/**
 * The Endurance-style hub, built in code from the reference render: a long
 * central spine (modules, an open truss, a cluster of spherical tanks and a
 * lattice cage over the engines), a huge habitat ring on four spokes, solar
 * arrays, radiators — and at the front, the dark faceted docking port from
 * the film, with a ring of guidance lights and four capture latches.
 *
 * Local frame: the spin axis is +Z, the docking port is at the +Z end facing
 * +Z, and the port's "12 o'clock" (for clocking the latches) is +Y.
 * 1 unit = 1 m. The ring is 300 m across.
 *
 * The whole station is one rigid body: `update` advances its spin (with a
 * little nutation — the axis wobbles in a cone, like a badly balanced top),
 * and its drift. Everything the docking code needs comes from `portPose`.
 */

export const PORT_Z = 212;
export const RING_R = 150;
const SEGMENTS = 32;

// ------------------------------------------------------------------ textures

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!] as const;
}

function tex(c: HTMLCanvasElement, rx = 1, ry = 1): Texture {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = 1000; // RepeatWrapping
  t.repeat.set(rx, ry);
  t.anisotropy = 8;
  return t;
}

/** Off-white plating: big plates, seams, rivet rows, darker service panels. */
function panelTexture(seed: number) {
  const rand = mulberry32(seed);
  const [c, g] = canvas(512, 512);
  g.fillStyle = "#d9dcdf";
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 70; i++) {
    const l = 200 + rand() * 40;
    g.fillStyle = `rgb(${l},${l + 2},${l + 5})`;
    g.fillRect(Math.floor(rand() * 8) * 64, Math.floor(rand() * 16) * 32, 64 * (1 + Math.floor(rand() * 2)), 32);
  }
  for (let i = 0; i < 14; i++) {
    g.fillStyle = `rgba(70,76,84,${0.35 + rand() * 0.4})`;
    g.fillRect(rand() * 480, rand() * 490, 10 + rand() * 50, 6 + rand() * 20);
  }
  g.strokeStyle = "rgba(60,64,70,0.55)";
  g.lineWidth = 1.2;
  for (let x = 0; x <= 512; x += 64) g.strokeRect(x, 0, 0.1, 512);
  for (let y = 0; y <= 512; y += 32) g.strokeRect(0, y, 512, 0.1);
  g.fillStyle = "rgba(60,64,70,0.4)";
  for (let y = 4; y < 512; y += 32) for (let x = 6; x < 512; x += 8) g.fillRect(x, y, 1.2, 1.2);
  return tex(c, 2, 2);
}

/** Habitat ring: hull panels with two bands of windows (colour + emissive maps). */
function ringTextures() {
  const rand = mulberry32(77);
  const [c, g] = canvas(1024, 256);
  const [e, ge] = canvas(1024, 256);
  g.drawImage(panelTexture(5).image as HTMLCanvasElement, 0, 0, 512, 256);
  g.drawImage(panelTexture(6).image as HTMLCanvasElement, 512, 0, 512, 256);
  ge.fillStyle = "#000";
  ge.fillRect(0, 0, 1024, 256);
  for (const band of [70, 170]) {
    g.fillStyle = "#3a3f46";
    g.fillRect(0, band - 9, 1024, 18);
    for (let x = 8; x < 1024; x += 22) {
      g.fillStyle = "#0b0e12";
      g.fillRect(x, band - 6, 14, 12);
      if (rand() < 0.62) {
        const warm = rand() < 0.75;
        ge.fillStyle = warm ? `rgba(255,${190 + rand() * 40},${120 + rand() * 40},1)` : "rgba(170,210,255,1)";
        ge.fillRect(x + 1, band - 5, 12, 10);
      }
    }
  }
  // Big stencilled hull number on each segment.
  g.fillStyle = "rgba(40,44,50,0.65)";
  g.font = "bold 46px sans-serif";
  g.fillText("ENDURANCE", 380, 130);
  return { map: tex(c), emissive: tex(e) };
}

/** Photovoltaic cells: dark blue grid with silver bus lines. */
function solarTexture() {
  const [c, g] = canvas(512, 512);
  g.fillStyle = "#0d1830";
  g.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 32)
    for (let x = 0; x < 512; x += 32) {
      const l = 22 + Math.random() * 14;
      g.fillStyle = `rgb(${l * 0.6},${l * 0.9},${l * 2.2})`;
      g.fillRect(x + 1.5, y + 1.5, 29, 29);
      g.fillStyle = "rgba(160,170,190,0.35)";
      g.fillRect(x + 1.5, y + 15.5, 29, 1);
    }
  g.fillStyle = "#8d949e";
  g.fillRect(0, 0, 512, 4);
  g.fillRect(0, 508, 512, 4);
  g.fillRect(254, 0, 4, 512);
  return tex(c, 1, 3);
}

/** Port face decal: concentric rings and a white clocking cross — what you line up on. */
function portFaceTexture() {
  const [c, g] = canvas(512, 512);
  g.fillStyle = "#24272c";
  g.fillRect(0, 0, 512, 512);
  g.strokeStyle = "rgba(230,232,236,0.9)";
  g.lineWidth = 10;
  g.beginPath();
  g.arc(256, 256, 236, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = 4;
  g.beginPath();
  g.arc(256, 256, 150, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = "rgba(235,237,240,0.95)";
  for (let k = 0; k < 4; k++) {
    g.save();
    g.translate(256, 256);
    g.rotate((k * Math.PI) / 2);
    g.fillRect(-9, -246, 18, 120);
    g.restore();
  }
  // Full-length hairlines + a centre bullseye: what the docking camera sees in the last metres.
  g.fillRect(256 - 2.5, 10, 5, 492);
  g.fillRect(10, 256 - 2.5, 492, 5);
  g.lineWidth = 5;
  for (const r of [12, 30, 60]) {
    g.beginPath();
    g.arc(256, 256, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.fillStyle = "#e7b53b"; // 12 o'clock is marked yellow
  g.fillRect(256 - 14, 10, 28, 70);
  g.fillRect(256 - 5, 196, 10, 26);
  return tex(c);
}

// ------------------------------------------------------------------ helpers

const q = new Quaternion();
const v = new Vector3();
const s = new Vector3();

function instanced(geo: ConstructorParameters<typeof InstancedMesh>[0], mat: Material, mats: Matrix4[]) {
  const im = new InstancedMesh(geo, mat, mats.length);
  mats.forEach((m, i) => im.setMatrixAt(i, m));
  im.instanceMatrix.needsUpdate = true;
  im.computeBoundingSphere();
  return im;
}

/** A thin bar from a to b (unit box scaled), as an instance matrix. */
function bar(a: Vector3, b: Vector3, thick: number) {
  const dir = v.subVectors(b, a);
  const len = dir.length();
  q.setFromUnitVectors(new Vector3(0, 1, 0), dir.normalize());
  return new Matrix4().compose(a.clone().lerp(b, 0.5), q.clone(), s.set(thick, len, thick).clone());
}

/** Open square truss between z0..z1 (half-width w): longerons, frames and diagonals. */
function trussBars(z0: number, z1: number, w: number, bay: number, thick: number, out: Matrix4[]) {
  const corners = [
    [w, w],
    [-w, w],
    [-w, -w],
    [w, -w],
  ];
  for (const [x, y] of corners) out.push(bar(new Vector3(x, y, z0), new Vector3(x, y, z1), thick * 1.4));
  for (let z = z0; z <= z1 + 0.01; z += bay) {
    for (let k = 0; k < 4; k++) {
      const [x0, y0] = corners[k];
      const [x1, y1] = corners[(k + 1) % 4];
      out.push(bar(new Vector3(x0, y0, z), new Vector3(x1, y1, z), thick));
      if (z + bay <= z1 + 0.01) out.push(bar(new Vector3(x0, y0, z), new Vector3(x1, y1, z + bay), thick * 0.8));
    }
  }
}

// ------------------------------------------------------------------ station

export interface StationLights {
  /** Port guidance ring: 0 off, 1 red, 2 amber, 3 green. */
  guide: number;
}

export class Station {
  readonly root = Object.assign(new Group(), { userData: { station: true } });
  /** Spin about local +Z (rad/s) and current spin angle. */
  spin = 0.42;
  angle = 0;
  /** Nutation: half-angle of the wobble cone (rad) and its period (s). */
  nutation = 0.004;
  nutationPeriod = 23;
  readonly velocity = new Vector3();
  /**
   * True velocity of the port face: drift + the nutation wobble, measured by
   * finite difference each update (the port is on the spin axis, so spin adds
   * nothing — but the wobble swings it in a small circle).
   */
  readonly portVelocity = new Vector3();
  private portPrev = new Vector3();
  /** Base orientation: maps local +Z onto the world axis. */
  readonly baseQ = new Quaternion();
  /** 0 = latches open, 1 = closed. */
  latch = 0;
  latchTarget = 0;
  guide = 0;

  private latches: Object3D[] = [];
  private guideMat: MeshBasicMaterial;
  private strobes: Mesh[] = [];
  private nav: { mesh: Mesh; phase: number }[] = [];
  private flood: Sprite[] = [];
  private nutQ = new Quaternion();
  private spinQ = new Quaternion();
  private time = 0;
  private localColliders: { c: Vector3; r: number }[] = [];
  private worldColliders: { center: Vector3; radius: number }[] = [];

  constructor() {
    const rand = mulberry32(2014);
    const rt = { skipShip: false };
    const white = weathered({ color: 0xffffff, map: panelTexture(1), roughness: 0.5, metalness: 0.12, clearcoat: 0.2 }, 0.75, "stn-white", rt);
    const grey = weathered({ color: 0x8d939a, map: panelTexture(2), roughness: 0.48, metalness: 0.45 }, 0.6, "stn-grey", rt);
    const dark = weathered({ color: 0x2b2f35, roughness: 0.4, metalness: 0.7 }, 0.4, "stn-dark", rt);
    const truss = weathered({ color: 0xb9bec4, roughness: 0.42, metalness: 0.6 }, 0.3, "stn-truss", rt);
    const ringT = ringTextures();
    const ringMat = weathered(
      { color: 0xffffff, map: ringT.map, emissiveMap: ringT.emissive, emissive: new Color(1, 0.86, 0.66), emissiveIntensity: 2.2, roughness: 0.5, metalness: 0.12, clearcoat: 0.15 },
      0.8,
      "stn-ring",
      rt,
    );
    const solar = withRayTracedShadows(
      new MeshPhysicalMaterial({ map: solarTexture(), roughness: 0.22, metalness: 0.55, clearcoat: 0.8, clearcoatRoughness: 0.1, envMapIntensity: 1.6 }),
      rt,
    );
    // The markings glow faintly (painted retroreflective) so they read even in the hub's shadow.
    const faceTex = portFaceTexture();
    const portFace = withRayTracedShadows(
      new MeshPhysicalMaterial({ map: faceTex, emissiveMap: faceTex, emissive: new Color(0.55, 0.6, 0.7), emissiveIntensity: 0.45, roughness: 0.55, metalness: 0.4 }),
      rt,
    );
    const R = this.root;

    // ---- spine: modules + ribs
    const module = (z0: number, z1: number, r: number, mat: Material) => {
      const m = new Mesh(new CylinderGeometry(r, r, z1 - z0, 24, 1), mat);
      m.rotation.x = Math.PI / 2;
      m.position.z = (z0 + z1) / 2;
      R.add(m);
      this.localColliders.push(...Array.from({ length: Math.ceil((z1 - z0) / 24) }, (_, i) => ({ c: new Vector3(0, 0, z0 + 12 + i * 24), r: r + 2 })));
    };
    module(150, 190, 17, white); // forward node
    module(96, 150, 11, grey);
    module(40, 96, 13, white);
    module(-18, 18, 21, grey); // ring hub
    module(-120, -62, 12, white);
    module(-138, -120, 8, dark);
    const ribs: Matrix4[] = [];
    for (const [z0, z1, r] of [
      [154, 186, 17.4],
      [44, 92, 13.4],
      [-116, -66, 12.4],
      [-15, 15, 21.4],
    ])
      for (let z = z0; z <= z1; z += 8) ribs.push(new Matrix4().compose(v.set(0, 0, z), q.identity(), s.set(r, r, r)));
    R.add(instanced(new TorusGeometry(1, 0.025, 6, 32), dark, ribs));

    // ---- open trusses (the "skeleton" sections of the spine)
    const bars: Matrix4[] = [];
    trussBars(18, 40, 7, 11, 0.7, bars);
    trussBars(-62, -18, 7, 11, 0.7, bars);
    trussBars(-280, -205, 20, 12.5, 0.9, bars); // engine cage, square core
    // Cylindrical lattice cage around the engines (image: the open frame at the far end).
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const x = Math.cos(a) * 30;
      const y = Math.sin(a) * 30;
      bars.push(bar(new Vector3(x, y, -284), new Vector3(x, y, -200), 1.1));
      const a2 = ((k + 1) / 16) * Math.PI * 2;
      for (const z of [-284, -256, -228, -200])
        bars.push(bar(new Vector3(x, y, z), new Vector3(Math.cos(a2) * 30, Math.sin(a2) * 30, z), 0.8));
    }
    // Spokes: a tube plus a parallel truss for each of the four.
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      const d = new Vector3(Math.cos(a), Math.sin(a), 0);
      const n = new Vector3(-d.y, d.x, 0).multiplyScalar(5);
      for (const off of [n, n.clone().negate()]) {
        bars.push(bar(d.clone().multiplyScalar(22).add(off), d.clone().multiplyScalar(RING_R - 10).add(off), 0.6));
        for (let t = 30; t < RING_R - 12; t += 14)
          bars.push(bar(d.clone().multiplyScalar(t).add(off), d.clone().multiplyScalar(t + 14).sub(off), 0.4));
      }
      const tube = new Mesh(new CylinderGeometry(2.8, 2.8, RING_R - 26, 12), white);
      tube.position.copy(d.clone().multiplyScalar((RING_R + 18) / 2));
      tube.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), d);
      R.add(tube);
      for (let t = 30; t < RING_R - 10; t += 24) this.localColliders.push({ c: d.clone().multiplyScalar(t), r: 6 });
    }
    R.add(instanced(new BoxGeometry(1, 1, 1), truss, bars));

    // ---- tank cluster
    const tanks: Matrix4[] = [];
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      for (const z of [-150, -182]) tanks.push(new Matrix4().compose(v.set(Math.cos(a) * 21, Math.sin(a) * 21, z + (k % 2) * 6), q.identity(), s.set(13, 13, 13)));
    }
    R.add(instanced(new SphereGeometry(1, 28, 18), white, tanks));
    this.localColliders.push({ c: new Vector3(0, 0, -160), r: 38 }, { c: new Vector3(0, 0, -190), r: 36 });
    module(-205, -138, 7, dark);

    // ---- engines inside the cage
    const bellPts = Array.from({ length: 12 }, (_, i) => {
      const t = i / 11;
      return new Vector2(3 + Math.pow(t, 1.6) * 8, -t * 18);
    });
    for (const [x, y] of [
      [0, 0],
      [11, 6],
      [-11, 6],
      [0, -12],
    ]) {
      const bell = new Mesh(new LatheGeometry(bellPts, 28), dark);
      bell.rotation.x = Math.PI / 2;
      bell.position.set(x, y, -262);
      R.add(bell);
    }
    this.localColliders.push({ c: new Vector3(0, 0, -245), r: 34 });

    // ---- habitat ring: 32 segments + rim conduits + outboard pods
    const segLen = ((2 * Math.PI * RING_R) / SEGMENTS) * 0.9;
    const segMats: Matrix4[] = [];
    const podMats: Matrix4[] = [];
    for (let k = 0; k < SEGMENTS; k++) {
      const a = ((k + 0.5) / SEGMENTS) * Math.PI * 2;
      q.setFromAxisAngle(new Vector3(0, 0, 1), a);
      segMats.push(new Matrix4().compose(v.set(Math.cos(a) * RING_R, Math.sin(a) * RING_R, 0), q, s.set(16, segLen, 24)));
      if (k % 4 === 1) podMats.push(new Matrix4().compose(v.set(Math.cos(a) * (RING_R + 11), Math.sin(a) * (RING_R + 11), 6), q, s.set(7, 14, 10)));
      this.localColliders.push({ c: new Vector3(Math.cos(a) * RING_R, Math.sin(a) * RING_R, 0), r: 15 });
    }
    R.add(instanced(new BoxGeometry(1, 1, 1), ringMat, segMats));
    R.add(instanced(new BoxGeometry(1, 1, 1), grey, podMats));
    for (const [z, r, tube] of [
      [13, RING_R - 7, 1.4],
      [-13, RING_R - 7, 1.4],
      [13, RING_R + 7, 1.1],
      [-13, RING_R + 7, 1.1],
      [0, RING_R - 9.5, 2.2],
    ]) {
      const t = new Mesh(new TorusGeometry(r, tube, 8, 160), r < RING_R ? dark : truss);
      t.position.z = z;
      R.add(t);
    }

    // ---- solar arrays and radiators
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      const d = new Vector3(Math.cos(a), Math.sin(a), 0);
      const mast = new Mesh(new CylinderGeometry(0.9, 0.9, 82, 8), truss);
      mast.position.copy(d.clone().multiplyScalar(51)).setZ(k % 2 ? 70 : 118);
      mast.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), d);
      R.add(mast);
      for (const off of [-1, 1]) {
        const panel = new Mesh(new BoxGeometry(0.4, 70, 26), solar);
        panel.position.copy(d.clone().multiplyScalar(52)).setZ(mast.position.z + off * 15);
        panel.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), d);
        panel.rotateY(0.35);
        R.add(panel);
      }
    }
    for (const sx of [-1, 1]) {
      const rad = new Mesh(new BoxGeometry(38, 0.5, 14), white);
      rad.position.set(sx * 32, 0, -92);
      R.add(rad);
    }
    // Greebles: boxes clustered along the spine.
    const greebles: Matrix4[] = [];
    for (let i = 0; i < 90; i++) {
      const z = -130 + rand() * 300;
      if (z > -20 && z < 20) continue;
      const a = rand() * Math.PI * 2;
      const r = z > 150 ? 17 : z > 96 ? 11 : z > 40 ? 13 : 12;
      q.setFromAxisAngle(new Vector3(0, 0, 1), a);
      greebles.push(new Matrix4().compose(v.set(Math.cos(a) * r, Math.sin(a) * r, z), q, s.set(2 + rand() * 3, 1 + rand() * 4, 2 + rand() * 7)));
    }
    R.add(instanced(new BoxGeometry(1, 1, 1), grey, greebles));

    // ---- docking port: faceted adapter (from the film), face decal, ring, latches
    const adapter = new Mesh(new CylinderGeometry(9.5, 17, 20, 8, 1), dark);
    adapter.rotation.x = Math.PI / 2;
    adapter.rotation.y = Math.PI / 8;
    adapter.position.z = 200;
    R.add(adapter);
    const facets: Matrix4[] = [];
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
      q.setFromAxisAngle(new Vector3(0, 0, 1), a);
      facets.push(new Matrix4().compose(v.set(Math.cos(a) * 13.6, Math.sin(a) * 13.6, 200), q, s.set(1.2, 5, 12)));
    }
    R.add(instanced(new BoxGeometry(1, 1, 1), grey, facets));
    const face = new Mesh(new CylinderGeometry(9.4, 9.4, 1.2, 40), [dark, portFace, dark]);
    face.rotation.x = Math.PI / 2;
    face.position.z = PORT_Z - 1.6;
    R.add(face);
    const collar = new Mesh(new TorusGeometry(8.6, 0.75, 10, 48), truss);
    collar.position.z = PORT_Z - 0.6;
    R.add(collar);
    for (let k = 0; k < 4; k++) {
      const pivot = new Group();
      pivot.rotation.z = (k * Math.PI) / 2;
      const hinge = new Group();
      hinge.position.set(0, 8.6, PORT_Z - 0.8);
      const hook = new Mesh(new BoxGeometry(2.2, 1.0, 3.6), grey);
      hook.position.set(0, 0, 1.6);
      hinge.add(hook);
      pivot.add(hinge);
      R.add(pivot);
      this.latches.push(hinge);
    }
    // Guidance lights: eight on the collar.
    this.guideMat = new MeshBasicMaterial({ color: new Color(0, 0, 0), toneMapped: false });
    const guideMats: Matrix4[] = [];
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      guideMats.push(new Matrix4().compose(v.set(Math.cos(a) * 10.8, Math.sin(a) * 10.8, PORT_Z - 0.4), q.identity(), s.set(0.55, 0.55, 0.55)));
    }
    R.add(instanced(new SphereGeometry(1, 10, 8), this.guideMat, guideMats));

    // Floodlight glows on the forward node, aimed at the port approach.
    const glowTex = makeGlow();
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      const spr = new Sprite(new SpriteMaterial({ map: glowTex, color: new Color(1, 0.95, 0.85), blending: AdditiveBlending, depthWrite: false, transparent: true }));
      spr.position.set(Math.cos(a) * 17.5, Math.sin(a) * 17.5, 191);
      spr.scale.setScalar(4.5);
      R.add(spr);
      this.flood.push(spr);
    }

    // Running lights: red port side, green starboard, white strobes on the ring.
    const lightGeo = new SphereGeometry(1.1, 10, 8);
    const red = new MeshBasicMaterial({ color: new Color(4, 0.2, 0.15), toneMapped: false });
    const green = new MeshBasicMaterial({ color: new Color(0.2, 4, 0.6), toneMapped: false });
    const strobe = new MeshBasicMaterial({ color: new Color(6, 6, 6), toneMapped: false });
    for (const [mat, x] of [
      [red, -1],
      [green, 1],
    ] as const) {
      const m = new Mesh(lightGeo, mat);
      m.position.set(x * (RING_R + 12), 0, 0);
      R.add(m);
      this.nav.push({ mesh: m, phase: x > 0 ? 0 : 0.5 });
    }
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      const m = new Mesh(lightGeo, strobe);
      m.position.set(Math.cos(a) * (RING_R + 9), Math.sin(a) * (RING_R + 9), 13);
      R.add(m);
      this.strobes.push(m);
    }

    for (const c of this.localColliders) this.worldColliders.push({ center: new Vector3(), radius: c.r });
  }

  /** Point the spin axis along `axis` (world), at `position`. */
  place(position: Vector3, axis: Vector3, spin: number) {
    this.root.position.copy(position);
    this.baseQ.setFromUnitVectors(new Vector3(0, 0, 1), axis.clone().normalize());
    this.spin = spin;
    this.angle = 0;
    this.time = 0;
    this.latch = this.latchTarget = 0;
    this.guide = 0;
    this.applyPose();
    this.portPrev.set(0, 0, PORT_Z).applyMatrix4(this.root.matrixWorld);
    this.portVelocity.copy(this.velocity);
  }

  update(dt: number) {
    this.time += dt;
    this.angle += this.spin * dt;
    this.root.position.addScaledVector(this.velocity, dt);
    this.applyPose();
    if (dt > 0) {
      const p = v.set(0, 0, PORT_Z).applyMatrix4(this.root.matrixWorld);
      this.portVelocity.subVectors(p, this.portPrev).divideScalar(dt);
      this.portPrev.copy(p);
    }

    this.latch += (this.latchTarget - this.latch) * (1 - Math.exp(-5 * dt));
    for (const h of this.latches) h.rotation.x = -0.9 * (1 - this.latch); // open = tilted outward

    // Guidance ring: steady when green, blinking otherwise.
    const blink = Math.sin(this.time * 9) > 0 ? 1 : 0.15;
    const cols = [new Color(0, 0, 0), new Color(4, 0.15, 0.1), new Color(4, 2.2, 0.2), new Color(0.3, 4, 0.8)];
    this.guideMat.color.copy(cols[this.guide]).multiplyScalar(this.guide === 3 ? 1 : blink);

    const strobeOn = this.time % 1.6 < 0.08;
    for (const m of this.strobes) m.visible = strobeOn;
    for (const n of this.nav) n.mesh.visible = (this.time / 2 + n.phase) % 1 < 0.6;
    for (const f of this.flood) f.scale.setScalar(4.5 + Math.sin(this.time * 3 + f.position.x) * 0.3);
  }

  private applyPose() {
    // Nutation: the spin axis wobbles around a small cone.
    const ph = (this.time / this.nutationPeriod) * Math.PI * 2;
    this.nutQ.setFromAxisAngle(v.set(Math.cos(ph), Math.sin(ph), 0), this.nutation);
    this.spinQ.setFromAxisAngle(v.set(0, 0, 1), this.angle);
    this.root.quaternion.copy(this.baseQ).multiply(this.nutQ).multiply(this.spinQ);
    this.root.updateMatrixWorld(true);
  }

  /** World pose of the port face: position, outward normal (+Z) and its 12-o'clock (+Y). */
  portPose(pos: Vector3, normal: Vector3, up: Vector3) {
    pos.set(0, 0, PORT_Z).applyMatrix4(this.root.matrixWorld);
    normal.set(0, 0, 1).applyQuaternion(this.root.quaternion);
    up.set(0, 1, 0).applyQuaternion(this.root.quaternion);
  }

  /** World spin axis (local +Z) right now. */
  axis(out: Vector3) {
    return out.set(0, 0, 1).applyQuaternion(this.root.quaternion);
  }

  /** Velocity of a world point riding on the station (drift + ω × r). */
  pointVelocity(p: Vector3, out: Vector3) {
    const w = this.axis(new Vector3()).multiplyScalar(this.spin);
    return out.crossVectors(w, v.subVectors(p, this.root.position)).add(this.velocity);
  }

  /** Sphere proxies of the hull in world space, for collisions. */
  colliders() {
    this.localColliders.forEach((c, i) => this.worldColliders[i].center.copy(c.c).applyMatrix4(this.root.matrixWorld));
    return this.worldColliders;
  }

  dispose() {
    this.root.removeFromParent();
  }
}

function makeGlow() {
  const [c, g] = canvas(64, 64);
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(0.25, "rgba(255,240,210,0.6)");
  grd.addColorStop(1, "rgba(255,240,210,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}

// Keep a single instance: the geometry is big and every docking run reuses it.
let shared: Station | null = null;
export function getStation() {
  return (shared ??= new Station());
}

