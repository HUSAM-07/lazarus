import test from "node:test";
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {rolldown} from "rolldown";

// Exercise the production pack decoder and upload pump without a WebGL context.
const build=await rolldown({input:"streaming",plugins:[{
  name:"streaming",resolveId:id=>id==="streaming"?id:null,
  load:id=>id==="streaming"?`
    export {pack,unpack} from ${JSON.stringify(resolve("src/earth/pack.ts"))};
    export {pumpTextures,stageTexture} from ${JSON.stringify(resolve("src/engine/textureStream.ts"))};
  `:null,
}]});
const {output}=await build.generate({format:"esm"});
await build.close();
const {pack,unpack,pumpTextures,stageTexture}=await import("data:text/javascript;base64,"+Buffer.from(output[0].code).toString("base64"));

test("Terrain rows and ungridded car attributes round-trip without changing precision",()=>{
  const shape=(stride,row,step=0)=>({stride,row,step});
  const fields={
    slopes:[new Float32Array([8,-9,.25,.125, 9,1,0,0, 7,-7,1,.5, -4,10,-.5,.25]),shape(4,2,[1,1,.25,.125])],
    height:[new Float32Array([.125,-100,2,1,2,4]),shape(1,3,1/64)],
    points:[new Float32Array([0,-0,1.23,4.56,78,100]),shape(3,0)],
    faces:[new Uint32Array([4294967295,0,2147483648,135,0,1]),shape(1,0)],
    relief:[new Int16Array([1,-1,32767,-32768]),shape(1,2)],
    colours:[new Uint8Array([0,255,40,38,50,255,0,1]),shape(2,2)],
  };
  const {arrays}=unpack(pack({},fields));
  for(const [key,[expected]] of Object.entries(fields))assert.deepEqual(arrays[key],expected,key);
});

test("A burst of completed textures uploads one per frame and drops cancelled residents",async()=>{
  const seen=[],renderer={initTexture:t=>seen.push(t)};
  pumpTextures(renderer);
  const cancel=new AbortController();
  const a=stageTexture("cloth"), b=stageTexture("unloaded",cancel.signal), c=stageTexture("face");
  cancel.abort();
  const aborted=assert.rejects(b,{name:"AbortError"});
  assert.deepEqual(seen,[]);
  pumpTextures(renderer);
  await a;
  assert.deepEqual(seen,["cloth"]);
  pumpTextures(renderer);
  await Promise.all([aborted,c]);
  assert.deepEqual(seen,["cloth","face"]);
});
