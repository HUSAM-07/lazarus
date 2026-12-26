import {
  BufferGeometry, CanvasTexture, DoubleSide, Float32BufferAttribute, MeshBasicMaterial, SRGBColorSpace,
} from "three";
import type { JetSpec } from "../airport/jets";
import { withEarthLight } from "../light";
import type { Point } from "./landmarkIslands";
import { Batch, silver, skin, type Tint } from "./landmarkKit";

export const A380: JetSpec = {
  length: 72.7, span: 79.7, r: 3.57, axis: 6.75, tall: 1.16, hump: 59,
  wing: { x: 23.2, root: 16.4, kink: 10.8, tip: 1.9, sweep: .58, rise: .101, y: -2.25 },
  engines: [{ z: 12.8, r: 1.72, l: 5.1, ahead: 4.75 }, { z: 25.5, r: 1.63, l: 4.9, ahead: 4.15 }],
  fin: { h: 14.8, root: 16.4, tip: 4.4, sweep: .68 },
  tail: { span: 30.4, root: 8.9, tip: 2.35 },
  gear: { nose: 8.6, main: 37.7, track: 6.9, wheels: 3, wheel: .67 },
  winglet: 1.85,
};
const ivory=skin(0xf8f7f4,2),belly=skin(0xd3dadd,2),line=skin(0xb3bbbe,2),metal=skin(0xaab5b7,2);
const pane=skin(0x172d39,1),fan=skin(0x253037),blade=skin(0x657376,2),tyre=skin(0x252827);
const red=skin(0xb80e22,2),green=skin(0x168057,2),black=skin(0x1d2529,2);
const port=skin(0xed4530,6),starboard=skin(0x55f087,6),warm=skin(0xfff4d9,6);

type Section = { x:number;y:number;z:number;chord:number;thick:number };
const foil=[[1,0],[.72,.036],[.39,.069],[.16,.061],[.035,.03],[0,0],[.05,-.029],[.22,-.039],[.49,-.03],[.77,-.012]];
function ring(batch:Batch, from:Point[], to:Point[], tint:Tint, radial:(j:number)=>Point){
  for(let j=0;j<from.length;j++){
    const k=(j+1)%from.length;
    batch.face([from[j],from[k],to[k],to[j]],tint,radial(j));
  }
}

/** Built in nose space so the same hull can follow the scheduled aircraft's existing wheel pivot. */
export function makeDubaiJet(spec:JetSpec, low=false, isA380=false, cargo=false) {
  const body=new Batch(),gear=new Batch(),lights=new Batch();
  const {length, r, axis,wing:w}=spec;
  const sectors=low?20:32, nose=r*2.14, cone=length*.29;
  function fuselage(x:number,a:number,raise=0):Point{
    const along=Math.min(1,x/nose),aft=Math.max(0,(x-(length-cone))/cone);
    const radius=Math.max(.024,(1-(1-along)**2.3)**.56*(1-aft**1.58*.94));
    const crown=Math.max(0,Math.sin(a));
    const hump=spec.hump?r*(isA380?.18:.49)*Math.min(1,Math.max(0,(x-1.5)/5))*(1-Math.min(1,Math.max(0,(x-spec.hump+6)/10))**2):0;
    const y=axis-r*.3*(1-along)**2+r*.6*aft**1.76;
    return [-x,y+Math.sin(a)*(r*spec.tall*radius+raise)+hump*crown**.7,Math.cos(a)*(r*radius+raise)*(1-(isA380?.03:.21)*crown*hump/r)];
  }
  const stations=[0,.6,1.15,1.85,2.6,3.5,4.65,5.9,7.4,9.5];
  for(let x=12;x<length-cone;x+=low?6:3.4)stations.push(x);
  for(let i=0;i<=8;i++)stations.push(length-cone+i*cone/8);
  const rows=stations.map(x=>Array.from({length:sectors},(_,i)=>fuselage(x,i*Math.PI*2/sectors)));
  for(let i=1;i<rows.length;i++)for(let j=0;j<sectors;j++){
    const k=(j+1)%sectors,a=(j+.5)*Math.PI*2/sectors;
    body.face([rows[i-1][j],rows[i-1][k],rows[i][k],rows[i][j]],Math.sin(a)<-.55?belly:ivory,[0,Math.sin(a),Math.cos(a)]);
  }
  const decalPositions:number[]=[],decalUV:number[]=[],decalIndex:number[]=[];
  for(const side of [-1,1]){
    const surface=(x:number,a:number,d=.04)=>fuselage(x,side===1?a:Math.PI-a,d);
    const panel=(x:number,x2:number,a:number,a2:number,tint:Tint,d=.04)=>body.face([
      surface(x,a,d),surface(x2,a,d),surface(x2,a2,d),surface(x,a2,d),
    ],tint,[0,0,side]);
    const cockpit=(x:number,a:number)=>surface(x,a,.094);
    for(const [xa,xb,a0,a1] of [[2.55,3.83,.46,.83],[3.9,5.07,.44,.77],[5.16,6.16,.44,.69]]){
      body.face([cockpit(xa,a0+.025),cockpit(xb,a0),cockpit(xb,a1),cockpit(xa,a1+.03)],pane,[.55,.65,side]);
    }
    const doors=isA380?[7.4,19.6,31.7,44.5,54.3]:[7.5,length*.37,length*.72,length*.82];
    if(!cargo){
      for(const [height,count] of (isA380?[[.2,length*.72],[.69,length*.64]]:[[.32,length*.72]])){
        for(let x=8.5+(height>.5?1.1:0);x<count+5; x+=low?1.18:.9){
          if(doors.some(d=>Math.abs(x-d)<.84))continue;
          panel(x,x+.33,height-.054,height+.06,pane,.072);
        }
      }
      for(const x of doors){
        const a=isA380?.17:.28;
        panel(x,x+.84,a-.235,a+.185,line);
        panel(x+.075,x+.765,a-.219,a+.168,ivory,.066);
        panel(x+.29,x+.57,a+.034,a+.125,pane,.092);
        if(isA380&&x<53){
          panel(x,x+.84,.508,.877,line);
          panel(x+.075,x+.765,.525,.861,ivory,.067);
          panel(x+.29,x+.57,.71,.795,pane,.092);
        }
      }
    } else {
      panel(length*.58,length*.66,-.38,.36,line,.054);
      panel(length*.582,length*.658,-.363,.342,ivory,.068);
    }
    const start=length*.196,end=length*.642,top=isA380?.096:.215, bottom=isA380?-.328:-.39;
    const columns=low?12:20,rows=4;
    const first=decalPositions.length/3;
    for(let j=0;j<=rows;j++)for(let i=0;i<=columns;i++){
      const u=i/columns,v=j/rows;
      decalPositions.push(...surface(start+(end-start)*u,bottom+(top-bottom)*v,.107));
      decalUV.push(side===1?1-u:u,v);
      if(i&&j){
        const k=first+j*(columns+1)+i;
        decalIndex.push(k-columns-2,k-columns-1,k,k-columns-2,k,k-1);
      }
    }
    const half=spec.span/2,kink=half*.35,root=r*.57;
    const lead=(z:number)=>w.x+(z-root)*w.sweep;
    const wingY=(z:number)=>axis+w.y+(z-root)*w.rise+z*z/half*.015;
    const chord=(z:number)=>z<kink?w.root+(w.kink-w.root)*(z-root)/(kink-root):w.kink+(w.tip-w.kink)*(z-kink)/(half-kink);
    function airfoil(q:Section,upright=false){
      return foil.map(([aft,h]):Point=>[-q.x-aft*q.chord,q.y+(upright?0:h*q.thick),q.z+(upright?h*q.thick*side:0)]);
    }
    const sections=[root,kink,half*.67,half*.935,half].map(z=>({x:lead(z),y:wingY(z),z:z*side,chord:chord(z),thick:chord(z)}));
    const tip=sections[sections.length-1];
    sections.push({...tip,x:tip.x+.6,y:tip.y+spec.winglet,z:(half+.27)*side,chord:tip.chord*.62});
    const makeWing=(s:Section[],nav=false)=>{
      for(let i=1;i<s.length;i++){
        const a=airfoil(s[i-1]),b=airfoil(s[i]);
        ring(body,a,b,nav&&i===s.length-1?red:silver,j=>[0,j<5?1:-1,0]);
      }
      body.face(airfoil(s[s.length-1]),nav?red:metal,[0,0,side]);
    };
    makeWing(sections,true);
    const ts=spec.tail.span/2;
    makeWing([.7,ts*.48,ts].map((z,i)=>({x:length-spec.tail.root-9.2+z*.68,y:axis+r*.69+z*.08,z:z*side,chord:[spec.tail.root,spec.tail.root*.72,spec.tail.tip][i],thick:4})));
    lights.beam([-tip.x+.01,tip.y+.1,tip.z*.995],[-tip.x-.24,tip.y+.1,tip.z*.995],.17,side===1?starboard:port,8);
    for(const f of [.24,.43,.62,.79]){
      const z=half*f,x=lead(z)+chord(z)*.73,d=chord(z)*.49;
      body.beam([-x,wingY(z)-.14,z*side],[-x-d,wingY(z)-.28,z*side],.2,metal,7);
      const za=z+half*.11;
      body.face([[-x,wingY(z)+.42,z*side],[-x-.11,wingY(z)+.42,z*side],[-lead(za)-chord(za)*.74,wingY(za)+.28,za*side],[-lead(za)-chord(za)*.73,wingY(za)+.28,za*side]],line,[0,1,0]);
    }
    for(const e of spec.engines){
      const x=lead(e.z)-e.ahead,y=wingY(e.z)-e.r*1.08-.25,z=e.z*side,n=low?12:24;
      const circle=(ax:number,rad:number)=>Array.from({length:n},(_,i):Point=>{
        const a=i*Math.PI*2/n;
        return [-x+ax,y+e.r*rad*Math.sin(a),z+e.r*rad*Math.cos(a)];
      });
      const radial=(i:number):Point=>[0,Math.sin((i+.5)*Math.PI*2/n),Math.cos((i+.5)*Math.PI*2/n)];
      const profiles=[[.15,.85],[.2,.98],[-.22,1.06],[-e.l*.33,1.105],[-e.l*.68,1.015],[-e.l*.85,.82],[-e.l*.97,.46],[-e.l*1.1,.31]];
      for(let i=1;i<profiles.length;i++)ring(body,circle(...profiles[i-1] as [number,number]),circle(...profiles[i] as [number,number]),i===1||i>5?metal:ivory,radial);
      const wheelFace=circle(-.42,.88);
      ring(body,circle(.15,.85),wheelFace,metal,i=>[0,-radial(i)[1],-radial(i)[2]]);
      body.face(wheelFace,fan,[1,0,0]);
      const inner=circle(-.405,.24),outer=circle(-.403,.837);
      for(let i=0;i<n;i++){
        const k=(i+1)%n,a=outer[i],b=outer[k];
        body.face([inner[i],a,[a[0],a[1]*.57+b[1]*.43,a[2]*.57+b[2]*.43],inner[k]],blade,[1,0,0]);
      }
      body.beam([-x-.38,y,z],[-x+.04,y,z],e.r*.22,metal,12);
      body.beam([-x-1,y+e.r*.61,z],[-x-3.3,wingY(e.z)+.09,z],.34,metal,7);
    }
    const wheel=(x:number,z:number,radius:number,width:number)=>{
      const h=radius+.024,a:[number,number,number]=[-x,h,z-width*.5],b:[number,number,number]=[-x,h,z+width*.5];
      gear.beam(a,b,radius,tyre,low?10:16);
      gear.beam([-x,h,a[2]-.015],[-x,h,b[2]+.015],radius*.6,metal,12);
      gear.beam([-x,h,a[2]-.026],[-x,h,b[2]+.026],radius*.29,pane,9);
      for(const side of [-1,1]){
        const zFace=z+side*(width*.5+.028);
        const disc=(r:number)=>Array.from({length:12},(_,i):Point=>{
          const t=i*Math.PI/6;
          return [-x+r*Math.cos(t),h+r*Math.sin(t),zFace];
        });
        gear.face(disc(radius*.94),tyre,[0,0,side]);
        gear.face(disc(radius*.58).map(([x,y,z])=>[x,y,z+side*.008]),metal,[0,0,side]);
      }
    };
    const bogie=(x:number,z:number,count:number)=>{
      gear.beam([-x,1,z],[-x+1.15,axis-1.55,z],.17,metal,9);
      gear.beam([-x-.65,2.2,z],[-x+2.4,axis-2.25,z],.087,silver,7);
      gear.beam([-x-(count-1)*.81,.72,z],[-x+(count-1)*.81,.72,z],.185,metal,8);
      for(let i=0;i<count;i++)for(const s of [-1,1])wheel(x+(i-(count-1)*.5)*1.61,z+s*.43,spec.gear.wheel,.37);
    };
    bogie(spec.gear.main,spec.gear.track*side,isA380?2:spec.gear.wheels);
    if(isA380)bogie(spec.gear.main+2.8,2.75*side,3);
    wheel(spec.gear.nose,side*.31,spec.gear.wheel*.73,.31);
    const rootX=length-spec.fin.root, y0=axis+r*.55;
    const fin=(t:number,u:number,f=.02):Point=>{
      const lead=rootX+spec.fin.h*spec.fin.sweep*t;
      const end=length-1.8-t*Math.max(1.4,length-1.8-(rootX+spec.fin.h*spec.fin.sweep+spec.fin.tip));
      return [-lead-(end-lead)*u,y0+t*spec.fin.h,side*(f+Math.sin(Math.PI*u)*.45*(1-t*.74))];
    };
    const palette=(t:number,u:number)=>{
      const sweep=u+.48*t+.13*Math.sin(t*Math.PI);
      return sweep<.26?red:t>.64+(u-.35)*.16?green:t<.33+(u-.4)*.06?black:ivory;
    };
    const cells=low?15:23;
    for(let j=0;j<cells;j++)for(let i=0;i<cells;i++){
      const t=j/cells,a=(j+1)/cells,u=i/cells,v=(i+1)/cells;
      body.face([fin(t,u),fin(a,u),fin(a,v),fin(t,v)],palette((t+a)*.5,(u+v)*.5),[0,0,side]);
    }
  }
  gear.beam([-spec.gear.nose,.55,0],[-spec.gear.nose-1,axis-1.44,0],.16,silver,10);
  gear.beam([-spec.gear.nose,1.65,0],[-spec.gear.nose-2.6,axis-1.2,0],.105,metal,8);
  lights.beam([-length+.12,axis+r*.6,0],[-length-.2,axis+r*.6,0],.13,warm,7);
  lights.cylinder(-length*.44,0,.14,.13,axis+r*spec.tall+(isA380?r*.18:0)-.09,axis+r*spec.tall+(isA380?r*.18:0)+.16,red,8);
  const titles=new BufferGeometry();
  titles.setAttribute("position",new Float32BufferAttribute(decalPositions,3));
  titles.setAttribute("uv",new Float32BufferAttribute(decalUV,2));
  titles.setIndex(decalIndex);titles.computeVertexNormals();titles.computeBoundingSphere();
  return {body,gear,lights,titles};
}

/** A small local title texture laid over the same loft as the cabin windows. */
export function dubaiJetTitles(cargo=false){
  if(typeof document==="undefined")return;
  const texture=document.createElement("canvas");texture.width=1024;texture.height=256;
  const c=texture.getContext("2d");if(!c)return;
  c.textAlign="center";
  c.fillStyle=cargo?"#a62936":"#b5924a";
  c.font=cargo?"italic 700 124px Georgia, serif":"600 166px Georgia, serif";
  c.fillText(cargo?"Emirates SkyCargo":"Emirates",512,cargo?185:218,1008);
  if(!cargo){
    c.fillStyle="#b5924a";c.font="700 62px Georgia, serif";c.direction="rtl";
    c.fillText("الإمارات",512,77);
  }
  const map=new CanvasTexture(texture);map.colorSpace=SRGBColorSpace;map.anisotropy=4;
  return withEarthLight(new MeshBasicMaterial({map,side:DoubleSide,alphaTest:.22}),{unlit:true});
}
