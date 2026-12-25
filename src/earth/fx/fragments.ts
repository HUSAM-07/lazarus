import { BoxGeometry, Color, DynamicDrawUsage, InstancedMesh, MeshStandardMaterial, Object3D, Vector3, type Scene } from "three";
import type { Ground } from "../ground";
import { withEarthLight } from "../light";

/** Short-lived pieces of street furniture and masonry. One instanced draw while any are moving. */
export class Fragments {
  private pieces = Array.from({ length: 48 }, () => ({ p: new Vector3(), v: new Vector3(), size: 0, spin: 0, angle: 0, life: 0, floor: 0 }));
  private at = 0;
  private active = false;
  private transform = new Object3D();
  private colour = new Color();
  private mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), withEarthLight(new MeshStandardMaterial({ roughness: .91 })), this.pieces.length);

  constructor(scene: Scene, private ground: Ground) {
    this.mesh.name = "Broken masonry and fixtures";
    this.mesh.visible = this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    scene.add(this.mesh);
  }

  scatter(point: Vector3, masonry: boolean) {
    const n = masonry ? 20 : 7, radius = masonry ? .6 : .22;
    for (let i = 0; i < n; i++) {
      const piece = this.pieces[this.at];
      this.at = (this.at + 1) % this.pieces.length;
      piece.p.copy(point);
      piece.angle = Math.random() * Math.PI * 2;
      const speed = (1.2 + 2.5 * Math.random()) * (masonry ? 1.6 : 1);
      piece.v.set(Math.sin(piece.angle) * speed, 1.6 + Math.random() * 3, Math.cos(piece.angle) * speed);
      piece.size = radius * (.35 + Math.random());
      piece.spin = (Math.random() - .5) * 11;
      piece.life = 2 + Math.random();
      piece.floor = this.ground.height.heightAt(point.x, point.z) + .12;
    }
    this.active = true;
  }

  update(dt: number) {
    if (!this.active || dt <= 0) return;
    let count = 0;
    for (const piece of this.pieces) {
      if (piece.life <= 0) continue;
      piece.life -= dt;
      piece.v.y -= 9.81 * dt;
      piece.p.addScaledVector(piece.v, dt);
      if (piece.p.y < piece.floor && piece.v.y < 0) {
        piece.p.y = piece.floor;
        piece.v.multiplyScalar(.4);
        piece.v.y *= -.65;
        piece.spin *= .5;
      }
      piece.angle += piece.spin * dt;
      const obj = this.transform, size = piece.size * Math.min(1, Math.max(0, piece.life * 2));
      obj.position.copy(piece.p);
      obj.rotation.set(piece.angle * .8, piece.angle, piece.angle * .4);
      obj.scale.set(size * 1.4, size * .52, size * .76);
      obj.updateMatrix();
      this.mesh.setMatrixAt(count, obj.matrix);
      this.mesh.setColorAt(count++, this.colour.setRGB(.17 + piece.size * .15, .14 + piece.size * .12, .12 + piece.size * .1));
    }
    this.active = this.mesh.visible = count > 0;
    this.mesh.count = count;
    if (count) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor!.needsUpdate = true;
    }
  }

  clear() {
    this.active = this.mesh.visible = false;
    for (const piece of this.pieces) piece.life = 0;
  }
}
