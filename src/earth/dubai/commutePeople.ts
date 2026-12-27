import {
  Color, CustomBlending, DoubleSide, DynamicDrawUsage, Group, InstancedMesh, Matrix4,
  PlaneGeometry, Quaternion, ShaderMaterial, SrcColorFactor, Vector3, ZeroFactor,
  type MeshStandardMaterial, type PerspectiveCamera,
} from "three";
import { EARTH_CURVE_GLSL, earthUniforms } from "../light";
import { STRIDE } from "../street/body";
import { Crowd } from "../street/mesh";
import { DUBAI_PERSON, visitorScale } from "./face";
import { figure } from "./figure";
import { figureMaterial } from "./figureMaterial";
import { Batch, landmarkMaterial, skin, type P2 } from "./landmarkKit";
import { bodyMotion, motionLayout } from "./motion";

export interface WorkerPose {
  id: number;
  colour: number;
  /** World position at the feet. */
  x: number;
  y: number;
  z: number;
  /** +X at zero, towards -Z at +π/2. */
  yaw: number;
  stride: number;
  phase: number;
  walk: number;
  sit: number;
  working: boolean;
  visible: boolean;
}

const workersMax=8,tau=2*Math.PI;
const wear=[.048,.219,.396,.556,.698,.891,.616,.309];
const clamp=(x:number)=>Math.min(1,Math.max(0,x));
const soften=(x:number)=>{const t=clamp(x);return t*t*(3-2*t);};
const lerp=(a:number,b:number,u:number)=>a+(b-a)*u;
const shortest=(a:number,b:number)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));

function commuterFabric(low:boolean) {
  const mat=figureMaterial(low,true);
  mat.fragmentShader=mat.fragmentShader.replace("return base*dye*(.82+.52*colour);",`
    int identity=int(vPart.x);
    vec3 wardrobe=identity==0?vec3(.77,1.04,1.18):identity==1?vec3(1.13,.80,.67):
      identity==2?vec3(.82,1.12,.85):identity==3?vec3(1.22,1.06,.79):
      identity==4?vec3(.82,.89,1.24):identity==5?vec3(1.14,.84,1.02):
      identity==6?vec3(.91,1.19,1.18):vec3(1.18,1.04,.93);
    return mix(base*dye*(.84+.39*colour),base*wardrobe,.73);
  `);
  return mat;
}

const leather=skin(0xc6bbb2),canvas=skin(0xb9bab4),side=skin(0x8c847c),lining=skin(0x61594f);
const zipper=skin(0xd3c5ac,2),hardware=skin(0xc4beb2,2),stitch=skin(0xb7a996);

function shape(w:number,d:number,r:number,offset=0):P2[] {
  const a=w/2,b=d/2;
  return [
    [offset-a,-b+r],[offset-a+r,-b],[offset+a-r,-b],[offset+a,-b+r],
    [offset+a,b-r],[offset+a-r,b],[offset-a+r,b],[offset-a,b-r],
  ];
}

function rucksack(material:MeshStandardMaterial) {
  const b=new Batch();
  b.loft(shape(.182,.301,.051),shape(.212,.356,.061),0,.065,side);
  b.loft(shape(.212,.356,.061),shape(.202,.361,.052),.065,.313,canvas);
  b.loft(shape(.202,.361,.052),shape(.167,.313,.075,.008),.313,.433,canvas,side);
  b.loft(shape(.065,.309,.031,-.089),shape(.069,.315,.033,-.086),.065,.254,side);
  b.loft(shape(.069,.315,.033,-.086),shape(.056,.282,.026,-.086),.254,.302,canvas,side);
  b.beam([-.129,.265,-.132],[-.129,.265,.132],.006,zipper,5);
  b.beam([-.133,.265,.079],[-.134,.231,.077],.008,hardware,5);
  for(const sign of [-1,1]){
    b.beam([.110,.081,.129*sign],[.111,.350,.135*sign],.005,stitch,4);
    b.beam([.056,.419,.066*sign],[.047,.467,.059*sign],.014,lining,5);
    b.beam([-.077,.113,.150*sign],[.026,.113,.174*sign],.005,stitch,4);
  }
  b.beam([.047,.467,-.059],[.047,.467,.059],.014,lining,6);
  for(let q=0;q<4;q++)b.box(-.130,.034+q*.016,.008,.011,.175,.203,hardware);
  return b.mesh("Commuter canvas daypack shape",material).geometry;
}

function satchel(material:MeshStandardMaterial) {
  const b=new Batch();
  b.loft(shape(.133,.375,.034),shape(.151,.390,.039),0,.059,side);
  b.loft(shape(.151,.390,.039),shape(.136,.377,.028),.059,.275,leather);
  b.loft(shape(.136,.377,.028),shape(.128,.356,.023,.004),.275,.307,leather,side);
  b.loft(shape(.049,.388,.024,.056),shape(.054,.365,.021,.063),.153,.282,side,leather);
  b.beam([.086,.166,-.157],[.086,.166,.157],.0045,stitch,4);
  for(const s of [-1,1]){
    const zz=s*.125;
    b.box(.086,zz,.022,.048,.170,.210,hardware);
    b.box(.098,zz,.007,.026,.180,.196,lining);
    b.beam([.001,.301,s*.077],[.004,.368,s*.056],.013,lining,6);
    b.box(-.013,s*.169,.032,.042,.302,.315,zipper);
  }
  b.beam([.004,.368,-.056],[.004,.368,.056],.016,side,6);
  return b.mesh("Commuter leather workbag shape",material).geometry;
}

function footShade() {
  const material=new ShaderMaterial({
    uniforms:{...earthUniforms},
    side:DoubleSide,transparent:true,depthWrite:false,toneMapped:false,
    blending:CustomBlending,blendSrc:ZeroFactor,blendDst:SrcColorFactor,
    vertexShader:`
      ${EARTH_CURVE_GLSL}
      varying vec2 q;
      varying float dist;
      void main(){
        vec3 wp=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz;
        q=uv*2.-1.;dist=length(cameraPosition-wp);
        gl_Position=projectionMatrix*viewMatrix*vec4(eBend(wp),1.);
      }`,
    fragmentShader:`
      varying vec2 q;
      varying float dist;
      void main(){
        float r=dot(q,q);
        float cover=(1.-smoothstep(.02,1.,r))*(.26+.17*exp(-4.*r))*(1.-smoothstep(14.,35.,dist));
        gl_FragColor=vec4(vec3(1.-cover),1.);
      }`,
  });
  const geometry=new PlaneGeometry(1,1).rotateX(-Math.PI/2);
  const mesh=new InstancedMesh(geometry,material,workersMax*2);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.renderOrder=3;
  mesh.name="Workers and placed bags contact shade";
  mesh.count=0;mesh.frustumCulled=false;
  return mesh;
}

/** Solve within the shared figure's shoulder/elbow joints for a desk-height hand position. */
function typingHand(d:Float32Array,o:number,time:number,hand:number,scale:number,drop:number,lean:number,blend:number,id:number) {
  const beats=time*(7.9+id*.16)+hand*.383;
  const taps=soften(.17+.75*Math.sin(beats*5.46+Math.sin(beats*2.41)*1.2));
  const moving=soften(.5+.5*Math.sin(time*.69+id*.74));
  const mouse=hand===0?soften((Math.sin(time*.68+id*.43)-.58)/.31):0;
  const x=(.516+.090*mouse+.010*Math.sin(beats*1.71)*moving)/scale;
  const dy=(.75+.012*taps*moving+.018*mouse)/scale+drop-.91;
  const c=Math.cos(lean),s=Math.sin(lean);
  const forward=c*x+s*dy+.005;
  const below=1.38-(-s*x+c*dy+.91);
  const upper=.25,fore=.353;
  const angle=Math.acos(Math.max(-1,Math.min(1,(forward*forward+below*below-upper*upper-fore*fore)/(2*upper*fore))));
  const shoulder=Math.atan2(forward,below)-Math.atan2(fore*Math.sin(angle),upper+fore*Math.cos(angle));
  d[o]=lerp(d[o],shoulder,blend);
  d[o+1]=lerp(d[o+1],angle,blend);
  d[o+2]=lerp(d[o+2],.221-.447*mouse+.024*Math.sin(beats*1.39),blend);
  d[o+3]=lerp(d[o+3],.38+.18*taps-.14*mouse,blend);
}

export function createCommutePeople() {
  const group=new Group();
  group.name="Persistent Dubai commuters";
  if(typeof document==="undefined")return {
    group,update(_dt:number,_camera:PerspectiveCamera,_workers:readonly WorkerPose[]){},dispose(){group.clear();},
  };

  const detailed=figure(false),simple=figure(true);
  const detailMaterial=commuterFabric(false),simpleMaterial=commuterFabric(true);
  const layout={...DUBAI_PERSON,...motionLayout};
  const close=new Crowd(detailed,detailMaterial,workersMax,layout,"Persistent commuters close");
  const far=new Crowd(simple,simpleMaterial,workersMax,layout,"Persistent commuters at distance");
  const bagMaterial=landmarkMaterial();
  const bags=[
    new InstancedMesh(rucksack(bagMaterial),bagMaterial,workersMax),
    new InstancedMesh(satchel(bagMaterial),bagMaterial,workersMax),
  ];
  for(const [i,bag] of bags.entries()){
    bag.name=i===0?"Commuter signature canvas backpacks":"Commuter signature leather workbags";
    bag.count=0;bag.frustumCulled=false;
    bag.instanceMatrix.setUsage(DynamicDrawUsage);
  }
  const shade=footShade();
  const fixtures=[...bags,shade];
  group.add(close.mesh,far.mesh,...bags,shade);
  const body=bodyMotion(visitorScale,workersMax);
  const states=Array.from({length:workersMax},()=>{
    return {yaw:NaN,turn:0,typing:0,bagOnFloor:0,lastWalk:0,colour:-1,dye:new Color()};
  });
  const gait={id:0,walk:0,phase:0,stride:STRIDE};
  const origin=new Vector3(),forward=new Vector3();
  const propPosition=new Vector3(),propScale=new Vector3(),axis=new Vector3(0,1,0),rollAxis=new Vector3(1,0,0);
  const q=new Quaternion(),tilt=new Quaternion(),matrix=new Matrix4();
  const neutral=new Color(0x9a8f80);
  let clock=0;

  function shadow(x:number,y:number,z:number,yaw:number,width:number,depth:number) {
    q.setFromAxisAngle(axis,yaw);propPosition.set(x,y+.019,z);propScale.set(width,1,depth);
    shade.setMatrixAt(shade.count++,matrix.compose(propPosition,q,propScale));
  }

  function workBag(p:WorkerPose,state:typeof states[number],t:number,d:Float32Array,i:number,sit:number,walk:number,scale:number,dist:number){
    if(dist>62**2)return;
    const type=p.id===1||p.id===3||p.id===4||p.id===7?1:0,batch=bags[type];
    const side=p.id%3===1?-1:1;
    const office=p.working||state.bagOnFloor>.57;
    const goesOnFloor=office?sit:0,lap=office?0:sit;
    const w=(p.id%4-1.5)*.022;
    const step=Math.sin(gait.phase),bob=(.007+.009*Math.cos(gait.phase*2))*walk;
    const hand=d[i+(side===-1?24:28)];
    const back=type===0?-.224:.11+.27*Math.sin(hand);
    const carryY=type===0?.800:.395+.018*Math.cos(t*1.7)+.019*step*walk;
    const yaw=lerp(d[i+3],d[i+3]+(type===1?side*Math.PI*.50:.045),1-sit)+side*.15*goesOnFloor;
    const bagX=lerp(lerp(back,.353,lap),-.094,goesOnFloor);
    const lateral=(1-sit)*(type===0?.018*Math.sin(t*1.73):side*.30)+side*(.46*goesOnFloor+.025*lap);
    const bagY=lerp(carryY*scale+bob,.52,lap)*(1-goesOnFloor);
    const c=Math.cos(d[i+3]),s=Math.sin(d[i+3]);
    const x=p.x+bagX*c+lateral*s,z=p.z-bagX*s+lateral*c;
    propPosition.set(x,p.y+bagY+.009,z);
    propScale.set(scale*(.99+w),scale*(1+w*.72),scale*(1-w*.39));
    q.setFromAxisAngle(axis,yaw).multiply(tilt.setFromAxisAngle(rollAxis,side*(.037*step*walk-.022*(1-lap))));
    batch.setMatrixAt(batch.count,matrix.compose(propPosition,q,propScale));
    if(state.colour!==p.colour){
      state.colour=p.colour;
      state.dye.setHex(p.colour).lerp(neutral,.23).multiplyScalar(1.13);
    }
    batch.setColorAt(batch.count++,state.dye);
    if(goesOnFloor>.94&&dist<34**2)shadow(x,p.y,z,yaw,.39,.50);
  }

  function advance(p:WorkerPose,state:typeof states[number],dt:number) {
    const walk=clamp(p.walk)*(1-clamp(p.sit)),work=Number(p.working);
    if(!Number.isFinite(state.yaw)){
      state.yaw=p.yaw;
      state.lastWalk=walk;
      state.typing=state.bagOnFloor=work;
      return;
    }
    const angle=shortest(state.yaw,p.yaw);
    state.yaw+=angle*(1-Math.exp(-10.5*dt));
    state.turn+=(Math.max(-.34,Math.min(.34,angle))-state.turn)*(1-Math.exp(-6.8*dt));
    state.lastWalk+=(walk-state.lastWalk)*(1-Math.exp(-11*dt));
    state.typing+=(work-state.typing)*(1-Math.exp(-5.1*dt));
    state.bagOnFloor+=(work-state.bagOnFloor)*(1-Math.exp(-6.7*dt));
  }

  function animate(p:WorkerPose,state:typeof states[number],offset:number,d:Float32Array,dt:number,dist:number) {
    const id=p.id,t=clock+id*3.137,scale=visitorScale[id],sit=clamp(p.sit);
    const typing=state.typing*soften(sit)*(.83+.17*soften(.5+.5*Math.sin(t*.53+id)));
    const rest=1-state.lastWalk;
    const inspect=(id===1||id===4||id===6)?soften((Math.sin(t*.79)-.57)/.37)*rest*(1-typing)*.64:0;
    const check=inspect>.30&&sit<.40?2:0;
    const lookTime=t+3.4;
    const blinkCycle=3.9+id*.27,cycle=Math.floor(lookTime/blinkCycle);
    const blinkAge=lookTime-cycle*blinkCycle-.27-(.5+.5*Math.sin(cycle*13.45+id*1.85))*1.55;
    const blink=clamp(blinkAge/.058)*clamp((.174-blinkAge)/.116);
    const glance=(.10+.11*rest)*Math.sin(t*.53+id*.68)*(.72+.28*Math.sin(t*.231))*(1-typing*.89);
    const pScanning=.15*soften((Math.sin(t*.58+.54)-.54)/.46);

    d[offset]=p.x;d[offset+1]=p.y+.018;d[offset+2]=p.z;d[offset+3]=state.yaw;
    d[offset+4]=p.phase%tau;d[offset+5]=state.lastWalk;d[offset+6]=wear[id];d[offset+7]=check;
    d[offset+8]=id;d[offset+9]=0;d[offset+10]=0;d[offset+11]=.035+id%3*.039;
    d[offset+12]=glance+state.turn*.53;
    d[offset+13]=lerp(-.033+.025*Math.sin(t*.92),-.118+pScanning,typing)-.082*inspect;
    d[offset+14]=lerp(.39,.94,typing);d[offset+15]=blink;
    gait.id=id;gait.walk=state.lastWalk;gait.phase=(p.phase%tau+tau)%tau;gait.stride=p.stride>0?p.stride:STRIDE*scale;
    body(d,offset+16,gait,check,clock,dt,id);
    if(sit){
      for(const j of [offset+16,offset+20]){
        d[j]=lerp(d[j],1.37,sit);
        d[j+1]=lerp(d[j+1],-1.54,sit);
        d[j+2]=lerp(d[j+2],.172,sit);
      }
      const drop=.415+.49*(1-1/scale);
      d[offset+32]=lerp(d[offset+32],drop,sit);
      d[offset+34]=lerp(d[offset+34],.009*Math.sin(t*.67),sit);
      d[offset+35]=lerp(d[offset+35],.020+.018*Math.sin(t*.8),sit);
      for(const j of [offset+24,offset+28]){
        d[j]=lerp(d[j],.42+.035*Math.sin(t*1.08),sit);
        d[j+1]=lerp(d[j+1],.35+.045*Math.cos(t*.82),sit);
        d[j+2]=lerp(d[j+2],.11,sit);
        d[j+3]=lerp(d[j+3],.31,sit);
      }
      if(typing>.001){
        d[offset+35]=lerp(d[offset+35],-.058+.014*Math.sin(t*.81),typing);
        for(let hand=0;hand<2;hand++)typingHand(d,offset+24+hand*4,t,hand,scale,d[offset+32],d[offset+35],typing,id);
      }
    }
    workBag(p,state,t,d,offset,sit,state.lastWalk,scale,dist);
    if(dist<34**2){
      const foot=sit*.29,c=Math.cos(state.yaw),s=Math.sin(state.yaw);
      shadow(p.x+c*foot,p.y,p.z-s*foot,state.yaw,.55+sit*.34+state.lastWalk*.22,.43+sit*.13);
    }
  }

  function update(dt:number,camera:PerspectiveCamera,workers:readonly WorkerPose[]) {
    const step=Number.isFinite(dt)?Math.max(0,dt):0;
    const blend=Math.min(step,.11);
    clock+=step;
    camera.getWorldDirection(forward);
    origin.setFromMatrixPosition(camera.matrixWorld);
    const lens=camera.projectionMatrix.elements,cone=1/Math.hypot(1,1/lens[0],1/lens[5]);
    close.open();far.open();shade.count=0;
    for(const bag of bags)bag.count=0;
    let seen=0;
    for(const p of workers){
      if(!Number.isInteger(p.id)||p.id<0||p.id>=workersMax)continue;
      const bit=1<<p.id;
      if(seen&bit)continue;
      const state=states[p.id];
      advance(p,state,blend);
      if(!p.visible)continue;
      seen|=bit;
      const dx=p.x-origin.x,dy=p.y+.91-origin.y,dz=p.z-origin.z;
      const distance=dx*dx+dy*dy+dz*dz;
      if(distance>112**2||distance>2.8**2&&forward.x*dx+forward.y*dy+forward.z*dz<Math.sqrt(distance)*cone-2.35)continue;
      const batch=distance<17.5**2?close:far;
      const i=batch.next();
      if(i>=0)animate(p,state,i,batch.data,blend,distance);
    }
    for(const p of fixtures){
      p.visible=p.count>0;
      if(p.visible){
        p.instanceMatrix.needsUpdate=true;
        if(p.instanceColor)p.instanceColor.needsUpdate=true;
      }
    }
    close.flush();far.flush();
    group.visible=close.mesh.visible||far.mesh.visible;
  }

  return {group,update,dispose(){
    close.dispose();far.dispose();detailed.dispose();simple.dispose();
    detailMaterial.dispose();simpleMaterial.dispose();
    for(const bag of bags){bag.geometry.dispose();bag.dispose();}
    bagMaterial.dispose();
    shade.geometry.dispose();shade.material.dispose();shade.dispose();
    group.removeFromParent();group.clear();
  }};
}
