import {Group,Mesh,type Material} from "three";
import type {EarthCtx,EarthFrame,EarthModule,SolidBox,Solids} from "../types";
import {buildDistrict,CitySolids} from "./city";
import {groundMesh,gulf} from "./gulf";
import {dubaiIslandHeight} from "./landmarkIslands";
import {mainlandHeight} from "./layout";
import {retail} from "./shops";
import {streetLife} from "./life";
import {cityMaterial,desertMaterial} from "./materials";
export {paintDubai} from "./map";
export {DubaiNavigation} from "./navigation";

export function createDubai():EarthModule&{heightAt(x:number,z:number):number;solids:Solids;object:Group}{
  const object=new Group(),buildings=new CitySolids(),cars:SolidBox[]=[];object.name="Dubai metropolitan coast";
  let stores:ReturnType<typeof retail>|undefined;
  let terrainUpdate:((p:EarthFrame["focus"])=>void)|undefined;
  let districtUpdate:((p:EarthFrame["focus"])=>void)|undefined;
  let water:ReturnType<typeof gulf>|undefined,streets:ReturnType<typeof streetLife>|undefined;
  const solids:Solids={query(x,z,r,out){const n=buildings.query(x,z,r,out),m=streets?.query(x,z,r,cars)??0;for(let i=0;i<m;i++)out[n+i]=cars[i];return n+m;}};
  return {
    name:"Dubai",object,solids,
    heightAt(x,z){return Math.max(mainlandHeight(x,z),dubaiIslandHeight(x,z));},
    async init(ctx:EarthCtx){
      const terrain=await groundMesh(ctx,desertMaterial());object.add(terrain.mesh);terrainUpdate=terrain.update;await ctx.breathe();
      const district=await buildDistrict(ctx,cityMaterial(),buildings);object.add(district.group);districtUpdate=district.update;districtUpdate(ctx.camera.position);await ctx.breathe();
      water=gulf(ctx,district.reflection);object.add(water.sea);await ctx.breathe();
      stores=retail(district.addresses,ctx.quality==="low");object.add(stores.group);
      streets=streetLife(ctx,district.roads);object.add(streets.group);
    },
    update(f:EarthFrame){if(!object.visible)return;terrainUpdate?.(f.camera.position);districtUpdate?.(f.camera.position);stores?.update(f.camera.position);streets?.update(f);water?.update(f);},
    dispose(){
      water?.dispose();stores?.dispose();
      const mats=new Set<Material>();
      object.traverse(n=>{if(n instanceof Mesh){n.geometry.dispose();for(const m of Array.isArray(n.material)?n.material:[n.material])mats.add(m);}});
      for(const m of mats)m.dispose();
    },
  };
}
