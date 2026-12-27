import {MeshoptSimplifier} from "meshoptimizer";

// Generate the first drawable version from the same fitted capture as the
// close-up. Reuse its joint palette and per-vertex colour without textures.
export async function packPilot(raw:Buffer){
  await MeshoptSimplifier.ready;
  const count=raw.readUInt32LE(4),n=raw.readUInt32LE(8);
  if(raw.readUInt32LE(0)!==0x32525348)throw Error("Pilot scan header");
  const strides=[6,4,3,4,4,3]; // position, UV, normal, joints, weights, colour
  const align=(bytes:number)=>(bytes+3)&~3;
  const offset=strides.reduce((size,stride)=>size+align(count*stride),60);
  if(offset+n*2!==raw.length)throw Error("Pilot scan layout");
  const points=Float32Array.from({length:3*count},(_,i)=>raw.readInt16LE(60+i*2)/16384);
  const index=Uint32Array.from({length:n},(_,i)=>raw.readUInt16LE(offset+i*2));
  const [small]=MeshoptSimplifier.simplify(index,points,3,2100*3,.015,["Permissive"]);
  const order=new Map<number,number>();
  for(const i of small)if(!order.has(i))order.set(i,order.size);
  if(!order.size||order.size>=count)throw Error("Pilot preview simplification");
  const preview=Buffer.alloc(raw.length);
  raw.copy(preview,0,0,60);
  preview.writeUInt32LE(order.size,4);
  preview.writeUInt32LE(small.length,8);
  let input=60,output=60;
  for(const stride of strides){
    for(const [i,j] of order)raw.copy(preview,output+j*stride,input+i*stride,input+(i+1)*stride);
    input+=align(count*stride);
    output+=align(order.size*stride);
  }
  for(const i of small){preview.writeUInt16LE(order.get(i)!,output);output+=2;}
  return preview.subarray(0,output).toString("base64");
}
