import {BufferGeometry,CanvasTexture,Float32BufferAttribute,Mesh,MeshBasicMaterial,SRGBColorSpace} from "three";
import {withEarthLight} from "../light";
import {DXB_GATE_PLAN} from "./gatePlan";

export type GatePanel="departures"|"entry"|"exit"|"gates"|"connections"|"lounge"|"gate"|"flight"|"apron"|"desk";
export interface GateDisplay {x:number;y:number;z:number;w:number;h:number;face?:number;panel:GatePanel;gate?:number}

const width=640,height=288,columns=3;
const signKeys:GatePanel[]=["departures","entry","exit","gates","connections","lounge"];
const perGate:GatePanel[]=["gate","flight","apron","desk"];
const count=signKeys.length+DXB_GATE_PLAN.length*perGate.length;
const ink="#122641",white="#eff4f6",muted="#98b1c3",amber="#efbf61",yellow="#ffcb50",cyan="#aee3f1";
const atlasSlot=(s:GateDisplay)=>s.gate===undefined?signKeys.indexOf(s.panel):signKeys.length+s.gate*perGate.length+perGate.indexOf(s.panel);

export function gateDisplays(boards:GateDisplay[]){
  if(typeof document==="undefined")return;
  const canvas=document.createElement("canvas");
  canvas.width=width*columns;canvas.height=height*Math.ceil(count/columns);
  const c=canvas.getContext("2d");
  if(!c)return;
  function print(s:string,x:number,y:number,size:number,color:string,weight=600,max=width-40){
    c!.fillStyle=color;c!.font=`${weight} ${size}px Arial, sans-serif`;
    c!.fillText(s,x,y,max);
  }
  function tile(i:number){
    c!.setTransform(1,0,0,1,i%columns*width,Math.floor(i/columns)*height);
    c!.direction="ltr";c!.textAlign="left";
    c!.fillStyle=ink;c!.fillRect(0,0,width,height);
    c!.fillStyle="#1a3352";c!.fillRect(5,5,width-10,height-10);
    c!.strokeStyle="#3b5b73";c!.lineWidth=2;c!.strokeRect(6,6,width-12,height-12);
  }
  function arabic(s:string,x:number,y:number,size:number,color:string,max=width-40){
    c!.direction="rtl";c!.textAlign="right";print(s,x,y,size,color,600,max);
    c!.direction="ltr";c!.textAlign="left";
  }
  for(const [index,[en,ar,sub]] of [
    ["Departures","المغادرة","Concourse A · Terminal 3"],
    ["Concourse A","البوابات أ","Departures  ·  Gates A1–A4   ↑"],
    ["Exit to Terminal 3","الخروج إلى المبنى ٣","Arrivals, taxi and pickup   ↓"],
    ["Gates A1–A4   ↑","البوابات أ١ – أ٤","Emirates departure lounges"],
    ["Connections  →","رحلات المواصلة","Concourses B and C"],
    ["Emirates lounge","صالة طيران الإمارات","First and Business Class"],
  ].entries()){
    tile(index);
    if(index===0){
      print(en,25,49,34,white);
      arabic(ar,613,49,32,cyan);
      c.fillStyle="#3e5671";c.fillRect(26,60,586,2);
      print("TIME",28,81,14,muted);print("FLIGHT",105,81,14,muted);print("DESTINATION",218,81,14,muted);print("GATE",453,81,14,muted);print("STATUS",508,81,14,muted);
      DXB_GATE_PLAN.forEach((g,j)=>{
        const y=91+j*43;
        c.fillStyle=j%2?"#182c44":"#203750";c.fillRect(23,y,594,39);
        print(g.time,28,y+26,21,white,700,66);print(g.flight,105,y+26,21,white,600,100);
        print(g.city,218,y+26,20,white,600,218);print(g.id,454,y+26,23,amber,700,45);print(g.status,509,y+26,15,g.status==="BOARDING"?yellow:cyan,700,102);
      });
      print("TERMINAL 3     •     CONCOURSE A",25,279,13,muted);
      continue;
    }
    c.fillStyle="#e3ae56";c.fillRect(16,22,7,height-44);
    print(en,39,136,63,white,700,width-74);
    arabic(ar,width-33,68,41,cyan,width-80);
    print(sub,40,220,31,muted,500,width-82);
  }
  for(const [index,g] of DXB_GATE_PLAN.entries()){
    const base=signKeys.length+index*perGate.length;
    tile(base);
    c.fillStyle="#ecb745";c.fillRect(13,13,205,height-26);
    print(g.id,37,205,151,"#17283a",800,158);
    arabic("بوابة",606,75,43,cyan);
    print("GATE",253,145,61,white,700);
    print("BOARDING",254,212,33,muted);
    tile(base+1);
    c.fillStyle="#7e2030";c.fillRect(10,10,620,55);
    print("EMIRATES",25,49,30,white,700);
    print(g.flight,494,49,28,white,700,114);
    arabic(g.ar,601,113,32,cyan);
    print(g.city,27,161,49,white,700,576);
    c.fillStyle="#385370";c.fillRect(25,177,581,2);
    print(g.time,27,235,44,white,700,165);
    print(g.status,211,234,40,g.status==="BOARDING"?yellow:cyan,700,366);
    print(`TERMINAL 3     ·     ${g.id}`,28,273,17,muted);
    tile(base+2);
    c.fillStyle="#182326";c.fillRect(4,4,width-8,height-8);
    print(g.id,51,222,210,yellow,800,375);
    print("DXB",472,195,62,white,700,137);
    tile(base+3);
    c.fillStyle="#702332";c.fillRect(13,13,width-26,height-26);
    print(g.id,39,187,114,white,800,177);
    print(g.flight,242,97,44,white,700);
    print(g.status,243,174,46,yellow,700,width-275);
    print(g.city,244,230,32,white,500,width-275);
  }
  const pos:number[]=[],uv:number[]=[],tri:number[]=[];
  for(const s of boards){
    const slot=atlasSlot(s);
    if(slot<0)continue;
    const p=pos.length/3,angle=s.face??0,dx=Math.cos(angle)*s.w/2,dz=-Math.sin(angle)*s.w/2;
    pos.push(s.x-dx,s.y,s.z-dz,s.x+dx,s.y,s.z+dz,s.x+dx,s.y+s.h,s.z+dz,s.x-dx,s.y+s.h,s.z-dz);
    const u=(slot%columns*width+3)/canvas.width,u1=u+(width-6)/canvas.width;
    const v=1-((Math.floor(slot/columns)+1)*height-3)/canvas.height,v1=v+(height-6)/canvas.height;
    uv.push(u,v,u1,v,u1,v1,u,v1);tri.push(p,p+1,p+2,p,p+2,p+3);
  }
  const map=new CanvasTexture(canvas);
  map.colorSpace=SRGBColorSpace;map.anisotropy=4;
  const material=withEarthLight(new MeshBasicMaterial({map,toneMapped:false}),{unlit:true});
  const geometry=new BufferGeometry();
  geometry.setAttribute("position",new Float32BufferAttribute(pos,3));
  geometry.setAttribute("uv",new Float32BufferAttribute(uv,2));
  geometry.setIndex(tri);geometry.computeBoundingSphere();
  const mesh=new Mesh(geometry,material);mesh.name="DXB gate signs and flight information";
  return {mesh,dispose(){geometry.dispose();material.dispose();map.dispose();}};
}
