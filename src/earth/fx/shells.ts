import { Box3, Mesh, Vector3, type BufferGeometry, type Material, type Object3D } from "three";

/**
 * What the air sees of the ship: every sizeable solid mesh, found by looking
 * rather than by name, so the effects wrap whatever craft they are given.
 * Each part gets twins that share its geometry (no copies): one for the glow
 * on the skin, one for the depth picture the plasma is cut against.
 */
export interface Part {
  source: Mesh;
  /** A long thin panel (a wing): its leading edge and tip in its own frame. */
  wing: { root: Vector3; tip: Vector3; trail: Vector3; side: number } | null;
}

/** Smaller than this (m, bounding radius) and nobody can see it glow from 110 m. */
const MIN_RADIUS = 3.2;

export function findParts(ship: Object3D): Part[] {
  const parts: Part[] = [], size = new Vector3(), box = new Box3(), at = new Vector3(), scale = new Vector3(), local = new Vector3();
  ship.updateWorldMatrix(true, true);
  ship.traverse((o) => {
    const m = o as Mesh, mat = m.material as Material & { isMeshStandardMaterial?: boolean };
    if (!m.isMesh || Array.isArray(mat) || !mat.isMeshStandardMaterial || mat.transparent) return;
    const g = m.geometry as BufferGeometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    scale.setFromMatrixScale(m.matrixWorld);
    if (g.boundingSphere!.radius * Math.abs(scale.y) < MIN_RADIUS) return;
    if (!g.boundingBox) g.computeBoundingBox();
    box.copy(g.boundingBox!).getSize(size);
    let wing: Part["wing"] = null;
    if (size.x > 20 && size.y < 1.5 && size.z < 14) {
      const x1 = box.max.x, front = box.min.z;
      wing = { root: new Vector3(1, 0, front + 0.6), tip: new Vector3(x1 - 2.6, 0, front * 0.78), trail: new Vector3(x1 - 0.6, 0, box.max.z * 0.6), side: 0 };
      ship.worldToLocal(local.copy(wing.tip).applyMatrix4(m.matrixWorld));
      wing.side = Math.sign(local.x);
    }
    at.setFromMatrixPosition(m.matrixWorld);
    parts.push({ source: m, wing });
  });
  return parts;
}
