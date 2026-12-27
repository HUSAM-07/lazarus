/** Static game assets can stall mid-transfer. Retry a stalled request once,
 * but let slow transfers continue as long as bytes are arriving. Leaving
 * the streaming radius cancels both the read and any retry. */
export async function streamAsset(url:string,signal?:AbortSignal){
  for(let attempt=0;;attempt++){
    signal?.throwIfAborted();
    const controller=new AbortController();
    const cancel=()=>controller.abort();
    signal?.addEventListener("abort",cancel,{once:true});
    let timer:ReturnType<typeof setTimeout>;
    function watchdog(){
      clearTimeout(timer);
      timer=setTimeout(cancel,attempt===0?9000:20000);
    }
    watchdog();
    try{
      const response=await fetch(url,{signal:controller.signal,cache:attempt?"reload":"default"});
      if(!response.ok||!response.body)throw Error("Missing game asset "+url+" ("+response.status+")");
      const bytes=response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
        transform(chunk,out){watchdog();out.enqueue(chunk);}
      }));
      return await new Response(bytes,{headers:{"Content-Type":response.headers.get("Content-Type")??"application/octet-stream"}}).blob();
    }catch(error){
      if(signal?.aborted||attempt!==0||!controller.signal.aborted)throw error;
    }finally{
      clearTimeout(timer!);
      signal?.removeEventListener("abort",cancel);
    }
  }
}
