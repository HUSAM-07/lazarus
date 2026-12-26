import { BoxGeometry, Color, Group, InstancedMesh, Matrix4, MeshStandardMaterial, Vector3 } from "three";
import { mulberry32 } from "../../engine/noise";
import { withEarthLight } from "../light";
import type { SolidBox } from "../types";
import { SolidGrid } from "./solids";

const CELL = 256, CAPACITY = 128;
type Parcel = {grid: SolidGrid; batches: InstancedMesh[]; stamp: number};
const keyOf = (ix:number, iz:number) => (ix+4096)*8192+iz+4096;
const concrete = [0x82796a,0x5c5952,0x8d8171,0x61656a,0x756452,0x4d4541];

/** Persistent fractured slabs above the compressed base. Colliders and instance transforms describe the same blocks. */
export class Rubble {
  readonly object = new Group();
  private parcels = new Map<number, Parcel>();
  private cells = new Map<number, Parcel[]>();
  private stamp = 0;
  private geometry = new BoxGeometry(2, 1, 2).translate(0,.5,0);
  private material = withEarthLight(new MeshStandardMaterial({roughness:.98,metalness:.04}));
  private matrix = new Matrix4();
  private scale = new Vector3();
  private color = new Color();
  private nearby: SolidBox[] = [];
  private slabs = new Map<number, SolidBox[]>();

  forBuilding(id: number): readonly SolidBox[] { return this.slabs.get(id) ?? []; }

  add(id: number, bounds: readonly SolidBox[]) {
    if(!bounds.length)return;
    const base = bounds.reduce((a,b)=>a.hx*a.hz >= b.hx*b.hz ? a : b);
    const ix=Math.floor(base.x/CELL), iz=Math.floor(base.z/CELL), key=keyOf(ix, iz);
    let parcel=this.parcels.get(key);
    if(!parcel){
      parcel={grid:new SolidGrid(),batches:[],stamp:0};
      this.parcels.set(key,parcel);
    }
    const rand=mulberry32(id+7812), c=Math.cos(base.angle), s=Math.sin(base.angle);
    const pieces: SolidBox[] = [];
    this.slabs.set(id, pieces);
    // A jittered 3 x 3 layout reads as broken masonry from above; its edge stays inside the original lot.
    for(let i=0;i<9;i++){
      const u=((i%3-1)*.53+(rand()-.5)*.14)*base.hx, v=((Math.floor(i/3)-1)*.53+(rand()-.5)*.14)*base.hz;
      const x=base.x+c*u+s*v, z=base.z-s*u+c*v;
      const hx=Math.min(base.hx*.16, .65+2.3*rand()), hz=Math.min(base.hz*.14,.36+1.25*rand()), angle=base.angle+(rand()-.5)*.52;
      let y=base.y1;
      for(const b of bounds){
        const dx=x-b.x,dz=z-b.z,co=Math.cos(b.angle),si=Math.sin(b.angle);
        if(Math.abs(dx*co-dz*si)<=b.hx && Math.abs(dx*si+dz*co)<=b.hz)y=Math.max(y,b.y1);
      }
      const h=.18+rand()*.58;
      const bottom=y-.10; // bury the chipped edges into the layer underneath
      const slab = {building:id,x,z,hx,hz,angle,y0:bottom,y1:bottom+h};
      pieces.push(slab);
      parcel.grid.add(slab);
      // Register every touched cell, including slab overhangs at parcel boundaries.
      const reach=Math.hypot(hx,hz);
      for(let ix=Math.floor((x-reach)/CELL);ix<=Math.floor((x+reach)/CELL);ix++)
        for(let iz=Math.floor((z-reach)/CELL);iz<=Math.floor((z+reach)/CELL);iz++){
          const cell=keyOf(ix,iz), residents=this.cells.get(cell);
          if(!residents)this.cells.set(cell,[parcel]);
          else if(!residents.includes(parcel))residents.push(parcel);
        }
      let batch=parcel.batches.at(-1);
      if(!batch || batch.count===CAPACITY){
        batch=new InstancedMesh(this.geometry,this.material,CAPACITY);
        batch.name="Fallen masonry";batch.count=0;
        parcel.batches.push(batch);this.object.add(batch);
      }
      const slot=batch.count++;
      this.matrix.makeRotationY(angle).scale(this.scale.set(hx,h,hz)).setPosition(x,bottom,z);
      batch.setMatrixAt(slot,this.matrix);batch.setColorAt(slot,this.color.setHex(concrete[Math.floor(rand()*concrete.length)]));
      batch.instanceMatrix.needsUpdate=true;batch.instanceColor!.needsUpdate=true;
      batch.boundingSphere=null;
    }
    // Only this 256 m parcel changes, once when a site settles. A regular frame does no rubble uploads.
    parcel.grid.build();
  }

  append(x:number,z:number,r:number,out:SolidBox[],start:number) {
    if(!this.cells.size)return start;
    const stamp=++this.stamp;
    for(let ix=Math.floor((x-r)/CELL);ix<=Math.floor((x+r)/CELL);ix++)
      for(let iz=Math.floor((z-r)/CELL);iz<=Math.floor((z+r)/CELL);iz++){
        const parcels=this.cells.get(keyOf(ix,iz));
        if(!parcels)continue;
        for(const p of parcels){
          if(p.stamp===stamp)continue;
          p.stamp=stamp;
          const n=p.grid.query(x,z,r,this.nearby);
          for(let i=0;i<n;i++)out[start++]=this.nearby[i];
        }
      }
    return start;
  }

  reset() {
    for(const p of this.parcels.values())for(const batch of p.batches)batch.dispose();
    this.object.clear();this.parcels.clear();this.cells.clear();this.slabs.clear();
  }
  dispose() { this.reset();this.geometry.dispose();this.material.dispose(); }
}
