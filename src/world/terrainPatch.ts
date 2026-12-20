import { BufferAttribute, BufferGeometry, Mesh, Sphere, Vector3 } from "three";
import { moonTint, moonVertex, type MoonShape } from "./moon";
import { createRockMaterial, type RockMaterial } from "./rockMaterial";

/** Vertices per side of the grid. */
const N = 81;
/** The patch is a disc of this radius (m) on an 80 × 80-cell grid: 2 m between vertices. */
const RADIUS = 80;
const STEP = (2 * RADIUS) / (N - 1);
/** Drift (m) from the patch centre before a fresh patch is built around you. */
const RECENTRE = 24;
/** Above this height (m) or horizontal speed (m/s), the whole-Moon mesh is enough. */
const MAX_ALT = 220;
const MAX_SPEED = 45;

const Y = new Vector3(0, 1, 0);
const X = new Vector3(1, 0, 0);

/**
 * Fine terrain under whoever is near the ground.
 *
 * The Moon is one 94k-vertex icosphere: a vertex every ~14 m. Between
 * vertices the drawn surface is a flat triangle while the physics (landing
 * feet, boots, dust) samples the true height field, and the two disagree by a
 * median 0.3 m, 1.2 m at the 90th percentile, metres on steep ground. That is
 * invisible from orbit and obvious with a lander's foot on it.
 *
 * So near the ground a 160 m disc of the same surface is drawn at 2 m
 * resolution, coloured by the same function, with the same material, and
 * the coarse Moon sinks a few metres inside that disc (in its vertex shader:
 * no discard, so the GPU keeps early depth rejection). Wherever you land or
 * walk, what you see is what the feet stand on.
 *
 * A patch is ~6.6k height samples: built a row at a time inside a per-frame
 * budget into a back buffer, then swapped in, so moving never costs a hitch.
 */
export class TerrainPatch {
  readonly mesh: Mesh;
  readonly material: RockMaterial;
  private geos: BufferGeometry[];
  private front = 0;
  private live = false;
  private job: Generator<void, void> | null = null;
  private jobCentre = new Vector3();
  /** Unit direction of the live patch's centre. */
  private centre = new Vector3();
  private tint = moonTint();
  private dir = new Vector3();

  constructor(
    private shape: MoonShape,
    private moonMaterial: RockMaterial,
  ) {
    this.material = createRockMaterial({ detailFrequency: 0.05, bumpStrength: 1.6, isMoon: true });
    // One clock for both (the lava glow pulses in step).
    this.material.userData.uniforms.uTime = moonMaterial.userData.uniforms.uTime;
    // Only cells inside the disc: one index buffer for both geometries.
    const index: number[] = [];
    for (let j = 0; j < N - 1; j++) {
      for (let i = 0; i < N - 1; i++) {
        const cx = -RADIUS + (i + 0.5) * STEP, cy = -RADIUS + (j + 0.5) * STEP;
        if (cx * cx + cy * cy > RADIUS * RADIUS) continue;
        const a = j * N + i, b = a + 1, c = a + N, d = c + 1;
        index.push(a, b, c, b, d, c); // counter-clockwise seen from above (e1 × e2 = up)
      }
    }
    this.geos = [0, 1].map(() => {
      const g = new BufferGeometry();
      g.setIndex(index);
      g.setAttribute("position", new BufferAttribute(new Float32Array(N * N * 3), 3));
      g.setAttribute("normal", new BufferAttribute(new Float32Array(N * N * 3), 3));
      g.setAttribute("color", new BufferAttribute(new Float32Array(N * N * 3), 3));
      g.setAttribute("glow", new BufferAttribute(new Float32Array(N * N), 1));
      return g;
    });
    this.mesh = new Mesh(this.geos[0], this.material);
    this.mesh.name = "terrain-patch";
    this.mesh.visible = false;
  }

  /**
   * Per frame. `focus` is the ship or the astronaut (world = Moon space), `alt` its height above
   * the ground and `hSpeed` its horizontal speed; `budgetMs` caps the build work this frame.
   */
  update(focus: Vector3, alt: number, hSpeed: number, budgetMs = 2) {
    if (alt > MAX_ALT || hSpeed > MAX_SPEED) {
      this.job = null;
      if (this.live) this.setLive(false);
      return;
    }
    const dir = this.dir.copy(focus).normalize();
    if (!this.job && (!this.live || dir.angleTo(this.centre) * this.shape.radius > RECENTRE)) {
      this.jobCentre.copy(dir);
      this.job = this.build(this.geos[1 - this.front], this.jobCentre);
    }
    if (!this.job) return;
    const end = performance.now() + budgetMs;
    while (performance.now() < end) {
      if (this.job.next().done) {
        this.job = null;
        this.front = 1 - this.front;
        this.mesh.geometry = this.geos[this.front];
        this.centre.copy(this.jobCentre);
        this.setLive(true);
        break;
      }
    }
  }

  /**
   * The ground changed within `reach` m of `dir` (a crater): rebuild the
   * patch if it covers that spot. The live patch stays up until the new one
   * is ready.
   */
  touch(dir: Vector3, reach: number) {
    const c = this.job ? this.jobCentre : this.live ? this.centre : null;
    if (!c || c.angleTo(dir) * this.shape.radius > RADIUS + reach) return;
    this.jobCentre.copy(c);
    this.job = this.build(this.geos[1 - this.front], this.jobCentre);
  }

  /** Off (a new mission, leaving the Moon): the coarse Moon is whole again. */
  reset() {
    this.job = null;
    this.setLive(false);
  }

  private setLive(on: boolean) {
    this.live = on;
    this.mesh.visible = on;
    const hole = this.moonMaterial.userData.uniforms.uHole.value;
    if (!on) hole.w = 0;
    else {
      const r = this.shape.surfaceRadius(this.centre);
      hole.set(this.centre.x * r, this.centre.y * r, this.centre.z * r, RADIUS);
    }
  }

  private *build(geo: BufferGeometry, c: Vector3): Generator<void, void> {
    const e1 = new Vector3().crossVectors(c, Math.abs(c.y) < 0.9 ? Y : X).normalize();
    const e2 = new Vector3().crossVectors(c, e1);
    const R = this.shape.radius;
    const pos = geo.getAttribute("position") as BufferAttribute;
    const col = geo.getAttribute("color") as BufferAttribute;
    const glow = geo.getAttribute("glow") as BufferAttribute;
    const P = pos.array as Float32Array, C = col.array as Float32Array, G = glow.array as Float32Array;
    const d = new Vector3();
    const s = { height: 0, glow: 0, mare: 0 };
    const reach = (RADIUS + 2 * STEP) ** 2;
    for (let j = 0; j < N; j++) {
      const y = -RADIUS + j * STEP;
      for (let i = 0; i < N; i++) {
        const x = -RADIUS + i * STEP;
        const k = j * N + i;
        // Corners outside the disc are never drawn: skip their samples.
        if (x * x + y * y > reach) continue;
        d.copy(c).multiplyScalar(R).addScaledVector(e1, x).addScaledVector(e2, y).normalize();
        const r = moonVertex(this.shape, this.tint, d, s, C, k);
        P[k * 3] = d.x * r;
        P[k * 3 + 1] = d.y * r;
        P[k * 3 + 2] = d.z * r;
        G[k] = s.glow;
      }
      yield;
    }
    pos.needsUpdate = col.needsUpdate = glow.needsUpdate = true;
    geo.computeVertexNormals();
    // (Skipped corners sit at the origin: set the bounds from the disc, not the buffer.)
    geo.boundingSphere ??= new Sphere();
    geo.boundingSphere.center.copy(c).multiplyScalar(this.shape.surfaceRadius(c));
    geo.boundingSphere.radius = RADIUS * 1.2;
  }
}
