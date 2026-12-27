import {createDubaiGates} from "./gates";
import {isletFaces} from "./landmarkIslands";
import {Group,type Mesh,type MeshStandardMaterial,type Vector3} from "three";
import {SolidGrid} from "../city/solids";
import type {EarthModule,Solids} from "../types";
import {Batch,limestone,sand,landmarkMaterial} from "./landmarkKit";
import {marinaSkyline} from "./marinaSkyline";
import {createMarinaTenders,harbour} from "./landmarkHarbour";
import {lakeTowers} from "./landmarkLakes";
import {burj,frame,sail} from "./landmarkBuildings";
import {buildLaunchDocks,LAUNCH_DOCKS} from "./launchDocks";
import {crescentResort,island,islandStrips,royalResort} from "./landmarkPalm";
import {airfield} from "./landmarkAirport";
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
  function show(batch:Batch,name:string,range=Infinity){
    const mesh=batch.mesh(name,material!);
    if(!mesh.geometry.getAttribute("position").count){mesh.geometry.dispose();return;}
    mesh.matrixAutoUpdate=false;object.add(mesh);meshes.push(mesh);
    if(Number.isFinite(range))close.push({mesh,range});
  }
  function distance(camera:Vector3,m:Mesh){
    const s=m.geometry.boundingSphere!;
    return Math.max(0,s.center.distanceTo(camera)-s.radius);
  }
  return {
    name:"Dubai landmarks",object,solids,
    async init(ctx){
      low=ctx.quality==="low";material=landmarkMaterial();
      for(const [name,build,range] of [["Burj Khalifa",burj,2100],["Burj Al Arab",sail,1600],["Dubai Frame",frame,900],["Jumeirah Lakes Towers",lakeTowers,1300],["Marina skyline",marinaSkyline,990],["Marina yacht berths",harbour,520],["Dubai International Airport",airfield,2000]] as const){
        const main=new Batch(),details=new Batch();build(main,details,grid);show(main,name);
        await ctx.breathe();show(details,name+" details",range);await ctx.breathe();
      }
      // The trunk and each group of fronds own separate bounds so the opposite shore can be culled.
      for(let start=0;start<islandStrips.length;start+=4){
        const main=new Batch(),details=new Batch();
        for(const strip of islandStrips.slice(start,start+4)){island(strip,main,details,grid);await ctx.breathe();}
        show(main,"Palm shore "+start);show(details,"Palm gardens "+start,950);await ctx.breathe();
      }
      const world=new Batch();
      for(const {a,b,c,bank} of isletFaces)world.face([a,b,c],bank?limestone:sand,[0,1,0]);
      show(world,"The World islands");await ctx.breathe();
      const hotel=new Batch(),details=new Batch();crescentResort(hotel,details,grid);show(hotel,"Crescent resort");show(details,"Resort balconies",900);
      await ctx.breathe();
      const royal=new Batch(),terraces=new Batch();royalResort(royal,terraces,grid);
      show(royal,"Atlantis The Royal");show(terraces,"Sky pools",1150);await ctx.breathe();
      for(const dock of LAUNCH_DOCKS){
        const pier=new Batch(), fittings=new Batch();
        buildLaunchDocks(pier,fittings,grid,dock);show(pier,dock.name+" pier");show(fittings,dock.name+" moorings",320);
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
