import { SRGBColorSpace, Texture, TextureLoader, type WebGLRenderer } from "three";
import { streamAsset } from "./streamAsset";

// Keep the old material bindings until mip generation has finished. A crowd
// can finish decoding in one turn, but only one image is submitted per frame.
let renderer:WebGLRenderer|undefined;
interface Upload {
  texture: Texture;
  signal?: AbortSignal;
  resolve: () => void;
  reject: (reason:unknown) => void;
}
const pending:Upload[]=[];
export function pumpTextures(r:WebGLRenderer) {
  renderer=r;
  while(pending.length){
    const job=pending.shift()!;
    if(job.signal?.aborted){job.reject(job.signal.reason);continue;}
    try { r.initTexture(job.texture); job.resolve(); }
    catch(error){job.reject(error);}
    break;
  }
}
export function stageTexture(texture:Texture, signal?:AbortSignal){
  // Standalone viewer and asset tests don't run the game's frame pump.
  if(!renderer)return Promise.resolve();
  return new Promise<void>((resolve,reject)=>pending.push({texture,signal,resolve,reject}));
}

/** Photographs use bottom-up UV coordinates. Flip during asynchronous
 * decode because WebGL ignores UNPACK_FLIP_Y_WEBGL for ImageBitmaps. */
export async function streamPhoto(file:string, colour=true, anisotropy=4){
  const url=import.meta.env.BASE_URL+"earth/"+file;
  let texture:Texture;
  if(typeof createImageBitmap==="function"){
    const pixels=await createImageBitmap(await streamAsset(url),{imageOrientation:"flipY",colorSpaceConversion:"none"});
    texture=new Texture(pixels);
    texture.flipY=false;
    texture.addEventListener("dispose",()=>pixels.close());
  }else texture=await new TextureLoader().loadAsync(url);
  if(colour)texture.colorSpace=SRGBColorSpace;
  texture.anisotropy=anisotropy;
  texture.needsUpdate=true;
  return texture;
}

export function sharedPhoto(file:string,colour=true){
  const ready={value:0},map={value:null as Texture|null};
  void streamPhoto(file,colour,colour?4:1).then(async texture=>{
    try{await stageTexture(texture);map.value=texture;ready.value=1;}
    catch(error){texture.dispose();throw error;}
  }).catch(()=>{ /* Keep the procedural skin. */ });
  return {ready,map};
}
