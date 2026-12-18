import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PointLight,
  RepeatWrapping,
  ShaderMaterial,
  Shape,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TorusGeometry,
  type Texture,
} from "three";
import { mulberry32 } from "../engine/noise";

/**
 * The hero ship, modelled in code from the concept art: a white arrowhead
 * hull, a raised spine with a blue cockpit canopy, a dark keel full of glowing
 * trim, and two big ring-engine nacelles at the rear.
 *
 * Convention: the ship's nose points down -Z, up is +Y (three.js camera style).
 * Building a model from primitives like this is called "kitbashing".
 */

const CYAN = new Color(0.25, 0.85, 1.0);

/** Panel-line texture painted on a <canvas> at startup. */
function makePanelTexture(): Texture {
  const s = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = s;
  const ctx = canvas.getContext("2d")!;
  const rand = mulberry32(42);
  ctx.fillStyle = "#e9ecef";
  ctx.fillRect(0, 0, s, s);
  // Plates of slightly different whites
  for (let i = 0; i < 140; i++) {
    const w = 40 + rand() * 260, h = 30 + rand() * 180;
    const x = rand() * s, y = rand() * s;
    const v = 215 + Math.floor(rand() * 35);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = "rgba(60,70,80,0.55)";
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
  }
  // Greebles: small dark vents and hatches
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = `rgba(40,48,58,${0.4 + rand() * 0.4})`;
    ctx.fillRect(rand() * s, rand() * s, 6 + rand() * 30, 3 + rand() * 8);
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.repeat.set(1 / 40, 1 / 40); // extrude UVs are in metres → 1 tile per 40 m
  tex.anisotropy = 8;
  return tex;
}

/** Extrude a top-down outline (x = right, y = forward) into a flat hull slab. */
function slab(points: [number, number][], thickness: number, bevel: number) {
  const shape = new Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (const [x, y] of points.slice(1)) shape.lineTo(x, y);
  shape.closePath();
  const geo = new ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  // Shape lives in XY; rotate so "forward" (+y) → -Z and extrusion → +Y.
  geo.rotateX(-Math.PI / 2);
  return geo;
}

export interface EngineControls {
  /** -1..1 stick/strafe values used to swivel the engine pods. */
  pitch: number;
  yaw: number;
  roll: number;
  lift: number;
  strafe: number;
}

export interface ShipGuns {
  /** World-space barrel tips, for spawning bolts. */
  muzzles: Object3D[];
  /** 0 = stowed inside the hull, 1 = fully deployed. */
  setDeploy(t: number): void;
  /** Recoil + muzzle flash on barrel i. */
  fire(i: number): void;
  /** 0..1 barrel heat → glowing vents and muzzle rings. */
  setHeat(h: number): void;
}

export interface ShipModel {
  root: Group;
  guns: ShipGuns;
  /** Call every frame: throttle 0..1 (boost can exceed 1). */
  update(time: number, dt: number, throttle: number, boosting: boolean, controls: EngineControls): void;
  setEnvMap(tex: Texture): void;
}

const STOWED_Y = 0.6;
const DEPLOYED_Y = 5.2;

function makeFlashTexture(): CanvasTexture {
  const s = 128;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = s;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.25, "rgba(255,200,140,0.7)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  return new CanvasTexture(canvas);
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function createShipModel(): ShipModel {
  const root = new Group();
  root.name = "ship";
  const panel = makePanelTexture();

  const hullMat = new MeshStandardMaterial({
    color: 0xffffff,
    map: panel,
    roughness: 0.38,
    metalness: 0.25,
  });
  const darkMat = new MeshStandardMaterial({ color: 0x1b2129, roughness: 0.6, metalness: 0.7 });
  const trimMat = new MeshStandardMaterial({ color: 0x3a4450, roughness: 0.5, metalness: 0.8 });
  const glassMat = new MeshStandardMaterial({
    color: 0x0a2540,
    emissive: new Color(0.1, 0.35, 0.8),
    emissiveIntensity: 0.9,
    roughness: 0.08,
    metalness: 0.9,
  });
  const glowMat = new MeshBasicMaterial({ color: CYAN.clone().multiplyScalar(4) });
  const glowSoftMat = new MeshBasicMaterial({ color: CYAN.clone().multiplyScalar(1.6) });

  const add = (m: Mesh) => {
    root.add(m);
    return m;
  };

  // --- Main hull: arrowhead slab
  const hullOutline: [number, number][] = [
    [0, 34], [3.5, 26], [7, 10], [14, -4], [15.5, -16], [10, -26],
    [-10, -26], [-15.5, -16], [-14, -4], [-7, 10], [-3.5, 26],
  ];
  add(new Mesh(slab(hullOutline, 3.2, 1.0), hullMat)).position.y = -1.6;

  // --- Dark keel underneath (the "trench" full of lights in the concept art)
  const keelOutline: [number, number][] = [
    [0, 28], [5, 12], [11, -4], [11, -22], [-11, -22], [-11, -4], [-5, 12],
  ];
  add(new Mesh(slab(keelOutline, 3.5, 0.6), darkMat)).position.y = -5.6;

  // --- Raised spine / superstructure
  const spineOutline: [number, number][] = [
    [0, 20], [3.5, 8], [6.5, -8], [6, -22], [-6, -22], [-6.5, -8], [-3.5, 8],
  ];
  add(new Mesh(slab(spineOutline, 3.0, 1.2), hullMat)).position.y = 1.8;

  // --- Cockpit canopy (glowing blue glass)
  const canopy = add(new Mesh(slab([[0, 9], [2.6, 3], [2.4, -4], [-2.4, -4], [-2.6, 3]], 1.4, 0.8), glassMat));
  canopy.position.set(0, 5.2, -2);

  // --- Side trim lights along the keel
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const light = add(new Mesh(new BoxGeometry(0.4, 0.5, 2.2), i % 2 ? glowSoftMat : glowMat));
      light.position.set(side * (9.4 - i * 0.6), -4.2, 6 - i * 4.2);
      light.rotation.y = side * 0.32;
    }
    // Dark panel inset on the top hull
    const inset = add(new Mesh(new BoxGeometry(3.2, 0.4, 14), trimMat));
    inset.position.set(side * 9.5, 1.7, -8);
    inset.rotation.y = side * 0.12;
  }

  // --- Antenna mast
  const mast = add(new Mesh(new CylinderGeometry(0.12, 0.2, 7, 6), trimMat));
  mast.position.set(0, 8.5, 12);

  // --- Engine nacelles with ring exhausts
  const plumeMats: ShaderMaterial[] = [];
  const plumes: Mesh[] = [];
  const engineLights: PointLight[] = [];
  const pods: { pod: Group; side: number }[] = [];
  for (const side of [-1, 1]) {
    const nacelle = new Group();
    nacelle.position.set(side * 20, 1.5, 19);
    root.add(nacelle);
    // Everything except the pylon lives in `pod`, which swivels (gimbals)
    // to vector thrust — the pylon stays bolted to the hull.
    const pod = new Group();
    nacelle.add(pod);
    pods.push({ pod, side });

    const body = new Mesh(new CylinderGeometry(6.2, 5.6, 14, 40, 1, true), hullMat);
    body.rotation.x = Math.PI / 2;
    pod.add(body);
    const front = new Mesh(new ConeGeometry(5.6, 5, 40, 1, true), hullMat);
    front.rotation.x = -Math.PI / 2;
    front.position.z = -9.5;
    pod.add(front);
    const band = new Mesh(new TorusGeometry(6.25, 0.5, 12, 48), trimMat);
    band.position.z = -2;
    pod.add(band);

    // Rear: the iconic glowing ring + dark turbine face with a hot core
    const ring = new Mesh(new TorusGeometry(5.3, 0.65, 16, 64), glowMat);
    ring.position.z = 7.1;
    pod.add(ring);
    const face = new Mesh(new CircleGeometry(4.7, 48), darkMat);
    face.position.z = 6.6;
    face.rotation.y = Math.PI; // face backwards (+Z)
    pod.add(face);
    const core = new Mesh(new CircleGeometry(2.0, 32), glowSoftMat);
    core.position.z = 6.7;
    core.rotation.y = Math.PI;
    pod.add(core);

    // Exhaust plume: additive cone whose length follows the throttle.
    const plumeMat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
      uniforms: { uTime: { value: 0 }, uPower: { value: 0 }, uColor: { value: CYAN } },
      vertexShader: /* glsl */ `
        varying float vAlong;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vAlong = 1.0 - uv.y; // 1 at the nozzle, 0 at the tip
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uPower;
        uniform vec3 uColor;
        varying float vAlong;
        varying vec2 vUv;
        void main() {
          float flicker = 0.85 + 0.15 * sin(uTime * 60.0 + vUv.x * 30.0);
          // Clamp: interpolation can dip a hair below 0, and pow(<0) = NaN,
          // which bloom would smear across the whole HDR frame.
          float t = clamp(vAlong, 0.0, 1.0);
          float a = pow(t, 1.6) * flicker * uPower;
          vec3 col = mix(uColor, vec3(1.0), pow(t, 4.0)) * 3.0;
          gl_FragColor = vec4(col * a, a);
        }`,
    });
    plumeMats.push(plumeMat);
    const plume = new Mesh(new ConeGeometry(4.2, 1, 32, 1, true), plumeMat);
    plume.geometry.translate(0, 0.5, 0); // wide base at the pivot, tip at +1
    plume.rotation.x = Math.PI / 2; // +Y → +Z: point out the back
    plume.position.z = 7.2;
    pod.add(plume);
    plumes.push(plume);

    // Pylon connecting nacelle to hull
    const pylon = new Mesh(new BoxGeometry(8, 1.6, 9), hullMat);
    pylon.position.set(-side * 6, -0.5, 0);
    pylon.rotation.z = side * 0.18;
    nacelle.add(pylon);

    // Real light from each engine, so the hull gets lit cyan from behind.
    const engineLight = new PointLight(CYAN, 0, 90, 2);
    engineLight.position.z = 12;
    pod.add(engineLight);
    engineLights.push(engineLight);
  }

  // --- Twin plasma cannons. Stowed, they hide inside the hull; deployed,
  // the housings rise out of the upper flanks and the barrels telescope
  // forward — on top, so the chase camera can actually see them.
  const gunMat = new MeshStandardMaterial({ color: 0x2a313b, roughness: 0.35, metalness: 0.9 });
  const heatMat = new MeshBasicMaterial({ color: new Color(1, 0.3, 0.1) });
  const armedMat = new MeshBasicMaterial({ color: new Color(4, 1.1, 0.35) });
  const guns: { mount: Group; barrel: Mesh; muzzle: Object3D; flash: Sprite; recoil: number }[] = [];
  const flashTex = makeFlashTexture();
  for (const side of [-1, 1]) {
    const mount = new Group();
    mount.position.set(side * 10.5, STOWED_Y, 3);
    root.add(mount);
    // Hydraulic strut connecting the turret to the hull
    const strut = new Mesh(new BoxGeometry(1.6, 4, 3), trimMat);
    strut.position.set(0, -2.2, 1);
    mount.add(strut);
    const housing = new Mesh(new BoxGeometry(3.8, 2.8, 10), hullMat);
    mount.add(housing);
    const armour = new Mesh(new BoxGeometry(4.2, 0.6, 7.5), trimMat);
    armour.position.set(0, 1.6, 0.6);
    mount.add(armour);
    const fin = new Mesh(new BoxGeometry(0.4, 1.8, 6), hullMat);
    fin.position.set(side * 2.1, 0.6, 1.2);
    mount.add(fin);
    // Status stripe: tells you at a glance the guns are live
    const stripe = new Mesh(new BoxGeometry(0.25, 0.5, 8), armedMat);
    stripe.position.set(-side * 1.95, 0, 0);
    mount.add(stripe);
    // Heat vents on top glow as the barrels heat up
    for (let v = 0; v < 3; v++) {
      const vent = new Mesh(new BoxGeometry(2.6, 0.25, 0.6), heatMat);
      vent.position.set(0, 1.95, 2.6 - v * 1.1);
      mount.add(vent);
    }

    // Barrel geometry pivots at its base so scaling Z telescopes it forward.
    const barrelGeo = new CylinderGeometry(0.7, 0.95, 15, 16);
    barrelGeo.translate(0, 7, 0);
    barrelGeo.rotateX(-Math.PI / 2); // +Y → -Z
    const barrel = new Mesh(barrelGeo, gunMat);
    barrel.position.z = -5;
    mount.add(barrel);
    const muzzleRing = new Mesh(new TorusGeometry(0.95, 0.28, 8, 20), heatMat);
    muzzleRing.position.z = -15;
    barrel.add(muzzleRing);
    const muzzle = new Object3D();
    muzzle.position.z = -15.6;
    barrel.add(muzzle);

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
    guns.push({ mount, barrel, muzzle, flash, recoil: 0 });
  }
  let deploy = 0;

  // --- Navigation lights: red port, green starboard, white strobe
  const navRed = add(new Mesh(new BoxGeometry(0.8, 0.8, 0.8), new MeshBasicMaterial({ color: new Color(6, 0.2, 0.2) })));
  navRed.position.set(-15.8, -0.3, -16);
  const navGreen = add(new Mesh(new BoxGeometry(0.8, 0.8, 0.8), new MeshBasicMaterial({ color: new Color(0.2, 6, 0.4) })));
  navGreen.position.set(15.8, -0.3, -16);
  const strobeMat = new MeshBasicMaterial({ color: new Color(8, 8, 8) });
  const strobe = add(new Mesh(new BoxGeometry(0.6, 0.6, 0.6), strobeMat));
  strobe.position.set(0, 12.1, 12);

  root.traverse((o) => {
    if ((o as Mesh).isMesh) {
      o.castShadow = false;
      o.receiveShadow = false;
    }
  });

  const shaded = [hullMat, darkMat, trimMat, glassMat, gunMat];
  const coolColor = new Color(0.15, 0.04, 0.02);
  const hotColor = new Color(6, 1.6, 0.4);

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
    setEnvMap(tex) {
      for (const m of shaded) {
        m.envMap = tex;
        m.envMapIntensity = 0.7;
        m.needsUpdate = true;
      }
    },
    update(time, dt, throttle, boosting, c) {
      // Thrust vectoring: pods pitch with the stick/lift, toe in for yaw, and
      // counter-rotate for roll (one up, one down) — like a real tilt-engine.
      const k = 1 - Math.exp(-8 * dt);
      for (const { pod, side } of pods) {
        const targetX = -c.pitch * 0.22 - c.lift * 0.18 + side * c.roll * 0.12;
        const targetY = c.yaw * 0.15 - c.strafe * 0.12;
        pod.rotation.x += (targetX - pod.rotation.x) * k;
        pod.rotation.y += (targetY - pod.rotation.y) * k;
      }

      // Cannons: housing drops first, then the barrel telescopes out.
      for (const g of guns) {
        g.mount.position.y = STOWED_Y + (DEPLOYED_Y - STOWED_Y) * smooth(0, 0.55, deploy);
        g.barrel.scale.z = 0.12 + 0.88 * smooth(0.45, 1, deploy);
        g.recoil = Math.max(0, g.recoil - dt * 9);
        g.barrel.position.z = -5 + g.recoil * 1.8;
        g.flash.visible = g.recoil > 0.55;
        g.flash.scale.setScalar(5 + Math.random() * 4);
        g.flash.material.rotation = Math.random() * Math.PI;
        g.mount.visible = deploy > 0.001;
      }

      const power = Math.min(1.6, 0.15 + throttle * (boosting ? 1.4 : 0.9));
      for (const pm of plumeMats) {
        pm.uniforms.uTime.value = time;
        pm.uniforms.uPower.value = power;
      }
      for (const p of plumes) {
        p.scale.set(1, 6 + power * (boosting ? 40 : 18), 1);
      }
      for (const l of engineLights) l.intensity = 400 + power * 1800;
      strobe.visible = time % 1.5 < 0.08;
    },
  };
}
