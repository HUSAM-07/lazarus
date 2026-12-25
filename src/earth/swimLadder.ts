import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Vector3 } from "three";
import { Kit } from "../ship/parts";
import { withEarthLight } from "./light";

/** Starboard service hatch at the neck, aft of the forebody and ahead of the wing.
 * Heights and offsets are metres in the scaled ship frame. */
export const LADDER_TOP = new Vector3(4.16, 0.38, -8.1);

// Half-beams in the ship's frame at the fuselage loft stations (including aft nacelles).
const HULL_WIDTH = [
  [-42.7, 0], [-39.0, 3.0], [-31.2, 5.04], [-21.6, 5.52], [-13.8, 4.68],
  [-13.65, 3.7], [-6.0, 3.24], [-2.4, 4.08], [6.0, 5.40], [16.8, 8.45],
  [27.6, 8.45], [31.8, 3.6], [32.1, 0],
] as const;
export function halfBeam(z: number) {
  if (z < HULL_WIDTH[0][0]) return 0;
  for (let i = 1; i < HULL_WIDTH.length; i++) {
    const [end, wide] = HULL_WIDTH[i];
    if (z > end) continue;
    const [start, narrow] = HULL_WIDTH[i - 1];
    return .28 + narrow + (wide - narrow) * ((z - start) / (end - start));
  }
  return 0;
}
export function makeSwimLadder() {
  const root = new Group(), rails = new Kit(), top = LADDER_TOP;
  const metal = withEarthLight(new MeshStandardMaterial({ color: 0xb8aca0, roughness: 0.53 }));
  const opening = withEarthLight(new MeshStandardMaterial({ color: 0x17232b, roughness: 0.88 }));
  const hatch = new Mesh(new BoxGeometry(.11, 1.85, .92), opening);
  hatch.position.set(top.x - .70, top.y + .93, top.z);
  root.add(hatch);
  for (const side of [-.30, .30]) {
    rails.rod([-.65, .90, side], [0, .90, side], .04);
    rails.rod([0, .90, side], [0, -7.45, side], .034);
  }
  for (let i = 0; i < 24; i++) rails.add(new BoxGeometry(.095, .045, .6), [0, -.32 * i, 0]);
  const ladder = new Mesh(rails.bake(), metal);
  ladder.position.copy(top);
  root.add(ladder);
  root.name = "Water recovery ladder";
  return { root, ladder };
}
