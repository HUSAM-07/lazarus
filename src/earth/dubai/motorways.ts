import {CanvasTexture,Color,DoubleSide,Group,InstancedMesh,Mesh,MeshBasicMaterial,MeshStandardMaterial,Object3D,PlaneGeometry,SRGBColorSpace} from "three";
import {footprints} from "./groundShade";
import {withEarthLight} from "../light";
import type {EarthCtx,EarthFrame,SolidBox} from "../types";
import {Batch,concrete,silver,bright,skin,landmarkMaterial} from "./landmarkKit";
import {Surface,type P} from "./geometry";
import {sedan,propsMat} from "./life";
import {closestStation,corridors,highwayById,station,type RouteID,type Station} from "./corridors";

// Paint in metres in the fragment shader rather than instancing thousands of tiny dashes.
function roadFinish(){
  const m=new MeshStandardMaterial({side:DoubleSide,roughness:.87,color:0xffffff});
  m.onBeforeCompile=s=>{
    s.vertexShader=s.vertexShader.replace("#include <common>","#include <common>\nattribute vec3 dStyle; varying vec3 lane;")
      .replace("#include <begin_vertex>","#include <begin_vertex>\nlane=vec3(uv,dStyle.x);");
    s.fragmentShader=s.fragmentShader.replace("#include <common>","#include <common>\nvarying vec3 lane;")
      .replace("#include <color_fragment>",`
      float x=abs(lane.x),w=lane.z, s=lane.y, aa=clamp(fwidth(x),.018,.7);
      float rx=x-1., phase=fract(rx/3.65), stripe=abs(phase-.5);
      float fade=1.-smoothstep(.17,1.2,aa);
      float grain=fract(52.982*fract(dot(floor(lane.xy*32.),vec2(.06711,.005837))));
      vec3 tar=vec3(.078,.077,.079)*(.98+fade*(.12*grain-.185*(1.-smoothstep(.055,.19,abs(stripe-.209)))+.037*sin(x*37.)));
      float dash=step(fract(s/12.),.318)*step(x,w-2.)*step(2.,x);
      float d=abs(x-(w-1.5));
      if(dash>.5)d=min(d,3.65*(.5-stripe));
      vec3 paint=vec3(.88,.86,.78);
      if(x<1.7){d=abs(x-1.);paint=vec3(.93,.52,.065);}
      tar=mix(tar,paint,(1.-smoothstep(.06,.09+aa,d))*fade);
      if(x<.62)tar=vec3(.30,.29,.25);
      if(x>w-.6)tar*=.78;
      diffuseColor.rgb=tar;
      `);
  };
  m.customProgramCacheKey=()=>"gulf-asphalt-v1";
  return withEarthLight(m);
}
const at=(p:Station,u:number,h=0):P=>[p.x+p.nx*u,p.y+h,p.z+p.nz*u];
const signs=[
  ["E11","Sheikh Zayed Rd","شارع الشيخ زايد"],["E11","Dubai Marina","دبي مارينا"],["E11","Abu Dhabi","أبوظبي"],
  ["D89","DXB   Terminal 3","مطار دبي الدولي"],["E66","Al Ain   /   Dunes","العين"],["E311","Mohammed Bin Zayed Rd","شارع الشيخ محمد بن زايد"],
  ["E611","Emirates Rd","شارع الإمارات"],["E44","Al Khail Rd","شارع الخيل"],["E11","Sharjah","الشارقة"],["E11","Downtown Dubai","وسط مدينة دبي"],
  ["4×4","Desert camp","مخيم الصحراء"],["D89","Airport Rd","شارع المطار"]
];
function boards(group:Group,posts:Batch){
  if(typeof document==="undefined")return;
  const canvas=document.createElement("canvas");canvas.width=1024;canvas.height=2048;
  const c=canvas.getContext("2d")!;
  for(const [i,[route,en,ar]] of signs.entries()){
    const x=i%2*512,y=Math.floor(i/2)*256;
    c.fillStyle=i===10?"#774831":route.startsWith("D")?"#04624c":"#084682";c.fillRect(x,y,512,256);
    c.strokeStyle="#fff";c.lineWidth=4;c.strokeRect(x+7,y+7,498,242);
    c.font="bold 42px Arial";c.fillStyle="white";c.textAlign="right";c.fillText(ar,x+486,y+65,350);
    c.font="bold 38px Arial";c.fillText(en,x+486,y+132,460);
    c.fillStyle="#f4be45";c.fillRect(x+22,y+24,99,47);
    c.font="bold 32px Arial";c.textAlign="center";c.fillStyle="#1e3046";c.fillText(route,x+72,y+59,90);
    c.fillStyle="white";c.font="bold 70px Arial";c.fillText("↓",x+142,y+220);c.fillText("↓",x+355,y+220);
  }
  const geo=new Surface();
  function board(id:RouteID,x:number,z:number,i:number,forward=1,exit=-1){
    const road=highwayById(id),p=closestStation(road,x,z),w=road.width;
    for(const u of [-w-.6,w+.6])posts.beam(at(p,u,-.4),at(p,u,8.8),.24,silver);
    for(const y of [6.6,8.65])posts.beam(at(p,-w-1,y),at(p,w+1,y),.19,silver);
    for(const [lane,idx] of [[0,i],[1,exit]]){
      if(idx<0)continue;
      const width=Math.min(9.5,w*.87),u=(exit<0?w*.5:5.3+lane*10)*forward;
      const corner=(dx:number,y:number):P=>[p.x+p.nx*(u+dx*forward)-p.nz*.32*forward,p.y+y,p.z+p.nz*(u+dx*forward)+p.nx*.32*forward];
      const l=idx%2*.5+.001,r=l+.498,t=1-Math.floor(idx/2)/8-.001,b=t-.123;
      geo.plane([corner(-width/2,5.85),corner(width/2,5.85),corner(width/2,5.85+width*.5),corner(-width/2,5.85+width*.5)],0,0,0,[l,b,r,b,r,t,l,t]);
    }
  }
  board("D89",2396,-4515,0);board("D89",1800,-4140,9);board("D89",1120,-4090,3,-1);
  board("E11",-685,-6000,9);board("E11",810,-3410,0,1,3);board("E11",554,-2400,0,-1,3);
  board("E11",-250,-1820,9,1,4);board("E11",-439,-540,0,1,1);board("E11",-352,390,8,-1,4);
  board("E11",280,3000,2,1,1);board("E11",-83,5740,2,1,1);board("E11",-167,7100,9,-1,8);
  board("E11",1000,9800,2);board("E11",4200,11900,1,-1);
  board("E66",640,-1035,4);board("E66",5800,-280,5);board("E66",8400,0,6);board("E66",11600,200,10);
  board("E66",12500,1000,0,-1);board("E44",2150,2770,7);board("E311",6260,980,5,-1);board("E611",9500,-4300,6);
  const tex=new CanvasTexture(canvas);tex.colorSpace=SRGBColorSpace;tex.anisotropy=4;
  const m=withEarthLight(new MeshBasicMaterial({map:tex}),{unlit:true});
  const mesh=new Mesh(geo.geometry(),m);mesh.name="Bilingual route gantries";group.add(mesh);
  return tex;
}

export async function motorways(ctx:EarthCtx){
  const group=new Group(),road=roadFinish(),metal=landmarkMaterial(),posts=new Batch();
  const tex=boards(group,posts);
  group.name="Dubai • expressways";
  const concreteEdge=skin(0xb6aca0),rail=skin(0x848886,2);
  const detail:Mesh[]=[],casters:Mesh[]=[];
  // Subdivide at stations to keep paint continuous round the bends and over grades.
  for(const r of corridors){
    let tar=new Surface(),structure=new Batch(),fittings=new Batch();
    const w=r.width;
    for(let i=1;i<r.path.length;i++){
      const p=r.path[i-1],q=r.path[i],raised=p.y>6.65||q.y>6.65;
      tar.plane([at(p,-w),at(q,-w),at(q,w),at(p,w)],w,0,0,[-w,p.s,-w,q.s,w,q.s,w,p.s]);
      if(raised){
        structure.face([at(p,-w,-.94),at(p,w,-.94),at(q,w,-.94),at(q,-w,-.94)],concrete,[0,-1,0]);
        if(i%4===0&&p.y>8.2){
          for(const s of [-1,1]){
            const [x,y,z]=at(p,w*.55*s);
            structure.cylinder(x,z,1.23,1.08,-5,y-2,concrete,8);
            structure.cylinder(x,z,1.08,3,y-2,y-.93,concrete,8);
          }
        }
      }
      for(const s of [-1,1]){
        const u=w*s;
        structure.face([at(p,u),at(q,u),at(q,u,raised?-.94:-.5),at(p,u,raised?-.94:-.5)],concreteEdge);
        if(raised){
          structure.face([at(p,u),at(q,u),at(q,u,.81),at(p,u,.81)],concreteEdge);
          structure.face([at(p,u,.81),at(q,u,.81),at(q,u-s*.38,.81),at(p,u-s*.38,.81)],silver,[0,1,0]);
          fittings.beam(at(p,u,.94),at(q,u,.94),.075,rail,4);
        }
      }
      if(r.lanes>=4){
        // Central separator and twin-arm lighting. Leave gaps at slip roads.
        const gap=p.s<70||p.s>r.length-70||corridors.some(other=>r!==other &&
          [other.path[0],other.path.at(-1)!].some(t=>(t.x-p.x)**2+(t.z-p.z)**2<95**2));
        if(!gap){
          fittings.face([at(p,-.31,.57),at(q,-.31,.57),at(q,.31,.57),at(p,.31,.57)],concreteEdge,[0,1,0]);
          for(const s of [-1,1])fittings.face([at(p,.56*s),at(q,.56*s),at(q,.31*s,.57),at(p,.31*s,.57)],concrete);
          if(i%4===0){
            fittings.cylinder(p.x,p.z,.145,.075,p.y+.45,p.y+12.7,rail,5);
            for(const s of [-1,1]){
              fittings.beam(at(p,0,11.9),at(p,3.5*s,13),.076,silver,4);
              fittings.beam(at(p,3.5*s,13),at(p,4.9*s,13),.19,bright,4);
            }
          }
        }
      }
      if(i%125===0||i===r.path.length-1){
        const surface=new Mesh(tar.geometry(),road);
        const deck=structure.mesh(r.id+" • decks",metal);
        surface.name=r.id+" • carriageways";group.add(surface,deck);
        casters.push(deck);
        const m=fittings.mesh(r.id+" • lights",metal);group.add(m);detail.push(m);casters.push(m);
        tar=new Surface();structure=new Batch();fittings=new Batch();
      }
    }
    await ctx.breathe();
  }
  const trusses=posts.mesh("Gantry trusses",metal);group.add(trusses);casters.push(trusses);
  const cap=ctx.quality==="low"?62:112;
  const cars=new InstancedMesh(sedan(),propsMat(),cap),dummy=new Object3D();
  const contact=new InstancedMesh(new PlaneGeometry(),footprints(true),cap);
  contact.name="Tyre and chassis shadows";contact.frustumCulled=false;contact.count=0;group.add(contact);
  cars.name="Express traffic";cars.count=0;cars.frustumCulled=false;group.add(cars);
  const colours=[0xece9df,0x3b4955,0x932b1f,0xf1ddaa,0x363639,0xb5b7af,0x486983].map(c=>new Color(c));
  const boxes:SolidBox[]=Array.from({length:cap},()=>({x:0,z:0,hx:2.16,hz:.9,angle:0,y0:6,y1:7.5}));
  const streams=corridors.filter(r=>r.lanes>=4);
  function update(f:EarthFrame){
    const p=f.camera.position;
    for(const m of detail){const b=m.geometry.boundingSphere!;m.visible=p.distanceToSquared(b.center)<(b.radius+1100)**2;}
    cars.count=0;
    if(p.y<610){
      for(const r of streams){
        const nearest=closestStation(r,p.x,p.z);
        if((nearest.x-p.x)**2+(nearest.z-p.z)**2>950**2)continue;
        for(const sign of [-1,1])for(let lane=1;lane<r.lanes;lane++){
          const speed=sign*(33-lane*2.7),gap=213+lane*27,base=(speed*f.time+lane*73)%gap;
          for(let k=Math.floor((nearest.s-base-780)/gap);k*gap+base<nearest.s+780&&cars.count<cap;k++){
            const s=base+k*gap;
            if(s<50||s>r.length-70)continue;
            if(r.id==="E66"&&s>r.length-1200)continue;
            const a=station(r,s,sign*(2.825+3.65*lane));
            const b=boxes[cars.count];
            b.x=a.x;b.z=a.z;b.angle=Math.atan2(a.nx*sign,a.nz*sign);b.y0=a.y;b.y1=a.y+1.5;
            const slope=(station(r,s+1).y-a.y)*sign;
            dummy.position.set(a.x,a.y+.018,a.z);dummy.rotation.set(0,b.angle,Math.atan(slope),"YXZ");
            dummy.scale.set(4.82,1,2.08);dummy.updateMatrix();contact.setMatrixAt(cars.count,dummy.matrix);
            dummy.scale.setScalar(1);dummy.updateMatrix();
            cars.setMatrixAt(cars.count,dummy.matrix);cars.setColorAt(cars.count++,colours[Math.abs(k+lane)%colours.length]);
          }
        }
      }
    }
    contact.count=cars.count;
    if(cars.count){contact.instanceMatrix.needsUpdate=true;cars.instanceMatrix.needsUpdate=true;cars.instanceColor!.needsUpdate=true;}
  }
  function query(x:number,z:number,r:number,out:SolidBox[],n:number){
    for(let i=0;i<cars.count;i++){
      const b=boxes[i];if(Math.abs(x-b.x)<r+2.5&&Math.abs(z-b.z)<r+2.5)out[n++]=b;
    }
    return n;
  }
  return {group,casters,update,query,dispose(){contact.dispose();cars.dispose();tex?.dispose();}};
}
