import {Group,InstancedMesh,Matrix4,Mesh,Quaternion,Vector3,type MeshStandardMaterial} from "three";
import {AirfieldOperations,type AirlineJet} from "../airport/operations";
import {SPECS,type JetSpec} from "../airport/jets";
import {JETS,Y,type Kind} from "../airport/plan";
import type {SolidGrid} from "../city/solids";
import type {SolidBox} from "../types";
import {Batch,silver,skin,type Tint} from "./landmarkKit";
import {solid} from "./landmarkBuildings";
import type {Point} from "./landmarkIslands";

const pearl=skin(0xf1ece2,2),belly=skin(0xcfcbc2,2),dark=skin(0x273c49),green=skin(0x136e62,2),brass=skin(0xc8a369,2),tyre=skin(0x2c2b29);
const dx=-4700,dz=-2390,dy=6.15-Y;
function shape(s:JetSpec){
  const b=new Batch(),gear=new Batch(),L=s.length,R=s.r;
  const axis=s.axis,n=20;
  const stations=[[0,.055,-.31],[.031,.49,-.25],[.075,.85,-.1],[.12,.98,0],[.22,1,0],[.53,1,0],[.69,.96,.025],[.81,.76,.16],[.93,.38,.49],[1,.06,.72]];
  const point=(st:number[],i:number):Point=>{
    const [x,r,h]=st,t=i*Math.PI*2/n,az=Math.cos(t),up=Math.sin(t);
    return [-x*L,axis+R*(h+r*up*(s.hump&&x<.5&&up>0?1.38:1.03)),R*r*az];
  };
  for(let i=1;i<stations.length;i++)for(let j=0;j<n;j++){
    const az=(j+.5)*Math.PI*2/n;
    const tint=Math.sin(az)<-.48?belly:pearl;
    b.face([point(stations[i-1],j),point(stations[i-1],j+1),point(stations[i],j+1),point(stations[i],j)],tint,[0,Math.sin(az),Math.cos(az)]);
  }
  for(const side of [-1,1]){
    const nose=(f:number,y:number,z:number):Point=>[-f*L,axis+y*R,z*R*side];
    b.face([nose(.048,.05,.66),nose(.064,.31,.70),nose(.087,.35,.82),nose(.079,.12,.89)],dark,[1,1,side]);
    b.face([nose(.084,.13,.91),nose(.091,.35,.84),nose(.113,.32,.937),nose(.113,.13,.982)],dark,[0,1,side]);
    for(let i=0;i<Math.floor(L*.58/.95);i++){
      const t=.15*L+i*.95,z=R*(1.002-(t/L>.53?(t/L-.53)*.27:0))*side;
      b.face([[-t,axis+.25*R,z],[-t-.32,axis+.25*R,z],[-t-.34,axis+.04*R,z*1.024],[-t+.02,axis+.04*R,z*1.024]],dark,[0,0,side]);
    }
    const wing=(dist:number,y:number,back:number):Point=>[-back,y,dist*side];
    const x=s.wing.x,base=axis+s.wing.y,span=s.span/2;
    const v=[wing(R*.8,base,x),wing(span*.52,base+span*.052,x+span*.31),wing(span,base+span*.115,x+span*.59),wing(span*.97,base+span*.113,x+span*.59+1.8),wing(span*.34,base+.55,x+s.wing.root*.94+span*.14),wing(R*.8,base-.12,x+s.wing.root)];
    b.face(v,silver,[0,1,0]);
    b.face([v[2],wing(span*1.008,base+span*.115+1.34,x+span*.59+.85),wing(span*1.005,base+span*.115+1.55,x+span*.59+1.55),v[3]],green,[0,0,side]);
    const fx=L-s.fin.root;
    b.face([wing(R*.3,axis+R*.62,fx),wing(s.tail.span/2,axis+R*.87,fx+L*.10),wing(s.tail.span/2,axis+R*.87,fx+L*.13),wing(R*.3,axis+R*.56,fx+s.tail.root)],silver,[0,1,0]);
    for(const e of s.engines){
      const ex=-(x+e.z*s.wing.sweep-e.ahead),ey=base+e.z*s.wing.rise-e.r*1.14,ez=e.z*side;
      const circ=(ax:number,r:number,j:number):Point=>[ex+ax,ey+r*Math.sin(j*Math.PI/6),ez+r*Math.cos(j*Math.PI/6)];
      for(let j=0;j<12;j++){
        b.face([circ(0,e.r,j),circ(0,e.r,j+1),circ(-e.l,e.r*.64,j+1),circ(-e.l,e.r*.64,j)],pearl,[0,Math.sin((j+.5)*Math.PI/6),Math.cos((j+.5)*Math.PI/6)]);
        b.face([[ex+.05,ey,ez],circ(.05,e.r*.91,j),circ(.05,e.r*.91,j+1)],dark,[1,0,0]);
      }
      b.beam([ex-1,ey+e.r*.8,ez],[ex-2,base+e.z*s.wing.rise,ez],.28,silver);
    }
    const wheel=(px:number,pz:number,r:number)=>{
      const yy=r+.02;
      gear.beam([px,yy,pz-.25],[px,yy,pz+.25],r,tyre,9);
      gear.beam([px,yy,pz],[px,axis-.65,pz],r*.24,silver,5);
    };
    wheel(-s.gear.main,s.gear.track*side,s.gear.wheel);wheel(-s.gear.nose,side*.32,s.gear.wheel*.73);
  }
  const tail=(x:number,h:number,side:number):Point=>[-x,axis+R*.68+h,side*.16];
  for(const side of [-1,1]){
    const root=L-s.fin.root;
    const p=[tail(root,0,side),tail(root+s.fin.h*s.fin.sweep,s.fin.h,side),tail(root+s.fin.h*s.fin.sweep+s.fin.tip,s.fin.h,side),tail(L*.99,0,side)];
    b.face(p,green,[0,0,side]);
    const pin=(f:number,k:number):Point=>[-root-s.fin.root*f,axis+R*.68+s.fin.h*k,side*.176];
    const stripe=(a:number,c:number,t:Tint)=>b.face([pin(.24,a),pin(.36,c),pin(.77,c+.28),pin(.82,a+.26)],t,[0,0,side]);
    stripe(.12,.22,brass);
  }
  return {body:b,gear};
}

/** Shares the existing runway scheduler; the opposite terminal side is a reflection of its local taxi layout. */
export class DubaiFlights {
  readonly group=new Group();
  private operations=new AirfieldOperations();
  private groups:Group[]=[];
  private gears:Mesh[]=[];
  private bounds:SolidBox[][]=[];
  private geometry:Mesh["geometry"][]=[];
  private observer={x:0,y:0,z:0};
  private point={x:0,y:0,z:0};
  constructor(material:MeshStandardMaterial,grid:SolidGrid){
    this.group.name="DXB scheduled jets";
    const services=this.operations.jets;
    for(const kind of ["narrow","wide","freighter"] as Kind[]){
      const s=SPECS[kind],model=shape(s);
      const body=model.body.mesh("Fuselage",material).geometry,gear=model.gear.mesh("Gear",material).geometry;
      this.geometry.push(body,gear);
      const gates=JETS.filter(p=>p.kind===kind);
      if(gates.length){
        const staticBody=new InstancedMesh(body,material,gates.length),staticGear=new InstancedMesh(gear,material,gates.length);
        staticBody.name="DXB parked "+kind;staticGear.name="DXB parked undercarriages";
        gates.forEach((p,i)=>{
          const rot=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),-p.angle),x=p.x+dx,z=dz-p.z;
          const m=new Matrix4().compose(new Vector3(x,6.15,z),rot,new Vector3(1,1,1));
          staticBody.setMatrixAt(i,m);staticGear.setMatrixAt(i,m);
          solid(grid,x,z-s.length*.48,s.r*2,s.length,6.14,6.15+s.axis+s.r);
          solid(grid,x,z-s.wing.x-s.wing.root*.5,s.span,s.wing.root*.58,6.15+s.axis-1.7,6.15+s.axis+1.6);
        });
        staticBody.computeBoundingSphere();staticGear.computeBoundingSphere();this.group.add(staticBody,staticGear);
      }
      const i=services.findIndex(j=>j.kind===kind);
      const m=new Group(),hull=new Mesh(body,material),wheels=new Mesh(gear,material);
      m.name="Dubai "+kind+" scheduled service";m.rotation.order="YZX";m.add(hull,wheels);
      this.groups[i]=m;this.gears[i]=wheels;this.bounds[i]=services[i].boxes.map(b=>({...b}));this.group.add(m);
    }
    this.pose();
  }
  private pose(){
    this.operations.jets.forEach((j:AirlineJet,i)=>{
      const m=this.groups[i],gear=this.gears[i];j.point(0,0,0,this.point);
      m.position.set(this.point.x+dx,this.point.y+dy,dz-this.point.z);m.rotation.set(-j.bank,-j.angle,j.pitch,"YZX");
      gear.visible=j.gear>.05;gear.position.y=(1-j.gear)*(SPECS[j.kind].axis-.8);
      for(let k=0;k<j.boxes.length;k++){
        const box=j.boxes[k],to=this.bounds[i][k];
        to.x=box.x+dx;to.z=dz-box.z;to.y0=box.y0+dy;to.y1=box.y1+dy;to.angle=-box.angle;to.hx=box.hx;to.hz=box.hz;
      }
    });
  }
  update(dt:number,focus:Vector3){
    if(dt<=0)return;this.observer.x=focus.x-dx;this.observer.y=focus.y-dy;this.observer.z=dz-focus.z;
    this.operations.advance(dt,this.observer);this.pose();
  }
  query(x:number,z:number,r:number,out:SolidBox[],n:number){
    for(let i=0;i<this.groups.length;i++){
      const p=this.groups[i].position,reach=r+83;if((x-p.x)**2+(z-p.z)**2>reach*reach)continue;
      for(const box of this.bounds[i])if((x-box.x)**2+(z-box.z)**2<(r+Math.hypot(box.hx,box.hz))**2)out[n++]=box;
    }
    return n;
  }
  dispose(){
    for(const child of this.group.children)if(child instanceof InstancedMesh)child.dispose();
    for(const g of this.geometry)g.dispose();this.group.clear();
  }
}
