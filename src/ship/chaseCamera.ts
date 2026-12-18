import { Matrix4, PerspectiveCamera, Quaternion, Vector3 } from "three";
import type { FlightModel } from "./flight";

/**
 * Third-person chase camera. It doesn't snap to the ship; it *springs*
 * towards a point behind it. That lag is what makes speed and turns feel
 * physical — at full boost the ship pulls away from the camera a little.
 *
 * Press V to cycle between close chase and a wide "cinematic" view that shows
 * off the ship's size against the moon.
 */
const VIEWS = [
  // Looking at a point well above the ship's nose puts the ship in the lower
  // third of the screen, leaving the view ahead clear.
  { offset: new Vector3(0, 18, 82), look: new Vector3(0, 20, -140) },
  { offset: new Vector3(-60, 34, 160), look: new Vector3(0, 14, -60) },
  { offset: new Vector3(0, 10, 56), look: new Vector3(0, 11, -160) },
];

export class ChaseCamera {
  private view = 0;
  private shake = 0;
  private desired = new Vector3();
  private lookAt = new Vector3();
  private m = new Matrix4();
  private q = new Quaternion();
  private up = new Vector3();
  private orbitAngle = 0;

  constructor(readonly camera: PerspectiveCamera) {}

  cycleView() {
    this.view = (this.view + 1) % VIEWS.length;
  }

  addShake(amount: number) {
    this.shake = Math.min(1.5, this.shake + amount);
  }

  /** Slow orbit around the ship for the title screen. */
  updateAttract(dt: number, ship: FlightModel) {
    this.orbitAngle += dt * 0.08;
    const r = 130;
    this.desired
      .set(Math.sin(this.orbitAngle) * r, 30 + Math.sin(this.orbitAngle * 0.7) * 20, Math.cos(this.orbitAngle) * r)
      .applyQuaternion(ship.quaternion)
      .add(ship.position);
    this.camera.position.lerp(this.desired, 1 - Math.exp(-2 * dt));
    this.camera.up.set(0, 1, 0).applyQuaternion(ship.quaternion);
    this.camera.lookAt(ship.position);
  }

  update(dt: number, ship: FlightModel) {
    const v = VIEWS[this.view];
    this.desired.copy(v.offset).applyQuaternion(ship.quaternion).add(ship.position);
    this.lookAt.copy(v.look).applyQuaternion(ship.quaternion).add(ship.position);

    // Position spring. Stiffer at speed so the ship never leaves the frame.
    const stiffness = 7 + ship.speed * 0.01;
    this.camera.position.lerp(this.desired, 1 - Math.exp(-stiffness * dt));

    // Orientation: look at the target with the ship's "up", smoothed with slerp
    // so rolls feel weighty instead of glued on.
    this.up.set(0, 1, 0).applyQuaternion(ship.quaternion);
    this.m.lookAt(this.camera.position, this.lookAt, this.up);
    this.q.setFromRotationMatrix(this.m);
    this.camera.quaternion.slerp(this.q, 1 - Math.exp(-9 * dt));

    // Impact shake decays quickly.
    if (this.shake > 0.001) {
      const s = this.shake * 3;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
      this.shake *= Math.exp(-5 * dt);
    }

    // FOV kick when boosting = cheap, powerful sense of speed.
    const fovTarget = 62 + Math.min(1, ship.speed / 900) * 18;
    this.camera.fov += (fovTarget - this.camera.fov) * (1 - Math.exp(-3 * dt));
    this.camera.updateProjectionMatrix();
  }
}
