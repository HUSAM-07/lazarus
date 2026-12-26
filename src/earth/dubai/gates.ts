import {DoubleSide,Group,MeshStandardMaterial,type Vector3} from "three";
import type {SolidGrid} from "../city/solids";
import {withEarthLight} from "../light";
import type {EarthCtx,EarthFrame} from "../types";
import {gateDisplays} from "./gateDisplays";
import {buildGateHall} from "./gateHall";
import {airportPassengers} from "./gatePassengers";
import {DXB_A380_GATE,DXB_GATE_HALL as H} from "./gatePlan";
import {Batch,bright,landmarkMaterial,silver,skin} from "./landmarkKit";
export {DXB_A380_GATE,DXB_GATES_SPAWN} from "./gatePlan";

export function gateBoardingPrompt(p:Vector3){
  const g=DXB_A380_GATE;
  return Math.abs(p.y-g.y)<1.6&&(p.x-g.x)**2+(p.z-g.z)**2<4.7**2
    ?"Board the Emirates A380 at Gate A3":"";
}

function terminalLight(){
  const material=landmarkMaterial(),patch=material.onBeforeCompile,key=material.customProgramCacheKey();
  material.onBeforeCompile=(shader,renderer)=>{
    patch.call(material,shader,renderer);
    shader.fragmentShader=shader.fragmentShader
      .replace("#include <color_fragment>",`#include <color_fragment>
        if(dSurface>7.5 && dSurface<8.5){
          vec2 tile=dTile/vec2(1.24,1.08);
          float seam=max(dubaiLine(tile.x,.007),dubaiLine(tile.y,.007));
          vec2 k=floor(tile);
          float tone=.94+.097*fract(sin(dot(k,vec2(127.1,311.7)))*43758.5453);
          vec2 slab=dTile*vec2(1.193,.85);
          float veins=.5+.5*sin(6.8*slab.y+sin(slab.x*.97)*5.+sin(slab.x*1.76)*1.67);
          diffuseColor.rgb*=tone*(1.-seam*.38)*(.965+.035*veins);
        }
        if(dSurface>8.5 && dSurface<9.5){
          vec2 tiles=dTile/vec2(.64,.91);
          float thread=sin(dTile.x*410.)*sin(dTile.y*365.);
          float weave=max(dubaiLine(tiles.x,.02),dubaiLine(tiles.y,.02));
          thread*=1.-smoothstep(.16,.8,length(fwidth(dTile))*118.);
          diffuseColor.rgb*=.96-.095*weave+.063*thread;
        }`)
      .replace("#include <roughnessmap_fragment>",`#include <roughnessmap_fragment>
        if(dSurface>7.5&&dSurface<8.5)roughnessFactor=.25;
        if(dSurface>8.5)roughnessFactor=.96;`)
      .replace("#include <emissivemap_fragment>",`#include <emissivemap_fragment>
        float terminalFill=.13+.042*cos(vEarthWp.x*.508)*cos(vEarthWp.z*.16);
        totalEmissiveRadiance+=diffuseColor.rgb*terminalFill;`);
  };
  material.customProgramCacheKey=()=>key+"|dxb-concourse-interior";
  return material;
}

function apronVehicles(material:MeshStandardMaterial){
  const glass=skin(0x344d58,1),rubber=skin(0x25282a),white=skin(0xe1dfd4),signal=skin(0xecaa3d,6);
  const tug=new Batch(),bus=new Batch(),van=new Batch();
  function axles(b:Batch,l:number,w:number,y:number,r:number){
    for(const i of [-1,1])for(const s of [-1,1]){
      const x=l*i,z=s*w;
      b.beam([x,y,z-.165],[x,y,z+.165],r,rubber,12);
      b.beam([x,y,z-.189],[x,y,z+.189],r*.53,silver,10);
    }
  }
  tug.box(0,0,2.8,1.63,.26,.89,skin(0xcfab58),0,white);
  tug.box(.52,0,1.1,1.42,.86,1.82,glass,0,white);
  tug.box(.49,0,1.19,1.47,1.81,1.87,white);
  tug.box(.72,0,.19,.24,1.874,1.97,signal);
  for(const z of [-.48,.48])tug.box(1.423,z,.036,.22,.61,.75,bright);
  axles(tug,1.06,.74,.32,.32);
  for(let i=0;i<3;i++){
    const x=-3.04-2.31*i;
    tug.box(x,0,1.98,1.45,.21,.52,skin(0x7c7865),0,silver);
    tug.box(x,0,1.6,1.35,.50,1.33,skin(i===1?0x515e63:0x86827a),0,white);
    tug.box(x,0,.83,1.38,.57,.73,skin(0x3f6067));
    for(const s of [-1,1])tug.beam([x,.232,s*.633-.07],[x,.232,s*.633+.07],.216,rubber,9);
    tug.beam([x+.81,.368,0],[x+1.94,.368,0],.061,silver,6);
  }
  bus.box(0,0,8.25,2.52,.49,1.51,white);
  bus.box(-.015,0,8.16,2.48,1.49,2.56,glass,0,white);
  bus.box(0,0,8.32,2.55,2.54,2.76,white);
  for(const side of [-1,1]){
    bus.box(0,side*1.257,8.26,.036,.82,1.11,skin(0x9b273c));
    bus.box(-2.8,side*1.276,1.62,.031,.48,2.44,glass);
    for(const x of [-3.6,-1.92,-.78,.37,1.54,2.66,3.73])bus.box(x,side*1.257,.075,.085,1.51,2.57,silver);
    bus.box(4.14,side*.93,.037,.34,.80,.96,bright);
  }
  axles(bus,2.72,1.1,.467,.46);
  van.box(0,0,4.77,1.91,.42,1.34,white);
  van.box(-.61,0,3.53,1.85,1.29,2.0,white);
  van.box(1.31,0,1.29,1.78,1.32,1.99,glass,0,white);
  van.box(1.31,0,.18,.47,2.001,2.095,signal);
  van.box(0,0,4.79,1.95,.79,.95,skin(0xb97235));
  axles(van,1.48,.84,.35,.35);
  const models=[tug,bus,van,tug].map((batch,i)=>batch.mesh(["DXB baggage tug and dollies","DXB apron transfer bus","DXB ramp operations van","DXB cargo tug"][i],material));
  const a=2489,b=2710,z=-4745,r=3.35,width=b-a,turn=Math.PI*r,l=2*(width+turn);
  return {models,update(time:number){
    models.forEach((m,i)=>{
      const d=(time*3.8+i*l/4)%l;
      let x,z0,yaw;
      if(d<width){x=a+d;z0=z-r;yaw=0;}
      else if(d<width+turn){
        const angle=(d-width)/r;
        x=b+r*Math.sin(angle);z0=z-r*Math.cos(angle);yaw=-angle;
      }else if(d<2*width+turn){x=b-(d-width-turn);z0=z+r;yaw=Math.PI;}
      else{
        const angle=(d-2*width-turn)/r;
        x=a-r*Math.sin(angle);z0=z+r*Math.cos(angle);yaw=Math.PI-angle;
      }
      m.position.set(x,6.15,z0);m.rotation.y=yaw;
    });
  }};
}

export function createDubaiGates(ctx:EarthCtx,grid:SolidGrid){
  const group=new Group(),details=new Group(),low=ctx.quality==="low";
  group.name="DXB Terminal 3 · Gates A1–A4";
  details.name="DXB close gate interiors";
  const geom=buildGateHall(grid),material=terminalLight();
  const glass=withEarthLight(new MeshStandardMaterial({
    color:0x92b8c8,transparent:true,opacity:.12,depthWrite:false,side:DoubleSide,roughness:.23,metalness:.12,
  }));
  const structure=geom.structure.mesh("Concourse A walls and ribs",material);
  const glazing=geom.glazing.mesh("Concourse A apron-facing curtain wall",glass);
  glazing.renderOrder=8;
  const floor=geom.details.mesh("Concourse A granite, seating and gate fittings",material);
  details.add(floor);
  const signs=gateDisplays(geom.displays);
  if(signs)group.add(signs.mesh);
  const people=airportPassengers(details,geom.passengers,material,low);
  const traffic=apronVehicles(material);
  traffic.update(0);
  group.add(structure,glazing,details,...traffic.models);
  return {group,update(f:EarthFrame){
    const p=f.camera.position,dx=Math.max(H.x0-p.x,p.x-H.x1,0),dz=Math.max(H.north-p.z,p.z-H.south,0);
    const d=Math.hypot(dx,dz,p.y-H.floor);
    details.visible=d<(low?410:670);
    if(details.visible)people?.update(f);
    if(d<2100)traffic.update(f.time);
  },dispose(){
    signs?.dispose();people?.dispose();
    for(const mesh of [structure,glazing,floor,...traffic.models])mesh.geometry.dispose();
    glass.dispose();material.dispose();group.clear();details.clear();
  }};
}
