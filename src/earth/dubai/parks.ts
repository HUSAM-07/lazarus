/** OpenStreetMap contributors, ODbL 1.0. See /earth/dubai-atlas.txt. */
import {parkWalks,type ParkWalk} from "./parkWalks";
import {parkCanopy,type Plant} from "./parkCanopy";
import {Group,ShapeUtils,Vector2,type Mesh} from "three";
import type {EarthCtx,EarthFrame,SolidBox} from "../types";
import {connector,type Survey} from "./atlas";
import {forRoads,type CitySolids,type Road} from "./city";
import {commuteClearance} from "./commuteSites";
import {highwayClearance} from "./corridors";
import {mainlandHeight,noise,protectedSite,shoreDistance} from "./layout";
import {Batch,landmarkMaterial,skin,type P2,type Tint} from "./landmarkKit";
import {railClearance} from "./metroLine";
import {venueSigns,type VenueSign} from "./venueKit";

type Line=[number,number[]];
type ParkRecord=[number,string,string,string,number,number,number[][][],Line[]];
export type ParkData={version:number;parks:ParkRecord[]};
const safaVisit={x:-662,z:1018.5};
const TILE=640, TURF=[skin(0x657e46,8),skin(0x6c8447,8),skin(0x73874b,8),skin(0x617a49,8)];
const pathTone=skin(0xc1b494,9),paver=skin(0xd1c2a5,9),running=skin(0xa88069,9);
const leaf=[skin(0x59734a,7),skin(0x627d4c,7),skin(0x4a6944,7)];
const teak=skin(0x8d6749),teakTop=skin(0xb0865e),metal=skin(0x636e65,2),bronze=skin(0x605848,2);
const light=skin(0xffe4ad,6),stone=skin(0xc1b398);
const key=(x:number,z:number,n=TILE)=>Math.floor(x/n)*4096+Math.floor(z/n);
const gap=(a:P2,b:P2)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const mix=(a:P2,b:P2,t:number):P2=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
const unpack=(a:number[]):P2[]=>Array.from({length:a.length/2},(_,i)=>[a[i*2]*.5,a[i*2+1]*.5]);

export async function loadParks():Promise<ParkData|null>{
  try{
    const res=await fetch(import.meta.env.BASE_URL+"earth/dubai-parks.json",{signal:AbortSignal.timeout(13000)});
    if(!res.ok)return null;
    const data:ParkData=await res.json();
    if(data.version===1&&Array.isArray(data.parks))return data;
  }catch{
    // The base atlas retains its map of green space when the park dataset is unavailable.
  }
  return null;
}

function inside(p:P2,ring:P2[]){
  const [x,z]=p;
  let hit=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const a=ring[i],b=ring[j];
    if((a[1]>z)!==(b[1]>z)&&x<(b[0]-a[0])*(z-a[1])/(b[1]-a[1])+a[0])hit=!hit;
  }
  return hit;
}
const inPolygon=(p:P2,rings:P2[][])=>inside(p,rings[0])&&!rings.slice(1).some(r=>inside(p,r));
const nearSegment=(x:number,z:number,ax:number,az:number,bx:number,bz:number,r:number)=>{
  const dx=bx-ax,dz=bz-az,n=dx*dx+dz*dz;
  const t=n?Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/n)):0;
  return (x-ax-t*dx)**2+(z-az-t*dz)**2<r*r;
};

interface GroundTile {
  x:number;z:number;floor:Batch;details:Batch;plants:Plant[];signs:VenueSign[];
}
function promenadeBench(b:Batch,x:number,z:number,y:number,angle:number){
  const c=Math.cos(angle),s=Math.sin(angle);
  const at=(u:number,v:number,w:number,t0:number,t1:number,t:Tint)=>{
    b.box(x+s*u,z+c*u,v,w,y+t0,y+t1,t,angle);
  };
  for(const side of [-1,1]){
    const x0=x+side*c*.858,z0=z-side*s*.858;
    b.box(x0,z0,.085,.502,y,y+.453,metal,angle);
    b.beam([x0+s*.237,y+.425,z0+c*.237],[x0+s*.302,y+.884,z0+c*.302],.026,metal,7);
    b.beam([x0-s*.12,y+.672,z0-c*.12],[x0+s*.287,y+.683,z0+c*.287],.024,metal,7);
  }
  for(let i=0;i<5;i++)at(-.204+i*.101,2.06,.089,.425,.482,i%2?teak:teakTop);
  for(let i=0;i<3;i++)at(.288+i*.017,2.06,.071,.613+i*.107,.692+i*.107,i%2?teak:teakTop);
}

function clippedHedge(b:Batch,x:number,z:number,y:number,angle:number){
  b.box(x,z,2.83,.77,y,y+.19,stone,angle);
  for(let i=0;i<5;i++){
    const u=(i-2)*.53,s=Math.sin(angle),c=Math.cos(angle),h=.70+.12*Math.sin(i*1.48);
    b.cylinder(x+c*u,z-s*u,.34,.41,y+.16,y+h,leaf[i%3],7);
    b.cylinder(x+c*u,z-s*u,.41,.21,y+h,y+h+.16,leaf[(i+1)%3],7);
  }
}

export async function createParks(ctx:EarthCtx,grid:CitySolids,survey?:Survey,data?:ParkData|null){
  const group=new Group(),material=landmarkMaterial(),tiles=new Map<number,GroundTile>();
  group.name="Dubai • mapped parks and pedestrian gardens";
  const baked=data===undefined?await loadParks():data;
  const tile=(x:number,z:number)=>{
    const k=key(x,z);
    let t=tiles.get(k);
    if(!t){t={x:(Math.floor(x/TILE)+.5)*TILE,z:(Math.floor(z/TILE)+.5)*TILE,floor:new Batch(),details:new Batch(),plants:[],signs:[]};tiles.set(k,t);}
    return t;
  };
  const service=new Map<number,Road[]>();
  if(baked)forRoads(r=>{
    if(survey&&!connector(r))return;
    for(let x=Math.floor((Math.min(r.ax,r.bx)-35)/96);x<=Math.floor((Math.max(r.ax,r.bx)+35)/96);x++)
      for(let z=Math.floor((Math.min(r.az,r.bz)-35)/96);z<=Math.floor((Math.max(r.az,r.bz)+35)/96);z++){
        const k=x*4096+z,v=service.get(k);
        if(v)v.push(r);else service.set(k,[r]);
      }
  });
  const road=(x:number,z:number,p:number)=>{
    if(survey?.onRoad(x,z,p))return true;
    for(const r of service.get(key(x,z,96))??[])
      if(nearSegment(x,z,r.ax,r.az,r.bx,r.bz,p+r.wide+1.2))return true;
    return false;
  };
  const clear=(x:number,z:number,p=0)=>shoreDistance(x,z)>=55&&mainlandHeight(x,z)>=5.91
    &&!protectedSite(x,z,p+8)&&!commuteClearance(x,z,p+2)&&!highwayClearance(x,z,p+1)
    &&!railClearance(x,z,p)&&!road(x,z,p);
  const hits:SolidBox[]=[],blocks=(x:number,z:number,r:number,y:number)=>{
    for(let i=0,n=grid.query(x,z,r,hits);i<n;i++){
      const b=hits[i],dx=x-b.x,dz=z-b.z,s=Math.sin(b.angle),c=Math.cos(b.angle);
      if(b.y1>y+.28&&b.y0<y+3.3&&Math.abs(c*dx-s*dz)<b.hx+r&&Math.abs(s*dx+c*dz)<b.hz+r)return true;
    }
    return false;
  };
  const height=(x:number,z:number)=>mainlandHeight(x,z);
  const toY=([x,z]:P2,offset=0):[number,number,number]=>[x,height(x,z)+offset,z];
  let turfTriangles=0;
  const ground=(a:P2,b:P2,c:P2,tint:Tint,depth=0)=>{
    const x=(a[0]+b[0]+c[0])/3,z=(a[1]+b[1]+c[1])/3;
    const ab=gap(a,b),bc=gap(b,c),ca=gap(c,a);
    if(Math.max(ab,bc,ca)>15&&depth<15){
      if(ab>=bc&&ab>=ca){const m=mix(a,b,.5);ground(a,m,c,tint,depth+1);ground(m,b,c,tint,depth+1);}
      else if(bc>=ca){const m=mix(b,c,.5);ground(a,b,m,tint,depth+1);ground(a,m,c,tint,depth+1);}
      else{const m=mix(c,a,.5);ground(a,b,m,tint,depth+1);ground(m,b,c,tint,depth+1);}
      return;
    }
    if(!clear(x,z,2.6)||!clear(a[0],a[1])||!clear(b[0],b[1])||!clear(c[0],c[1]))return;
    tile(x,z).floor.face([toY(a,.022),toY(b,.022),toY(c,.022)],tint,[0,1,0]);
    turfTriangles++;
  };

  const link=(points:P2[],w:number,tint:Tint,sections:{a:P2;b:P2;w:number}[])=>{
    const lift=tint===paver?.063:.056;
    const edge=points.map((p,i)=>{
      const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)],dx=b[0]-a[0],dz=b[1]-a[1];
      const n=Math.hypot(dx,dz)||1;
      return [[p[0]-dz/n*w*.5,p[1]+dx/n*w*.5],[p[0]+dz/n*w*.5,p[1]-dx/n*w*.5]] as [P2,P2];
    });
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i],length=gap(a,b);
      if(length<.04)continue;
      const n=Math.ceil(length/4.2),[la,ra]=edge[i-1],[lb,rb]=edge[i];
      for(let j=0;j<n;j++){
        const t=j/n,u=(j+1)/n,mid=mix(a,b,(t+u)*.5),p=mix(a,b,t),q=mix(a,b,u);
        if(!clear(mid[0],mid[1],w*.64)||!clear(p[0],p[1],w*.52)||!clear(q[0],q[1],w*.52)
          ||blocks(mid[0],mid[1],w*.46,height(...mid)))continue;
        tile(...mid).floor.face([toY(mix(la,lb,t),lift),toY(mix(ra,rb,t),lift),
          toY(mix(ra,rb,u),lift),toY(mix(la,lb,u),lift)],tint,[0,1,0]);
        sections.push({a:p,b:q,w});
      }
    }
  };

  let parks=0,mappedPaths=0,paths=0,trees=0;

  const solid=(x:number,z:number,w:number,d:number,y:number,h:number,angle=0)=>{
    grid.add({x,z,hx:w*.5,hz:d*.5,y0:y,y1:y+h,angle});
  };
  const routes:ParkWalk[]=[];
  const visitedNames=new Set<string>();
  for(const [id,name,ar,kind,, ,outlines,lines] of baked?.parks??[]){
    const colour=TURF[Math.abs(id)%TURF.length],rings=outlines.map(p=>p.map(unpack)),sections:{a:P2;b:P2;w:number}[]=[];
    for(const [w,line] of lines){
      const before=sections.length,wide=Math.max(w/10,name?2.18:1.52);
      link(unpack(line),wide,w>29?paver:pathTone,sections);
      if(sections.length>before)mappedPaths++;
    }
    const turf=turfTriangles,plantCount=trees;
    for(const polygon of rings){
      const boundary=polygon[0],pts=polygon.flat();
      const [west,east]=[Math.min(...boundary.map(p=>p[0])),Math.max(...boundary.map(p=>p[0]))];
      const [north,south]=[Math.min(...boundary.map(p=>p[1])),Math.max(...boundary.map(p=>p[1]))];
      for(const [a,b,c] of ShapeUtils.triangulateShape(
        boundary.map(p=>new Vector2(...p)),polygon.slice(1).map(r=>r.map(p=>new Vector2(...p))),
      ))ground(pts[a],pts[b],pts[c],colour);
      const span=(east-west)*(south-north);
      if(span<88)continue;
      const cx=(west+east)*.5,cz=(north+south)*.5;
      if(!sections.length&&span>1370){
        const r=Math.min(41,(east-west)*.32,(south-north)*.32);
        const loop:P2[]=Array.from({length:21},(_,i)=>[cx+r*Math.cos(i*Math.PI/10),cz+r*.83*Math.sin(i*Math.PI/10)]);
        if(r>6&&loop.every(p=>inPolygon(p,polygon)))link(loop,name?2.35:1.8,running,sections);
      }
      const density=Math.max(name?8.6:10.25,Math.sqrt(span/(name?210:130)));
      const mask=sections.length>62?new Map<number,typeof sections>():undefined;
      if(mask)for(const seg of sections){
        for(let x=Math.floor((Math.min(seg.a[0],seg.b[0])-6)/15);x<=Math.floor((Math.max(seg.a[0],seg.b[0])+6)/15);x++)
          for(let z=Math.floor((Math.min(seg.a[1],seg.b[1])-6)/15);z<=Math.floor((Math.max(seg.a[1],seg.b[1])+6)/15);z++){
            const k=x*4096+z,l=mask.get(k);if(l)l.push(seg);else mask.set(k,[seg]);
          }
      }
      for(let x=west+density*.30,i=0;x<east;x+=density,i++){
        for(let z=north+density*.31,j=0;z<south;z+=density,j++){
          const px=x+(noise(i,j,id)-.50)*density*.61,pz=z+(noise(i,j,id+1)-.50)*density*.63,y=height(px,pz);
          if(noise(i,j,id+2)<(kind==="garden"?.18:.35)||!inPolygon([px,pz],polygon)||!clear(px,pz,2.75)||blocks(px,pz,1.05,y))continue;
          if((mask?.get(key(px,pz,15))??(mask?[]:sections)).some(s=>nearSegment(px,pz,...s.a,...s.b,s.w*.5+3.0)))continue;
          const size=.75+.49*noise(i,j,id+3),palm=noise(i,j,id+4)>(kind==="garden"?.37:.66);
          tile(px,pz).plants.push({x:px,y,z:pz,turn:noise(i,j,id+5)*Math.PI*2,size,palm});
          solid(px,pz,.43*size,.43*size,y,3*size);
          trees++;
        }
      }
    }
    if(turfTriangles>turf||trees>plantCount||sections.length)parks++;
    paths+=sections.length;
    if(!sections.length){
      if(id%23===0)await ctx.breathe();
      continue;
    }

    routes.push(...parkWalks(sections));
    const onPath=(x:number,z:number,pad:number)=>sections.some(q=>nearSegment(x,z,...q.a,...q.b,q.w*.5+pad));
    let run=name?26:17,count=0;
    for(const {a,b,w} of sections){
      const l=gap(a,b);
      run+=l;
      if(run<(name?48:66)||l<2)continue;
      run=0;
      const [x,z]=mix(a,b,.5),dx=(b[0]-a[0])/l,dz=(b[1]-a[1])/l;
      const side=count%2?1:-1,margin=w*.5+1.59,nx=side*dz,nz=-side*dx;
      const px=x+nx*margin,pz=z+nz*margin,y=height(px,pz);
      if(onPath(px,pz,1.15)||!rings.some(r=>inPolygon([px,pz],r))||!clear(px,pz,1.25)||blocks(px,pz,1.21,y))continue;
      const b0=tile(px,pz).details,angle=Math.atan2(-nx,-nz);
      promenadeBench(b0,px,pz,y,angle);
      solid(px,pz,2.06,.625,y,.891,angle);
      const lx=px+dx*1.80,lz=pz+dz*1.80,ly=height(lx,lz);
      if(!onPath(lx,lz,.4)&&clear(lx,lz,.62)&&!blocks(lx,lz,.34,ly)){
        b0.cylinder(lx,lz,.132,.075,ly,ly+2.977,bronze,9);
        b0.box(lx,lz,.276,.35,ly+2.97,ly+3.037,light);
        b0.box(lx,lz,.321,.403,ly+3.037,ly+3.113,bronze);
        solid(lx,lz,.31,.31,ly,3.13);
      }
      const hx=px+nx*1.43,hz=pz+nz*1.43,hy=height(hx,hz);
      if(count%2===0&&!onPath(hx,hz,1.42)&&clear(hx,hz,1.28)&&!blocks(hx,hz,1.26,hy)){
        clippedHedge(b0,hx,hz,hy,angle);
        solid(hx,hz,2.83,.81,hy,.98,angle);
      }
      if(++count>=(name?24:6))break;
    }
    if(name&&!visitedNames.has(name)){
      const ref=name==="Safa Park"?[safaVisit.x+7,safaVisit.z] as P2:null;
      const candidates=ref?[...sections].sort((a,b)=>gap(a.a,ref)-gap(b.a,ref)):sections;
      for(const {a,b,w} of candidates){
        const l=gap(a,b);
        if(l<1.9)continue;
        const [x,z]=mix(a,b,.49),dx=(b[0]-a[0])/l,dz=(b[1]-a[1])/l;
        const x0=x+dz*(w*.5+1.31),z0=z-dx*(w*.5+1.31),y=height(x0,z0);
        if(onPath(x0,z0,1.14)||!rings.some(r=>inPolygon([x0,z0],r))||!clear(x0,z0,1.3)||blocks(x0,z0,1.05,y))continue;
        let angle=Math.atan2(-dx,-dz);
        if(ref&&(x0-safaVisit.x)*dx+(z0-safaVisit.z)*dz<0)angle+=Math.PI;
        const t=tile(x0,z0),s=Math.sin(angle),c=Math.cos(angle),wide=Math.min(4.3,Math.max(2.35,name.length*.13)),d=t.details;
        d.box(x0,z0,wide+.14,.105,y+1.063,y+1.739,bronze,angle);
        for(const k of [-1,1]){
          d.box(x0+k*c*wide*.389,z0-k*s*wide*.389,.084,.092,y,y+1.70,bronze,angle);
          const m=k*wide*.389;solid(x0+c*m,z0-s*m,.12,.12,y,1.7,angle);
        }
        t.signs.push({x:x0+s*.058,z:z0+c*.058,y:y+1.099,w:wide,h:.594,en:name,ar,bg:"#23463c",angle});
        visitedNames.add(name);
        break;
      }
    }
    // Dense avenues follow long paths, with footway clearances measured
    // against both sides of crossing paths and the already placed furniture.
    let interval=5,planted=0;
    const safa=name==="Safa Park";
    for(const {a,b,w} of sections){
      const l=gap(a,b);
      interval+=l;
      if(interval<(safa?8:name?13:25)||l<.8)continue;
      interval=0;
      const dx=(b[0]-a[0])/l,dz=(b[1]-a[1])/l;
      const [x,z]=mix(a,b,.5);
      for(const side of [-1,1]){
        const seed=noise(x,z,side);
        if(!safa&&seed<.31)continue;
        const edge=w*.5+2.68+seed*.96;
        const px=x+dz*edge*side,pz=z-dx*edge*side,y=height(px,pz);
        if(!clear(px,pz,1.8)||blocks(px,pz,2.13,y)||!rings.some(r=>inPolygon([px,pz],r)))continue;
        if(onPath(px,pz,1.6))continue;
        const size=.9+.46*noise(px,pz,17);
        tile(px,pz).plants.push({x:px,y,z:pz,size,turn:seed*6.28,palm:side>0?seed>.47:seed>.75});
        solid(px,pz,.46*size,.46*size,y,4*size);
        trees++;planted++;
      }
      if(planted>(safa?500:name?148:22))break;
    }
    if(id%5<2)await ctx.breathe();
  }

  const low=ctx.quality==="low",rendered:{tile:Group;ground:Mesh;details:Mesh;sign:ReturnType<typeof venueSigns>;x:number;z:number}[]=[];
  for(const t of tiles.values()){
    const part=new Group(),ground=t.floor.mesh("Park lawns and mapped paths",material),details=t.details.mesh("Park seating and planting",material);
    const sign=venueSigns(t.signs,"Park name boards");
    for(const mesh of [ground,details]){mesh.matrixAutoUpdate=false;if(mesh.geometry.getAttribute("position").count)part.add(mesh);}

    if(sign)part.add(sign.mesh);
    group.add(part);rendered.push({tile:part,ground,details,sign,x:t.x,z:t.z});
    if(rendered.length%7===0)await ctx.breathe();
  }
  const canopy=await parkCanopy(ctx,[...tiles.values()]);
  group.add(canopy.group);
  const stats={parks,walks:routes.length,mappedPaths,pathSections:paths,trees,names:visitedNames.size,tiles:rendered.length};
  return {group,stats,routes,reflection:canopy.reflection,casters:canopy.casters,update(f:EarthFrame){
    canopy.update(f);
    const p=f.camera.position;
    for(const r of rendered){
      const dx=Math.max(0,Math.abs(p.x-r.x)-TILE*.50),dz=Math.max(0,Math.abs(p.z-r.z)-TILE*.50);
      const d=dx*dx+dz*dz+(p.y*.73)**2;
      r.tile.visible=d<(low?1350:2100)**2;
      if(!r.tile.visible)continue;
      r.details.visible=d<(low?176:280)**2;
      if(r.sign)r.sign.mesh.visible=d<260**2;
    }
  },dispose(){
    for(const {ground,details,sign} of rendered){
      ground.geometry.dispose();details.geometry.dispose();sign?.dispose();

    }
    canopy.dispose();material.dispose();group.removeFromParent();group.clear();
  }};
}
