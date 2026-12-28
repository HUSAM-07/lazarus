import {streamAsset,streamParts} from "../../engine/streamAsset";
import {transformAtlas} from "./atlasPack";
import type {coastGrid} from "./coastGrid";
import type {ParkData} from "./parks";

// Reuse evaluated modules as well as response bytes. Re-importing them
// can cost another task behind a busy first menu frame.
type DistrictModules=[typeof import("./index"),typeof import("./landmarks")];
let code:Promise<DistrictModules>|undefined;
export function districtCode(){
  return code??=Promise.all([import("./index"),import("./landmarks")]).catch(error=>{
    code=undefined;
    throw error;
  });
}

type Landmarks = Awaited<ReturnType<typeof import("./landmarkBatches").landmarkBatches>>;
let buildings: Promise<Landmarks|null> | undefined;

// Generate the full-precision skyline in parallel with the Moon. Give a
// slow or blocked worker a bounded head start, then use the same local code.
export function startLandmarks() {
  return buildings ??= new Promise<Landmarks|null>(resolve => {
    try {
      const worker = new Worker(new URL("./landmarks.worker.ts",import.meta.url),{type:"module"});
      const finish = (city:Landmarks|null) => {
        clearTimeout(timer);
        worker.terminate();
        resolve(city);
      };
      const timer = setTimeout(()=>finish(null),650);
      worker.onmessage = event => finish(event.data);
      worker.onerror = event => { event.preventDefault(); finish(null); };
    } catch { resolve(null); }
  });
}
export function preparedLandmarks() {
  const task = buildings;
  buildings = undefined;
  return task;
}

type Grid=Awaited<ReturnType<typeof coastGrid>>;
let grid:Promise<Grid|null>|undefined;
export function startGrid(){
  return grid??=new Promise<Grid|null>(resolve=>{
    try{
      const worker=new Worker(new URL("./coast.worker.ts",import.meta.url),{type:"module"});
      const finish=(result:Grid|null)=>{
        clearTimeout(timer);
        worker.terminate();
        resolve(result);
      };
      const timer=setTimeout(()=>finish(null),1600);
      worker.onmessage=e=>finish(e.data);
      worker.onerror=event=>{event.preventDefault();finish(null);};
    }catch{resolve(null);}
  });
}
export async function loadGrid(){
  const task=startGrid();
  const result=await task;
  if(grid===task)grid=undefined;
  return result;
}

/** Drop an unused speculative grid after a different game mode wins. */
export function releaseGrid(){grid=undefined;buildings=undefined;}

let greenery:Promise<ParkData|null>|undefined;
export function loadParks():Promise<ParkData|null>{
  return greenery??=streamAsset(import.meta.env.BASE_URL+"earth/dubai-parks.json")
    .then(r=>r.text()).then(JSON.parse)
    .then(data=>data?.version===1&&Array.isArray(data.parks)?data:null)
    .catch(()=>null);
}

// A single shared request whether the player highlights a menu item, clicks
// directly, or arrives by air. The uncompressed source remains a fallback.
async function surveyBytes(){
  const asset=import.meta.env.VITE_DUBAI_SURVEY;
  if(asset && typeof DecompressionStream!=="undefined"){
    try{
      const file=await streamParts(asset,import.meta.env.BASE_URL);
      const raw=await new Response(file.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
      return transformAtlas(raw,true);
    }catch{ /* A stale edge or missing asset can still use the original database. */ }
  }
  const file=await streamAsset(import.meta.env.BASE_URL+"earth/dubai-atlas.bin");
  return file.arrayBuffer();
}

async function load(){
  const cover=streamAsset(import.meta.env.BASE_URL+"earth/dubai-land.bin")
    .then(file=>file.arrayBuffer()).catch(()=>undefined);
  return decodeSurvey(await surveyBytes(),await cover);
}
export function decodeSurvey(buffer:ArrayBuffer,cover?:ArrayBuffer){
  const header=new Uint32Array(buffer,0,4);
  const [magic,links,plots,names]=header;
  const offset=16+12*(links+plots);
  if(magic!==0x31425844||offset+names!==buffer.byteLength)throw new Error("Dubai map format");
  return {cover:new Int16Array(cover??new ArrayBuffer(0)),links,plots,words:new Int16Array(buffer,16,6*(links+plots)),bytes:new Uint8Array(buffer,16),
    labels:JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,offset))) as string[]};
}
let pending:Promise<Awaited<ReturnType<typeof load>>|undefined>|undefined;
export function loadAtlas(){
  return pending??=load().catch(error=>{
    pending=undefined;
    console.warn("Dubai map unavailable, using the local skyline",error);
    return undefined;
  });
}
