import {
  BoxGeometry, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh,
  Matrix4, MeshStandardMaterial, Vector3, type Group,
} from "three";
import {cityProbe,localGlass} from "./reflections";
import { withEarthLight } from "../light";

const limit=5100;
const stone=[0xe3d9c6,0xd6c0a6,0xc9b6a2,0xc5c9c3,0xf2e4cd,0xb3a796,0xd0ba9e];
const shade=[0xaaa497,0x958678,0x918681,0x8f9896,0xc0a993,0x837a70,0xa28e76];
const black=0x464749, steel=0x828d92, bronze=0x8e7054, wood=0x8d6549;
const glazing=0x385c65, blueGlass=0x54727b, sandGlass=0x637070, green=0x676f4d;
const ivory=0xddd9cb;
const finish={stone:0,metal:1,glass:2,light:3,leaf:4} as const;
const angles=[0,Math.PI*.5,Math.PI,Math.PI*1.5];
const clamp=(value:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,value));

function material(){
  const mat=new MeshStandardMaterial({roughness:.78,metalness:.04});
  mat.customProgramCacheKey=()=>"Dubai mapped architectural additions";
  mat.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,cityProbe);
    shader.vertexShader=shader.vertexShader.replace("#include <common>",`#include <common>
      attribute float aDetailFinish;
      varying float vDetailFinish;`)
      .replace("#include <begin_vertex>","#include <begin_vertex>\nvDetailFinish=aDetailFinish;");
    shader.fragmentShader=shader.fragmentShader.replace("#include <common>",`#include <common>
      ${localGlass}
      varying float vDetailFinish;`)
      .replace("#include <color_fragment>",`#include <color_fragment>
        vec3 pattern=vEarthWp*vec3(13.3,18.4,16.7);
        float grain=sin(pattern.x+sin(pattern.y*1.72))*sin(pattern.z+pattern.y);
        float nearGrain=1.-smoothstep(.24,1.34,length(fwidth(pattern)));
        diffuseColor.rgb*=1.+grain*nearGrain*(vDetailFinish<.5?.064:.024);
        if(vDetailFinish>1.5&&vDetailFinish<2.5){
          float ground=clamp((vViewPosition.y/max(length(vViewPosition),.01)+.45)*.87,0.,1.);
          diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*1.34,ground);
        }`)
      .replace("#include <roughnessmap_fragment>",`#include <roughnessmap_fragment>
        if(vDetailFinish>.5&&vDetailFinish<2.5)roughnessFactor=vDetailFinish>1.5?.24:.37;`)
      .replace("#include <metalnessmap_fragment>",`#include <metalnessmap_fragment>
        if(vDetailFinish>.5&&vDetailFinish<2.5)metalnessFactor=vDetailFinish>1.5?.31:.51;`)
      .replace("#include <emissivemap_fragment>",`#include <emissivemap_fragment>
        if(vDetailFinish>2.5&&vDetailFinish<3.5)totalEmissiveRadiance+=diffuseColor.rgb*.52;`);
  };
  withEarthLight(mat);
  const lit=mat.onBeforeCompile;
  mat.onBeforeCompile=(s,r)=>{
    lit.call(mat,s,r);
    s.fragmentShader=s.fragmentShader.replace("#include <opaque_fragment>",`
      if(vDetailFinish>1.5&&vDetailFinish<2.5){
        vec3 view=normalize(vEarthWp-cameraPosition);
        vec3 wall=inverseTransformDirection(normal,viewMatrix);
        vec3 env=cityReflection(vEarthWp,reflect(view,wall),outgoingLight);
        outgoingLight=mix(outgoingLight,env,.38+.36*pow(1.-min(abs(dot(view,wall)),1.),3.));
      }
      #include <opaque_fragment>`);
  };
  return mat;
}

interface Candidate { offset:number;d:number }

export function mappedArchitecture(group:Group,words:Int16Array,bytes:Uint8Array,
  scan:(x:number,z:number,r:number,visit:(offset:number)=>void)=>void,
  onRoad:(x:number,z:number,pad:number)=>boolean,
){
  const shape=new BoxGeometry(1,1,1),mat=material();
  const finishes=new InstancedBufferAttribute(new Float32Array(limit),1).setUsage(DynamicDrawUsage);
  shape.setAttribute("aDetailFinish",finishes);
  const mesh=new InstancedMesh(shape,mat,limit),matrix=new Matrix4(),size=new Vector3();
  mesh.name="Dubai near façades, balconies and roofs";
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  const tints=new InstancedBufferAttribute(new Float32Array(limit*3),3).setUsage(DynamicDrawUsage);
  mesh.instanceColor=tints;
  mesh.frustumCulled=false;
  mesh.count=0;mesh.visible=false;
  group.add(mesh);
  const colours=new Map<number,Color>(),candidates:Candidate[]=[],last=new Vector3(Infinity,0,0);
  let n=0,x=0,z=0,y=6,angle=0,c=1,s=0,capacity=0,lastLow=false;

  function box(u:number,v:number,height:number,w:number,h:number,d:number,tint:number,style:number=0){
    if(n>=capacity||w<.02||h<.014||d<.02)return;
    matrix.makeRotationY(angle).scale(size.set(w,h,d));
    matrix.setPosition(x+u*c+v*s,y+height,z-u*s+v*c);
    mesh.setMatrixAt(n,matrix);
    let color=colours.get(tint);
    if(!color){color=new Color(tint);colours.set(tint,color);}
    mesh.setColorAt(n,color);
    finishes.setX(n++,style);
  }

  function axes(a:number){
    angle=a;c=Math.cos(a);s=Math.sin(a);
  }

  function frontage(hx:number,hz:number,a:number,seed:number,retail:boolean){
    const preferred=(seed>>3)%4;
    let ix=preferred,rank=Infinity;
    for(let i=0;i<4;i++){
      if(retail&&i===0)continue;
      const turn=a+angles[i],d=i%2===0?hz:hx;
      const xx=x+Math.sin(turn)*(d+4),zz=z+Math.cos(turn)*(d+4);
      const score=(onRoad(xx,zz,4)?0:onRoad(xx,zz,11)?1:onRoad(xx,zz,21)?2:4)+((i+4-preferred)%4)*.13;
      if(score<rank){rank=score;ix=i;}
    }
    return ix;
  }

  function entry(half:number,edge:number,height:number,seed:number,trim:number,tone:number){
    const wide=height>15;
    const w=clamp(half*(wide?.72:.77),1.55,wide?5.8:3.85);
    const h=clamp(height*.36,2.27,wide?4.05:2.92);
    const u=(seed%5-2)*Math.min(.40,(half-w*.5)*.30);
    // A layered stone doorway, deep tinted door panels and narrow metal mullions.
    box(u,edge+.023,h*.5,w+.32,h+.13,.055,trim);
    box(u,edge+.067,h*.52,w,h*.96,.039,glazing,finish.glass);
    for(const u0 of [-.49,0,.49])box(u+u0*w,edge+.093,h*.5,.054,h,.039,bronze,finish.metal);
    for(const h0 of [.12,h*.73,h])box(u,edge+.094,h0,w,.047,.048,steel,finish.metal);
    for(const u0 of [-.072,.072])box(u+u0*w,edge+.13,1.11,.031,.29,.041,bronze,finish.metal);
    box(u,edge+.09,h+.28,w+.52,.36,.20,tone);
    const over=wide?1.36:.74+(seed%3)*.16;
    const canopyHeight=Math.max(h+.52,3.14);
    const xx=x+c*u+s*(edge+over*.44),zz=z-s*u+c*(edge+over*.44);
    if(canopyHeight>4.28||!onRoad(xx,zz,1.3)){
      box(u,edge+over*.43,canopyHeight,w+.64,.19,over+.20,tone);
      box(u,edge+over*.83,canopyHeight-.073,w+.63,.064,.076,bronze,finish.metal);
      for(const u0 of [-.29,.29])box(u+u0*w,edge+over*.60,canopyHeight-.104,.21,.031,.095,ivory,finish.light);
    }

    if(!wide&&half>3.6){
      const side=seed%2?-1:1,v=side*half*.61,span=clamp(half*.34,.83,2.34);
      box(v,edge+.030,1.94,span,1.77,.055,black,finish.glass);
      for(let i=-2;i<=2;i++)box(v+i*span*.183,edge+.095,1.94,.049,1.82,.091,wood,finish.metal);
      for(let i=-2;i<=2;i++)box(v,edge+.098,1.94+i*.304,span,.038,.071,bronze,finish.metal);
    }
  }

  function balcony(u:number,v:number,h:number,w:number,depth:number,tone:number,seed:number){
    box(u,v+depth*.42,h,w,.19,depth+.15,tone);
    box(u,v+depth*.91,h-.047,w+.035,.081,.092,shade[seed%shade.length]);
    box(u,v+depth*.89,h+.55,w-.11,.80,.055,seed%5===2?sandGlass:blueGlass,finish.glass);
    box(u,v+depth*.90,h+.973,w,.041,.087,steel,finish.metal);
    for(const sign of [-1,1])box(u+sign*(w*.5-.045),v+depth*.46,h+.52,.061,.83,depth*.92,blueGlass,finish.glass);
    if(seed%4===2&&w>2.4){
      const p=u+(seed%2?-1:1)*w*.30;
      box(p,v+depth*.58,h+.228,.62,.25,.31,shade[seed%shade.length]);
      box(p,v+depth*.58,h+.483,.56,.28,.27,green,finish.leaf);
    }
  }

  function roof(hx:number,hz:number,h:number,a:number,tone:number,seed:number,close:boolean){
    if(hx<.9||hz<.9)return;
    axes(a);
    const rail=h>47?.43:.29;
    for(const s of [-1,1]){
      box(0,hz*s,h+rail*.43,hx*2+.11,rail,.14,tone);
      box(hx*s,0,h+rail*.43,.14,rail,hz*2,tone);
    }
    if(hx<3||hz<3)return;
    const px=(seed%9-4)*hx*.114,pz=((seed>>2)%7-3)*hz*.11;
    const w=clamp(hx*.72,1.18,4.4),d=clamp(hz*.58,.82,3.05),up=h>54?1.42:.53;
    box(px,pz,h+up*.48,w,up,d,shade[seed%shade.length]);
    box(px,pz,h+up,w+.11,.109,d+.11,ivory);
    if(close)for(let i=1;i<=4;i++)box(px,pz+d*.51,h+up*i*.16,w-.26,.029,.052,steel,finish.metal);
    if(h>35){
      for(const sign of [-1,1])box(px+sign*w*.31,pz,h+up+.089,w*.24,.12,d*.52,black,finish.metal);
      if(seed%3===1&&hx>5)box(-hx*.42,hz*.24,h+.56,.36,1.12,.36,steel,finish.metal);
    }
  }

  function build(i:number,dist:number,low:boolean,p:Vector3){
    x=words[i]*.5;z=words[i+1]*.5;
    const hx=words[i+2]/8,hz=words[i+3]/8,h=words[i+4],seed=bytes[i*2+11],a=bytes[i*2+10]*Math.PI/128;
    if(hx<.9||hz<.9||h<3.1)return;
    const tone=stone[seed%stone.length],trim=shade[seed%shade.length];
    const hasShop=h>14&&hx>5&&seed%3===0;
    const face=frontage(hx,hz,a,seed,hasShop);
    const half=face%2===0?hx:hz,edge=face%2===0?hz:hx;
    const close=dist<(low?98:157)**2;
    const wall=a+angles[face];
    axes(wall);
    if(p.y<51&&dist<(low?142:230)**2&&half>1.45)entry(half,edge,h,seed,trim,tone);
    if(h<=17&&close){
      // Cornice, stone skirting, corner piers and screened service vents.
      axes(a);
      box(0,0,h-.18,2*hx+.31,.21,2*hz+.31,tone);
      box(0,0,.15,2*hx+.12,.28,2*hz+.12,trim);
      for(const i of [-1,1])for(const j of [-1,1])
        box(i*(hx-.065),j*(hz-.065),h*.50,.25,h-.11,.25,seed%3?tone:trim);
      if(h>5.2&&hx>1.5){
        const u=(seed%2?-1:1)*hx*.58;
        box(u,-hz-.045,h-.83,.86,.48,.09,black);
        for(let i=0;i<5;i++)box(u,-hz-.102,h-1.03+i*.1,.82,.035,.045,steel,finish.metal);
      }
    }
    if(h>17&&half>3.1){
      const residents=h<48||seed%5<3;
      if(!residents){
        for(const side of [-1,1]){
          const u=side*half*(.84+seed%2*.066);
          box(u,edge+.093,h*.51,.22,h*.93,.24,bronze,finish.metal);
        }
        for(const y0 of [4.72,h*.55,h-.64])box(0,edge+.10,y0,half*1.93,.19,.28,seed%2?tone:trim);
        if(close&&p.y<30)for(let j=-3;j<=3;j++){
          const u=j*half*.273,w=half*.238;
          if(Math.abs(u)<clamp(half*.72,1.55,5.8)*.5+w*.5+.89)continue;
          box(u,edge+.048,2.21,w,3.74,.082,glazing,finish.glass);
          box(u,edge+.103,4.115,w+.049,.12,.12,bronze,finish.metal);
        }
      }else{
        const floor=3.21+(seed%5)*.083;
        const podium=h>37?5.3:4.04;
        const span=h>45&&seed%2!==0?Math.max(4.3,half*1.53):clamp(half*.64,2.58,5.6);
        for(let j=0;j<(low?12:19);j++){
          const level=podium+j*floor;
          if(level+1.07>h-.22)break;
          if(level>p.y+123||level<p.y-100)continue;
          const u=span>half?0:(j%2&&seed%3===1?-1:1)*half*.31;
          balcony(u,edge,level,span,h>32?1.32:1.02,tone,seed+j);
          if(close&&span<half&&j%2===0&&half>6.0)
            balcony(-u,edge,level,span*.86,1.22,tone,seed+j+1);
        }
        if(h>45&&close){
          axes(wall+Math.PI*.5);
          const setback=clamp(edge*.70,3.35,13.0);
          for(let j=0;j<9;j++){
            const level=podium+j*floor;
            if(level+1.1>h-.22)break;
            if(level>p.y+82||level<p.y-80)continue;
            balcony(0,half,level,setback,1.07,tone,seed+j);
          }
        }
      }
    }
    if(p.y>11||dist<85**2)roof(hx,hz,h,a,tone,seed,close);
  }

  return {update(p:Vector3,low:boolean){
    if(p.y>285){
      mesh.visible=false;last.set(Infinity,0,0);return;
    }
    if(low===lastLow&&last.distanceToSquared(p)<(low?31:21)**2)return;
    last.copy(p);lastLow=low;
    candidates.length=0;
    const range=low?184:287;
    scan(p.x,p.z,range,offset=>{
      const x=words[offset]*.5,z=words[offset+1]*.5,h=words[offset+4];
      const dx=x-p.x,dz=z-p.z,dy=Math.max(0,p.y-h-6)*.85;
      const d=dx*dx+dz*dz+dy*dy;
      if(d<range**2)candidates.push({offset,d});
    });
    candidates.sort((a,b)=>a.d-b.d);
    n=0;capacity=low?2350:limit;
    const amount=Math.min(candidates.length,low?55:102);
    for(let j=0;j<amount&&n+32<capacity;j++){
      const q=candidates[j];build(q.offset,q.d,low,p);
    }
    mesh.count=n;mesh.visible=n>0;
    if(n){
      mesh.instanceMatrix.clearUpdateRanges();mesh.instanceMatrix.addUpdateRange(0,n*16);
      mesh.instanceMatrix.needsUpdate=true;
      tints.clearUpdateRanges();tints.addUpdateRange(0,n*3);tints.needsUpdate=true;
      finishes.clearUpdateRanges();finishes.addUpdateRange(0,n);finishes.needsUpdate=true;
    }
  },dispose(){
    mesh.removeFromParent();mesh.dispose();shape.dispose();mat.dispose();
  }};
}
