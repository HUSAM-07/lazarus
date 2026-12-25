import { BufferGeometry, Float32BufferAttribute, Matrix4, Vector3 } from "three";

/** A closed, parked coupe from the actual exterior, wheels and glass. Weld within a material and normal
 * octant in 55 mm cells up close. The distant silhouette uses 24 cm cells and smooth normals. */
export async function parkedShape(parts: readonly { geometry: BufferGeometry; matrix: Matrix4 }[], breathe: () => Promise<void>, coarse: boolean) {
  const pos: number[] = [], nor: number[] = [], colour: number[] = [], surface: number[] = [], index: number[] = [];
  const counts: number[] = [], lookup = new Map<number, number>(), v = new Vector3(), n = new Vector3();
  const cell = coarse ? .24 : .055;
  for (const part of parts) {
    const { geometry, matrix } = part, p = geometry.getAttribute("position"), normal = geometry.getAttribute("normal");
    const look = geometry.getAttribute("look"), par = geometry.getAttribute("par"), mapped = new Int32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      const kind = Math.round(look.getW(i) * 255);
      if (kind === 13) { mapped[i] = -1; continue; } // stationary wheel uses its spokes
      v.fromBufferAttribute(p, i).applyMatrix4(matrix);
      n.fromBufferAttribute(normal, i).transformDirection(matrix);
      const cellKey = (Math.round(v.x/cell)+24) + 64*((Math.round(v.y/cell)+6) + 40*(Math.round(v.z/cell)+48));
      const face = coarse ? 0 : (n.x > .5 ? 1 : n.x < -.5 ? 2 : 0) + 3*(n.y > .5 ? 1 : n.y < -.5 ? 2 : 0) + 9*(n.z > .5 ? 1 : n.z < -.5 ? 2 : 0);
      const key = cellKey + 262144 * (face + 27 * (kind + 24 * Math.floor(4*look.getX(i))));
      let at = lookup.get(key);
      if (at === undefined) {
        at = counts.length;
        lookup.set(key, at);
        counts.push(0); pos.push(0,0,0); nor.push(0,0,0);
        const occlusion = .24 + .76 * par.getZ(i);
        colour.push(look.getX(i)**2 * occlusion, look.getY(i)**2 * occlusion, look.getZ(i)**2 * occlusion);
        surface.push(kind);
      }
      mapped[i] = at; counts[at]++;
      const j = at*3;
      pos[j] += v.x; pos[j+1] += v.y; pos[j+2] += v.z;
      nor[j] += n.x; nor[j+1] += n.y; nor[j+2] += n.z;
    }
    const idx = geometry.index!, mirrored = matrix.determinant() < 0;
    for (let i = 0; i < idx.count; i += 3) {
      const a = mapped[idx.getX(i)], b = mapped[idx.getX(i+1)], c = mapped[idx.getX(i+2)];
      if (a < 0 || b < 0 || c < 0 || a === b || a === c || b === c) continue;
      if (mirrored) index.push(a,c,b);
      else index.push(a,b,c);
    }
    await breathe();
  }
  for (let k = 0; k < counts.length; k++) {
    const j = k*3, count = counts[k], length = Math.hypot(nor[j],nor[j+1],nor[j+2]) || 1;
    for (let m = j; m < j+3; m++) { pos[m] /= count; nor[m] /= length; }
  }
  return new BufferGeometry().setAttribute("position",new Float32BufferAttribute(pos,3))
    .setAttribute("normal",new Float32BufferAttribute(nor,3)).setAttribute("color",new Float32BufferAttribute(colour,3))
    .setAttribute("surface",new Float32BufferAttribute(surface,1)).setIndex(index);
}
