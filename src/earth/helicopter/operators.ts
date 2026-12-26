import {
  AdditiveBlending, BoxGeometry, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide,
  Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, Object3D, OctahedronGeometry, Quaternion,
  RingGeometry, TorusGeometry, Vector3, type Material,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { withEarthLight } from "../light";
import { body, peopleMaterial, PERSON } from "../street/body";
import { Crowd } from "../street/mesh";

/** The illuminated face of the starboard projector. Port mirrors its local X coordinate. */
export const CREW_PULSE_MOUNT=new Vector3(1.60,1.72,-1.59);
const chairs=[-.89,.89], stationZ=-.95, seatHeight=1.24, gestureTime=.37, lightTime=.22;
const up=new Vector3(0,1,0);
type Point=[number,number,number];

/** Bake colour and alignment into the consoles so they share a draw across both seats. */
class Assembly {
  parts:BufferGeometry[]=[];
  add(g:BufferGeometry,tint:number,x=0,y=0,z=0) {
    g.translate(x,y,z);
    const data=new Float32Array(g.getAttribute("position").count*3),c=new Color(tint);
    for(let i=0;i<data.length;i+=3){data[i]=c.r;data[i+1]=c.g;data[i+2]=c.b;}
    g.setAttribute("color",new Float32BufferAttribute(data,3));
    const flat=g.index?g.toNonIndexed():g;
    flat.deleteAttribute("uv");this.parts.push(flat);if(flat!==g)g.dispose();
  }
  box(p:Point,size:Point,col:number){this.add(new BoxGeometry(...size),col,...p);}
  strut(a:Point,b:Point,r:number,col:number){
    const first=new Vector3(...a),last=new Vector3(...b),dir=last.clone().sub(first);
    const rod=new CylinderGeometry(r,r,dir.length(),7);
    rod.applyQuaternion(new Quaternion().setFromUnitVectors(up,dir.normalize()));
    first.lerp(last,.5);this.add(rod,col,first.x,first.y,first.z);
  }
  mesh(mat:Material,name:string){
    const g=mergeGeometries(this.parts,false)!;
    for(const part of this.parts)part.dispose();
    const m=new Mesh(g,mat);m.name=name;return m;
  }
}

function stations(){
  const shell=new Assembly(),lights=new Assembly(), x=CREW_PULSE_MOUNT.x,y=CREW_PULSE_MOUNT.y,z=CREW_PULSE_MOUNT.z;
  for(const s of [-1,1]) {
    // A side-facing chair, foot shelf, touch console and external three-petal light prism.
    shell.box([s*.89,seatHeight-.064,stationZ],[.45,.12,.52],0x5e665c);
    shell.box([s*.69,seatHeight+.25,stationZ],[.10,.63,.51],0x4c5756);
    shell.strut([s*.87,.80,stationZ],[s*.89,1.18,stationZ],.061,0x6f7773);
    shell.box([s*1.13,.83,stationZ],[.29,.06,.44],0x4c5150);
    shell.box([s*1.26,1.54,-1.045],[.23,.060,.59],0x364346);
    shell.strut([s*1.20,1.35,-.84],[s*1.27,1.52,-1.02],.035,0x738081);
    lights.box([s*1.246,1.577,-1.045],[.14,.008,.24],0x85d6cb);
    for(let k=0;k<3;k++)lights.box([s*1.252,1.577,-.86-k*.038],[.047,.010,.019],k===0?0xffbe78:0x9bc6bc);
    shell.strut([s*1.235,1.42,-1.015],[s*x,y,-1.22],.048,0x637678);
    // Aerofoil petals circle a floating cyan crystal; bright faces give the assembly a directional silhouette.
    for(let k=0;k<3;k++){
      const a=(k/3)*2*Math.PI+.19,dx=Math.cos(a),dy=Math.sin(a);
      const p0:Point=[s*(x+dx*.12),y+dy*.12,-1.21];
      const p1:Point=[s*(x+dx*.19),y+dy*.19,-1.36];
      const p2:Point=[s*(x+dx*.155),y+dy*.155,z+.04];
      shell.strut(p0,p1,.037,0x586473);shell.strut(p1,p2,.032,0x9ba9ab);
      lights.strut([s*(x+dx*.155),y+dy*.155,-1.47],p2,.016,0x74caf0);
    }
    shell.add(new TorusGeometry(.13,.027,6,16),0x6a7181,s*x,y,-1.21);
    lights.add(new OctahedronGeometry(.096).scale(1,1,1.56),0x9deafa,s*x,y,z+.07);
  }
  return {shell,lights};
}

function flashGeometry(){
  const a=new Assembly();
  a.add(new OctahedronGeometry(.20).scale(.86,.86,2.55),0xe9fcff,0,0,.17);
  for(let i=0;i<6;i++){
    const angle=i*Math.PI/3+.15,dx=Math.cos(angle),dy=Math.sin(angle);
    const blade=new ConeGeometry(.067,.42,4).rotateZ(-Math.PI/2).rotateZ(angle);
    a.add(blade,0x7dd7ef,dx*.23,dy*.23,.105);
  }
  a.add(new RingGeometry(.23,.258,24),0x94eaff,0,0,.21);
  a.add(new RingGeometry(.115,.134,20),0xbaf5ff,0,0,.50);
  return a;
}

export function createPulseCrew(paint:Material,low:boolean) {
  const object=new Group();object.name="Side station operators";
  const fittings=stations();
  const unlit=withEarthLight(new MeshBasicMaterial({vertexColors:true,toneMapped:false,side:DoubleSide}),{unlit:true});
  const deck=fittings.shell.mesh(paint,"Operator chairs and arcade projector consoles");
  const apertures=fittings.lights.mesh(unlit,"Pulse prism and console indicators");
  const people=peopleMaterial(low);
  people.defines.TRANSPORT_CREW="";people.defines.PULSE_OPERATOR="";
  const operators=new Crowd(body(low?1:0,false,true).geometry(),people,2,PERSON,"Dedicated port and starboard operators");
  object.add(deck,apertures,operators.mesh);
  const muzzles=[new Object3D(),new Object3D()] as const;
  const firstMaterial=new MeshBasicMaterial({vertexColors:true,transparent:true,blending:AdditiveBlending,
    depthWrite:false,toneMapped:false,side:DoubleSide,forceSinglePass:true});
  const port=flashGeometry().mesh(firstMaterial,"Port pulse corona"),starboard=new Mesh(port.geometry,firstMaterial.clone());
  starboard.name="Starboard pulse corona";
  const flashes=[port,starboard] as const;
  for(let i=0;i<2;i++){
    const origin=muzzles[i];
    origin.name=(i?"Starboard":"Port")+" pulse aperture";
    origin.position.copy(CREW_PULSE_MOUNT);if(i===0)origin.position.x*=-1;
    origin.rotation.y=Math.PI;origin.add(flashes[i]);object.add(origin);
    flashes[i].visible=false;flashes[i].renderOrder=3;
  }
  const times=new Float64Array([gestureTime,gestureTime]), strengths=new Float32Array(2);
  function writePoses(){
    operators.open();
    for(let i=0;i<2;i++){
      const offset=operators.next(),d=operators.data;
      d[offset]=chairs[i];d[offset+1]=seatHeight;d[offset+2]=stationZ;
      d[offset+3]=i===0?Math.PI-.36:.36;
      d[offset+4]=0;d[offset+5]=0;d[offset+6]=i===0?.205:.691;d[offset+7]=1+strengths[i];
    }
    operators.flush();
  }
  writePoses();
  let lastDistance=0;
  function fire(side:0|1){
    times[side]=0;
    const fx=flashes[side];
    fx.visible=lastDistance<250;fx.scale.set(.82,.82,.72);fx.rotation.z=0;
    (fx.material as MeshBasicMaterial).opacity=1;
  }
  function reset(){
    times.fill(gestureTime);strengths.fill(0);
    flashes[0].visible=flashes[1].visible=false;
    writePoses();
    operators.mesh.visible=lastDistance<145;
  }
  function update(dt:number,distance:number){
    let changed=lastDistance>=145&&distance<145;
    lastDistance=distance;
    for(let i=0;i<2;i++){
      const fx=flashes[i];
      if(times[i]>=gestureTime){fx.visible=false;continue;}
      const t=Math.min(gestureTime,times[i]+dt);
      times[i]=t;
      // A short fingertip push, a small shoulder lean, then a slower release.
      const press=t<.065?t/.065:Math.max(0,1-(t-.065)/(gestureTime-.065));
      strengths[i]=press*press*(3-2*press);changed=true;
      fx.visible=distance<250&&t<lightTime;
      if(fx.visible){
        const u=t/lightTime,flare=.82+1.15*Math.sqrt(u),pulse=1-u;
        fx.scale.set(flare,flare,.58+1.4*u);
        fx.rotation.z=(i===0?1:-1)*u*.82;
        (fx.material as MeshBasicMaterial).opacity=Math.min(1,pulse*1.9);
      }
    }
    if(changed&&distance<145)writePoses();
    operators.mesh.visible=distance<145;deck.visible=distance<145;apertures.visible=distance<250;
  }
  return {object,muzzles,fire,reset,update};
}
