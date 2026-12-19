import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshStandardMaterial,
  Vector2,
  type Material,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/**
 * The missile, in metres, pointing down -Z (the ship's forward), centred on
 * its pylon attach point.
 *
 * A real air-to-air missile is a long thin tube: ~0.36 m wide and 6.8 m long
 * here, with an ogive (curved-cone) radome, four canards that steer it and
 * four tail fins that keep it stable. The parts are merged into ONE geometry
 * per material, so a whole missile is three draw calls however many parts it
 * has: white airframe, dark metal (radome, nozzle, rails), and a warning band.
 */
const R = 0.36;
export const MISSILE_LENGTH = 6.8;
const TAIL = MISSILE_LENGTH / 2; // +Z end
const NOSE = -MISSILE_LENGTH / 2; // -Z end

/** Body of revolution along -Z from a (radius, z) profile. */
function lathe(points: [number, number][], segments = 18) {
  // LatheGeometry spins around +Y; we lay it along Z afterwards.
  const geo = new LatheGeometry(
    points.map(([r, z]) => new Vector2(r, z)),
    segments,
  );
  geo.rotateX(Math.PI / 2); // +Y → +Z
  return geo;
}

function finSet(count: number, z: number, span: number, chord: number, roll: number) {
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < count; i++) {
    // A thin swept plate: the box is sheared so the leading edge rakes back.
    const fin = new BoxGeometry(0.05, span, chord);
    const p = fin.getAttribute("position");
    for (let v = 0; v < p.count; v++) {
      const y = p.getY(v) + span / 2; // 0 at the root, span at the tip
      if (p.getZ(v) < 0) p.setZ(v, p.getZ(v) + y * 0.55); // sweep the leading edge
    }
    fin.computeVertexNormals();
    fin.translate(0, R + span / 2 - 0.02, z);
    fin.rotateZ(roll + (i * Math.PI * 2) / count);
    parts.push(fin);
  }
  return parts;
}

let cached: { airframe: BufferGeometry; dark: BufferGeometry; band: BufferGeometry } | null = null;

function geometries() {
  if (cached) return cached;
  // Airframe: the tube, an ogive shoulder, tail fins and canards.
  // Profiles run toward +Z so LatheGeometry's normals face outward.
  const tube = lathe([
    [R * 0.97, NOSE + 1.15],
    [R, NOSE + 1.35],
    [R, TAIL - 0.6],
    [R * 0.92, TAIL - 0.25],
    [0, TAIL - 0.25],
  ]);
  const airframe = mergeGeometries([
    tube,
    ...finSet(4, TAIL - 0.95, 0.62, 1.25, Math.PI / 4),
    ...finSet(4, NOSE + 2.15, 0.26, 0.55, Math.PI / 4),
  ]);

  // Dark parts: a radome (ogive), the motor nozzle and the launch-rail lugs.
  const ogive: [number, number][] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8; // 0 at the shoulder, 1 at the tip
    ogive.push([R * 0.97 * Math.sqrt(1 - t * t) + 0.015, NOSE + 1.15 - t * 1.15]);
  }
  const radome = lathe(ogive.reverse().map(([r, z], i) => [i === 0 ? 0 : r, z] as [number, number]));
  const nozzle = lathe([
    [R * 0.9, TAIL - 0.25],
    [R * 0.72, TAIL - 0.05],
    [R * 0.78, TAIL + 0.12],
    [R * 0.55, TAIL + 0.12],
    [R * 0.5, TAIL - 0.2],
  ]);
  const lugs = [-1.2, 1.4].map((z) => new BoxGeometry(0.16, 0.16, 0.5).translate(0, R + 0.04, z));
  const dark = mergeGeometries([radome, nozzle, ...lugs]);

  // A warning band just behind the radome, and a thin one ahead of the fins.
  const band = mergeGeometries([
    new CylinderGeometry(R * 1.01, R * 1.01, 0.22, 18, 1, true).rotateX(Math.PI / 2).translate(0, 0, NOSE + 1.55),
    new CylinderGeometry(R * 1.01, R * 1.01, 0.08, 18, 1, true).rotateX(Math.PI / 2).translate(0, 0, TAIL - 1.9),
  ]);
  cached = { airframe, dark, band };
  return cached;
}

const bandMaterial = new MeshStandardMaterial({ color: new Color(0.9, 0.28, 0.08), roughness: 0.55, metalness: 0.1 });

/** A complete missile: three meshes sharing cached geometry. */
export function createMissileMesh(hull: Material, metal: Material): Group {
  const g = geometries();
  const root = new Group();
  root.add(new Mesh(g.airframe, hull), new Mesh(g.dark, metal), new Mesh(g.band, bandMaterial));
  return root;
}
