import {marinaSkylineReserve} from "./marinaSites";
import {Group, Mesh, type Material,type Vector3} from "three";
import type {EarthCtx,SolidBox,Solids} from "../types";
import {commuteClearance} from "./commuteSites";
import {railClearance} from "./metroLine";
import {highwayClearance} from "./corridors";
import {lakeEdge} from "./lakes";
import {connector,handcrafted,type Survey} from "./atlas";
import type {Address} from "./shops";
import {Surface} from "./geometry";
import {Streets} from "./streets";
import {BLOCK,ROW,canalEdge,airportSite,bend,highway,mainlandHeight,noise,protectedSite,roadHalf,rowHalf,shoreDistance,streetX,streetZ,urban} from "./layout";

export class CitySolids implements Solids{
  constructor(private base?:CitySolids){}
  private byCell=new Map<number,SolidBox[]>();private all:SolidBox[]=[];
  add(box:SolidBox){
    const key=(Math.floor(box.x/180)+2048)*4096+Math.floor(box.z/180)+2048;
    let list=this.byCell.get(key);if(!list)this.byCell.set(key,list=[]);list.push(box);this.all.push(box);
  }
  query(x:number,z:number,r:number,out:SolidBox[]):number{
    let count=this.base?.query(x,z,r,out)??0;const pad=r+96;
    if(r>1900){for(const b of this.all){if(Math.abs(b.x-x)<pad&&Math.abs(b.z-z)<pad)out[count++]=b;}return count;}
    for(let i=Math.floor((x-pad)/180);i<=Math.floor((x+pad)/180);i++)for(let j=Math.floor((z-pad)/180);j<=Math.floor((z+pad)/180);j++){
      const list=this.byCell.get((i+2048)*4096+j+2048);if(!list)continue;
      for(const b of list)if(Math.abs(b.x-x)<r+b.hx+b.hz&&Math.abs(b.z-z)<r+b.hx+b.hz)out[count++]=b;
    }
    return count;
  }
}
export interface Road {ax:number;az:number;bx:number;bz:number;wide:number;express:boolean;bridge?:boolean;/** Its place in the street grid: from (i, j) along the avenue, or along the row. */at?:{i:number;j:number;row:boolean};}
export interface District {group:Group;reflection:Group;roads:Road[];addresses:Address[];casters:Mesh[];streets:Streets;replaceSurvey(next:Survey,fronts:Address[]):void;update(camera:Vector3):void;}
const reservedAccess=(x:number,z:number)=>z>=-4330&&z<=-4120&&Math.abs(x-2355)<47||
  x< -1190&&((x> -1490&&Math.abs(z-2770)<53)||(x> -1380&&Math.abs(z-4700)<53));
function roadAllowed(x:number,z:number){
  return lakeEdge(x,z)>15&&!airportSite(x,z,0)&&Math.hypot(x,z)>288&&Math.hypot(x-810,z+2320)>69&&
    mainlandHeight(x,z)<6.35&&(urban(x,z) ||
      // Street 45 has a level bank just inside the procedural building setback.
      (z===streetZ(45) && x===streetX(-2,z) && shoreDistance(x,z)>60));
}
export function forRoads(visit:(road:Road)=>void){
  const add=(ax:number,az:number,bx:number,bz:number,wide:number,express:boolean,force=false,bridge=false,at?:Road["at"])=>{
    if(!force&&(!roadAllowed((ax+bx)/2,(az+bz)/2)||!roadAllowed(ax,az)||!roadAllowed(bx,bz)))return;
    if(at && Math.min(canalEdge(ax,az),canalEdge(bx,bz),canalEdge((ax+bx)/2,(az+bz)/2))<74)bridge=true;
    visit({ax,az,bx,bz,wide,express,bridge,at});
  };
  for(let j=-67;j<68;j++){
    const z=streetZ(j),next=streetZ(j+1);
    for(let i=-9;i<=21;i++){
      add(streetX(i,z),z,streetX(i,next),next,roadHalf(i),highway(i),false,false,{i,j,row:false});
      add(streetX(i,z),z,streetX(i+1,z),z,rowHalf(j),false,false,false,{i,j,row:true});
    }
  }
  // Bend onto Al Khail from the airport service road. Measured terminal entrance faces south.
  const z=streetZ(-26),x=streetX(14,z);
  add(2355,-4301,2355,z,12,false,true);
  add(2355,z,x,z,9,false,true);
  // The hotel bridge and Palm trunk meet the mainland coastal avenue, without a sandy gap.
  for(const [x,z] of [[-1455,2770],[-1362,4700]])add(x,z,streetX(-7,z),z,8.5,false,true);
  // Two road bridges join the Marina banks; the northern arterial crosses Dubai Creek.
  for(const j of [41,49]){
    const z=streetZ(j);add(streetX(-8,z),z,streetX(-2,z),z,8.6,false,true,true);
  }
  const north=streetZ(-51),south=streetZ(-44);
  add(streetX(-3,north),north,streetX(-3,south),south,10.4,false,true,true);
  // A continuous perimeter boulevard and four approaches to the fountain district.
  const ring=304;
  for(let i=0;i<65;i++){const a=i*2*Math.PI/65,b=(i+1)*2*Math.PI/65;
    add(ring*Math.cos(a),ring*Math.sin(a),ring*Math.cos(b),ring*Math.sin(b),7.3,false,true);}
  for(const [x0,z0,x1,z1] of [[streetX(-2,streetZ(0)),streetZ(0),-298,-60],[streetX(2,streetZ(-2)),streetZ(-2),186,-240],
    [streetX(2,streetZ(2)),streetZ(2),239,188],[streetX(-1,streetZ(2)),streetZ(2),-226,202]])add(x0,z0,x1,z1,8,false,true);
}
function strip(out:Surface,road:Road,half:number,y:number,style:number,t:number){
  const {ax,az,bx,bz}=road,dx=bx-ax,dz=bz-az,len=Math.hypot(dx,dz);
  if(len<.01)return;
  const nx=dz/len*half,nz=-dx/len*half;
  // Across the lanes first (U), then along traffic (V).
  out.quad([ax+nx,y,az+nz],[ax-nx,y,az-nz],[bx-nx,y,bz-nz],[bx+nx,y,bz+nz],style,t,style===7?Math.round(len*10):.31,half*2,len);
}
function towerHeight(x:number,z:number,r:number){
  const downtown=Math.exp(-((x+80)**2/750**2+z*z/1550**2));
  const corridor=Math.exp(-((x-streetX(-2,z))**2/390**2+((z+400)/5300)**2));
  const marina=Math.exp(-((x+700)**2/490**2+((z-7070)/1090)**2));
  const deira=Math.exp(-((x-10)**2/1020**2+((z+5800)/1500)**2));
  return 8+18*r+(328*downtown+209*marina+95*corridor+62*deira)*(.12+.88*r*r);
}
export async function buildDistrict(ctx:EarthCtx,mat:Material,solids:CitySolids,survey?:Survey,plots=solids):Promise<District>{
  const group=new Group(),reflection=new Group(),roads:Road[]=[],addresses:Address[]=[],casters:Mesh[]=[];
  group.name="Dubai districts";reflection.name="Dubai skyline facing the Gulf";
  const levels:{close?:Mesh;far?:Mesh;paving?:Mesh;x:number;z:number}[]=[];
  const tiles=new Map<number,{walls:Surface;far:Surface;roads:Surface}>();
  const tile=(x:number,z:number)=>{
    const k=(Math.floor(x/950)+20)*256+Math.floor(z/950)+100;
    let t=tiles.get(k);if(!t){t={walls:new Surface(),far:new Surface(),roads:new Surface()};tiles.set(k,t);}return t;
  };
  forRoads(r=>{if(!survey||connector(r))roads.push(r);});
  const streets=new Streets(roads);
  await streets.lay((x,z)=>tile(x,z).roads,ctx.breathe);
  for(const r of roads){
    const t=tile((r.ax+r.bx)/2,(r.az+r.bz)/2).roads;
    if(r.bridge){
      strip(t,r,r.wide+3.25,6.15,8,.60);strip(t,r,r.wide,6.17,7,r.wide);
      const dx=r.bx-r.ax,dz=r.bz-r.az,len=Math.hypot(dx,dz),fx=dx/len,fz=dz/len,angle=Math.atan2(fx,fz);
      const n=Math.ceil(len/24),half=len/n*.5;
      for(let i=0;i<n;i++){
        const u=(i+.5)/n,xx=r.ax+u*dx,zz=r.az+u*dz;if(shoreDistance(xx,zz)>78)continue;
        solids.add({x:xx,z:zz,hx:r.wide+3.25,hz:half,angle,y0:4.8,y1:6.17});
        t.tower(xx,zz,r.wide+3.25,half,4.8,6.10,4,0,1,6,.34,.26,angle);
        for(const side of [-1,1]){
          const x=xx+fz*side*(r.wide+3.04),z=zz-fx*side*(r.wide+3.04);
          t.tower(x,z,.16,half,6.16,6.61,4,0,1,6,.54,.21,angle);
          t.tower(x,z,.068,half,7.08,7.18,4,0,1,11,.34,.21,angle);
          solids.add({x,z,hx:.17,hz:half,angle,y0:6.16,y1:7.15});
        }
        if(i%3===0&&shoreDistance(xx,zz)<0){
          t.tower(xx,zz,1.7,2,-9,4.82,8,.4,1,6,.35,.65,angle);
          solids.add({x:xx,z:zz,hx:1.7,hz:2,angle,y0:-9,y1:4.82});
        }
      }
    }
  }
  let buildings=0;
  for(let j=-66;j<67;j++){
    for(let i=-9;i<21;i++){
      const paved=streets.paved(i,j),z0=streetZ(j),cx=streetX(i,z0+ROW/2)+BLOCK/2,cz=z0+ROW/2;
      const belt=Math.exp(-(((cx+260)/750)**2+((cz-500)/3400)**2));
      const splits=noise(i,j,1)<.36&&belt<.6?1:2,rows=noise(i,j,12)<.45&&belt<.55?1:2;
      const wLand=BLOCK-roadHalf(i)-roadHalf(i+1)-13,dLand=ROW-rowHalf(j)-rowHalf(j+1)-13;
      for(let ix=0;ix<splits;ix++)for(let iz=0;iz<rows;iz++){
        const n=ix*2+iz+1,r=(k:number)=>noise(i*4+ix,j*3+iz,k),x=cx+((ix+.5)/splits-.5)*wLand+(r(16)-.5)*5,z=cz+((iz+.5)/rows-.5)*dLand+(r(18)-.5)*5;
        if(survey&&!handcrafted(x,z))continue;
        const setback=Math.hypot(wLand/splits,dLand/rows)*.5;
        if(marinaSkylineReserve(x,z,setback)||highwayClearance(x,z,setback)||railClearance(x,z,setback)||commuteClearance(x,z,setback)||!urban(x,z)||protectedSite(x,z,38)||canalEdge(x,z)<115||reservedAccess(x,z)||mainlandHeight(x,z)>6.3||shoreDistance(x,z)<64)continue;
        const ground=tile(x,z),g=ground.walls,sw=wLand/splits*.5,sd=dLand/rows*.5;
        if(r(2)<.14){
          if(!paved)g.surface(x,z,sw*.95,sd*.95,6.12,8,.62,r(11));
          g.surface(x,z,sw*.84,sd*.81,6.185,9,.4+.5*r(20));
          g.surface(x,z,1.24,sd*.83,6.205,8,.68);
          g.surface(x,z,sw*.89,1.28,6.21,8,.59);
          for(const side of [-1,1])g.tower(x+side*sw*.43,z-sd*.45,2.5,2.5,6.18,6.46,8,.42,1,10,.81,.64);
          continue;
        }
        buildings++;
        const h=towerHeight(x,z,r(3)),hi=h>61,rx=Math.max(7,sw*(.45+r(4)*.44)),rz=Math.max(7,sd*(.46+r(5)*.39));
        const tone=r(7),seed=r(8),sides=hi?(r(9)<.22?14:r(11)<.88?8:4):r(27)<.2?8:4;
        const thick=hi?4.1+r(22)*8:0,angle=(bend(z+1)-bend(z))*(r(15)>.3?1:0);
        if(hi){
          g.tower(x,z,rx+3,rz+3,6.10,6+thick,8,.09,1,4.8,.58,seed,angle);
          solids.add({x,z,hx:rx+3,hz:rz+3,angle,y0:6,y1:6+thick});
        }
        // Outside the paved blocks a street-level base closes the sandy gaps around developed plots. Palms and shops sit on the same paving.
        if(!paved)ground.roads.surface(x,z,sw*.992,sd*.991,6.068,8,.30+.32*tone,seed);
        if(rx>8&&rz>8){
          const face=r(22)<.5?(ix===0?-Math.PI/2:Math.PI/2):(iz===0?Math.PI:0),a=angle+face;
          const radius=Math.abs(Math.sin(face))>.5?rx:rz,span=Math.abs(Math.sin(face))>.5?rz:rx;
          const px=x+Math.sin(a)*(radius+(hi?3:0)+.30),pz=z+Math.cos(a)*(radius+(hi?3:0)+.30);
          for(let side=-1;side<=1;side+=2)addresses.push({x:px+Math.cos(a)*span*.37*side,z:pz-Math.sin(a)*span*.37*side,angle:a,width:span,store:Math.floor(r(72+side)*8)});
        }
        const kind=hi?(r(65)<.21?3:Math.floor(3*r(31))):r(29)<.4?3:r(30)<.5?4:5;
        const start=6+thick,end=6+h,cut=.12+r(36)*.37;
        const twist=hi&&h>95&&r(59)<.12?(r(62)-.48)*1.6:0;
        const steps=twist?8:hi&&h>100&&r(32)>.24?2+Number(h>180&&r(14)<.68):1;
        for(let k=0;k<steps;k++){
          const f=k/steps,v=(k+1)/steps,sh=1-(twist?.09:.34)*f,slide=r(33)<.48?.10:0;
          const px=x+rx*f*slide,pz=z-rz*f*slide;
          const a=start+(end-start)*f,b=start+(end-start)*v;
          g.tower(px,pz,rx*sh,rz*sh,a,b,sides,cut,hi&&sides>4?.96:1,kind,tone,seed,angle+twist*f,angle+twist*v);
          solids.add({x:px,z:pz,hx:rx*sh,hz:rz*sh,angle:angle+twist*(f+v)*.5,y0:a,y1:b});
        }
        ground.far.tower(x,z,rx,rz,6,end,4,0,hi?.87:1,kind,tone,seed,angle);
        if(hi&&!twist&&(kind===3||r(67)<.18)){
          for(let k=1;k<=5;k++){
            const f=k/6,sh=(1-.34*Math.floor(f*steps)/steps)*1.032,y=start+(end-start)*f;
            g.tower(x,z,rx*sh,rz*sh,y,y+.84,sides,cut,1,6,tone,seed,angle);
          }
        }
        const topScale=hi?.42:.27;
        const crown=end+(hi?2+h*.056:1.35+r(19)*2.7);
        g.tower(x+rx*.12,z-rz*.08,rx*topScale,rz*topScale,end,crown,hi?sides:4,cut,.90,hi?1:11,tone*.8,seed,angle+twist,angle+twist,hi&&r(63)<.32?(crown-end)*.82:0);
        solids.add({x:x+rx*.12,z:z-rz*.08,hx:rx*topScale,hz:rz*topScale,angle,y0:end,y1:crown});
        if(hi&&h>160&&r(41)>.62)g.tower(x,z,2.15,2.15,end,end+h*.14,8,.43,.14,6,.60,.3,angle);
        // Ground level colonnades, canvas shop shades and plinths under the more prominent façades.
        if(hi&&h>90&&n%2===1)for(const s of [-1,1])g.tower(x+s*(rx+.92),z,1.7,rz*.78,9.6,9.96,4,0,1,12,.61,seed);
      }
    }
    if(j%3===0) {
      await finishRows(streetZ(j+1));
      await ctx.breathe();
    }
  }
  await finishRows(Infinity);
  const localAddresses=addresses.length,localCasters=casters.length;
  if(survey){
    await survey.build(ctx,mat,plots,roads,addresses);
    group.add(survey.group);reflection.add(survey.reflection);casters.push(...survey.casters);
  }

  // Plots arrive in increasing street order. Once a tile is complete its
  // scratch arrays can be released before building the next neighbourhood.
  async function finishRows(beforeZ:number){
    for(const [k,t] of tiles){
      if((k%256-99)*950>beforeZ)continue;
      const cell={x:(Math.floor(k/256)-20+.5)*950,z:(k%256-100+.5)*950} as typeof levels[number];
      if(t.walls.pos.length){
        cell.close=new Mesh(t.walls.geometry(),mat);cell.close.name="Dubai façades "+k;group.add(cell.close);casters.push(cell.close);
        if(t.far.pos.length){cell.far=new Mesh(t.far.geometry(),mat);cell.far.name="Dubai distant skyline";group.add(cell.far);
          reflection.add(new Mesh(cell.far.geometry,mat));}
      }
      if(t.roads.pos.length){cell.paving=new Mesh(t.roads.geometry(),mat);cell.paving.name="Dubai streets";group.add(cell.paving);}
      levels.push(cell);
      tiles.delete(k);
      await ctx.breathe();
    }
  }
  let lastX=Infinity,lastZ=Infinity,lastY=Infinity;
  function update(p:Vector3){
    if((lastX-p.x)**2+(lastZ-p.z)**2+(lastY-p.y)**2<38**2)return survey?.streamStep();
    lastX=p.x;lastZ=p.z;lastY=p.y;
    // On foot keep the skyline silhouettes, reserving shop-height detail
    // for districts close enough to see. Restore the wider ring on climb.
    survey?.update(p,ctx.quality==="low");
    const ground=1-Math.min(1,Math.max(0,(p.y-18)/170));
    const marina=p.y<50&&p.z>6100&&p.z<8030&&p.x<0&&p.x> -1410;
    const near=(ctx.quality==="low"?2200:3100)-ground*(ctx.quality==="low"?570:900);
    for(const t of levels){
      const d=(t.x-p.x)**2+(t.z-p.z)**2+(p.y*.65)**2;
      if(t.close)t.close.visible=!t.far||d<near*near;
      if(t.far)t.far.visible=d>=near*near&&d<16500**2;
      if(t.paving)t.paving.visible=d<(marina?2100:15500)**2;
    }
  }
  function counts(){
    group.userData.buildings=buildings+(survey?.group.userData.houses??0);
    group.userData.roadSegments=roads.length+(survey?.group.userData.roads??0);
    group.userData.shopfronts=addresses.length;
  }
  function replaceSurvey(next:Survey,fronts:Address[]){
    survey?.group.removeFromParent();
    survey?.reflection.removeFromParent();
    survey=next;
    group.add(next.group);reflection.add(next.reflection);
    casters.length=localCasters;casters.push(...next.casters);
    addresses.length=localAddresses;
    for(const address of fronts)addresses.push(address);
    lastX=Infinity;
    counts();
  }
  counts();
  return {group,reflection,roads,addresses,casters,streets,update,replaceSurvey};
}
