type Fields = [Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>];
let pending:Promise<Fields|null>|undefined;

/** Overlap the procedural sky with space setup. A blocked worker or
 * delayed script falls back to the identical sliced local generators. */
export function startWeather(){
  return pending??=new Promise<Fields|null>(resolve=>{
    try{
      const worker=new Worker(new URL("./weather.worker.ts",import.meta.url),{type:"module"});
      const finish=(data:Fields|null)=>{
        clearTimeout(limit);
        worker.terminate();
        resolve(data);
      };
      const limit=setTimeout(()=>finish(null),1400);
      worker.onmessage=e=>finish(e.data);
      worker.onerror=e=>{e.preventDefault();finish(null);};
    }catch{resolve(null);}
  });
}
