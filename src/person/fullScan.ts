import { BufferAttribute, BufferGeometry, Matrix4, Mesh, Sphere, SRGBColorSpace, Texture, Vector3, type Group } from "three";
import { stageTexture } from "../engine/textureStream";
import { streamAsset } from "../engine/streamAsset";
import { scanMaterial } from "./scanMaterial";
import { BONES, BONE_INDEX } from "./rig";

/** See scripts/person/cast/rig.py. All fields are aligned for direct uploads. */
export function decodeScan(buffer:ArrayBuffer){
  const header=new Uint32Array(buffer,0,3);
  const count=header[1], size=header[2];
  if(header[0]!==0x32525348 || count<1 || count>65535 || size%3!==0 || size>150000)throw new Error("Invalid body scan");
  const meta=new Float32Array(buffer,12,12);
  const geometry=new BufferGeometry();
  let start=60;
  function put(name:string,attr:BufferAttribute){
    geometry.setAttribute(name,attr);
    start+=(attr.array.byteLength+3)&~3;
  }
  put("position",new BufferAttribute(new Int16Array(buffer,start,3*count),3,true));
  put("uv",new BufferAttribute(new Uint16Array(buffer,start,2*count),2,true));
  put("normal",new BufferAttribute(new Int8Array(buffer,start,3*count),3,true));
  put("joints",new BufferAttribute(new Uint8Array(buffer,start,4*count),4));
  put("influence",new BufferAttribute(new Uint8Array(buffer,start,4*count),4,true));
  put("captureColour",new BufferAttribute(new Uint8Array(buffer,start,3*count),3,true));
  if(start+size*2!==buffer.byteLength)throw new Error("Incomplete body scan");
  geometry.setIndex(new BufferAttribute(new Uint16Array(buffer,start,size),1));
  geometry.boundingSphere=new Sphere(new Vector3(0,.96,0),1.42);
  return {geometry,meta};
}
const pilotBones=["pelvis","chest","head","shoulderR","elbowR","wristR","shoulderL","elbowL","wristL",
  "hipR","kneeR","ankleR","hipL","kneeL","ankleL"];
const offset=new Matrix4(), rot=new Matrix4();
function hinge(m:Matrix4,parent:Matrix4,x:number,y:number,z:number,pitch:number,yaw=0,roll=0){
  m.copy(parent).multiply(offset.makeTranslation(x,y,z));
  if(yaw)m.multiply(rot.makeRotationY(yaw));
  if(roll)m.multiply(rot.makeRotationZ(roll));
  if(pitch)m.multiply(rot.makeRotationX(pitch));
  m.multiply(offset.makeTranslation(-x,-y,-z));
}

/** A single, independently streamed draw. Palette order matches the offline
 * bind. The player uses actual joint transforms including IK. The residents
 * use their existing stride solver, conversation rig and attention state. */
export function makeScannedBody(id:number, buffer:ArrayBuffer, cloth:Texture|null,face:Texture|null) {
  const {geometry,meta}=decodeScan(buffer);
  const {material,palette:m,expression,gaze,breath}=scanMaterial(id,meta,cloth,face);
  const mesh=new Mesh(geometry,material);
  mesh.name="Scanned body "+id;
  const identity=new Matrix4();
  function resident(d:Float32Array,o:number,t:number,scale:number){
    mesh.visible=true;
    mesh.position.fromArray(d,o);
    mesh.rotation.y=d[o+3]-Math.PI/2;
    mesh.scale.setScalar(scale);
    expression.set(d[o+9],d[o+10],d[o+11],d[o+15]);
    gaze.fromArray(d,o+40);
    breath.set(d[o+36],d[o+33]*1.2+d[o+38]*5);
    const turn=d[o+33],lean=d[o+35],motion=d[o+37],role=d[o+7];
    m[0].makeTranslation(d[o+34],-d[o+32],0);
    hinge(m[1],m[0],0,.91,0,lean,-turn,d[o+38]*.81);
    const glance=(.116-.11*d[o+14])*Math.sin(t*.72+d[o+6]*37)+.78*d[o+12];
    const down=role===1?-.23:role===4?-.115:0;
    hinge(m[2],m[1],0,1.507,.018,d[o+13]*.81+down*(1-d[o+14])-.74*lean+d[o+43],
      -glance+turn*.86,-d[o+42]);
    for(let j=0;j<2;j++){
      const side=j===0?1:-1, leg=9+3*j, arm=3+3*j, b=o+16+j*4, a=b+8;
      hinge(m[leg],m[0],side*.093,.91,0,d[b]);
      hinge(m[leg+1],m[leg],side*.093,.493,0,d[b+1]);
      hinge(m[leg+2],m[leg+1],side*.093,.076,0,d[b+2]);
      const x=-meta[3+j], reach=d[a+2];
      hinge(m[arm],m[1],x,1.41,0,d[a],side*reach,side*(.052+.03*motion));
      hinge(m[arm+1],m[arm],x+side*.023,1.13,0,d[a+1]);
      hinge(m[arm+2],m[arm+1],x+side*.04,.86,0,-.13*d[a+3],side*(d[a+3]-.3)*.85);
    }
  }
  function pilot(bones:Record<string,Group>,blink:number,effort:number,time:number){
    expression.set(.12*effort,0,.06,blink);
    gaze.set(bones.eyeL.rotation.y,bones.eyeL.rotation.x);
    breath.set(Math.sin(time*1.55),bones.neck.rotation.y);
    for(let k=0;k<m.length;k++){
      const key=pilotBones[k],joint=bones[key],def=BONES[BONE_INDEX[key]];
      // Use root-relative local matrices. Avoid subtracting kilometre-scale
      // coordinates, and avoid forcing an update of the whole scene graph.
      const mat=m[k].copy(identity);
      for(let g:Group=joint;g.parent && g.name!=="person";g=g.parent as Group){
        g.updateMatrix();
        mat.premultiply(g.matrix);
        if(g===bones.pelvis)break;
      }
      mat.multiply(offset.makeTranslation(-def[2],-def[3],-def[4]));
    }
  }
  function dispose(){
    mesh.removeFromParent();
    geometry.dispose();material.dispose();
    for(const t of [cloth,face])if(t){(t.image as ImageBitmap)?.close?.();t.dispose();}
  }
  return {mesh,resident,pilot,dispose,expression,gaze};
}
export type ScannedBody=ReturnType<typeof makeScannedBody>;

export async function loadScannedBody(id:number,signal:AbortSignal,low=false){
  const base=import.meta.env.BASE_URL+"earth/cast/"+id;
  const images:Texture[]=[];
  const get=(suffix:string)=>streamAsset(base+suffix,signal);
  async function map(name:string,reduce=false){
    const blob=await get(name);
    const bitmap=await createImageBitmap(blob,reduce?{resizeWidth:768,resizeHeight:768,resizeQuality:"high"}:{});
    const tex=new Texture(bitmap);
    tex.colorSpace=SRGBColorSpace;
    tex.flipY=false;tex.anisotropy=reduce?1:4;
    tex.needsUpdate=true;
    images.push(tex);
    await stageTexture(tex,signal);
    return tex;
  }
  // Wait for all decodes on failure too. A district may have been unloaded
  // while the browser was still decoding a texture.
  const jobs=[get(".bin").then(r=>r.arrayBuffer()),map("-cloth.webp",low),map("-face.webp")] as const;
  try{
    const [geometry,cloth,face]=await Promise.all(jobs);
    signal.throwIfAborted();
    return makeScannedBody(id,geometry,cloth,face);
  }catch(error){
    await Promise.allSettled(jobs);
    for(const t of images){(t.image as ImageBitmap).close();t.dispose();}
    throw error;
  }
}
