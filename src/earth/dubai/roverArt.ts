import {
  BufferGeometry,CanvasTexture,DoubleSide,Float32BufferAttribute,Group,Mesh,MeshBasicMaterial,
  MeshPhysicalMaterial,MeshStandardMaterial,SRGBColorSpace,
} from "three";
import {withEarthLight} from "../light";
import type {Point} from "./landmarkIslands";
import {Batch,skin,type Tint} from "./landmarkKit";

export const coat=(color:number)=>skin(color,1),metal=(color:number)=>skin(color,2),rubber=(color:number)=>skin(color,3);
export const leather=(color:number)=>skin(color,4),light=(color:number)=>skin(color,5),weave=(color:number)=>skin(color,6);
export const dark=skin(0x21262a),bolt=metal(0xa9a9a0),black=skin(0x14181b),chrome=metal(0xdae3e5);
const blackTyre=rubber(0x232629),tread=rubber(0x2d3030),sidewall=rubber(0x222425);

export function roverPaint(){
  const m=new MeshPhysicalMaterial({vertexColors:true,roughness:.72,metalness:.04,clearcoat:1,clearcoatRoughness:.26,side:DoubleSide});
  m.onBeforeCompile=s=>{
    s.vertexShader=s.vertexShader.replace("#include <common>",`#include <common>
      attribute float aFinish; attribute vec2 aTile;
      varying float rFinish; varying vec2 rTile; varying vec3 rLocal;`)
      .replace("#include <begin_vertex>","#include <begin_vertex>\n rFinish=aFinish;rTile=aTile;rLocal=position;");
    s.fragmentShader=s.fragmentShader.replace("#include <common>",`#include <common>
      varying float rFinish; varying vec2 rTile; varying vec3 rLocal;
      float rMask(float code){return 1.-step(.45,abs(rFinish-code));}
      float rGrain(vec2 p){
        vec3 q=fract(vec3(p.xyx)*.1031);
        q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }`)
      .replace("#include <color_fragment>",`#include <color_fragment>
        vec2 rPx=fwidth(rTile);
        float rFine=1.-smoothstep(.002,.012,max(rPx.x,rPx.y));
        float rNoise=rGrain(floor(rTile*198.));
        diffuseColor.rgb*=1.+(rNoise-.5)*rFine*(.17*rMask(3.)+.115*rMask(4.)+.055*rMask(1.));
        float rBias=1.-smoothstep(.24,.85,rLocal.y);
        float rMottle=rGrain(floor(rTile*17.));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.34,.255,.166),rMask(1.)*rBias*(.025+.065*rMottle));
        vec2 rTw=sin(rTile*1300.);
        float rWeave=.61+.36*(.5+.5*rTw.x*rTw.y);
        diffuseColor.rgb*=mix(1.,rWeave,rFine*rMask(6.));`)
      .replace("#include <roughnessmap_fragment>",`#include <roughnessmap_fragment>
        roughnessFactor=mix(roughnessFactor,.32,rMask(1.));
        roughnessFactor=mix(roughnessFactor,.23,rMask(2.));
        roughnessFactor=mix(roughnessFactor,.93,rMask(3.));`)
      .replace("#include <metalnessmap_fragment>",`#include <metalnessmap_fragment>
        metalnessFactor=mix(metalnessFactor,.58,rMask(1.));
        metalnessFactor=mix(metalnessFactor,.82,rMask(2.));`)
      .replace("#include <lights_physical_fragment>",`#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoat *= rMask(1.)*.9+rMask(2.)*.6+rMask(5.)*.7+rMask(4.)*.06;
        #endif`)
      .replace("#include <emissivemap_fragment>",`#include <emissivemap_fragment>
        totalEmissiveRadiance+=diffuseColor.rgb*rMask(5.)*1.42;`);
  };
  m.customProgramCacheKey=()=>"dubai-rover-paint";
  return withEarthLight(m);
}

export function roverGlass(opacity:number) {
  const m=new MeshStandardMaterial({color:0x57737c,side:DoubleSide,roughness:.18,metalness:.37,transparent:true,depthWrite:false,opacity});
  m.forceSinglePass=true;
  m.onBeforeCompile=s=>{
    s.fragmentShader=s.fragmentShader.replace("#include <opaque_fragment>",`
      float edgeLight=pow(1.-abs(dot(normal,normalize(vViewPosition))),3.);
      diffuseColor.a=(gl_FrontFacing?diffuseColor.a:diffuseColor.a*.38)+edgeLight*.19;
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey=()=>"dubai-rover-glass";
  return withEarthLight(m);
}

export function plate(batch:Batch,face:Point[],tint:Tint,depth:number,normal:Point){
  batch.face(face,tint,normal);
  const back=face.map(([x,y,z]):Point=>[x-normal[0]*depth,y-normal[1]*depth,z-normal[2]*depth]);
  for(let i=0;i<face.length;i++){
    const j=(i+1)%face.length;
    batch.face([face[i],back[i],back[j],face[j]],tint);
  }
}
export function line(batch:Batch,points:Point[],width:number,tint:Tint){
  for(let i=1;i<points.length;i++)batch.beam(points[i-1],points[i],width,tint,6);
}
export function rectZ(x:number,y:number,z:number,w:number,h:number):Point[]{
  return [[x-w/2,y-h/2,z],[x+w/2,y-h/2,z],[x+w/2,y+h/2,z],[x-w/2,y+h/2,z]];
}
export function wheelRing(batch:Batch,axis:"x"|"z",origin:Point,radius:number,thick:number,tint:Tint,steps=28,flatten=1) {
  const ring=(t:number):Point=>{
    const a=Math.cos(t)*radius,b=Math.sin(t)*radius;
    return axis==="x"?[origin[0],origin[1]+b*flatten,origin[2]+a]:[origin[0]+a,origin[1]+b*flatten,origin[2]];
  };
  let a=ring(0);
  for(let i=1;i<=steps;i++){
    const b=ring(i*Math.PI*2/steps);
    batch.beam(a,b,thick,tint,7);
    a=b;
  }
}

/** Axle along local X. Only the outside rim changes side, so the wheel can spin on x and steer on y. */
export function wheelArt(radius:number,half:number,out:number,buggy:boolean,material:MeshPhysicalMaterial){
  const b=new Batch(),slices=48,rim=buggy?.226:.282;
  const ring=(x:number,r:number,t:number):Point=>[x,r*Math.sin(t),r*Math.cos(t)];
  const profile=[
    [-half*.93,rim*.99],[-half,.329],[-half*.89,radius-.024],[-half*.54,radius-.010],
    [half*.54,radius-.010],[half*.89,radius-.024],[half,.329],[half*.93,rim*.99],
  ];
  const band=(xa:number,ra:number,xb:number,rb:number,tint:Tint)=>{
    for(let i=0;i<slices;i++){
      const a=i*2*Math.PI/slices,d=(i+1)*2*Math.PI/slices;
      b.face([ring(xa,ra,a),ring(xb,rb,a),ring(xb,rb,d),ring(xa,ra,d)],tint,
        [Math.sign(xb+xa)*Math.max(0,ra-rb),Math.sin((a+d)/2),Math.cos((a+d)/2)]);
    }
  };
  for(let k=1;k<profile.length;k++)band(profile[k-1][0],profile[k-1][1],profile[k][0],profile[k][1],k===1||k===7?sidewall:blackTyre);
  const r0=radius-.022,r1=radius+.003;
  const count=buggy?28:40,lanes=buggy?3:5;
  for(let i=0;i<count;i++)for(let lane=0;lane<lanes;lane++){
    const u=lane/(lanes-1),x=(2*u-1)*half*.78,w=half*(buggy?.45:.279);
    const t=i*2*Math.PI/count+(lane%2===0?.035:-.04),a=Math.PI/count*(buggy?.77:.70);
    const slant=(u-.5)*(buggy?.31:.17);
    const top=[ring(x-w/2,r1,t-a),ring(x+w/2,r1,t-a+slant),ring(x+w/2,r1,t+a+slant*.55),ring(x-w/2,r1,t+a)];
    const lower=[ring(x-w/2,r0,t-a-.009),ring(x+w/2,r0,t-a+slant-.009),ring(x+w/2,r0,t+a+slant*.55+.009),ring(x-w/2,r0,t+a+.009)];
    b.face(top,tread,[0,Math.sin(t),Math.cos(t)]);
    for(let j=0;j<4;j++)b.face([top[j],lower[j],lower[(j+1)%4],top[(j+1)%4]],blackTyre);
  }
  for(const sign of [-1,1]){
    band(sign*half*.937,rim,sign*half*.980,rim-.010,buggy?bolt:chrome);
    band(sign*half*.980,rim-.010,sign*half*.981,rim-.026,metal(0x6a6c6f));
    band(sign*half*.989,rim*.91,sign*half*.990,rim*.82,rubber(0x16191b));
    const wall=sign*half*.982;
    for(const r of [rim+.015,radius-.064])band(wall,r,wall+sign*.005,r+.003,rubber(0x3c3d3b));
  }
  const face=out*(half*.952),deep=face-out*.052,alloy=buggy?metal(0x8c9597):chrome,graphite=metal(0x42494d);
  const disc=(x:number,r:number,t:Tint)=>b.face(Array.from({length:32},(_,i)=>ring(x,r,i*Math.PI/16)),t,[out,0,0]);
  disc(deep-out*.01,rim*.91,metal(0x343738));
  disc(deep,rim*.72,metal(0x626767));
  const spokes=buggy?8:12;
  for(let i=0;i<spokes;i++){
    const a=i*2*Math.PI/spokes;
    const spokesFace=[
      ring(deep+out*.014,rim*.22,a-.21),ring(deep+out*.022,rim*.49,a-.100),
      ring(face,rim*.94,a+.040),ring(face,rim*.95,a+.136),
      ring(deep+out*.026,rim*.50,a+.063),ring(deep+out*.014,rim*.22,a+.25),
    ];
    plate(b,spokesFace,alloy,.014,[out,0,0]);
    if(!buggy)b.face(spokesFace.map(([x,y,z])=>[x+out*.002,y*.96,z*.96] as Point),i%2===0?alloy:graphite,[out,0,0]);
  }
  disc(face+out*.004,rim*.31,graphite);
  disc(face+out*.008,rim*.155,buggy?bolt:chrome);
  for(let i=0;i<(buggy?12:6);i++){
    const a=i*2*Math.PI/(buggy?12:6),[x,y,z]=ring(face,buggy?rim*.956:rim*.226,a);
    b.beam([x,y,z],[x+out*.016,y,z],buggy?.010:.012,bolt,6);
  }
  // Valve stem and the inside edge of the brake caliper.
  const [x,y,z]=ring(face,rim*.88,.12);
  b.beam([x,y,z],[x+out*.019,y*.96,z*.96],.008,black,6);
  const group=new Group();
  group.rotation.order="YXZ";
  const mesh=b.mesh(buggy?"Desert tyre and beadlock alloy":"Patrol tyre and machined alloy",material);
  group.add(mesh);
  return group;
}

type Decal="nissan"|"patrol"|"plate"|"dash"|"buggy"|"buggyDash";
const tiles:Record<Decal,readonly [number,number,number,number]>={
  nissan:[0,0,256,256],patrol:[256,0,768,128],plate:[256,128,768,128],
  dash:[0,256,1024,256],buggy:[0,512,512,256],buggyDash:[512,512,512,256],
};

/** One locally painted atlas for instruments, plates and badges. */
export class RoverDecals {
  private p:number[]=[];
  private uv:number[]=[];
  private ix:number[]=[];
  add(id:Decal,corners:Point[]){
    const start=this.p.length/3;
    this.p.push(...corners.flat());
    const [x,y,w,h]=tiles[id],x0=(x+1)/1024,x1=(x+w-1)/1024,y0=1-(y+1)/768,y1=1-(y+h-1)/768;
    this.uv.push(x0,y1,x1,y1,x1,y0,x0,y0);
    this.ix.push(start,start+1,start+2,start,start+2,start+3);
  }

  mesh(){
    if(typeof document==="undefined")return;
    const canvas=document.createElement("canvas");canvas.width=1024;canvas.height=768;
    const c=canvas.getContext("2d");if(!c)return;
    c.lineWidth=8;c.strokeStyle="#efece2";
    c.beginPath();c.arc(128,128,81,Math.PI*1.09,Math.PI*1.91);c.stroke();
    c.beginPath();c.arc(128,128,81,Math.PI*.09,Math.PI*.91);c.stroke();
    c.fillStyle="#eeeae0";c.textAlign="center";c.font="bold 48px sans-serif";c.fillText("NISSAN",128,145,204);
    c.font="600 76px sans-serif";c.fillText("P A T R O L",640,93,699);
    c.fillStyle="#ebebe0";c.fillRect(256,128,768,128);
    c.fillStyle="#0a1c20";c.fillRect(258,130,764,4);c.fillRect(258,250,764,4);
    c.font="700 82px sans-serif";c.fillText("D    47286",696,222,550);
    c.font="700 28px sans-serif";c.fillText("دبي",329,176);
    c.font="700 20px sans-serif";c.fillText("DUBAI",329,212);
    c.fillStyle="#c13d36";c.fillRect(375,150,7,82);

    c.fillStyle="#121a25";c.fillRect(0,256,1024,256);
    c.fillStyle="#06131b";c.fillRect(526,263,489,240);
    c.font="500 21px monospace";c.textAlign="left";c.fillStyle="#c5dce1";c.fillText("DRIVE MODE",166,362);c.fillText("4WD    /    AUTO",151,425);
    c.fillStyle="#f2f0db";c.font="bold 28px sans-serif";c.fillText("PATROL",179,400);
    for(const x of [88,426]){
      c.lineWidth=5;c.strokeStyle="#7896a0";c.beginPath();c.arc(x,389,64,Math.PI*.72,Math.PI*2.28);c.stroke();
      c.strokeStyle="#6de5e8";c.beginPath();c.arc(x,389,61,Math.PI*.72,Math.PI*1.13);c.stroke();
      c.lineWidth=2;
      for(let i=0;i<11;i++){
        const a=(.72+i*.156)*Math.PI;c.beginPath();c.moveTo(x+57*Math.cos(a),389+57*Math.sin(a));c.lineTo(x+52*Math.cos(a),389+52*Math.sin(a));c.stroke();
      }
    }
    c.save();c.beginPath();c.rect(526,262,488,241);c.clip();
    for(let i=0;i<13;i++){
      c.strokeStyle=i%2===0?"#495c60":"#243b40";c.lineWidth=i%5===0?7:3;
      c.beginPath();c.moveTo(570+i*25,515);c.lineTo(697+i*24,330);c.lineTo(820+i*23,284);c.stroke();
      if(i%2===0){c.beginPath();c.moveTo(511,318+i*16);c.lineTo(720,343+i*15);c.lineTo(1028,389+i*11);c.stroke();}
    }
    c.strokeStyle="#70d4c2";c.lineWidth=7;c.beginPath();c.moveTo(604,512);c.lineTo(723,353);c.lineTo(940,275);c.stroke();
    c.fillStyle="#90edcd";c.beginPath();c.arc(723,353,10,0,Math.PI*2);c.fill();c.restore();
    c.fillStyle="#cbe2dd";c.font="600 19px sans-serif";c.fillText("  DUBAI",540,292);

    c.fillStyle="#f0d2a2";c.font="italic 800 111px sans-serif";c.fillText("DUNE",35,615,440);
    c.fillStyle="#e4b779";c.font="600 53px sans-serif";c.fillText("EXPLORER   /   07",43,691,427);
    c.fillStyle="#111b1e";c.fillRect(512,512,512,256);
    c.fillStyle="#dac69d";c.font="700 38px monospace";c.fillText("SAND",550,588);c.fillText("4×4",875,588);
    c.fillStyle="#5ea3ac";c.fillRect(550,629,417,7);c.fillStyle="#eab266";c.fillRect(550,629,155,7);
    c.fillStyle="#b3c0b9";c.font="500 23px monospace";c.fillText("TRAIL    /    LOW RANGE",550,696);
    const texture=new CanvasTexture(canvas);
    texture.colorSpace=SRGBColorSpace;texture.anisotropy=4;
    const material=withEarthLight(new MeshBasicMaterial({map:texture,side:DoubleSide,alphaTest:.24}),{unlit:true});
    const g=new BufferGeometry();
    g.setAttribute("position",new Float32BufferAttribute(this.p,3));
    g.setAttribute("uv",new Float32BufferAttribute(this.uv,2));
    g.setIndex(this.ix);g.computeBoundingSphere();
    const mesh=new Mesh(g,material);mesh.name="Badges, number plates and displays";
    return {mesh,dispose(){texture.dispose();material.dispose();g.dispose();}};
  }
}
