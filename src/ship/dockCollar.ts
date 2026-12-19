import { BoxGeometry, CylinderGeometry, Group, Mesh, TorusGeometry, Vector3 } from "three";
import { weathered } from "./hullMaterial";
import { Kit, smooth } from "./parts";

/**
 * The Lazarus's docking collar: an androgynous soft-capture ring (three
 * guide petals, like the IDSS standard the ISS's IDA uses) on a telescoping
 * tube that runs out of the nose. Stowed, the tube sits inside the nose cone
 * and the petals fold flat; deployed, it reaches 7 m ahead of the hull, past
 * the sensor prongs, so ring meets ring before anything else touches.
 *
 * Ship-root coordinates (the hull's 1.2× scale already applied).
 */

/** Centre of the collar's mating face when deployed. */
export const DOCK_TIP = new Vector3(0, 0.8, -49.6);
const STOWED_Z = -42.2;
const RING_R = 2.75;

export interface DockCollar {
  root: Group;
  /** 0 stowed → 1 deployed. */
  extend: number;
  target: number;
  update(dt: number): void;
}

export function createDockCollar(): DockCollar {
  const steel = weathered({ color: 0xa3a9b0, roughness: 0.36, metalness: 0.85 }, 0.4, "collar-steel");
  const dark = weathered({ color: 0x30343a, roughness: 0.5, metalness: 0.6 }, 0.3, "collar-dark");
  const root = new Group();
  root.name = "dock-collar";

  // Tube: two telescoping stages.
  const outer = new Mesh(new CylinderGeometry(1.25, 1.35, 4.2, 20, 1, true), dark);
  outer.rotation.x = Math.PI / 2;
  const inner = new Mesh(new CylinderGeometry(1.05, 1.05, 4.2, 20, 1, true), steel);
  inner.rotation.x = Math.PI / 2;
  root.add(outer, inner);

  // Ring with its six attenuator struts and three petals (hinged so they fold).
  const head = new Group();
  root.add(head);
  head.add(
    new Mesh(
      (() => {
        const k = new Kit();
        k.add(new TorusGeometry(RING_R, 0.3, 10, 40), [0, 0, 0]);
        k.add(new CylinderGeometry(RING_R - 0.1, RING_R - 0.1, 0.5, 32, 1, true), [0, 0, 0.35], [Math.PI / 2, 0, 0]);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          k.rod([Math.cos(a) * 2.4, Math.sin(a) * 2.4, 0.4], [Math.cos(a + 0.6) * 1.1, Math.sin(a + 0.6) * 1.1, 2.4], 0.1, 5);
        }
        return k.bake();
      })(),
      steel,
    ),
  );
  const petals: Group[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
    const hinge = new Group();
    hinge.position.set(Math.cos(a) * RING_R, Math.sin(a) * RING_R, 0);
    hinge.rotation.z = a - Math.PI / 2;
    const petal = new Mesh(new BoxGeometry(1.5, 0.22, 1.8), dark);
    petal.position.set(0, 0, -0.9);
    hinge.add(petal);
    head.add(hinge);
    petals.push(hinge);
  }
  // Latch hooks around the ring (they show up in the docking camera).
  const hooks = new Mesh(
    (() => {
      const k = new Kit();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + 0.13;
        k.add(new BoxGeometry(0.28, 0.5, 0.5), [Math.cos(a) * (RING_R + 0.35), Math.sin(a) * (RING_R + 0.35), 0.5], [0, 0, a]);
      }
      return k.bake();
    })(),
    dark,
  );
  head.add(hooks);

  const collar: DockCollar = {
    root,
    extend: 0,
    target: 0,
    update(dt) {
      // ~2.4 s to run out; the petals open over the last third.
      collar.extend += Math.sign(collar.target - collar.extend) * Math.min(Math.abs(collar.target - collar.extend), dt / 2.4);
      const e = collar.extend;
      const run = smooth(0, 0.75, e);
      const open = smooth(0.6, 1, e);
      const tip = STOWED_Z + (DOCK_TIP.z - STOWED_Z) * run;
      head.position.set(0, DOCK_TIP.y, tip);
      head.scale.setScalar(0.42 + 0.58 * open);
      for (const p of petals) p.rotation.x = -(1 - open) * 1.4;
      outer.position.set(0, DOCK_TIP.y, STOWED_Z + 2.4 + (tip - STOWED_Z) * 0.35);
      inner.position.set(0, DOCK_TIP.y, tip + 2.3);
      root.visible = e > 0.001;
    },
  };
  collar.update(0);
  return collar;
}
