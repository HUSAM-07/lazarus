import { BufferGeometry, CanvasTexture, Float32BufferAttribute, Mesh, MeshBasicMaterial, SRGBColorSpace } from "three";
import { withEarthLight } from "../light";
import type { CitySolids } from "./city";
import { Batch, rectangle, skin, type P2, type Tint } from "./landmarkKit";

export const venueFloor = 6.22;
export const cream = skin(0xe8d8bf);
export const chalk = skin(0xf5e8d1);
export const walnut = skin(0x593c31);
export const brass = skin(0xb39256, 3);
export const grout = skin(0xb8a58b);
export const foliage = skin(0x75814d, 7);

export interface VenueAction {
  y?: number;
  x: number;
  z: number;
  reach?: number;
  label: string;
  use(): string;
}

export interface VenueSign {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  en: string;
  ar?: string;
  bg?: string;
  angle?: number;
}

export interface Stop {
  x: number;
  z: number;
  wait?: number;
  face?: number;
  pose?: number;
}

export class VenuePlot {
  readonly shell = new Batch();
  readonly detail = new Batch();
  readonly glazing = new Batch();
  readonly signs: VenueSign[] = [];
  readonly actions: VenueAction[] = [];
  readonly routes: Stop[][] = [];

  constructor(readonly solids: Pick<CitySolids,"add">, readonly floor = venueFloor) {}

  solid(x: number, z: number, w: number, d: number, y0: number, y1: number, angle = 0) {
    // Keep the boxes inside the lookup grid's largest supported half-width.
    const nx = Math.ceil(w / 100);
    const nz = Math.ceil(d / 100);
    const s = Math.sin(angle), c = Math.cos(angle);
    for (let ix = 0; ix < nx; ix++) {
      for (let iz = 0; iz < nz; iz++) {
        const dx = ((ix + .5) / nx - .5) * w;
        const dz = ((iz + .5) / nz - .5) * d;
        this.solids.add({ x: x + dx*c + dz*s, z: z - dx*s + dz*c, hx: w/nx/2, hz: d/nz/2, y0, y1, angle });
      }
    }
  }

  floorTile(x: number, z: number, w: number, d: number, tint = cream, below = 6) {
    this.shell.box(x, z, w, d, below, this.floor, tint);
    this.solid(x, z, w, d, below, this.floor);
  }

  block(x: number, z: number, w: number, d: number, y0: number, y1: number, tint: Tint, angle = 0) {
    this.shell.box(x, z, w, d, y0, y1, tint, angle);
    this.solid(x, z, w, d, y0, y1, angle);
  }

  tiles(x: number, z: number, w: number, d: number, step: number, tint = grout) {
    const y = this.floor + .003;
    for (let i = step; i < w; i += step) this.detail.top(rectangle(x - w/2 + i, z, .018, d), y, tint);
    for (let i = step; i < d; i += step) this.detail.top(rectangle(x, z - d/2 + i, w, .018), y + .001, tint);
  }

  counter(x: number, z: number, w: number, d: number, accent: Tint) {
    const y = this.floor;
    this.block(x, z, w, d, y, y+.96, accent);
    this.detail.box(x, z, w+.13, d+.16, y+.96, y+1.035, chalk);
    for (let j = .18; j < w; j += .21) this.detail.box(x-w/2+j, z, .046, d+.018, y+.13, y+.91, walnut);
  }

  planter(x: number, z: number, w: number, d: number, seed: number, palm = true) {
    const y = this.floor;
    this.block(x, z, w, d, y, y+.46, cream);
    this.detail.box(x,z,w+.06,d+.06,y+.40,y+.47,chalk);
    this.detail.top(rectangle(x,z,w-.19,d-.19),y+.474,skin(0x484136));
    if(palm) {
      this.shell.palm(x,z,y+.46,6+Math.sin(seed)*.48,seed);
      this.solid(x,z,.49,.49,y+.46,y+6.5);
    }
    for (let i = 0; i < Math.ceil(w * 2.5); i++) {
      const px = x - w*.42 + i*w*.82/Math.ceil(w*2.5);
      const pz = z + Math.sin(i*3.96+seed)*d*.35;
      const h = .11+.17*(.5+.5*Math.sin(i*2.18+seed));
      this.detail.cylinder(px,pz,.19,.067,y+.468,y+.48+h,i%2?foliage:skin(0x547247,7),6);
    }
  }

  bench(x: number, z: number, angle = 0) {
    const y = this.floor;
    this.solid(x,z,2.6,.62,y,y+.46,angle);
    for (const dx of [-.97,.97]) {
      this.detail.box(x + Math.cos(angle)*dx,z - Math.sin(angle)*dx,.14,.38,y,y+.43,walnut,angle);
    }
    for (let j=-2;j<=2;j++) {
      const dz=j*.12;
      this.detail.box(x+Math.sin(angle)*dz,z+Math.cos(angle)*dz,2.6,.102,y+.42,y+.48,skin(0x996242),angle);
    }
  }

  rail(a: P2, b: P2, y: number) {
    const dx=b[0]-a[0], dz=b[1]-a[1], length=Math.hypot(dx,dz);
    const count=Math.ceil(length/1.8);
    const at=(u:number,h:number):[number,number,number]=>[a[0]+dx*u,y+h,a[1]+dz*u];
    this.solid((a[0]+b[0])/2,(a[1]+b[1])/2,length+.12,.17,y,y+1.15,-Math.atan2(dz,dx));
    this.shell.beam(at(0,1.13),at(1,1.13),.065,brass,5);
    this.detail.beam(at(0,.53),at(1,.53),.032,walnut,4);
    this.detail.beam(at(0,.83),at(1,.83),.033,walnut,4);
    for(let i=0;i<count;i++)this.detail.beam(at(i/count,0),at(i/count,1.13),.053,brass,5);
  }
}

export function venueSigns(signs: readonly VenueSign[], name: string) {
  if (!signs.length || typeof document === "undefined") return;
  const tileW=512,tileH=104,cols=4,rows=Math.ceil(signs.length/cols);
  const board=document.createElement("canvas");
  board.width=cols*tileW;board.height=rows*tileH;
  const c=board.getContext("2d");
  if (!c) return;
  const pos:number[]=[],uv:number[]=[],ix:number[]=[];
  for (const [i,s] of signs.entries()) {
    const column=i%cols,row=Math.floor(i/cols),x=column*tileW,y=row*tileH;
    c.fillStyle=s.bg??"#233e3b";
    c.fillRect(x,y,tileW,tileH);
    c.strokeStyle="#bda576";c.lineWidth=2;c.strokeRect(x+6,y+5,tileW-12,tileH-10);
    c.textAlign="center";
    c.fillStyle="#f8ecd3";
    if (s.ar) {
      c.direction="rtl";c.font="600 34px Arial, sans-serif";c.fillText(s.ar,x+tileW/2,y+45,tileW-24);
    }
    c.direction="ltr";c.font="600 34px Arial, sans-serif";
    c.fillText(s.en,x+tileW/2,y+(s.ar?83:64),tileW-30);

    const p=pos.length/3,dx=Math.cos(s.angle??0)*s.w/2,dz=-Math.sin(s.angle??0)*s.w/2;
    pos.push(s.x-dx,s.y,s.z-dz,s.x+dx,s.y,s.z+dz,s.x+dx,s.y+s.h,s.z+dz,s.x-dx,s.y+s.h,s.z-dz);
    const u=(x+2)/board.width,u1=(x+tileW-2)/board.width;
    const v=1-(y+tileH-2)/board.height,v1=1-(y+2)/board.height;
    uv.push(u,v,u1,v,u1,v1,u,v1);
    ix.push(p,p+1,p+2,p,p+2,p+3);
  }
  const tex=new CanvasTexture(board);
  tex.colorSpace=SRGBColorSpace;
  tex.anisotropy=4;
  const material=withEarthLight(new MeshBasicMaterial({map:tex,toneMapped:false}),{unlit:true});
  const geometry=new BufferGeometry();
  geometry.setAttribute("position",new Float32BufferAttribute(pos,3));
  geometry.setAttribute("uv",new Float32BufferAttribute(uv,2));
  geometry.setIndex(ix);
  geometry.computeBoundingSphere();
  const mesh=new Mesh(geometry,material);
  mesh.name=name;
  mesh.matrixAutoUpdate=false;
  return {mesh,dispose(){tex.dispose();geometry.dispose();material.dispose();}};
}
