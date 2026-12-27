import {
  BufferGeometry,CanvasTexture,DoubleSide,Float32BufferAttribute,Group,Mesh,MeshBasicMaterial,MeshStandardMaterial,
  SRGBColorSpace,
} from "three";
import {mergeGeometries} from "three/addons/utils/BufferGeometryUtils.js";
import {withEarthLight} from "../light";
import type {Point} from "./landmarkIslands";
import {Batch,skin,type Tint} from "./landmarkKit";
import {STOPS} from "./metroLine";

const FLOOR=0,DOOR=4.5,HALF_DOOR=.90,BODY_END=8.44,CAB_EDGE=7.12;
const sides=[-1,1] as const;
const shell=skin(0xe3eaec,1),steel=skin(0xa6b8bf,1),polished=skin(0xc7d3d5,1),
  windowEdge=skin(0x21313c),under=skin(0x343d41,8),azure=skin(0x2f91c4,1),skyBlue=skin(0x6fc4e0,1),
  navy=skin(0x246a9a,1),bandDark=skin(0x2e505f,1),softBlack=skin(0x28383d,8),butyl=skin(0x465053,8),
  ivory=skin(0xf1ebe0,2),lining=skin(0xc6d3d1,2),
  carpet=skin(0x6b8190,4),aisle=skin(0x99a5a4,4),rib=skin(0x576f7c,4),amber=skin(0xf0bc62,2),
  chair=skin(0x397f9c,3),piping=skin(0x589eae,3),chairGold=skin(0x497f89,10),goldPiping=skin(0x89afb2,10),
  seatShell=skin(0xc1d2d5,2),goldShell=skin(0xefdfbf,2),dayLamp=skin(0xe5f5ff,5),duct=skin(0x6e838b,11),
  steelInner=skin(0xb5bebe,7),bronzeInner=skin(0xbaa77e,7),lamp=skin(0xfff3d8,5),
  head=skin(0xe6f5fc,6),tail=skin(0xe95246,6),status=skin(0xffbb66,9),windowGlass=skin(0x7da5a8),cabGlass=skin(0x466f83);

type CarKind="front"|"middle"|"rear";
type DoorUniform={value:number};
function metroMaterial(door:DoorUniform,isGlass=false){
  const m=new MeshStandardMaterial({
    vertexColors:true,side:DoubleSide,roughness:isGlass?.23:.76,metalness:isGlass?.25:.04,
    transparent:isGlass,opacity:isGlass?.30:1,depthWrite:!isGlass,
  });
  m.forceSinglePass=isGlass;
  m.onBeforeCompile=s=>{
    s.uniforms.uMetroDoor=door;
    s.vertexShader=s.vertexShader.replace("#include <common>",`#include <common>
      uniform float uMetroDoor; attribute float aSlide; attribute float aFinish; attribute vec2 aTile;
      varying float tFinish; varying vec2 tTile; varying vec3 tLocal;`)
      .replace("#include <begin_vertex>",`#include <begin_vertex>
        tFinish=aFinish; tTile=aTile;
        transformed.x+=abs(aSlide)*.112*smoothstep(0.,.22,uMetroDoor);
        transformed.z+=aSlide*.923*uMetroDoor;
        tLocal=transformed;`);
    if(isGlass){
      s.fragmentShader=s.fragmentShader.replace("#include <opaque_fragment>",`
        float tEdge=pow(1.-abs(dot(normal,normalize(vViewPosition))),3.);
        diffuseColor.a=(gl_FrontFacing?.22:.09)+.34*tEdge;
        #include <opaque_fragment>`);
      return;
    }
    s.fragmentShader=s.fragmentShader.replace("#include <common>",`#include <common>
      uniform float uMetroDoor; varying float tFinish; varying vec2 tTile; varying vec3 tLocal;
      float tMat(float id){return 1.-step(.40,abs(tFinish-id));}
      float tNoise(vec2 p) {
        vec3 q=fract(vec3(p.xyx)*.1031);
        q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }`)
      .replace("#include <color_fragment>",`#include <color_fragment>
        float tPixel=max(fwidth(tTile.x),fwidth(tTile.y));
        float tNear=1.-smoothstep(.0015,.009,tPixel);
        float tFabric=sin(tTile.x*1290.)*sin(tTile.y*1530.);
        vec2 tLoop=fract(mat2(.91,.42,-.42,.91)*tTile*41.)-.5;
        float tMoquette=(1.-smoothstep(.17,.25,abs(tLoop.x)+abs(tLoop.y)))*(1.-smoothstep(.006,.025,tPixel));
        float tVinyl=tNoise(floor(tTile*208.))-.5;
        float tBrushed=tNoise(floor(tTile*vec2(73.,550.)))-.5;
        float tSlots=(1.-smoothstep(.15,.30,abs(fract(tTile.x*76.)-.5)))*(1.-smoothstep(.004,.014,tPixel));
        diffuseColor.rgb*=1.+tNear*(tFabric*tMat(3.)*.062+tVinyl*(tMat(4.)*.24+tMat(8.)*.21)+tBrushed*(tMat(1.)+tMat(7.))*.055);
        diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.16,1.28,1.25),tMoquette*tMat(3.));
        diffuseColor.rgb*=1.-.38*tSlots*tMat(11.);
        float tFloorSide=smoothstep(.65,1.43,abs(tLocal.x));
        float tSeatBay=smoothstep(.10,1.6,abs(abs(tLocal.z)-1.7));
        float tContact=tMat(4.)*(.12*tFloorSide+.16*(1.-tSeatBay)*tFloorSide);
        tContact+=.095*tMat(2.)*(1.-smoothstep(.02,.62,tLocal.y));
        diffuseColor.rgb*=1.-tContact;`)
      .replace("#include <roughnessmap_fragment>",`#include <roughnessmap_fragment>
        roughnessFactor=mix(roughnessFactor,.29,max(tMat(1.),tMat(7.)));
        roughnessFactor=mix(roughnessFactor,.19,tMat(6.));
        roughnessFactor=mix(roughnessFactor,.52,tMat(10.));
        roughnessFactor=mix(roughnessFactor,.46,tMat(4.));`)
      .replace("#include <metalnessmap_fragment>",`#include <metalnessmap_fragment>
        metalnessFactor=mix(metalnessFactor,.44,max(tMat(1.),tMat(7.))); `)
      .replace("#include <emissivemap_fragment>",`#include <emissivemap_fragment>
        float tPool=.93+.11*cos(tLocal.z*1.44)*cos(tLocal.z*1.44)+.12*(1.-smoothstep(.2,1.30,abs(tLocal.x)));
        float tGlow=tPool*(tMat(2.)*.33+tMat(3.)*.21+tMat(4.)*.16+tMat(7.)*.18+tMat(10.)*.24+tMat(11.)*.19);
        tGlow+=tMat(5.)*1.43+tMat(6.)*1.8;
        tGlow+=tMat(9.)*mix(1.64,.55,step(.07,uMetroDoor));
        totalEmissiveRadiance+=diffuseColor.rgb*tGlow;`);
  };
  m.customProgramCacheKey=()=>isGlass?"dubai-metro-glass-v2":"dubai-metro-opaque-v2";
  return withEarthLight(m);
}

type Card="route"|"logo"|"caution"|"priority"|"gold"|"expo"|"airport"|"access";
const ATLAS_SIZE=2048;
const cards:Record<Card,readonly [number,number,number,number]>={
  route:[0,0,2048,385],
  logo:[0,416,968,204],
  gold:[1024,416,968,204],
  caution:[0,640,1024,227],
  priority:[1024,640,1024,227],
  expo:[0,898,1024,252],
  airport:[1024,898,1024,252],
  access:[0,1176,1024,252],
};
class Cards {
  private position:number[]=[];
  private uv:number[]=[];
  private index:number[]=[];
  add(card:Card,pts:Point[],left=0,right=1){
    const start=this.position.length/3;
    this.position.push(...pts.flat());
    const [x,y,w,h]=cards[card],u0=(x+1)/ATLAS_SIZE,u1=(x+w-1)/ATLAS_SIZE,
      v0=1-(y+h-1)/ATLAS_SIZE,v1=1-(y+1)/ATLAS_SIZE;
    const a=u0+(u1-u0)*left,b=u0+(u1-u0)*right;
    this.uv.push(a,v0,b,v0,b,v1,a,v1);
    this.index.push(start,start+1,start+2,start,start+2,start+3);
  }
  geometry(){
    const g=new BufferGeometry();
    g.setAttribute("position",new Float32BufferAttribute(this.position,3));
    g.setAttribute("uv",new Float32BufferAttribute(this.uv,2));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }
}

function artwork(){
  if(typeof document==="undefined")return;
  const canvas=document.createElement("canvas");canvas.width=canvas.height=ATLAS_SIZE;
  const c=canvas.getContext("2d");if(!c)return;
  function text(s:string,x:number,y:number,font:string,col:string,max?:number,arabic=false){
    c!.fillStyle=col;c!.font=font;c!.textAlign=arabic?"right":"left";c!.direction=arabic?"rtl":"ltr";
    if(max===undefined)c!.fillText(s,x,y);
    else c!.fillText(s,x,y,max);
  }
  const white="#f5f4eb",ink="#1b3942",red="#db4547",teal="#1f6670";
  c.fillStyle=white;c.fillRect(0,0,2048,385);
  c.fillStyle=ink;c.fillRect(0,0,2048,107);
  c.fillStyle=red;c.fillRect(0,0,17,385);
  text("DUBAI METRO",61,71,"700 49px sans-serif",white,550);
  text("RED LINE   /   R",548,70,"700 37px sans-serif","#ffa3a0",500);
  text("مترو دبي   •   الخط الأحمر",1980,70,"700 43px sans-serif",white,770,true);
  const first=68,end=1998,y=209,pace=(end-first)/(STOPS.length-1);
  c.fillStyle=red;c.fillRect(first,y-7,end-first,14);
  for(let i=0;i<STOPS.length;i++){
    const p=STOPS[i],x=first+i*pace,major=i===0||i===STOPS.length-1||["R25","R32","R23"].includes(p.code);
    c.beginPath();c.arc(x,y,major?13:8,0,Math.PI*2);
    c.fillStyle=major?ink:red;c.fill();
    if(major){c.beginPath();c.arc(x,y,5,0,Math.PI*2);c.fillStyle=white;c.fill();}
    text(p.code,x-19,major?184:252,major?"700 26px monospace":"500 21px monospace",ink,65);
  }
  const origin=STOPS[0],destination=STOPS[STOPS.length-1];
  text(origin.name,69,333,"700 38px sans-serif",ink,630);
  text("Union   ·   Dubai Mall   ·   Dubai Marina",564,330,"600 27px sans-serif",teal,890);
  text(destination.name,1590,333,"700 35px sans-serif",ink,407);

  text("RTA",23,568,"italic 800 144px sans-serif",red,308);
  text("مترو دبي",902,504,"700 70px sans-serif",ink,541,true);
  text("DUBAI METRO",392,592,"700 50px sans-serif",ink,535);
  c.fillStyle="#b89964";c.fillRect(1024,416,968,204);
  text("GOLD CLASS",1071,565,"700 85px sans-serif","#1b373b",570);
  text("الدرجة الذهبية",1945,482,"700 50px sans-serif","#1b373b",810,true);
  c.fillStyle=white;c.fillRect(0,640,1024,227);
  c.fillStyle=red;c.fillRect(0,640,19,227);
  text("Stand clear of the doors",57,766,"700 47px sans-serif",ink,690);
  text("يرجى الابتعاد عن الأبواب",983,827,"600 43px sans-serif",ink,897,true);
  c.fillStyle=teal;c.fillRect(1024,640,1024,227);
  text("PRIORITY SEATING",1065,739,"700 51px sans-serif",white,891);
  text("مقاعد الأولوية",1999,819,"600 48px sans-serif",white,872,true);
  for(const [x,stop] of [[0,destination],[1024,origin]] as const){
    c.fillStyle="#10212b";c.fillRect(x,898,1024,252);
    c.fillStyle=red;c.fillRect(x+30,931,111,177);
    text("R",x+61,1057,"700 100px monospace",white);
    text(stop.name.toUpperCase(),x+178,1062,"700 75px sans-serif","#f2d7a1",817);
    text(stop.arabic,x+989,968,"650 48px sans-serif","#f2d7a1",815,true);
  }
  c.fillStyle="#dfe9e6";c.fillRect(0,1176,1024,252);
  c.fillStyle="#155886";c.fillRect(20,1196,208,210);
  c.strokeStyle=white;c.lineWidth=14;
  c.beginPath();c.arc(112,1330,48,.24,Math.PI*1.64);c.stroke();
  c.beginPath();c.moveTo(133,1274);c.lineTo(127,1325);c.lineTo(162,1325);c.lineTo(182,1360);c.stroke();
  c.fillStyle=white;c.beginPath();c.arc(140,1250,14,0,Math.PI*2);c.fill();
  text("Accessible boarding",261,1370,"800 62px sans-serif",ink,729);
  text("الصعود الميسّر",986,1269,"700 60px sans-serif",ink,706,true);
  const texture=new CanvasTexture(canvas);
  texture.colorSpace=SRGBColorSpace;
  texture.anisotropy=4;
  const material=withEarthLight(new MeshBasicMaterial({map:texture,side:DoubleSide,alphaTest:.22}),{unlit:true});
  return {material,dispose(){texture.dispose();material.dispose();}};
}

type Panels=readonly [Batch,Batch,Batch];
type Shape={solid:BufferGeometry;glass:BufferGeometry;cards:BufferGeometry};
function finish(parts:Panels){
  const stub=new MeshStandardMaterial();
  const meshes=parts.map((b,i)=>{
    const g=b.mesh("",stub).geometry;
    const slide=new Float32Array(g.getAttribute("position").count);
    slide.fill(i===1?-1:i===2?1:0);
    g.setAttribute("aSlide",new Float32BufferAttribute(slide,1));
    return g;
  });
  const all=mergeGeometries(meshes)!;
  for(const g of meshes)g.dispose();
  stub.dispose();
  all.computeBoundingSphere();
  all.boundingSphere!.radius+=.95;
  return all;
}

const exteriorWidths=[[-.32,1.34],[0,1.48],[.37,1.521],[1.55,1.521],[2.04,1.49],[2.22,1.405],[2.43,1.24],[2.59,.92],[2.65,0]] as const;
function widthAt(y:number){
  for(let i=1;i<exteriorWidths.length;i++){
    const [a,w]=exteriorWidths[i-1],[b,v]=exteriorWidths[i];
    if(y<=b)return w+(v-w)*Math.max(0,Math.min(1,(y-a)/(b-a)));
  }
  return 0;
}
function sideFace(b:Batch,side:number,from:number,to:number,low:number,hi:number,skin:Tint,shift=0){
  const l=side*(widthAt(low)+shift),h=side*(widthAt(hi)+shift);
  b.face([[l,low,from],[l,low,to],[h,hi,to],[h,hi,from]],skin,[side,0,0]);
}
function flatSide(b:Batch,side:number,x:number,from:number,to:number,low:number,hi:number,tint:Tint,out=side){
  b.face([[side*x,low,from],[side*x,low,to],[side*x,hi,to],[side*x,hi,from]],tint,[out,0,0]);
}
function sideCard(x:number,face:number,y:number,z:number,w:number,h:number):Point[]{
  const a=z+face*w*.5,b=z-face*w*.5;
  return [[x,y-h*.5,a],[x,y-h*.5,b],[x,y+h*.5,b],[x,y+h*.5,a]];
}
function endFace(b:Batch,z:number,l:number,r:number,y:number,h:number,tint:Tint,face:number){
  b.face([[l,y,z],[r,y,z],[r,h,z],[l,h,z]],tint,[0,0,face]);
}
function windowOpening(b:Batch,g:Batch,side:number,a:number,z:number,windows:readonly (readonly [number,number])[]){
  const sill=.970,head=1.928;
  sideFace(b,side,a,z,.83,sill,windowEdge);
  sideFace(b,side,a,z,head,2.04,windowEdge);
  let last=a;
  for(const [l,r] of windows){
    sideFace(b,side,last,l,sill,head,windowEdge);
    sideFace(g,side,l,r,sill,head,windowGlass,-.011);
    for(const end of [l,r])b.beam([side*(widthAt(sill)-.016),sill,end],[side*(widthAt(head)-.016),head,end],.019,softBlack,6);
    flatSide(b,side,1.404,l-.018,r+.018,.919,sill,steelInner,-side);
    flatSide(b,side,1.399,l-.018,r+.018,head,1.981,steelInner,-side);
    last=r;
  }
  sideFace(b,side,last,z,sill,head,windowEdge);
  let edge=a;
  for(const [l,r] of windows){
    flatSide(b,side,1.405,edge,l-.012,sill,head,ivory,-side);
    flatSide(b,side,1.405,l-.012,l+.013,sill,head,steelInner,-side);
    flatSide(b,side,1.405,r-.013,r+.012,sill,head,steelInner,-side);
    edge=r+.012;
  }
  flatSide(b,side,1.405,edge,z,sill,head,ivory,-side);
}
function passengerSide(b:Batch,g:Batch,side:number,lo:number,hi:number){
  const spans=[
    {a:lo,z:-DOOR-HALF_DOOR,windows:lo<-8?[[lo+.26,-6.325]]:[[lo+.13,-6.325]]},
    {a:-DOOR+HALF_DOOR,z:DOOR-HALF_DOOR,windows:[[-2.633,-.116],[.116,2.633]]},
    {a:DOOR+HALF_DOOR,z:hi,windows:hi>8?[[6.325,hi-.26]]:[[6.325,hi-.13]]},
  ];
  for(const {a,z,windows} of spans){
    sideFace(b,side,a,z,FLOOR,.208,shell);
    sideFace(b,side,a,z,.208,.298,navy);
    sideFace(b,side,a,z,.298,.722,azure);
    sideFace(b,side,a,z,.722,.830,skyBlue);
    flatSide(b,side,1.405,a,z,.01,.925,ivory,-side);
    flatSide(b,side,1.398,a,z,.018,.135,lining,-side);
    flatSide(b,side,1.410,a,z,1.98,2.155,ivory,-side);
    windowOpening(b,g,side,a,z,windows.map(([l,r])=>[l,r]));
  }
  for(const door of [-DOOR,DOOR]){
    sideFace(b,side,door-HALF_DOOR,door+HALF_DOOR,2.058,2.066,shell,-.007);
    for(const end of [door-HALF_DOOR,door+HALF_DOOR]){
      b.beam([side*1.494,.007,end],[side*1.486,2.056,end],.028,softBlack,6);
      b.beam([side*1.397,.017,end],[side*1.396,2.05,end],.030,ivory,6);
      const z=end+Math.sign(end-door)*.045;
      b.beam([side*1.392,1.043,z],[side*1.394,1.154,z],.025,status,7);
    }
    b.beam([side*1.491,2.065,door-HALF_DOOR],[side*1.491,2.065,door+HALF_DOOR],.022,softBlack,7);
    b.box(side*1.460,door,.124,1.82,-.062,FLOOR,polished,0,steelInner);
    b.box(side*1.365,door,.105,1.797,-.015,.004,steelInner,0,amber);
    for(let i=0;i<11;i++)b.box(side*(1.322+i*.015),door,.005,1.795,.005,.009,steelInner);
  }
}

function doors(solid:Panels,glass:Panels){
  for(const side of sides)for(const z of [-DOOR,DOOR])for(const sign of sides){
    const i=side>0?0:sign>0?2:1,b=solid[i],g=glass[i];
    const n=z+sign*.008,f=z+sign*(HALF_DOOR+.012),left=Math.min(n,f),right=Math.max(n,f),
      a=left+.105,d=right-.105,outer=1.513,inside=1.465;
    const ext=(z0:number,z1:number,y0:number,y1:number,tint:Tint)=>flatSide(b,side,outer,z0,z1,y0,y1,tint);
    const inner=(z0:number,z1:number,y0:number,y1:number,tint:Tint)=>flatSide(b,side,inside,z0,z1,y0,y1,tint,-side);
    ext(left,right,.013,.205,shell); ext(left,right,.205,.294,navy);
    ext(left,right,.294,.718,azure); ext(left,right,.718,.830,skyBlue);
    ext(left,right,.830,.960,windowEdge); ext(left,right,1.928,2.054,shell);
    ext(left,a,.960,1.928,windowEdge); ext(d,right,.960,1.928,windowEdge);
    inner(left,right,.013,.943,ivory);inner(left,right,.045,.130,lining);
    inner(left,right,1.947,2.054,ivory);inner(left,a,.943,1.947,ivory);inner(d,right,.943,1.947,ivory);
    flatSide(g,side,outer-.011,a,d,.956,1.931,windowGlass);
    const borders=[
      [a,.947,a,1.940],[d,.947,d,1.940],[a,1.934,d,1.934],[a,.948,d,.948],
    ];
    for(const [za,ya,zb,yb] of borders)b.beam([side*(inside+.002),ya,za],[side*(inside+.002),yb,zb],.012,butyl,6);
    for(const edge of [left,right]){
      b.face([[side*outer,.013,edge],[side*inside,.013,edge],[side*inside,2.055,edge],[side*outer,2.055,edge]],softBlack,[0,0,Math.sign(edge-z)]);
    }
    b.beam([side*outer,.018,n],[side*outer,2.045,n],.012,softBlack,6);
    b.beam([side*(inside-.010),.982,z+sign*.203],[side*(inside-.010),.982,z+sign*.392],.012,steelInner,6);
  }
}

function roofAndUnderbody(b:Batch,lo:number,hi:number){
  for(const side of sides){
    for(let i=1;i<exteriorWidths.length;i++){
      const [y]=exteriorWidths[i-1],[v]=exteriorWidths[i];
      if(v<=0||y<2.04)continue;
      sideFace(b,side,lo,hi,y,v,y===2.04||y>=2.43?shell:steel);
    }
    sideFace(b,side,lo,hi,-.32,0,bandDark);
    b.beam([side*1.380,-.323,lo+.12],[side*1.380,-.323,hi-.12],.027,under,6);
    b.beam([side*1.275,2.432,lo+.08],[side*1.275,2.432,hi-.08],.015,steel,6);
  }
  b.box(0,(lo+hi)*.5,2.96,hi-lo,-.122,FLOOR,under,0,carpet);
  b.box(0,(lo+hi)*.5,1.84,hi-lo-.12,FLOOR,.008,aisle);
  for(const x of [-.942,.942])b.box(x,(lo+hi)*.5,.031,hi-lo-.14,.001,.009,rib);
  for(const z of [-2.9,2.9]){
    b.box(0,z,1.38,2.91,2.626,2.738,steel,0,shell);
    b.box(0,z,1.122,2.14,2.737,2.777,under,0,polished);
    for(let j=0;j<12;j++)b.box(0,z-.903+j*.165,1.034,.027,2.776,2.786,softBlack);
  }
  b.box(0,-.08,.828,1.005,2.649,2.731,shell);
  b.box(.955,-.56,.366,4.62,-.622,-.315,under,0,steel);
  b.box(-.955,.56,.366,4.62,-.622,-.315,under,0,steel);
  for(const side of sides)for(let j=0;j<17;j++){
    const z=side*-.56-2.1+j*.264;
    b.box(side*1.145,z,.027,.073,-.562,-.400,steel);
  }

  for(const center of [-5.69,5.69]){
    b.box(0,center,2.23,2.16,-.565,-.344,under);
    for(const side of sides){
      b.box(side*1.043,center,.238,1.959,-.772,-.465,under);
      b.cylinder(side*.958,center,.127,.128,-.735,-.394,butyl,10);
      b.beam([side*1.092,-.539,center-.899],[side*1.088,-.507,center+.881],.047,steel,7);
    }
    for(const z of [center-.678,center+.678]){
      const y=-.731,r=.369;
      b.beam([-.874,y,z],[.874,y,z],.068,butyl,9);
      for(const side of sides){
        b.beam([side*.627,y,z],[side*.811,y,z],r,under,20);
        b.beam([side*.807,y,z],[side*.837,y,z],r-.009,steel,20);
        b.beam([side*.839,y,z],[side*.862,y,z],.118,bandDark,16);
        const cap:Point[]=Array.from({length:20},(_,i)=>{
          const t=i*Math.PI/10;return [side*.838,y+(r-.009)*Math.cos(t),z+(r-.009)*Math.sin(t)];
        });
        b.face(cap,steel,[side,0,0]);
      }
    }
  }
}

function bench(b:Batch,side:number,z:number,gold:boolean){
  const cloth=gold?chairGold:chair,trim=gold?goldPiping:piping,rail=gold?bronzeInner:steelInner;
  b.box(side*1.241,z,.247,1.955,.162,.364,lining);
  b.box(side*1.145,z,.028,1.952,.180,.342,gold?goldShell:seatShell);
  b.box(side*1.129,z,.014,1.950,.164,.187,butyl);
  b.box(side*1.140,z,.145,1.955,.357,.402,rail);
  for(let i=0;i<4;i++){
    const mid=z+(i-1.5)*.495;
    const plan=(outer:number,inner:number,half:number)=>[
      [side*inner,mid-half+.038],[side*(inner+.042),mid-half],[side*(outer-.043),mid-half],
      [side*outer,mid-half+.038],[side*outer,mid+half-.038],[side*(outer-.043),mid+half],
      [side*(inner+.042),mid+half],[side*inner,mid+half-.041],
    ] as [number,number][];
    b.loft(plan(1.404,.981,.244),plan(1.394,.968,.232),.398,.456,cloth);
    b.loft(plan(1.394,.968,.232),plan(1.382,.984,.213),.456,.486,cloth,trim);
    b.loft(plan(1.409,1.273,.226),plan(1.418,1.287,.219),.455,.665,cloth,trim);
    b.loft(plan(1.418,1.287,.219),plan(1.424,1.328,.199),.665,.947,cloth,trim);
    b.loft(plan(1.424,1.328,.199),plan(1.419,1.337,.178),.947,.970,gold?goldShell:seatShell,trim);
    if(gold)b.box(side*1.323,mid,.014,.32,.841,.928,goldPiping);
    b.beam([side*1.256,.48,mid-.198],[side*1.310,.912,mid-.179],.008,trim,5);
  }
  for(const end of sides){
    const at=z+end*1.003;
    b.beam([side*1.015,.198,at],[side*1.015,.687,at],.024,rail,8);
    b.beam([side*1.015,.687,at],[side*1.383,.685,at],.028,rail,8);
    b.box(side*1.194,at,.327,.072,.671,.720,gold?goldShell:seatShell);
  }
}

function interior(b:Batch,signs:Cards,kind:CarKind,lo:number,hi:number){
  const gold=kind==="front",rail=gold?bronzeInner:steelInner,wall=gold?skin(0xf2e8d3,2):ivory;
  const center=(lo+hi)*.5,len=hi-lo;
  const mainLight=gold?lamp:dayLamp;
  b.face([[-1.012,2.414,lo],[1.012,2.414,lo],[1.012,2.414,hi],[-1.012,2.414,hi]],wall,[0,-1,0]);
  for(const side of sides){
    b.face([[side*1.396,2.157,lo],[side*1.396,2.157,hi],[side*1.007,2.413,hi],[side*1.007,2.413,lo]],wall,[0,-1,0]);
    // Recessed trim follows the curved ceiling around the HVAC slots and LEDs.
    b.face([[side*.812,2.409,lo+.05],[side*.812,2.409,hi-.05],[side*1.008,2.375,hi-.05],[side*1.008,2.375,lo+.05]],lining,[0,-1,0]);
    b.face([[side*.986,2.374,lo+.10],[side*.986,2.374,hi-.10],[side*1.035,2.342,hi-.10],[side*1.035,2.342,lo+.10]],duct,[0,-1,0]);
    b.beam([side*1.042,2.339,lo+.11],[side*1.042,2.339,hi-.11],.009,gold?bronzeInner:steelInner,5);
    for(const x of [.603,.753]){
      b.box(side*x,center,.031,len-.25,2.386,2.407,lining);
      b.face([[side*(x-.057),2.386,lo+.13],[side*(x+.057),2.386,lo+.13],
        [side*(x+.057),2.386,hi-.13],[side*(x-.057),2.386,hi-.13]],mainLight,[0,-1,0]);
    }
    b.beam([side*1.026,2.034,lo+.24],[side*1.026,2.034,hi-.24],.024,rail,8);
    for(let z=-6.52;z<hi-.35;z+=.86){
      if(z<lo+.24)continue;
      const x=side*1.05;
      b.beam([x,2.044,z],[x,1.879,z],.018,lining,6);
      const strap:Point[]=[[x,1.910,z-.051],[x,1.784,z-.083],[x,1.762,z-.025],
        [x,1.762,z+.037],[x,1.785,z+.087],[x,1.910,z+.051]];
      for(let i=1;i<strap.length;i++)b.beam(strap[i-1],strap[i],.014,rail,6);
    }
    for(const z of [-5.545,-3.460,-.13,3.460,5.545]){
      const x=side*(z===-.13?1.405:1.033);
      b.beam([x,0,z],[x,z===-.13?1.077:2.198,z],.026,rail,8);
      b.cylinder(x,z,.045,.042,0,.035,rail,9);
    }
    for(const z of [-1.7,1.7])bench(b,side,z,gold);
    for(const z of [-DOOR,DOOR]){
      const post=z-1.12;
      b.box(side*1.382,post,.018,.36,1.12,1.45,lining);
      b.box(side*1.366,post-.05,.025,.17,1.158,1.355,slate);
      b.box(side*1.351,post-.05,.014,.067,1.286,1.333,status);
      b.box(side*1.366,post+.089,.024,.047,1.195,1.344,duct);
      b.box(side*1.351,post-.114,.010,.023,1.185,1.205,head);
      b.box(side*1.361,z,.117,1.912,2.074,2.219,lining,0,wall);
      signs.add("route",sideCard(side*1.297,-side,2.151,z,1.57,.132));
      signs.add("caution",sideCard(side*1.401,-side,1.601,z-1.286,.603,.155));
      b.box(side*1.304,z+.783,.020,.230,2.139,2.185,softBlack);
      b.box(side*1.289,z+.783,.009,.191,2.151,2.173,status);
    }
    for(const [a,d] of [[lo,-5.4],[-3.6,3.6],[5.4,hi]]){
      b.beam([side*1.4,.925,a],[side*1.4,.925,d],.023,rail,6);
      b.beam([side*1.401,1.977,a],[side*1.401,1.977,d],.012,lining,6);
    }
    signs.add(gold?"gold":"priority",sideCard(side*1.402,-side,.779,-.014,.817,.174));
    signs.add("access",sideCard(side*1.388,-side,1.812,side*5.86,.568,.175));
    for(const z of [-3.41,3.41]){
      b.box(side*1.22,z,.098,.053,.03,.32,lining);
      b.beam([side*1.410,.557,z],[side*1.408,.782,z],.028,rail,8);
      b.beam([side*1.408,.782,z],[side*1.337,.846,z],.024,rail,8);
    }
    signs.add("logo",sideCard(0,side,2.133,-.055,.78,.121).map(([,y,z])=>[side*(widthAt(y)+.008),y,z]));
  }
  // Symmetric overhead displays and ceiling vents, placed outside the standing aisle.
  for(const end of sides){
    b.box(0,end*5.814,.890,.085,2.080,2.328,slate);
    signs.add("route",[
      [-.419,2.108,end*5.768],[.419,2.108,end*5.768],
      [.419,2.290,end*5.768],[-.419,2.290,end*5.768],
    ].map(([x,y,z])=>[-end*x,y,z]));
    for(const x of [-1.235,1.235]){
      for(let i=0;i<13;i++)b.box(x,end*2.06+i*.071,.067,.019,2.280,2.292,lining);
    }
  }
}

const slate=skin(0x546369,7);
function gangway(b:Batch,end:number){
  const z=end*BODY_END,out=end;
  for(const side of sides){
    endFace(b,z,side*.990,side*1.383,-.302,2.135,lining,out);
    endFace(b,z+end*.014,side*.990,side*1.330,.041,2.129,ivory,-out);
  }
  endFace(b,z,-1.376,1.376,2.13,2.45,steel,out);
  endFace(b,z,-.990,.990,-.304,FLOOR,under,out);
  // Flexible inner sleeve behind the accordion folds overlaps the join
  // on the outside of bends, where one side opens up more than the other.
  for(const side of sides)b.box(side*1.071,z+out*.21,.054,.44,-.06,2.18,butyl);
  b.box(0,z+out*.21,2.18,.44,2.142,2.20,butyl);
  b.box(0,z+out*.21,2.18,.44,-.14,-.036,under);
  for(let i=0;i<5;i++){
    const a=z+out*i*.064,t=a+out*.031;
    b.box(0,(a+t)*.5,1.950,.058,-.115,FLOOR,under,0,slate);
    b.box(0,(a+t)*.5,2.101,.058,2.073,2.212,butyl);
    for(const side of sides)b.box(side*1.050,(a+t)*.5,.128,.058,.013,2.091,butyl);
  }
  b.box(0,z+out*.241,1.925,.16,-.086,0,under,0,rib);
  b.box(0,z+out*.186,.37,.42,-.497,-.309,under);
}

function cab(b:Batch,g:Batch,cards:Cards,s:number){
  const edge=s*CAB_EDGE,rail=s<0?bronzeInner:steelInner;
  const sections=[
    {y:-.32,d:8.20,t:under},{y:-.16,d:8.46,t:bandDark},{y:.19,d:8.52,t:shell},
    {y:.59,d:8.58,t:azure},{y:.92,d:8.53,t:skyBlue},{y:1.13,d:8.50,t:windowEdge},
    {y:1.92,d:8.34,t:windowEdge},{y:2.13,d:8.18,t:windowEdge},
    {y:2.34,d:8.03,t:azure},{y:2.50,d:7.85,t:skyBlue},{y:2.63,d:7.62,t:steel},
  ];
  const outer=(u:number,y:number,t:number,offset=0):Point=>{
    const taper=.57*Math.abs(u)**2.7+.325*Math.abs(u)**5;
    return [widthAt(y)*u,y,s*(t-taper+offset)];
  };
  const front=(u:number,y:number,offset=0):Point=>{
    let i=1;
    while(i<sections.length-1&&y>sections[i].y)i++;
    const a=sections[i-1],c=sections[i],t=(y-a.y)/(c.y-a.y);
    return outer(u,y,a.d+(c.d-a.d)*t,offset);
  };
  for(let k=1;k<sections.length;k++){
    const a=sections[k-1],c=sections[k],low=a.y,y=c.y;
    const glazed=low>=1.13&&y<=2.13;
    for(let i=1;i<=18;i++){
      const u=(i-1)/9-1,v=i/9-1;
      const tint=k===4&&Math.abs(v)>.65?navy:c.t;
      const target=glazed&&i>1&&i<18?g:b;
      target.face([outer(u,low,a.d),outer(v,low,a.d),outer(v,y,c.d),outer(u,y,c.d)],target===g?cabGlass:tint,[0,0,s]);
    }
    for(const side of sides){
      const a0=outer(side,low,a.d),a1=outer(side,y,c.d);
      const roof=low>2.3?steel:y<.92?azure:windowEdge;
      const colored=y>=2.31?roof:y<.16?shell:y<.91?azure:windowEdge;
      b.face([[side*widthAt(low),low,edge],a0,a1,[side*widthAt(y),y,edge]],colored,[side,0,0]);
    }
  }
  b.face([outer(-1,2.63,7.62),outer(1,2.63,7.62),[.28,2.65,edge],[-.28,2.65,edge]],steel,[0,1,0]);
  b.face([[-1.48,FLOOR,edge],[1.48,FLOOR,edge],front(.90,FLOOR,-.07),front(-.90,FLOOR,-.07)],carpet,[0,1,0]);
  b.box(0,s*7.563,1.971,1.00,.008,.138,lining,0,aisle);
  b.box(0,s*7.914,1.97,.233,.139,.515,ivory,0,lining);
  b.box(0,s*8.009,1.67,.193,.512,.839,lining,0,slate);
  b.box(0,s*8.066,.954,.079,.835,.906,slate);
  for(const side of sides){
    b.beam(front(side*.803,1.165,-.039),front(side*.800,1.858,-.045),.026,butyl,7);
    b.beam(front(side*.793,1.175,.014),front(side*.278,1.796,.016),.014,softBlack,6);
    b.beam(front(side*.474,1.538,.018),front(side*.178,1.965,.022),.015,softBlack,6);
    b.beam([side*.937,.746,s*7.766],[side*.948,1.033,s*7.720],.041,rail,8);
    b.beam([side*.948,1.033,s*7.720],[side*1.174,1.033,s*7.425],.032,rail,7);
    const patches=[front(side*.641,.627,.025),front(side*.873,.754,.030),
      front(side*.873,.502,.026),front(side*.655,.457,.023)];
    b.face(patches,bandDark,[0,0,s]);
    b.beam(front(side*.675,.610,.041),front(side*.832,.707,.047),.030,s<0?head:tail,8);
    b.beam(front(side*.680,.514,.039),front(side*.831,.577,.044),.015,s<0?head:tail,7);
    b.beam(front(side*.591,.412,.015),front(side*.891,.478,.015),.014,polished,7);
  }
  function cabCard(card:Card,width:number,y:number,top:number){
    const screen=(t:number,h:number)=>front((t*2-1)*width*s,h,.019);
    for(let i=0;i<12;i++){
      const a=i/12,c=(i+1)/12;
      cards.add(card,[screen(a,y),screen(c,y),screen(c,top),screen(a,top)],a,c);
    }
  }
  cabCard(s<0?"expo":"airport",.465,2.141,2.337);
  cabCard("logo",.270,.685,.847);
  for(const side of sides){
    const t=side*.205;
    b.beam(front(t,-.121,.023),front(t,.034,.029),.028,softBlack,7);
  }
}

function buildCar(kind:CarKind):Shape{
  const solid:Panels=[new Batch(),new Batch(),new Batch()],transparent:Panels=[new Batch(),new Batch(),new Batch()];
  const b=solid[0],glass=transparent[0],cards=new Cards();
  const lo=kind==="front"?-CAB_EDGE:-BODY_END,hi=kind==="rear"?CAB_EDGE:BODY_END;
  roofAndUnderbody(b,lo,hi);
  for(const side of sides)passengerSide(b,glass,side,lo,hi);
  interior(b,cards,kind,lo,hi);
  doors(solid,transparent);
  if(kind==="front")cab(b,glass,cards,-1);else gangway(b,-1);
  if(kind==="rear")cab(b,glass,cards,1);else gangway(b,1);
  return {solid:finish(solid),glass:finish(transparent),cards:cards.geometry()};
}

interface TrainArt {
  refs:number;
  cars:Record<CarKind,Shape>;
  signs:ReturnType<typeof artwork>;
}
let art:TrainArt|undefined;

/** Separate the three distinct car bodies during the region load. */
export async function prepareMetroTrain(breathe:()=>Promise<void>){
  if(art)return;
  const front=buildCar("front");await breathe();
  const middle=buildCar("middle");await breathe();
  const rear=buildCar("rear");await breathe();
  art={refs:0,cars:{front,middle,rear},signs:artwork()};
}
function useArt(){
  if(!art){
    art={refs:0,cars:{front:buildCar("front"),middle:buildCar("middle"),rear:buildCar("rear")},signs:artwork()};
  }
  art.refs++;
  return art;
}

function releaseArt(cache:TrainArt){
  if(--cache.refs)return;
  for(const {solid,glass,cards} of Object.values(cache.cars)){solid.dispose();glass.dispose();cards.dispose();}
  cache.signs?.dispose();
  art=undefined;
}

export function createMetroTrain(direction:1|-1=1){
  const cache=useArt(),group=new Group(),door={value:0},opaque=metroMaterial(door),glazing=metroMaterial(door,true);
  group.name="Dubai Metro • Red Line train";
  const cars:Group[]=[],ends:BufferGeometry[]=[];
  for(const [index,kind] of (["front","middle","middle","middle","rear"] as const).entries()){
    const car=new Group(),shape=cache.cars[kind];
    car.name=kind==="front"?"Dubai Metro Gold Class":kind==="rear"?"Dubai Metro rear cab":"Dubai Metro carriage "+(index+1);
    const livery=new Mesh(shape.solid,opaque),glass=new Mesh(shape.glass,glazing);
    livery.name="Car body, cabin and sliding doors";
    glass.name="Passenger windows and door glazing";
    livery.matrixAutoUpdate=glass.matrixAutoUpdate=false;
    glass.renderOrder=4;
    car.add(livery,glass);
    if(cache.signs){
      // Both cab LED boards display the same destination, independent of
      // which end leads. Other pictograms share the immutable atlas UVs.
      const flip=direction===1?kind==="rear":kind==="front";
      const panel=flip?shape.cards.clone():shape.cards;
      if(flip){
        ends.push(panel);
        const uv=panel.getAttribute("uv");
        for(let j=0;j<uv.count;j++)if(uv.getY(j)<1-898/ATLAS_SIZE&&uv.getY(j)>1-1150/ATLAS_SIZE)
          uv.setX(j,uv.getX(j)+(direction===1?-.5:.5));
      }
      const signs=new Mesh(panel,cache.signs.material);
      signs.name="Bilingual route diagrams and carriage signs";
      signs.matrixAutoUpdate=false;
      car.add(signs);
    }
    cars.push(car);group.add(car);
  }
  let disposed=false;
  return {
    group,cars,
    setDoors(open:number){door.value=Math.max(0,Math.min(1,open));},
    dispose(){
      if(disposed)return;
      disposed=true;
      group.removeFromParent();group.clear();
      opaque.dispose();glazing.dispose();
      for(const end of ends)end.dispose();
      releaseArt(cache);
    },
  };
}
