import {Group,InstancedMesh,Matrix4,Mesh,Quaternion,Vector3,type MeshStandardMaterial} from "three";
import {AirfieldOperations,type AirlineJet} from "../airport/operations";
import {SPECS} from "../airport/jets";
import {JETS,Y,type Kind} from "../airport/plan";
import type {SolidGrid} from "../city/solids";
import type {SolidBox} from "../types";
import {dubaiJetTitles,makeDubaiJet} from "./jetModel";
import {solid} from "./landmarkBuildings";

const dx=-4700,dz=-2390,dy=6.15-Y;

/** Reuses the scheduled taxi paths and runway-clearance logic with DXB's reflected apron. */
export class DubaiFlights {
  readonly group=new Group();
  private operations=new AirfieldOperations();
  private groups:Group[]=[];
  private gears:Mesh[]=[];
  private bounds:SolidBox[][]=[];
  private geometry:Mesh["geometry"][]=[];
  private titles=[dubaiJetTitles(),dubaiJetTitles(true)];
  private observer={x:0,y:0,z:0};
  private point={x:0,y:0,z:0};

  constructor(material:MeshStandardMaterial,grid:SolidGrid){
    this.group.name="DXB scheduled jets";
    const services=this.operations.jets;
    const incoming=services.find(j=>j.kind==="wide")!;
    const intercept=incoming.route.legs[incoming.route.final];
    incoming.elapsed=intercept.duration-33;
    incoming.sample(intercept,0);
    incoming.updateSolids();

    for(const kind of ["narrow","wide","freighter"] as Kind[]){
      const s=SPECS[kind],model=makeDubaiJet(s,true,false,kind==="freighter");
      const titles=this.titles[kind==="freighter"?1:0];
      const body=model.body.mesh("Fuselage",material).geometry;
      const gear=model.gear.mesh("Gear",material).geometry;
      const lights=model.lights.mesh("Navigation lights",material).geometry;
      this.geometry.push(body,gear,lights,model.titles);
      const gates=JETS.filter(p=>p.kind===kind).map(p=>({x:p.x+dx,z:dz-p.z,side:-1}));
      for(const x of kind==="narrow"?[724,874,949,1099,1249,1324]:kind==="freighter"?[2020,2300,3660,3890]:[])
        gates.push({x,z:kind==="narrow"?-5780:-5800,side:1});
      if(gates.length){
        const staticBody=new InstancedMesh(body,material,gates.length),staticGear=new InstancedMesh(gear,material,gates.length);
        const staticTitles=titles?new InstancedMesh(model.titles,titles,gates.length):undefined;
        staticBody.name="DXB parked "+kind;staticGear.name="DXB parked undercarriages";
        const rot=new Quaternion(),axis=new Vector3(0,1,0),p0=new Vector3(),scale=new Vector3(1,1,1),m=new Matrix4();
        gates.forEach((p,i)=>{
          const {x,z,side}=p;
          m.compose(p0.set(x,6.15,z),rot.setFromAxisAngle(axis,side*Math.PI/2),scale);
          staticBody.setMatrixAt(i,m);staticGear.setMatrixAt(i,m);staticTitles?.setMatrixAt(i,m);
          solid(grid,x,z+side*s.length*.48,s.r*2,s.length,6.14,6.15+s.axis+s.r);
          solid(grid,x,z+side*(s.wing.x+s.wing.root*.5),s.span,s.wing.root*.58,6.15+s.axis-1.7,6.15+s.axis+1.6);
        });
        staticBody.computeBoundingSphere();staticGear.computeBoundingSphere();this.group.add(staticBody,staticGear);
        if(staticTitles){staticTitles.computeBoundingSphere();this.group.add(staticTitles);}
      }
      const i=services.findIndex(j=>j.kind===kind);
      const plane=new Group(),hull=new Mesh(body,material),wheels=new Mesh(gear,material);
      plane.name="Emirates "+kind+" scheduled service";plane.rotation.order="YZX";plane.add(hull,wheels,new Mesh(lights,material));
      if(titles)plane.add(new Mesh(model.titles,titles));
      this.groups[i]=plane;this.gears[i]=wheels;this.bounds[i]=services[i].boxes.map(b=>({...b}));this.group.add(plane);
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
    if(dt<=0)return;
    this.observer.x=focus.x-dx;this.observer.y=focus.y-dy;this.observer.z=dz-focus.z;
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
    for(const g of this.geometry)g.dispose();
    for(const title of this.titles){title?.map?.dispose();title?.dispose();}
    this.group.clear();
  }
}
