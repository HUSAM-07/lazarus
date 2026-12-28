import {createDubaiGates} from "./gates";
import {landmarkBatches} from "./landmarkBatches";
import {preparedLandmarks} from "./stream";
import {Group,type Mesh,type MeshStandardMaterial,type Vector3} from "three";
import {SolidGrid} from "../city/solids";
import type {EarthModule,Solids} from "../types";
import {Batch,landmarkMaterial} from "./landmarkKit";
import {createMarinaTenders} from "./landmarkHarbour";
import {airportSigns} from "./landmarkSigns";
import {DubaiFlights} from "./landmarkFlights";

interface CloseDetail {mesh:Mesh;range:number}
export function createDubaiLandmarks():EarthModule & {object:Group;solids:Solids}{
  const object=new Group(),grid=new SolidGrid(),close:CloseDetail[]=[],meshes:Mesh[]=[];
  object.name="Dubai landmarks";
  let gates:ReturnType<typeof createDubaiGates>|undefined;
  let tenders:ReturnType<typeof createMarinaTenders>|undefined;
  let signs:ReturnType<typeof airportSigns>,flights:DubaiFlights|undefined,material:MeshStandardMaterial|undefined,low=false;
  const solids:Solids={
    query(x,z,r,out){const n=grid.query(x,z,r,out);return flights?flights.query(x,z,r,out,n):n;},
    deckAt(x,z,y){
      let at=grid.deckAt(x,z,y);
      if(y>=9.1&&(x/96)**2+(z/90)**2<=1)at=Math.max(at,9.1);
      const dx=x+1720,dz=z-2770;
      if(y>=15&&(dx/55)**2+(dz/47)**2<=1)at=Math.max(at,15);
      if(y>=218&&(dx-66)**2+dz**2<=15.5**2)at=Math.max(at,218);
      return at;
    },
  };
  function distance(camera:Vector3,m:Mesh){
    const s=m.geometry.boundingSphere!;
    return Math.max(0,s.center.distanceTo(camera)-s.radius);
  }
  return {
    name:"Dubai landmarks",object,solids,
    async init(ctx){
      low=ctx.quality==="low";material=landmarkMaterial();
      const prepared = await preparedLandmarks();
      if (prepared) performance.mark("dubai:landmarks-worker");
      const city = prepared ?? await landmarkBatches(ctx.breathe);
      for (const box of city.boxes) grid.add(box);
      for (const span of city.spans) grid.addDeck(...span);
      for (const {name, range, data} of city.parts) {
        const mesh = Batch.unpack(data, name, material);
        mesh.matrixAutoUpdate = false;
        object.add(mesh);
        meshes.push(mesh);
        if (Number.isFinite(range)) close.push({mesh, range});
        await ctx.breathe();
      }
      tenders=createMarinaTenders(material,grid);object.add(tenders.mesh);
      signs=airportSigns();if(signs)object.add(signs.mesh);
      flights=new DubaiFlights(material,grid);object.add(flights.group);
      gates=createDubaiGates(ctx,grid);object.add(gates.group);
      await grid.buildSlowly(ctx.breathe);
    },
    shadowCasters:()=>meshes.filter(m=>!close.some(c=>c.mesh===m)),
    update(f){
      const ratio=(low?.59:1)*Math.min(1.4,f.height/(Math.tan(f.camera.fov*Math.PI/360)*1550));
      for(const {mesh,range} of close)mesh.visible=distance(f.camera.position,mesh)<range*ratio;
      flights?.update(f.dt,f.focus);gates?.update(f);tenders?.update(f);
    },
    dispose(){
      gates?.dispose();flights?.dispose();flights=undefined;signs?.dispose();tenders?.dispose();
      for(const mesh of meshes)mesh.geometry.dispose();
      material?.dispose();meshes.length=close.length=0;object.clear();
    }
  };
}
