import {stageTexture} from "../../engine/textureStream";
import {createQuay} from "./marinaQuay";
import {marinaWalks} from "./marinaLayout";
import {createCityProbe} from "./reflections";
import {createParks} from "./parks";
import {Workday} from "./workday";
import {Metro} from "./metro";
import {Rover} from "./rover";
import {gateBoardingPrompt} from "./gates";
import {motorways} from "./motorways";
import {expressDeck,paintHighways} from "./corridors";
import {createVenues} from "./venues";
import {Motors} from "./motors";
import {Launch} from "./launch";
import {Airliner} from "./airliner";
import {decodeSurvey,loadAtlas,loadParks} from "./stream";
import {Survey} from "./atlas";
import {CanvasTexture,Group,Mesh,type Material,type Object3D} from "three";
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

// The local layer ships with the district. If transport is slow it holds
// the skyline and arterial roads while the full index is staged separately.
function skyline(encoded:string){
  return new Survey(decodeSurvey(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)).buffer));
}
type FinishDetail=(ctx:EarthCtx,bake:(casters:Object3D[])=>Promise<void>,warm:(object:Object3D)=>Promise<void>)=>Promise<void>;
type Transit=(ctx:EarthCtx,warm:(object:Object3D)=>Promise<void>)=>Promise<void>;
export function createDubai(demand?:Promise<void>):EarthModule&{prepareMirror:(source:Object3D)=>Promise<Object3D>;finishTransit?:Transit;finishDetail?:FinishDetail;releaseResidents():void;heightAt(x:number,z:number):number;/** The bare ground, without the streets laid on it. */terrainAt(x:number,z:number):number;solids:Solids;object:Group;neighbours:Neighbours;motors:Motors;metro?:Metro;parks?:Awaited<ReturnType<typeof createParks>>;workday?:Workday;patrol?:Rover;buggy?:Rover;gateBoardingPrompt:typeof gateBoardingPrompt;paintHighways:typeof paintHighways;survey?:Survey;launch?:Launch;airliner?:Airliner;venues?:ReturnType<typeof createVenues>}{
  const object=new Group(),buildings=new CitySolids(),cars:SolidBox[]=[],casters:Object3D[]=[];object.name="Dubai metropolitan coast";
  const terrainAt=(x:number,z:number)=>Math.max(mainlandHeight(x,z),dubaiIslandHeight(x,z));
  const neighbours=new Neighbours(),motors=new Motors();
  let quay:Awaited<ReturnType<typeof createQuay>>|undefined;
  let parks:Awaited<ReturnType<typeof createParks>>|undefined,probe:ReturnType<typeof createCityProbe>|undefined;
  let workday:Workday|undefined,metro:Metro|undefined,patrol:Rover|undefined,buggy:Rover|undefined,express:Awaited<ReturnType<typeof motorways>>|undefined;
  let launch:Launch|undefined,airliner:Airliner|undefined,venues:ReturnType<typeof createVenues>|undefined;
  let survey:Survey|undefined,plan:CanvasTexture<HTMLCanvasElement|ImageBitmap>|undefined;
  let finishTransit:Transit|undefined,finishDetail:FinishDetail|undefined,activeGrid=buildings,disposed=false;
  let arcade:ReturnType<typeof arcades>|undefined;
  let stores:ReturnType<typeof retail>|undefined;
  let level:((x:number,z:number)=>number)|undefined,planting:Planting|undefined;
  let terrainUpdate:((p:EarthFrame["focus"])=>void)|undefined;
  let districtUpdate:((p:EarthFrame["focus"])=>void)|undefined;
  let water:ReturnType<typeof gulf>|undefined,streets:ReturnType<typeof streetLife>|undefined;
  const solids:Solids={deckAt:expressDeck,query(x,z,r,out){
    let n=activeGrid.query(x,z,r,out);
    const m=streets?.query(x,z,r,cars)??0;
    for(let i=0;i<m;i++)out[n++]=cars[i];
    if(patrol)n=patrol.parked(x,z,r,out,n);
    if(buggy)n=buggy.parked(x,z,r,out,n);
    return express?.query(x,z,r,out,n)??n;
  }};
  return {
    name:"Dubai",object,solids,neighbours,motors,
    get workday(){return workday;},get parks(){return parks;},get metro(){return metro;},get patrol(){return patrol;},get buggy(){return buggy;},gateBoardingPrompt,paintHighways,
    get finishTransit(){return finishTransit;},
    get finishDetail(){return finishDetail;},
    get launch(){return launch;},get airliner(){return airliner;},get survey(){return survey;},get venues(){return venues;},
    terrainAt,
    heightAt(x,z){return Math.max(terrainAt(x,z),level?.(x,z)??-Infinity);},
    async init(ctx:EarthCtx){
      const fullData=()=>Promise.all([loadAtlas(),loadParks()]);
      const data=demand ? demand.then(fullData) : fullData();
      const canvas=document.createElement("canvas");
      const local=import.meta.env.VITE_DUBAI_SKYLINE;
      const scale=local ? .032 : ctx.quality==="low" ? .064 : .128;
      canvas.width=16000*scale;canvas.height=30000*scale;
      plan=new CanvasTexture(canvas);plan.flipY=false;
      // The surveyed skyline and handcrafted districts don't depend on the
      // terrain tessellation. Build both in parallel, even on a cache hit.
      const sand=desertMaterial(plan);
      const ground=groundMesh(ctx,sand);
      const ready=local?null:await data;
      const material=cityMaterial();
      if(ready?.[0])survey=new Survey(ready[0]);
      else if(local){
        survey=skyline(local);
        activeGrid=new CitySolids(buildings);
      }
      const district=await buildDistrict(ctx,material,buildings,survey,activeGrid);
      object.add(district.group);casters.push(...district.casters);
      districtUpdate=district.update;level=(x,z)=>district.streets.level(x,z);await ctx.breathe();
      if(survey){await survey.paint(canvas,ctx);plan.needsUpdate=true;await ctx.breathe();}
      performance.mark("earth:district");
      venues=createVenues(ctx,buildings);object.add(venues.group);casters.push(...venues.casters);
      quay=await createQuay(ctx,buildings);
      venues.addMarinaPeople({...marinaWalks(),staff:quay.staff,counterHeight:quay.floor});venues.addActions(quay.actions);
      object.add(quay.group);casters.push(...quay.casters);
      for(const source of quay.casters)district.reflection.add(source.clone(false));
      performance.mark("earth:quay");
      const terrain=await ground;
      object.add(terrain.mesh);terrainUpdate=terrain.update;
      const extras:Object3D[]=[...quay.casters,...venues.casters];
      // The streets, stores, residents and waterfront are independent of
      // rail and highway geometry. Direct transit starts still wait for it.
      finishTransit=async (stage,warm)=>{
        const roads=await motorways(stage);
        await stage.breathe();
        const rail=await Metro.create(stage,buildings,district.roads,survey);
        await stage.breathe();
        const workers=await Workday.create(stage,buildings,rail);
        for(const part of [roads,rail,workers]){
          await warm(part.group);
          await stage.breathe();
        }
        if(disposed){roads.dispose();rail.dispose();workers.dispose();return;}
        express=roads;metro=rail;workday=workers;
        object.add(roads.group,rail.group,workers.group);
        casters.push(...roads.casters,...rail.casters,...workers.casters);
        extras.push(...workers.casters,...rail.reflectionSources);
        finishTransit=undefined;
        performance.mark("earth:transport");
      };
      if(ready)await finishTransit(ctx,async()=>{});
      function attachParks(layer:NonNullable<typeof parks>){
        parks=layer;
        venues!.addParkWalks(layer.routes);
        object.add(layer.group);casters.push(...layer.casters);
        district.reflection.add(layer.reflection);
        extras.push(layer.group,layer.reflection);
      }
      if(ready){
        attachParks(await createParks(ctx,activeGrid,survey,ready[1]));
        await ctx.breathe();
      }else{
        const preview=survey!;
        finishDetail=async(background,bake,warm)=>{
          const [full,greens]=await data;
          if(disposed)return;
          if(!full){
            if(greens){
              const grid=new CitySolids(activeGrid);
              const layer=await createParks(background,grid,preview,greens);
              if(disposed){layer.dispose();return;}
              activeGrid=grid;
              attachParks(layer);
            }
            return;
          }
          // Keep live draw buffers and collision tests on the same generation.
          // The network, CPU preparation and shadow pass never gate input.
          const next=new Survey(full),grid=new CitySolids(buildings);
          const fronts:typeof district.addresses=[];
          await next.build(background,material,grid,district.roads,fronts);
          const ground=document.createElement("canvas");
          ground.width=ctx.quality==="low"?1024:2048;
          ground.height=ground.width*30/16;
          await next.paint(ground,background);
          const layer=await createParks(background,grid,next,greens);
          if(disposed){next.dispose();layer.dispose();return;}
          await warm(layer.group);
          await background.breathe();
          const old=new Set<Object3D>(preview.casters);
          const base=casters.filter(c=>!old.has(c));
          // Rasterising the survey and uploading its 8 megapixels on the first
          // visible frame used to stall the main thread. Snapshot it separately.
          const pixels=typeof createImageBitmap==="function"?await createImageBitmap(ground).catch(()=>null):null;
          const map=new CanvasTexture(pixels??ground);
          map.flipY=false;
          if(pixels)map.addEventListener("dispose",()=>pixels.close());
          await stageTexture(map);
          await background.breathe();
          if(disposed){map.dispose();next.dispose();layer.dispose();return;}
          await bake([...base,...next.casters,...layer.casters]);
          if(disposed){map.dispose();next.dispose();layer.dispose();return;}
          district.replaceSurvey(next,fronts);
          casters.length=0;casters.push(...base,...next.casters);
          activeGrid=grid;survey=next;
          plan!.dispose();plan=map;sand.uniforms.dubaiPlan.value=map;
          attachParks(layer);
          stores?.invalidate();
          probe?.retire(preview.casters);
          preview.dispose();
          finishDetail=undefined;
        };
      }
      performance.mark("earth:parks");
      probe=createCityProbe(ctx,district.casters,extras);
      const capture = probe.prepare();
      patrol=new Rover(ctx,"patrol");buggy=new Rover(ctx,"buggy");
      object.add(patrol.group,buggy.group);await ctx.breathe();
      airliner=new Airliner(ctx);launch=new Launch(ctx);object.add(airliner.group,launch.group);await ctx.breathe();
      water=gulf(ctx,district.reflection);object.add(water.sea);await ctx.breathe();
      stores=retail(district.addresses,ctx.quality==="low");object.add(stores.group);
      arcade=arcades(object,buildings,ctx.quality==="low");casters.push(...arcade.casters);await ctx.breathe();
      streets=streetLife(ctx,district.roads,neighbours);object.add(streets.group);await ctx.breathe();
      await capture;
      performance.mark("earth:life");
      planting=new Planting(ctx.renderer,propsMat(),buildings,ctx.quality==="low");object.add(planting.group);await ctx.breathe();await planting.plant(district.streets.blocks,ctx.breathe);
    },
    prepareMirror(source){return water!.prepare(source);},
    releaseResidents(){streets?.releaseResidents();},
    shadowCasters:()=>casters,
    update(f:EarthFrame){if(!object.visible)return;metro?.update(f,workday?.minute??neighbours.minuteOfDay);parks?.update(f);quay?.update(f);workday?.update(f);venues?.update(f);express?.update(f);terrainUpdate?.(f.camera.position);districtUpdate?.(f.camera.position);arcade?.update(f.camera.position);stores?.update(f.camera.position);streets?.update(f);planting?.update(f.camera.position);probe?.update(f);water?.update(f);},
    dispose(){
      disposed=true;
      motors.stop();probe?.dispose();quay?.dispose();parks?.dispose();metro?.dispose();workday?.dispose();express?.dispose();patrol?.dispose();buggy?.dispose();venues?.dispose();launch?.dispose();airliner?.dispose();survey?.dispose();plan?.dispose();
      water?.dispose();streets?.dispose();planting?.dispose();stores?.dispose();arcade?.dispose();
      const mats=new Set<Material>();
      object.traverse(n=>{if(n instanceof Mesh){n.geometry.dispose();for(const m of Array.isArray(n.material)?n.material:[n.material])mats.add(m);}});
      for(const m of mats)m.dispose();
    },
  };
}
