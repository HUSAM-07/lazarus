/** A body can drip bytes forever or ignore cancellation. Bound both the
 * headers and the complete body, and give a retry a distinct cache key so
 * it cannot queue behind the same pending browser cache entry. */
export async function streamAsset(url:string,signal?:AbortSignal,expected?:number){
  for(let attempt=0;;attempt++){
    signal?.throwIfAborted();
    const controller=new AbortController();
    const cancel=()=>controller.abort(signal?.reason);
    signal?.addEventListener("abort",cancel,{once:true});
    const timeout=()=>controller.abort(new DOMException("Asset deadline exceeded","TimeoutError"));
    const timer=setTimeout(timeout,expected ? (attempt ? 9500 : 4500) : (attempt ? 16000 : 8000));
    const read=async()=>{
      const path=attempt ? url+(url.includes("?")?"&":"?")+"recovery=1" : url;
      const response=await fetch(path,{signal:controller.signal});
      if(!response.ok)throw Error("Missing game asset "+url+" ("+response.status+")");
      const file=await response.blob();
      if(!file.size || (expected && file.size!==expected))throw Error("Incomplete game asset "+url);
      return file;
    };
    try{
      const aborted=new Promise<never>((_,reject)=>{
        controller.signal.addEventListener("abort",()=>reject(controller.signal.reason),{once:true});
      });
      return await Promise.race([read(),aborted]);
    }catch(error){
      if(signal?.aborted||attempt)throw error;
    }finally{
      clearTimeout(timer);
      signal?.removeEventListener("abort",cancel);
    }
  }
}

export interface Parts { base:string; size:number; bytes:number }

/** Assemble already compressed bytes, preserving order even if a part is
 * retried. Cap concurrent reads as well as the whole transfer, including
 * queue time. No partial pack ever reaches a decoder. */
export async function streamParts(parts:Parts,root:string){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(new DOMException("Pack deadline exceeded","TimeoutError")),25000);
  try{
    const {base,size,bytes}=parts, count=Math.ceil(bytes/size);
    const files:Blob[]=[];
    let cursor=0;
    async function lane(){
      while(cursor<count){
        const index=cursor++;
        files[index]=await streamAsset(root+base+"-"+index+".bin",controller.signal,Math.min(size,bytes-index*size));
      }
    }
    await Promise.all([lane(),lane(),lane()]);
    return new Blob(files);
  }finally{
    clearTimeout(timer);
    controller.abort();
  }
}
