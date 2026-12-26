import {Group,Mesh,type Material,type Object3D} from "three";
import type {EarthCtx,EarthFrame,EarthModule,SolidBox,Solids} from "../types";
import {buildDistrict,CitySolids} from "./city";
import {groundMesh,gulf} from "./gulf";
import {dubaiIslandHeight} from "./landmarkIslands";
import {mainlandHeight} from "./layout";
import {retail} from "./shops";
import {arcades} from "./arcade";
import {Neighbours} from "./neighbours";
import {propsMat,streetLife} from "./life";
import {Planting} from "./planting";
import {cityMaterial,desertMaterial} from "./materials";
export {paintDubai} from "./map";
export {DubaiNavigation} from "./navigation";
export {DUBAI_SHADOWS} from "./shadows";

export function createDubai():EarthModule&{heightAt(x:number,z:number):number;/** The bare ground, without the streets laid on it. */terrainAt(x:number,z:number):number;solids:Solids;object:Group;neighbours:Neighbours}{
  const object=new Group(),buildings=new CitySolids(),cars:SolidBox[]=[],casters:Object3D[]=[];object.name="Dubai metropolitan coast";
  const terrainAt=(x:number,z:number)=>Math.max(mainlandHeight(x,z),dubaiIslandHeight(x,z));
  const neighbours=new Neighbours();
  let arcade:ReturnType<typeof arcades>|undefined;
  let stores:ReturnType<typeof retail>|undefined;
  let level:((x:number,z:number)=>number)|undefined,planting:Planting|undefined;
  let terrainUpdate:((p:EarthFrame["focus"])=>void)|undefined;
  let districtUpdate:((p:EarthFrame["focus"])=>void)|undefined;
  let water:ReturnType<typeof gulf>|undefined,streets:ReturnType<typeof streetLife>|undefined;
  const solids:Solids={query(x,z,r,out){const n=buildings.query(x,z,r,out),m=streets?.query(x,z,r,cars)??0;for(let i=0;i<m;i++)out[n+i]=cars[i];return n+m;}};
  return {
    name:"Dubai",object,solids,neighbours,
    terrainAt,
    heightAt(x,z){return Math.max(terrainAt(x,z),level?.(x,z)??-Infinity);},
    async init(ctx:EarthCtx){
      const terrain=await groundMesh(ctx,desertMaterial());object.add(terrain.mesh);terrainUpdate=terrain.update;await ctx.breathe();
      const district=await buildDistrict(ctx,cityMaterial(),buildings);object.add(district.group);casters.push(...district.casters);districtUpdate=district.update;level=(x,z)=>district.streets.level(x,z);districtUpdate(ctx.camera.position);await ctx.breathe();
      water=gulf(ctx,district.reflection);object.add(water.sea);await ctx.breathe();
      stores=retail(district.addresses,ctx.quality==="low");object.add(stores.group);
      arcade=arcades(object,buildings,ctx.quality==="low");casters.push(...arcade.casters);await ctx.breathe();
      streets=streetLife(ctx,district.roads,neighbours);object.add(streets.group);await ctx.breathe();
      planting=new Planting(ctx.renderer,propsMat(),buildings,ctx.quality==="low");object.add(planting.group);await ctx.breathe();await planting.plant(district.streets.blocks,ctx.breathe);
    },
    shadowCasters:()=>casters,
    update(f:EarthFrame){if(!object.visible)return;terrainUpdate?.(f.camera.position);districtUpdate?.(f.camera.position);arcade?.update(f.camera.position);stores?.update(f.camera.position);streets?.update(f);planting?.update(f.camera.position);water?.update(f);},
    dispose(){
      water?.dispose();streets?.dispose();planting?.dispose();stores?.dispose();arcade?.dispose();
      const mats=new Set<Material>();
      object.traverse(n=>{if(n instanceof Mesh){n.geometry.dispose();for(const m of Array.isArray(n.material)?n.material:[n.material])mats.add(m);}});
      for(const m of mats)m.dispose();
    },
  };
}
