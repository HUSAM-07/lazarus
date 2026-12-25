import { Group, Vector3, type Camera, type Object3D, type PerspectiveCamera, type WebGLRenderer } from "three";
import type { AirTelemetry } from "../flight/types";
import type { GroundKind } from "../types";
import { createPlasma } from "./plasma";
import { createRibbons } from "./ribbons";
import { createWash } from "./wash";

/**
 * Everything the ship does to the air, and the air to the ship: entry plasma,
 * the glow it leaves on the skin, wing-tip vortices, the cone at Mach 1,
 * contrails, and dust, spray and smoke near the ground.
 *
 * Add `object` to the ship: it then follows it from scene to scene (its parts
 * place themselves in the world, so the ship's motion doesn't drag the trails
 * along). Call `update` last thing before drawing, once the ship and the
 * camera are where they will be drawn. Nothing here allocates per frame.
 *
 * On the Earth also put `pass` after the clouds and set `pass.active`.
 */
export interface EntryFxOptions {
  /** Gas and vapour are marched off screen inside `update`; without it only the skin glow, sparks and white-out show. */
  renderer?: WebGLRenderer;
  /** Wheel contacts in the ship's frame (`ship.belly.feet`). */
  feet?: readonly Vector3[];
  /** Low quality: gas marched at a third of the resolution instead of half. */
  low?: boolean;
}

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Skin temperatures (K): first visible red, and as bright as it gets. */
const RED = 780, BRIGHT = 1900;
/** Four tips, then two engines. */
const TIPS = 4, ENGINES = 2;

export function createEntryFx(ship: Object3D, opts: EntryFxOptions = {}) {
  const object = new Group();
  object.name = "entry-fx";
  const plasma = createPlasma(ship, opts.renderer ?? null, opts.low);
  const ribbons = createRibbons(TIPS + ENGINES);
  const wash = createWash();
  object.add(plasma.object, ribbons.mesh, wash.object);
  for (let i = 0; i < TIPS; i++) ribbons.setup(i, 1.5, 0.22, 1.5, 3);
  for (let i = 0; i < ENGINES; i++) ribbons.setup(TIPS + i, 11, 1.2, 9, 32);

  const tips = plasma.parts.filter((p) => p.wing).slice(0, TIPS);
  const nozzles = [new Vector3(-4.7, -1.6, 38), new Vector3(4.7, -1.6, 38)];
  const feet = opts.feet ?? [new Vector3(-4, -10, -27.6), new Vector3(4, -10, -27.6), new Vector3(-7.2, -10, 18.6), new Vector3(7.2, -10, 18.6)];
  const p = new Vector3(), at = new Vector3(), v = new Vector3();
  let heat = 0, vapour = 0, cone = 0, trail = 0, glow = 0;
  const ease = (from: number, to: number, dt: number, up: number, downRate: number) => from + (to - from) * (1 - Math.exp(-dt * (to > from ? up : downRate)));

  const fx = {
    object,
    pass: plasma.pass,
    /** 0..1: fills the view with moving plasma (1 = nothing shows through). Yours to animate; works in either scene. */
    whiteout: 0,
    update(t: AirTelemetry, velocity: Vector3, camera: PerspectiveCamera, dt: number, time: number) {
      heat = ease(heat, t.heat, dt, 6, 3);
      glow = ease(glow, smooth(RED, BRIGHT, t.skin), dt, 4, 4);
      // Damp sea air to about 3 km, dry above 5; none of this shows in dry air.
      const damp = 1 - smooth(2800, 5200, t.asl), flying = t.airspeed > 45 && !t.landed && !t.afloat ? 1 : 0;
      // Low pressure over a wing working hard: from 2.5 g, or a high angle of attack at any weight.
      const hard = Math.max(smooth(2.4, 5.2, Math.abs(t.g)), smooth(11, 19, t.aoa) * smooth(55, 110, t.airspeed) * 0.8);
      vapour = ease(vapour, hard * damp * flying * (t.mach < 1.3 ? 1 : 0), dt, 5, 3.5);
      const near1 = (t.mach - 0.985) / (t.mach < 0.985 ? 0.035 : 0.05);
      cone = ease(cone, Math.exp(-near1 * near1) * damp * flying, dt, 7, 4);
      // Contrails: air below −40 °C, thick enough to hold ice.
      trail = ease(trail, smooth(7200, 8400, t.asl) * (1 - smooth(14000, 17000, t.asl)) * flying * (0.35 + 0.65 * Math.min(1, t.throttle * 1.5)), dt, 1.5, 1.5);

      ship.updateWorldMatrix(true, true);
      at.setFromMatrixPosition(ship.matrixWorld);
      const vortex = Math.max(vapour, smooth(1.7, 3.2, Math.abs(t.g)) * damp * flying * 0.7);
      for (let i = 0; i < tips.length; i++) {
        p.copy(tips[i].wing!.trail).applyMatrix4(tips[i].source.matrixWorld);
        // The upper pair carries the lift; the lower tips only smoke when it is really pulling.
        ribbons.head(i, p, (i < 2 ? 0.75 : 0.4) * smooth(i < 2 ? 0.03 : 0.3, 0.8, vortex));
      }
      for (let i = 0; i < ENGINES; i++) ribbons.head(TIPS + i, p.copy(nozzles[i]).applyMatrix4(ship.matrixWorld), trail * 0.62);
      ribbons.update(dt);
      // Spent jets: hover thrust, whatever the main engines do.
      wash.update(dt, camera as Camera, at, at.y - t.agl - (t.gear > 0.5 ? 10.08 : 4), t.surface, t.landed || t.afloat ? t.hover * t.thrust * 0.6 : t.hover);
      plasma.update(heat, glow, vapour, cone, fx.whiteout, velocity, camera, dt, time);
    },
    /** Wheels or struts meet the ground. */
    touchdown(kind: GroundKind, sink: number, velocity: Vector3) {
      ship.updateWorldMatrix(true, false);
      for (const f of feet) wash.touch(p.copy(f).applyMatrix4(ship.matrixWorld), velocity, Math.abs(sink), kind);
    },
    waterImpact: wash.waterImpact,
    splash(sink: number, velocity: Vector3) {
      wash.splash(v.setFromMatrixPosition(ship.matrixWorld), velocity, Math.abs(sink));
    },
    /** After a jump (swapping scenes, respawning): leave no streaks across the sky. */
    reset() {
      ribbons.clear();
      wash.clear();
      heat = vapour = cone = trail = glow = 0;
    },
    /**
     * Compile every shader now, on a loading screen or in flight, instead of at the first flame.
     * Main scene materials are compiled for `scene`'s lights and the current render target.
     */
    async warm(renderer: WebGLRenderer, camera: Camera, scene: Object3D) {
      const shown: Object3D[] = [];
      object.traverse((o) => {
        if (!o.visible) (shown.push(o), (o.visible = true));
      });
      const jobs = [renderer.compileAsync(object, camera, scene as never), ...plasma.hidden.map((s) => renderer.compileAsync(s, camera))];
      for (const o of shown) o.visible = false;
      await Promise.all(jobs);
    },
    dispose() {
      object.removeFromParent();
      plasma.dispose();
      ribbons.dispose();
      wash.dispose();
    },
  };
  return fx;
}
export type EntryFx = ReturnType<typeof createEntryFx>;
