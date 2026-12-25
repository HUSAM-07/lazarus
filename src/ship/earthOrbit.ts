import { Matrix4, Quaternion, Vector3 } from "three";
import { WORLD } from "../config";

// Space distances are art-scaled. Match the Earth's surface gravity on that globe and integrate in game metres.
const R = WORLD.earthRadius, MU = 9.81 * R * R;
const ENTRY = 2600, CAPTURE = 70;
const UP = new Vector3(0, 1, 0), EAST = new Vector3(1, 0, 0);
type Phase = "off" | "insertion" | "coast" | "deorbit";

/** Rotation from New York's local east/up/south axes to this point on the globe. At re-entry the inbound
 * orbital ground track sets local north, so the playable city lies ahead and the ship retains pitch and bank. */
export function surfaceFrame(radial: Vector3, groundTrack: Vector3) {
  const north = groundTrack.clone().projectOnPlane(radial);
  if (north.lengthSq() < .001) north.copy(Math.abs(radial.y) < .96 ? UP : EAST).projectOnPlane(radial);
  north.normalize();
  const east = new Vector3().crossVectors(north,radial).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(east,radial,north.negate()));
}

export class EarthOrbit {
  phase: Phase = "off";
  burn = 0;
  private plane = new Vector3();
  private radial = new Vector3();
  private tangent = new Vector3();
  private acceleration = new Vector3();
  private guidance = new Vector3();

  get active() { return this.phase !== "off"; }
  stop() { this.phase = "off"; this.burn = 0; }

  available(p: Vector3, v: Vector3, authority: number) {
    const r = this.radial.subVectors(p, WORLD.earthPosition).length(), altitude = r - R;
    if (altitude < 4300 || altitude > 52000) return false;
    // A fast inbound ship needs enough room to arrest its descent before reaching the surface scene.
    const closing = Math.max(0,-v.dot(this.radial)/r);
    return altitude - ENTRY > 600 + closing * closing / (2 * CAPTURE * authority * .72);
  }

  start(p: Vector3, v: Vector3, nose: Vector3, authority: number) {
    if (!this.available(p,v,authority)) return false;
    const radial = this.radial.normalize();
    const along = this.tangent.copy(v).projectOnPlane(radial);
    if (along.lengthSq() < 25) along.copy(nose).projectOnPlane(radial);
    if (along.lengthSq() < .001) along.crossVectors(Math.abs(radial.y)<.96 ? UP : EAST,radial);
    this.plane.crossVectors(radial,along).normalize();
    this.phase = "insertion";
    return true;
  }

  /** Osculating periapsis, relative to the art-scaled surface. Works for open escape trajectories too. */
  periapsis(p: Vector3, v: Vector3) {
    const r = this.radial.subVectors(p,WORLD.earthPosition).length();
    const h2 = this.tangent.crossVectors(this.radial,v).lengthSq();
    const e = Math.sqrt(Math.max(0,1 + (v.lengthSq() - 2*MU/r)*h2/(MU*MU)));
    return h2 / (MU*(1+e)) - R;
  }

  deorbit() {
    if (this.phase !== "coast") return false;
    this.phase = "deorbit";
    return true;
  }

  /** Kick–drift–kick keeps a coasting orbit stable. Pilot thrust changes the orbit even after circularization. */
  step(p: Vector3, v: Vector3, manual: Vector3, authority: number, dt: number) {
    const r = this.radial.subVectors(p,WORLD.earthPosition).length();
    this.radial.divideScalar(r);
    const assist = this.guidance.set(0,0,0), thrust = CAPTURE * authority;
    if (manual.lengthSq() > .01) this.phase = "coast";
    if (this.phase === "insertion") {
      this.tangent.crossVectors(this.plane,this.radial).normalize();
      assist.copy(this.tangent).multiplyScalar(Math.sqrt(MU/r)).sub(v);
      if (assist.lengthSq() < .01) { this.phase = "coast"; assist.set(0,0,0); }
      else assist.multiplyScalar(.92).clampLength(0,thrust);
    } else if (this.phase === "deorbit") {
      if (this.periapsis(p,v) < ENTRY - 500) this.phase = "coast";
      else assist.copy(v).projectOnPlane(this.radial.normalize()).normalize().multiplyScalar(-thrust);
    }
    this.burn = assist.length()/thrust;
    this.radial.subVectors(WORLD.earthPosition,p);
    this.acceleration.copy(this.radial).multiplyScalar(MU/(r*r*r)).add(assist).add(manual);
    v.addScaledVector(this.acceleration,dt*.5);
    p.addScaledVector(v,dt);
    const next = this.radial.subVectors(WORLD.earthPosition,p).length();
    this.acceleration.copy(this.radial).multiplyScalar(MU/(next*next*next)).add(assist).add(manual);
    v.addScaledVector(this.acceleration,dt*.5);
  }
}
