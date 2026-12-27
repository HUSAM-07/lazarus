import {transformAtlas} from "./atlasPack";
import type {coastGrid} from "./coastGrid";
import type {ParkData} from "./parks";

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
      const timer=setTimeout(()=>finish(null),6000);
      worker.onmessage=e=>finish(e.data);
      worker.onerror=event=>{event.preventDefault();finish(null);};
    }catch{resolve(null);}
  });
}
export async function loadGrid(breathe:()=>Promise<void>){
  const result=await startGrid();
  grid=undefined;
  // Keep the same geometry if workers are disabled or a stale URL fails.
  return result??(await import("./coastGrid")).coastGrid(breathe);
}

let greenery:Promise<ParkData|null>|undefined;
export function loadParks():Promise<ParkData|null>{
  return greenery??=fetch(import.meta.env.BASE_URL+"earth/dubai-parks.json",{signal:AbortSignal.timeout(13000)})
    .then(r=>r.ok?r.json():null)
    .then(data=>data?.version===1&&Array.isArray(data.parks)?data:null)
    .catch(()=>null);
}

// A single shared request whether the player highlights a menu item, clicks
// directly, or arrives by air. The uncompressed source remains a fallback.
async function surveyBytes(){
  const asset=import.meta.env.VITE_DUBAI_SURVEY;
  if(asset && typeof DecompressionStream!=="undefined"){
    try{
      const res=await fetch(import.meta.env.BASE_URL+asset,{priority:"high",signal:AbortSignal.timeout(24000)});
      if(!res.ok||!res.body)throw Error(String(res.status));
      const raw=await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
      return transformAtlas(raw,true);
    }catch{ /* A stale edge or missing asset can still use the original database. */ }
  }
  const res=await fetch(import.meta.env.BASE_URL+"earth/dubai-atlas.bin",{signal:AbortSignal.timeout(20000)});
  if(!res.ok)throw new Error(String(res.status));
  return res.arrayBuffer();
}

async function load(){
  const cover=fetch(import.meta.env.BASE_URL+"earth/dubai-land.bin",{signal:AbortSignal.timeout(15000)})
    .then(r=>r.ok?r.arrayBuffer():undefined).catch(()=>undefined);
  const buffer=await surveyBytes(),header=new Uint32Array(buffer,0,4);
  const [magic,links,plots,names]=header;
  const offset=16+12*(links+plots);
  if(magic!==0x31425844||offset+names!==buffer.byteLength)throw new Error("Dubai map format");
  return {cover:new Int16Array(await cover??new ArrayBuffer(0)),links,plots,words:new Int16Array(buffer,16,6*(links+plots)),bytes:new Uint8Array(buffer,16),
    labels:JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,offset))) as string[]};
}
let pending:Promise<Awaited<ReturnType<typeof load>>|undefined>|undefined;
export function loadAtlas(){
  return pending??=load().catch(error=>{
    pending=undefined;
    console.warn("Dubai map unavailable, using built-in streets",error);
    return undefined;
  });
}
