import {
  AdditiveBlending, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, InstancedMesh, Matrix4, MeshBasicMaterial,
  OctahedronGeometry, Quaternion, Vector3, type Scene,
} from "three";
import type { Ground } from "../ground";
import type { SolidBox, Solids } from "../types";
import { boxFraction } from "./segment";

export { boxFraction } from "./segment";

const SPEED = 820;
const RANGE = 1200;
const INTERVAL = 0.23;
const LIFE = 1.7;
const BURST_LIFE = 3, BURST_INTERVAL = 1.3;
// Births precede expiry in the current tick; allow one extra slot per independent emitter.
const MAX_BURSTS = Math.ceil(BURST_LIFE/BURST_INTERVAL)+1;
const POOL_SIZE = Math.ceil(LIFE/INTERVAL)+1+MAX_BURSTS;
const SHIP_MOUNT = new Vector3(5.82,1.08,-50.16);
const NOSE = new Vector3(0, 0, -1);
const TRAIL = new Vector3(0.62, 0.62, 6);
const BURST_SHAPE = new Vector3(.22,.22,.34);
const UNIT = new Vector3(1,1,1);
const FLASH_TIME = .19;
const PLUME = new Color(1.45,.60,3.6), WAKE = new Color(.95,.18,2.5), FLASH = new Color(2.5,1.0,3.6);

/** A sculpted arcade bolt and its hollow engine light, both in local +Z behind the leading point. */
function boltGeometry(wake: boolean) {
  const vertices: number[]=[], colours: number[]=[];
  type Point=[number,number,number];
  const colour=new Color();
  function triangle(a:Point,b:Point,c:Point,tint:number,shade:number,alphaA=1,alphaB=1,alphaC=1) {
    vertices.push(...a,...b,...c);
    colour.setHex(tint).multiplyScalar(shade);
    for(const alpha of [alphaA,alphaB,alphaC]) {
      colours.push(colour.r,colour.g,colour.b);
      if(wake)colours.push(alpha);
    }
  }
  const point=(theta:number,r:number,z:number):Point=>[Math.cos(theta)*r,Math.sin(theta)*r,z];
  // Radius, axial station and opacity. Transparent outer rings soften the edge without a texture.
  const shell=wake
    ? [[.40,0,0],[.69,.08,.39],[.84,.15,.58],[1.12,.24,0],[.99,.43,.03],[.71,.32,.24],[.41,.13,0]]
    : [[.05,0,1],[.43,.45,1],[.63,.91,1],[.60,1.47,1],[.54,2.06,1],[.58,2.16,1],
       [.60,2.28,1],[.52,2.39,1],[.66,2.83,1],[.65,3.01,1],[.43,3.1,1],[.08,3.1,1]];
  const paint=wake
    ? [0xa38dd9,0xffe6ff,0xad69ee,0x663db6,0x9b56ce,0xae75d5]
    : [0x9994ae,0xc4c1c8,0x4e5267,0x626278,0x323142,0xb388d9,0x464157,0x585266,0x2f2b42,0xaba2b8,0xcdaaf2];
  const sides=wake?18:10;
  for(let j=1;j<shell.length;j++){
    const [r0,z0,alpha0]=shell[j-1],[r1,z1,alpha1]=shell[j];
    for(let n=0;n<sides;n++){
      const t=2*Math.PI*n/sides,u=2*Math.PI*(n+1)/sides;
      const a=point(t,r0,z0),b=point(u,r0,z0),c=point(u,r1,z1),d=point(t,r1,z1);
      const shade=wake?1:.72+.28*(.5+.5*Math.cos(t));
      triangle(a,b,c,paint[j-1],shade,alpha0,alpha0,alpha1);
      triangle(a,c,d,paint[j-1],shade,alpha0,alpha1,alpha1);
    }
  }
  if(wake) {
    // The inner exhaust fades along its length; the same geometry becomes a thin launch halo.
    for(let n=0;n<sides;n++)triangle(point(n*2*Math.PI/sides,.55,0),point((n+1)*2*Math.PI/sides,.55,0),[0,0,1],0xcda6fc,1,.64,.64,0);
  } else {
    for(let n=0;n<4;n++){
      const t=n*Math.PI/2+.25;
      const a=point(t,.53,1.27), b=point(t+.16,1.03,2.65), c=point(t-.10,1.32,3.72), d=point(t,.45,2.96);
      triangle(a,b,d,0x514461,.9); triangle(b,c,d,0x93849d,1);
      triangle(b,c,point(t-.05,1.18,3.46),0xb772d1,1.1);
      triangle(point(t,.62,1.0),point(t+.12,.62,1.0),point(t,.555,1.96),0xd78ded,1.3);
    }
  }
  const g=new BufferGeometry();
  g.setAttribute("position",new Float32BufferAttribute(vertices,3));
  g.setAttribute("color",new Float32BufferAttribute(colours,wake?4:3));
  return g;
}
const BLUE = new Color(1.1, 3.2, 4.5), VIOLET = new Color(4.9, 1.2, 6.2);

interface PulseEvents<T> {
  /** A damageable object's first intersection on the segment. This query has no side effects. */
  trace(from: Vector3, to: Vector3): { fraction: number; target: T } | null;
  /** Reused world point. Scenery collisions supply the actual registered box. */
  impact(point: Vector3, target: T | null, box: SolidBox | undefined, burst: boolean): void;
  /** The world-space origin is borrowed and must be copied if retained. */
  fired?(barrel: number, burst: boolean, origin: Vector3): void;
}

class Pulse {
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  readonly rotation = new Quaternion();
  life = 0;
  burst = false;
  age = 0;
}

/** Ordinary pulses share one draw. Arc bursts also use a pooled casing and exhaust batch. */
export class EarthPulses<T> {
  private readonly pool = Array.from({ length: POOL_SIZE }, () => new Pulse());
  private readonly mesh: InstancedMesh<OctahedronGeometry, MeshBasicMaterial>;
  private readonly casings: InstancedMesh<BufferGeometry,MeshBasicMaterial>;
  private readonly exhaust: InstancedMesh<BufferGeometry,MeshBasicMaterial>;
  private readonly flashAt=new Vector3();
  private readonly flashRotation=new Quaternion();
  private flashAge=FLASH_TIME;
  private readonly tail=new Vector3();
  private readonly glowAt=new Vector3();
  private readonly glowSize=new Vector3();
  private readonly glowTint=new Color();
  private readonly roll=new Quaternion();
  private readonly spinning=new Quaternion();
  private readonly nearby: SolidBox[] = [];
  private readonly end = new Vector3();
  private readonly direction = new Vector3();
  private readonly transform = new Matrix4();
  private count = 0;
  private barrel = 0;
  private burstBarrel = 0;
  private cooldown = 0;
  private burstCooldown = 0;
  get missileRecharge() {return this.burstCooldown;}

  constructor(scene: Scene, private ground: Ground, private solids: Solids, private events: PulseEvents<T>) {
    const material = new MeshBasicMaterial({
      color: 0xffffff, blending: AdditiveBlending, transparent: true, depthWrite: false,
    });
    this.mesh = new InstancedMesh(new OctahedronGeometry(1), material, this.pool.length);
    this.mesh.name = "Earth nose pulses";
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.setColorAt(0, BLUE);
    this.mesh.instanceColor!.setUsage(DynamicDrawUsage);
    this.casings=new InstancedMesh(boltGeometry(false),new MeshBasicMaterial({vertexColors:true,side:DoubleSide}),MAX_BURSTS);
    this.exhaust=new InstancedMesh(boltGeometry(true),new MeshBasicMaterial({
      vertexColors:true,side:DoubleSide,blending:AdditiveBlending,transparent:true,depthWrite:false,forceSinglePass:true,
    }),MAX_BURSTS*4+1);
    this.casings.name="Arc bolt casings";this.exhaust.name="Arc bolt exhaust";
    for(const batch of [this.casings,this.exhaust]){
      batch.instanceMatrix.setUsage(DynamicDrawUsage);batch.frustumCulled=false;batch.count=0;batch.visible=false;
    }
    this.exhaust.setColorAt(0,PLUME);this.exhaust.instanceColor!.setUsage(DynamicDrawUsage);
    scene.add(this.mesh,this.casings,this.exhaust);
  }

  clear() {
    this.count = this.mesh.count = this.barrel = this.burstBarrel = this.cooldown = 0;
    this.burstCooldown = 0;
    this.flashAge=FLASH_TIME;
    this.casings.count=this.exhaust.count=0;
    this.mesh.visible=this.casings.visible=this.exhaust.visible=false;
  }

  dispose() {
    for(const batch of [this.mesh,this.casings,this.exhaust]){
      batch.removeFromParent();batch.dispose();batch.geometry.dispose();batch.material.dispose();
    }
  }

  private glow(at:Vector3,rotation:Quaternion,radius:number,length:number,colour:Color,brightness:number) {
    const index=this.exhaust.count++;
    this.exhaust.setMatrixAt(index,this.transform.compose(at,rotation,this.glowSize.set(radius,radius,length)));
    this.exhaust.setColorAt(index,this.glowTint.copy(colour).multiplyScalar(brightness));
  }

  private drawBurst(pulse:Pulse) {
    const age=pulse.age;
    this.spinning.copy(pulse.rotation).multiply(this.roll.setFromAxisAngle(NOSE,age*5));
    this.casings.setMatrixAt(this.casings.count++,this.transform.compose(pulse.position,this.spinning,UNIT));
    const trail=Math.min(21,Math.max(0,age*pulse.velocity.length()-3.1));
    if(trail<.05)return;
    this.tail.set(0,0,1).applyQuaternion(pulse.rotation);
    const at=this.glowAt.copy(pulse.position).addScaledVector(this.tail,3.1);
    this.glow(at,this.spinning,.50+.12*Math.sin(age*23),Math.min(trail,12),PLUME,1);
    for(let i=0;i<3;i++){
      const t=(age*2.4+i/3)%1;
      at.copy(pulse.position).addScaledVector(this.tail,3.1+trail*t);
      this.glow(at,this.spinning,.58+t*1.13,Math.min(trail*(1-t),2.6),WAKE,(1-t)*(1-t)*.85);
    }
  }

  private fire(position: Vector3, orientation: Quaternion, velocity: Vector3, mount: Vector3, burst: boolean) {
    if (this.count === this.pool.length) return;
    const pulse = this.pool[this.count++], barrel = burst ? this.burstBarrel : this.barrel, side = barrel ? 1 : -1;
    if(burst)this.burstBarrel=1-barrel;
    else this.barrel=1-barrel;
    // The nose barrels flank the canopy. Both point toward the centreline ahead of the hull.
    pulse.position.copy(mount).setX(side * mount.x).applyQuaternion(orientation).add(position);
    this.direction.set(-side * mount.x, -mount.y, -550).normalize().applyQuaternion(orientation);
    pulse.burst = burst;
    pulse.velocity.copy(this.direction).multiplyScalar(burst ? 210 : SPEED).add(velocity);
    const speed = pulse.velocity.length();
    if (speed > 0) this.direction.copy(pulse.velocity).divideScalar(speed);
    pulse.rotation.setFromUnitVectors(NOSE, this.direction);
    pulse.life = Math.min(burst ? BURST_LIFE : LIFE, RANGE / Math.max(1, speed));
    pulse.age=0;
    if(burst){
      this.flashAge=0;this.flashAt.copy(pulse.position);this.flashRotation.copy(pulse.rotation);
    }
    this.events.fired?.(barrel, burst, pulse.position);
    return pulse;
  }

  /** Stop on terrain/water and both faces of a suspended road. Sample the rendered height field along the segment. */
  private surface(from: Vector3, to: Vector3): number {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const steps = Math.max(1, Math.ceil(Math.max(Math.hypot(dx, dz) / 4, Math.abs(dy) / 12)));
    const ceiling = Math.max(from.y, to.y) + 0.25;
    let lastDeckGap = Infinity;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, x = from.x + dx * t, z = from.z + dz * t, y = from.y + dy * t;
      const deck = this.solids.deckAt?.(x, z, ceiling) ?? -Infinity, gap = y - deck;
      let deckFraction = Infinity;
      if (Number.isFinite(gap)) {
        if (Math.abs(gap) < 0.01) deckFraction = t;
        else if (Number.isFinite(lastDeckGap) && Math.sign(lastDeckGap) !== Math.sign(gap))
          deckFraction = (i - 1 + lastDeckGap / (lastDeckGap - gap)) / steps;
      }
      if (y <= Math.max(this.ground.height.heightAt(x, z), this.ground.waterAt(x, z))) {
        if (i === 0) return 0;
        let lo = (i - 1) / steps, hi = t;
        for (let j = 0; j < 8; j++) {
          const mid = (lo + hi) * 0.5, mx = from.x + dx * mid, mz = from.z + dz * mid;
          if (from.y + dy * mid <= Math.max(this.ground.height.heightAt(mx, mz), this.ground.waterAt(mx, mz))) hi = mid;
          else lo = mid;
        }
        return Math.min(hi, deckFraction);
      }
      if (deckFraction <= 1) return deckFraction;
      lastDeckGap = gap;
    }
    return Infinity;
  }

  private sweep(from: Vector3, to: Vector3, burst: boolean): boolean {
    const reach = Math.hypot(to.x - from.x, to.z - from.z) * 0.5;
    const n = this.solids.query((from.x + to.x) * 0.5, (from.z + to.z) * 0.5, reach + 0.01, this.nearby);
    let fraction = this.surface(from, to), nearest: SolidBox | undefined;
    for (let j = 0; j < n; j++) {
      const box = this.nearby[j], at = boxFraction(from, to, box);
      if (at < fraction) {
        fraction = at;
        nearest = box;
      }
    }
    const candidate = this.events.trace(from, to);
    let target: T | null = null;
    if (candidate && candidate.fraction >= 0 && candidate.fraction <= 1 && candidate.fraction <= fraction) {
      fraction = candidate.fraction;
      target = candidate.target;
      nearest = undefined;
    }
    if (fraction > 1) return false;
    from.lerp(to, fraction);
    this.events.impact(from, target, nearest, burst);
    return true;
  }

  update(dt: number, trigger: boolean, position: Vector3, orientation: Quaternion, velocity: Vector3, mount = SHIP_MOUNT, requestBurst = false, burstMount = mount) {
    if (dt <= 0) return;
    this.flashAge=Math.min(FLASH_TIME,this.flashAge+dt);
    this.burstCooldown = Math.max(0, this.burstCooldown-dt);
    const burst = requestBurst && this.burstCooldown === 0;
    const due = this.cooldown;
    this.cooldown = Math.max(0, this.cooldown - dt);
    const born = trigger && due < dt ? this.fire(position,orientation,velocity,mount,false) : undefined;
    if(born)this.cooldown=Math.max(0,INTERVAL-(dt-due));
    if(burst && this.fire(position,orientation,velocity,burstMount,true))this.burstCooldown=BURST_INTERVAL;
    if (!this.count && !this.exhaust.visible && this.flashAge>=FLASH_TIME) return;
    this.casings.count=this.exhaust.count=0;
    if(this.flashAge<FLASH_TIME) {
      const t=this.flashAge/FLASH_TIME;
      this.glow(this.flashAt,this.flashRotation,.35+2.05*t,.18,FLASH,(1-t)*(1-t));
    }
    let drawn = 0;
    for (let i = 0; i < this.count;) {
      const pulse = this.pool[i], from = pulse.position, h = Math.min(pulse === born ? dt - due : dt, pulse.life);
      // Spatial providers lend a bounded number of boxes per query. A low-frame-rate sweep
      // crosses several small neighbourhoods in order instead of fetching an entire district.
      const pieces = Math.max(1, Math.ceil(Math.hypot(pulse.velocity.x, pulse.velocity.z) * h / 48));
      pulse.life -= h;
      for (let part = 0; part < pieces; part++) {
        const to = this.end.copy(from).addScaledVector(pulse.velocity, h / pieces);
        if (this.sweep(from, to, pulse.burst)) {
          pulse.life = 0;
          break;
        }
        from.copy(to);
      }
      if (pulse.life <= 0) {
        this.pool[i] = this.pool[--this.count];
        this.pool[this.count] = pulse;
        continue;
      }
      if(pulse.burst){pulse.age+=h;this.drawBurst(pulse);}
      this.mesh.setColorAt(drawn, pulse.burst ? VIOLET : BLUE);
      this.mesh.setMatrixAt(drawn++, this.transform.compose(from, pulse.rotation, pulse.burst ? BURST_SHAPE : TRAIL));
      i++;
    }
    this.casings.visible=this.casings.count>0;this.exhaust.visible=this.exhaust.count>0;
    if(this.casings.visible)this.casings.instanceMatrix.needsUpdate=true;
    if(this.exhaust.visible)this.exhaust.instanceMatrix.needsUpdate=this.exhaust.instanceColor!.needsUpdate=true;
    this.mesh.visible = drawn > 0;
    this.mesh.count = drawn;
    if (drawn) this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor!.needsUpdate = true;
  }
}
