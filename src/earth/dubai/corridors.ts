import {CatmullRomCurve3,Vector3} from "three";
import routes from "./highways.json";

// Adapted from the same OSM extract and projection as the atlas. Anchor major
// junctions in local metres. The optional third number is lift above the road.
export type RouteID=keyof typeof routes;
export type Station={x:number;z:number;y:number;nx:number;nz:number;s:number};
export type Corridor={id:RouteID; lanes:number; width:number; path:Station[]; length:number};
type Segment={road:Corridor;a:Station;b:Station;inv:number};
const cells=new Map<number,Segment[]>();
const cell=(x:number,z:number)=>Math.floor(x/128)*4096+Math.floor(z/128);

function build(id:RouteID):Corridor {
  const controls=routes[id],last=controls.length-1;
  const curve=new CatmullRomCurve3(controls.map(([x,z])=>new Vector3(x,0,z)));
  const lanes=id==="E11"?6:id==="E311"?5:/^E\d+$/.test(id)?4:2;
  const road:Corridor={id,lanes,width:lanes*3.65+2.5,path:[],length:0};
  // Match the width, spacing and placement of paint and collision at seams.
  const base=6.42-Object.keys(routes).indexOf(id)*.019;
  for(let i=0;i<last;i++){
    const [x,z,h=0]=controls[i], [xx,zz,hh=0]=controls[i+1];
    const n=Math.max(4,Math.ceil(Math.hypot(x-xx,z-zz)/18));
    for(let j=0;j<n+Number(i===last-1);j++){
      const t=j/n,u=(i+t)/last,p=curve.getPoint(u),v=curve.getTangent(u);
      const a=road.path.at(-1),l=a?Math.hypot(p.x-a.x,p.z-a.z):0;
      const b={x:p.x,z:p.z,nx:-v.z,nz:v.x,y:base+h+(hh-h)*t*t*(3-2*t),s:road.length+=l};
      road.path.push(b);
      if(!a)continue;
      const seg={road,a,b,inv:1/(l*l)};
      for(let k=Math.floor((Math.min(a.x,b.x)-120)/128);k<=Math.floor((Math.max(a.x,b.x)+120)/128);k++)
        for(let m=Math.floor((Math.min(a.z,b.z)-120)/128);m<=Math.floor((Math.max(a.z,b.z)+120)/128);m++){
          const key=k*4096+m;
          let list=cells.get(key);if(!list)cells.set(key,list=[]);
          list.push(seg);
        }
    }
  }
  return road;
}
export const corridors=(Object.keys(routes) as RouteID[]).map(build);
export const highwayById=(id:RouteID)=>corridors.find(r=>r.id===id)!;
export function station(road:Corridor,s:number,offset=0){
  const path=road.path;
  let l=0,h=path.length-1;
  while(h>l+1){const m=(l+h)>>1;if(path[m].s>s)h=m;else l=m;}
  const a=path[l],b=path[h],u=Math.max(0,Math.min(1,(s-a.s)/(b.s-a.s)));
  const nx=a.nx+(b.nx-a.nx)*u,nz=a.nz+(b.nz-a.nz)*u;
  return {x:a.x+(b.x-a.x)*u+offset*nx,z:a.z+(b.z-a.z)*u+offset*nz,y:a.y+(b.y-a.y)*u,nx,nz,s};
}
export function closestStation(r:Corridor,x:number,z:number){
  let best=Infinity,p=r.path[0];
  for(const b of r.path){
    const d=(b.x-x)**2+(b.z-z)**2;if(d<best){best=d;p=b;}
  }
  return p;
}
function sample(x:number,z:number,maxY:number,pad:number,wantName=false){
  let best=-Infinity;
  for(const {road,a,b,inv} of cells.get(cell(x,z))??[]){
    const dx=b.x-a.x,dz=b.z-a.z,u=(x-a.x)*dx+(z-a.z)*dz,t=Math.min(1,Math.max(0,u*inv));
    if((a.x+t*dx-x)**2+(a.z+t*dz-z)**2>(road.width+pad)**2)continue;
    if(pad===0&&(u< -1&&!a.s || u*inv>1.001&&b.s===road.length))continue;
    const y=a.y+(b.y-a.y)*t;
    if(y<=maxY&&y>best){best=y;if(wantName)currentId=road.id;}
  }
  return best;
}
let currentId:RouteID|""="";
export function routeAt(x:number,z:number,y:number){
  currentId="";sample(x,z,y+1,0,true);return currentId as RouteID|"";
}
export function expressDeck(x:number,z:number,maxY:number){return sample(x,z,maxY,0);}
export function highwayClearance(x:number,z:number,pad:number){return sample(x,z,Infinity,pad+2)>0;}
export function paintHighways(ctx:CanvasRenderingContext2D,x=0,z=0,range=Infinity){
  ctx.save();ctx.lineJoin="round";ctx.strokeStyle="#ecc180";
  for(const r of corridors){
    ctx.beginPath();let joined=false;
    for(const b of r.path){
      if(Math.abs(x-b.x)>range+55||Math.abs(z-b.z)>range+55){joined=false;continue;}
      if(joined)ctx.lineTo(b.x,b.z);else ctx.moveTo(b.x,b.z);
      joined=true;
    }
    ctx.lineWidth=r.width*2;ctx.stroke();
    if(range<Infinity){ctx.lineWidth=2;ctx.strokeStyle="#907c61";ctx.stroke();ctx.strokeStyle="#ecc180";}
  }
  ctx.restore();
}
