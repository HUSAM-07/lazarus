import type {Surface} from "./geometry";
import type {Road} from "./city";
import {canalEdge} from "./layout";
import {COURTS} from "./sites";
import {BLOCK,ROW,protectedSite,roadHalf,rowHalf,streetX,streetZ} from "./layout";

/**
 * The ground of the city: carriageways meeting in junctions, and paved blocks standing a kerb higher.
 *
 * Roads, junctions and blocks share their edges and never overlap, so nothing on the ground competes for the same
 * pixel. Where a road cuts through (the boulevard round the fountain, the approaches) it is taken out of the paving.
 */
export const ROAD=6.02,PAVE=6.14,WALK=3.25;
/** Kinds of `cityMaterial`. */
const ASPHALT=7,PAVERS=8,GREEN=9,KERB=12,SLAB=13,PARK=14;
/** The round park at the foot of the Burj, inside its boulevard: laid a little under the promenade and the shops. */
export const GARDEN={r:293.6,y:6.1};
const RING=314.4;
type P2=[number,number];
interface Cut {q:P2[];x0:number;z0:number;x1:number;z1:number}
export interface Block {i:number;j:number;x0:number;z0:number;x1:number;z1:number;whole:boolean;/** Which of the roads round it are there: west, east, north, south. */sides:[boolean,boolean,boolean,boolean]}

const CORNER=5;
const cross=(a:P2,b:P2,p:P2)=>(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);
const mix=(a:P2,b:P2,t:number):P2=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
/** The part of a convex shape on one side of a line. */
function clip(shape:P2[],a:P2,b:P2,side:number):P2[]{
  const out:P2[]=[];
  for(let i=0;i<shape.length;i++){
    const p=shape[i],q=shape[(i+1)%shape.length],s=cross(a,b,p)*side,t=cross(a,b,q)*side;
    if(s>=0)out.push(p);
    if(s>0&&t<0||s<0&&t>0)out.push(mix(p,q,s/(s-t)));
  }
  return out;
}
function area(p:P2[]){let a=0;for(let i=0;i<p.length;i++){const q=p[(i+1)%p.length];a+=p[i][0]*q[1]-q[0]*p[i][1];}return a/2;}
/** Convex shapes less a convex shape, as convex pieces. All wind the same way (positive area). */
function subtract(shapes:P2[][],cut:P2[]){
  const out:P2[][]=[];
  for(const shape of shapes){
    let rest=shape;const pieces:P2[][]=[];
    for(let i=0;i<cut.length&&rest.length>2;i++){
      const a=cut[i],b=cut[(i+1)%cut.length],away=clip(rest,a,b,-1);
      if(away.length>2&&area(away)>.02)pieces.push(away);
      rest=clip(rest,a,b,1);
    }
    if(rest.length>2&&area(rest)>.02)out.push(...pieces);else out.push(shape);
  }
  return out;
}
/** The stretch of a→b inside a convex shape, as fractions of its length. */
function within(a:P2,b:P2,shape:P2[]):[number,number]|undefined{
  let lo=0,hi=1;
  for(let i=0;i<shape.length;i++){
    const s=cross(shape[i],shape[(i+1)%shape.length],a),t=cross(shape[i],shape[(i+1)%shape.length],b);
    if(s<=1e-6&&t<=1e-6)return;
    if(s<0)lo=Math.max(lo,s/(s-t));else if(t<0)hi=Math.min(hi,s/(s-t));
  }
  return hi-lo>1e-4?[lo,hi]:undefined;
}
const cutter=(q:P2[]):Cut=>{
  if(area(q)<0)q.reverse();
  const xs=q.map(p=>p[0]),zs=q.map(p=>p[1]);
  return {q,x0:Math.min(...xs),z0:Math.min(...zs),x1:Math.max(...xs),z1:Math.max(...zs)};
};
const CELL=90;
/** Things by the squares they reach into. */
class Cells<T extends {x0:number;z0:number;x1:number;z1:number}>{
  private cells=new Map<number,T[]>();
  add(t:T,pad=0){
    for(let i=Math.floor((t.x0-pad)/CELL);i<=Math.floor((t.x1+pad)/CELL);i++)for(let j=Math.floor((t.z0-pad)/CELL);j<=Math.floor((t.z1+pad)/CELL);j++){
      const k=i*4096+j;let list=this.cells.get(k);if(!list)this.cells.set(k,list=[]);list.push(t);
    }
  }
  at(x:number,z:number){return this.cells.get(Math.floor(x/CELL)*4096+Math.floor(z/CELL));}
  over(b:Cut){
    const out=new Set<T>();
    for(let i=Math.floor(b.x0/CELL);i<=Math.floor(b.x1/CELL);i++)for(let j=Math.floor(b.z0/CELL);j<=Math.floor(b.z1/CELL);j++)
      for(const t of this.cells.get(i*4096+j)??[])if(t.x0<b.x1&&t.x1>b.x0&&t.z0<b.z1&&t.z1>b.z0)out.add(t);
    return [...out];
  }
}
type Lane=Cut&{road:Road};

/** Avenue i's middle at z, on the straight between the streets either side of it. */
function avenue(i:number,j:number,z:number){
  const a=streetZ(j);return streetX(i,a)+(streetX(i,a+ROW)-streetX(i,a))*(z-a)/ROW;
}
const slant=(i:number,j:number)=>roadHalf(i)*Math.hypot(1,(streetX(i,streetZ(j+1))-streetX(i,streetZ(j)))/ROW);

export class Streets {
  readonly blocks:Block[]=[];
  private avenues=new Set<number>();private rows=new Set<number>();
  private slabs=new Set<number>();
  private lanes=new Cells<Lane>();
  private key=(i:number,j:number)=>(i+64)*1024+j+512;

  constructor(readonly roads:Road[]){
    for(const r of roads){
      if(r.bridge)continue;
      if(r.at)(r.at.row?this.rows:this.avenues).add(this.key(r.at.i,r.at.j));
      const dx=r.bx-r.ax,dz=r.bz-r.az,l=Math.hypot(dx,dz)||1,nx=-dz/l*r.wide,nz=dx/l*r.wide,ex=r.at?0:dx/l*.4,ez=r.at?0:dz/l*.4;
      const lane:Lane={...cutter([[r.ax-ex+nx,r.az-ez+nz],[r.bx+ex+nx,r.bz+ez+nz],[r.bx+ex-nx,r.bz+ez-nz],[r.ax-ex-nx,r.az-ez-nz]]),road:r};
      this.lanes.add(lane,WALK);
    }
    for(let j=-67;j<68;j++)for(let i=-9;i<=21;i++){
      const k=this.key(i,j),z0=streetZ(j),x0=streetX(i,z0+ROW/2);
      const sides:Block["sides"]=[this.avenues.has(k),this.avenues.has(this.key(i+1,j)),this.rows.has(k),this.rows.has(this.key(i,j+1))];
      // Round the park the grid breaks off: there the paving runs on to the boulevard.
      const round=[0,1].some(u=>[0,1].some(v=>Math.hypot(x0+BLOCK*u,z0+ROW*v)<RING+70));
      if(!sides.every(Boolean)&&!round)continue;
      let clear=true;
      for(let u=0;u<=4&&clear;u++)for(let v=0;v<=4;v++)if(canalEdge(x0+BLOCK*u/4,z0+ROW*v/4)<68||protectedSite(x0+BLOCK*u/4,z0+ROW*v/4)&&Math.hypot(x0+BLOCK*u/4,z0+ROW*v/4)>330)clear=false;
      if(!clear)continue;
      this.slabs.add(k);
      const box={x0:Math.min(streetX(i,z0),streetX(i,z0+ROW)),x1:Math.max(streetX(i+1,z0),streetX(i+1,z0+ROW)),z0,z1:z0+ROW};
      const whole=sides.every(Boolean)&&!this.lanes.over({...box,q:[]}).some(l=>!l.road.at);
      this.blocks.push({i,j,...box,whole,sides});
    }
  }
  paved(i:number,j:number){return this.slabs.has(this.key(i,j));}
  /** What lies on the bare ground here: asphalt, paving a kerb higher, or nothing (−∞). */
  level(x:number,z:number){
    if(x*x+z*z<GARDEN.r**2)return GARDEN.y;
    let top=-Infinity;
    for(const l of this.lanes.at(x,z)??[]){
      const r=l.road,dx=r.bx-r.ax,dz=r.bz-r.az,len=Math.hypot(dx,dz)||1,u=((x-r.ax)*dx+(z-r.az)*dz)/len;
      if(u<-.4||u>len+.4)continue;
      const d=Math.abs((x-r.ax)*dz-(z-r.az)*dx)/len;
      if(d<=r.wide)return ROAD;
      if(d<=r.wide+WALK)top=PAVE;
    }
    if(top>0)return top;
    const j=Math.floor((z-streetZ(0))/ROW),i=Math.floor((x-avenue(0,j,z))/BLOCK);
    return this.paved(i,j)?PAVE:-Infinity;
  }
  private outline({i,j,sides}:Block):P2[]{
    const [w,e,n,s]=this.margins({i,j,sides}),z0=streetZ(j)+n,z1=streetZ(j+1)-s,west=(z:number)=>avenue(i,j,z)+w,east=(z:number)=>avenue(i+1,j,z)-e;
    if(!sides.every(Boolean))return [[west(z0),z0],[east(z0),z0],[east(z1),z1],[west(z1),z1]];
    const p:P2[]=[];
    const turn=(x:(z:number)=>number,sx:number,z:number,sz:number,from:number)=>{
      for(let n=0;n<=2;n++){
        const a=(from?n:2-n)*Math.PI/4,zz=z+sz*CORNER*(1-Math.sin(a));
        p.push([x(zz)+sx*CORNER*(1-Math.cos(a)),zz]);
      }
    };
    turn(west,1,z0,1,1);turn(east,-1,z0,1,0);turn(east,-1,z1,-1,1);turn(west,1,z1,-1,0);
    return p;
  }
  private margins({i,j,sides}:Pick<Block,"i"|"j"|"sides">){return [slant(i,j),slant(i+1,j),rowHalf(j),rowHalf(j+1)].map((h,k)=>sides[k]?h:0);}
  /** Lay everything, each piece in the surface of the tile it lies in. */
  async lay(at:(x:number,z:number)=>Surface,breathe:()=>Promise<void>){
    const kerb=(a:P2,b:P2)=>{
      // Paving on the left of a→b, seen from above with x to the right and z up the page.
      const dx=b[0]-a[0],dz=b[1]-a[1],l=Math.hypot(dx,dz);if(l<.05)return;
      const nx=-dz/l*.26,nz=dx/l*.26,s=at((a[0]+b[0])/2,(a[1]+b[1])/2),y=PAVE+.012;
      s.quad([a[0],5.9,a[1]],[a[0],y,a[1]],[b[0],y,b[1]],[b[0],5.9,b[1]],KERB,.62,.2,y-5.9,l);
      s.quad([a[0],y,a[1]],[a[0]+nx,y,a[1]+nz],[b[0]+nx,y,b[1]+nz],[b[0],y,b[1]],KERB,.72,.2,.26,l);
    };
    /** A raised shape less whatever crosses it, with a kerb along every edge that is left. `bare`: cutters that need none. */
    const raise=(shape:P2[],cuts:Cut[],bare:Cut[],kind:number,tone:number,seed:number,uv:(p:P2)=>P2,sides?:Block["sides"])=>{
      let pieces=[shape];
      for(const c of cuts)pieces=subtract(pieces,c.q);
      for(const c of bare)pieces=subtract(pieces,c.q);
      const mid=shape.reduce((m,p)=>[m[0]+p[0]/shape.length,m[1]+p[1]/shape.length] as P2,[0,0] as P2),s=at(mid[0],mid[1]);
      for(const piece of pieces)s.plane(piece.map(([x,z])=>[x,PAVE,z]),kind,tone,seed,piece.flatMap(uv),true);
      const all=[...cuts,...bare];
      const edge=(a:P2,b:P2,skip?:Cut)=>{
        let left:[number,number][]=[[0,1]];
        for(const c of all){
          if(c===skip)continue;
          const gone=within(a,b,c.q);if(!gone)continue;
          left=left.flatMap(([u,v])=>gone[0]>=v||gone[1]<=u?[[u,v]]:[[u,gone[0]],[gone[1],v]].filter(([m,n])=>n-m>1e-4)) as [number,number][];
        }
        for(const [u,v] of left)kerb(mix(a,b,u),mix(a,b,v));
      };
      // A side without a road runs on into the next paving: no kerb.
      if(!sides||sides.every(Boolean))for(let i=0;i<shape.length;i++)edge(shape[i],shape[(i+1)%shape.length]);
      else [2,1,3,0].forEach((side,i)=>{if(sides[side])edge(shape[i],shape[(i+1)%4]);});
      for(const c of cuts)for(let i=0;i<c.q.length;i++){
        const a=c.q[(i+1)%c.q.length],b=c.q[i],part=within(a,b,shape);
        if(part)edge(mix(a,b,part[0]),mix(a,b,part[1]),c);
      }
    };
    // The shopping courts' driveways come in over the pavement.
    const drives=COURTS.map(c=>cutter([[c.x-14.5,c.z+21],[c.x+14.5,c.z+21],[c.x+14.5,c.z+29],[c.x-14.5,c.z+29]]));
    const slabCuts=new Map<number,Cut>();
    let n=0;
    const ring:P2[]=Array.from({length:65},(_,i)=>{const a=i*2*Math.PI/65;return [RING*Math.cos(a),RING*Math.sin(a)];}),park=cutter(ring);
    at(0,0).plane(ring.map(([x,z])=>[x*GARDEN.r/RING,GARDEN.y,z*GARDEN.r/RING]),PARK,.6,.3,ring.map(([x,z])=>[x,z]).flat(),true);
    for(const block of this.blocks){
      const {i,j}=block,shape=this.outline(block),me=cutter(shape),z0=streetZ(j);
      slabCuts.set(this.key(i,j),me);
      const cuts=this.lanes.over(me).filter(l=>!l.road.at);
      // The shader knows a block by metres from its middle and the half-widths of the roads round it.
      const [w,e,n_,s_]=this.margins(block).map(h=>Math.round(h*10)),tone=w*1000+e,seed=n_*1000+s_;
      const round=!block.whole&&me.x0<RING&&me.x1>-RING&&me.z0<RING&&me.z1>-RING;
      raise(me.q,cuts,round?[park]:[],SLAB,tone,seed,([x,z])=>[x-avenue(i,j,z)-BLOCK/2,z-z0-ROW/2],block.sides);
      if(++n%24===0)await breathe();
    }
    const slabs=new Cells<Cut&{k:number}>();
    for(const [k,c] of slabCuts)slabs.add({...c,k});
    for(const r of this.roads){
      if(r.bridge)continue;
      this.carriageway(r,at);
      const dx=r.bx-r.ax,dz=r.bz-r.az,l=Math.hypot(dx,dz);if(l<.5)continue;
      const nx=-dz/l,nz=dx/l;
      for(const side of [-1,1]){
        if(r.at&&this.paved(r.at.row||side>0?r.at.i-(r.at.row?0:1):r.at.i,r.at.row&&side<0?r.at.j-1:r.at.j))continue;
        const a=r.wide*side,b=(r.wide+WALK)*side;
        const me=cutter([[r.ax+nx*a,r.az+nz*a],[r.bx+nx*a,r.bz+nz*a],[r.bx+nx*b,r.bz+nz*b],[r.ax+nx*b,r.az+nz*b]]);
        raise(me.q,[...this.lanes.over(me).filter(o=>o.road!==r),...drives.filter(d=>d.x0<me.x1&&d.x1>me.x0&&d.z0<me.z1&&d.z1>me.z0)],slabs.over(me),PAVERS,.6,.4,([x,z])=>[x,z]);
      }
      if(++n%40===0)await breathe();
    }
  }
  /** One stretch of asphalt, from junction to junction. The shader paints it from its half-width, length and which ends meet a crossing. */
  private carriageway(r:Road,at:(x:number,z:number)=>Surface){
    const s=at((r.ax+r.bx)/2,(r.az+r.bz)/2);
    const put=(p:[P2,P2,P2,P2],y:number,seed:number,w:number,l:number)=>s.quad([p[0][0],y,p[0][1]],[p[1][0],y,p[1][1]],[p[2][0],y,p[2][1]],[p[3][0],y,p[3][1]],ASPHALT,r.wide,seed,w,l);
    if(!r.at){
      const dx=r.bx-r.ax,dz=r.bz-r.az,l=Math.hypot(dx,dz);if(l<.01)return;
      const nx=dz/l*r.wide,nz=-dx/l*r.wide;
      put([[r.ax+nx,r.az+nz],[r.ax-nx,r.az-nz],[r.bx-nx,r.bz-nz],[r.bx+nx,r.bz+nz]],ROAD+.004,Math.round(l*10),r.wide*2,l);
      return;
    }
    const {i,j,row}=r.at,has=(set:Set<number>,i:number,j:number)=>set.has(this.key(i,j));
    if(row){
      const crossed=(i:number)=>has(this.avenues,i,j)||has(this.avenues,i,j-1),h=r.wide,a=crossed(i),b=crossed(i+1);
      const z0=r.az-h,z1=r.az+h,w=(z:number)=>avenue(i,z<r.az?j-1:j,z)+(a?slant(i,z<r.az?j-1:j):0),e=(z:number)=>avenue(i+1,z<r.az?j-1:j,z)-(b?slant(i+1,z<r.az?j-1:j):0);
      const l=(e(z0)+e(z1)-w(z0)-w(z1))/2;
      put([[w(z0),z0],[w(z1),z1],[e(z1),z1],[e(z0),z0]],ROAD,Math.round(l*10)+(a?1e4:0)+(b?2e4:0),h*2,l);
      if(a)this.junction(i,j,s);
      if(b&&!has(this.rows,i+1,j))this.junction(i+1,j,s);
      return;
    }
    const crossed=(j:number)=>has(this.rows,i,j)||has(this.rows,i-1,j),a=crossed(j),b=crossed(j+1),h=slant(i,j);
    const z0=r.az+(a?rowHalf(j):0),z1=r.bz-(b?rowHalf(j+1):0),x0=avenue(i,j,z0),x1=avenue(i,j,z1);
    put([[x0+h,z0],[x0-h,z0],[x1-h,z1],[x1+h,z1]],ROAD,Math.round((z1-z0)*10)+(a?1e4:0)+(b?2e4:0),h*2,z1-z0);
    if(r.wide>9){
      // A planted strip keeps the two directions of a boulevard apart.
      const m=r.express?1.25:.85,from=z0+(a?9:2),to=z1-(b?9:2),y=PAVE+.02;
      const edge=(z:number,d:number)=>[avenue(i,j,z)+d,z] as P2;
      const step=(to-from)/Math.ceil((to-from)/50);
      for(let z=from;z<to-1;z+=step){
        const p=[edge(z,m),edge(z,-m),edge(z+step,-m),edge(z+step,m)];
        s.quad([p[0][0],y,p[0][1]],[p[1][0],y,p[1][1]],[p[2][0],y,p[2][1]],[p[3][0],y,p[3][1]],GREEN,.55,m*2,m*2,step);
        s.quad([p[1][0],5.95,p[1][1]],[p[2][0],5.95,p[2][1]],[p[2][0],y,p[2][1]],[p[1][0],y,p[1][1]],KERB,.72,.2,step,.2);
        s.quad([p[3][0],5.95,p[3][1]],[p[0][0],5.95,p[0][1]],[p[0][0],y,p[0][1]],[p[3][0],y,p[3][1]],KERB,.72,.2,step,.2);
      }
    }
  }
  /** The square where an avenue meets a street, and the asphalt under the blocks' rounded corners. */
  private junction(i:number,j:number,s:Surface){
    const z=streetZ(j),h=rowHalf(j),north=slant(i,j-1),south=slant(i,j),x=(zz:number)=>avenue(i,zz<z?j-1:j,zz);
    const flat=(a:P2,b:P2,c:P2,d:P2)=>s.quad([a[0],ROAD,a[1]],[b[0],ROAD,b[1]],[c[0],ROAD,c[1]],[d[0],ROAD,d[1]],ASPHALT,Math.max(roadHalf(i),h),0,2*north,2*h);
    flat([x(z-h)-north,z-h],[x(z)-north,z],[x(z)+north,z],[x(z-h)+north,z-h]);
    flat([x(z)-south,z],[x(z+h)-south,z+h],[x(z+h)+south,z+h],[x(z)+south,z]);
    for(const [di,dj] of [[-1,-1],[0,-1],[0,0],[-1,0]]){
      if(!this.paved(i+di,j+dj))continue;
      const sx=di?-1:1,sz=dj?-1:1,za=z+sz*h,zb=za+sz*CORNER,half=dj?north:south;
      const xa=avenue(i,j+dj,za)+sx*half,xb=avenue(i,j+dj,zb)+sx*half;
      const q:[P2,P2,P2]=[[xa,za],[xb,zb],[xa+sx*CORNER,za]];
      if(sx*sz<0)q.reverse();
      s.plane(q.map(([a,b])=>[a,ROAD,b]),ASPHALT,h,0,[0,0,CORNER,0,0,CORNER]);
    }
  }
}
