import { Vector3 } from "three";
import type { Ground } from "../ground";
import type { Rooftop } from "../square/rooftop";
import type { SolidBox, Solids } from "../types";

/** A local walking route. The normal case is one clear straight segment; a small lattice detours around fixtures. */
export class Footpaths {
  private nearby:SolidBox[]=[];
  constructor(private ground:Ground,private solids:Solids) {}
  streetY(x:number,z:number){return this.ground.height.heightAt(x,z)+.19;}
  route(from:Vector3,to:Vector3,roof?:Rooftop,aircraft?:SolidBox[]):Vector3[] {
    const length=Math.hypot(to.x-from.x,to.z-from.z);if(length<.02)return [to.clone()];
    const ux=(to.x-from.x)/length,uz=(to.z-from.z)/length, level=roof?.center.y;
    const across=roof?10:4.2, step=roof?.62:.84,extra=2.4;
    const mx=(from.x+to.x)/2,mz=(from.z+to.z)/2;
    const n=this.solids.query(mx,mz,length/2+across+extra,this.nearby);
    const lo=Math.min(from.y,to.y)-1, hi=Math.max(from.y,to.y)+2.5;
    const boxes=this.nearby.slice(0,n).concat(aircraft??[]).filter(b=>b.y1>lo+.22&&b.y0<hi)
      .map(b=>({b,c:Math.cos(b.angle),s:Math.sin(b.angle)}));
    const floor=(x:number,z:number)=>level??this.streetY(x,z);
    const open=(x:number,z:number)=>{
      if(roof&&!roof.roofFooting(x,z))return false;
      const y=floor(x,z);
      for(const {b,c,s} of boxes){
        if(b.y1<y+.22||b.y0>y+1.72)continue;
        const dx=x-b.x,dz=z-b.z;
        if(Math.abs(dx*c-dz*s)<b.hx+.25&&Math.abs(dx*s+dz*c)<b.hz+.25)return false;
      }
      return true;
    };
    const clear=(ax:number,az:number,bx:number,bz:number)=>{
      const steps=Math.max(1,Math.ceil(Math.hypot(ax-bx,az-bz)/.30));
      for(let i=1;i<=steps;i++){const f=i/steps;if(!open(ax+(bx-ax)*f,az+(bz-az)*f))return false;}
      return true;
    };
    const target=to.clone();target.y=floor(to.x,to.z);
    if(clear(from.x,from.z,to.x,to.z))return [target];
    const pad=Math.ceil(extra/step), half=Math.ceil(across/step), rows=half*2+1,cols=Math.ceil(length/step)+2*pad+1;
    const count=rows*cols,previous=new Int32Array(count).fill(-1), score=new Float32Array(count).fill(Infinity),available=new Int8Array(count);
    const gx=(q:number)=>{const d=((q%cols)-pad)*step,v=(Math.floor(q/cols)-half)*step;return from.x+ux*d-uz*v;};
    const gz=(q:number)=>{const d=((q%cols)-pad)*step,v=(Math.floor(q/cols)-half)*step;return from.z+uz*d+ux*v;};
    const gxz=(q:number)=>new Vector3(gx(q),floor(gx(q),gz(q)),gz(q));
    const valid=(q:number)=>{if(!available[q])available[q]=open(gx(q),gz(q))?1:-1;return available[q]>0;};
    const start=half*cols+pad, queue=[start],closed=new Uint8Array(count);
    const estimate=(q:number)=>Math.hypot(gx(q)-to.x,gz(q)-to.z);
    score[start]=0;previous[start]=start;
    // If a bin or a bench occupies the exact destination, the nearest reachable spot within one stride is valid.
    let end=-1,near=-1,nearDist=Infinity;
    while(queue.length){
      let best=0,min=Infinity;
      for(let i=0;i<queue.length;i++){const q=queue[i],s=score[q]+estimate(q);if(s<min){min=s;best=i;}}
      const q=queue[best];queue[best]=queue[queue.length-1];queue.pop();
      if(closed[q])continue;closed[q]=1;
      const d=estimate(q),x=gx(q),z=gz(q);
      if(d<nearDist){near=q;nearDist=d;}
      if(d<step*1.6&&clear(x,z,to.x,to.z)){end=q;break;}
      for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
        if(!i&&!j)continue;
        const col=q%cols+i,row=Math.floor(q/cols)+j;
        if(col<0||col>=cols||row<0||row>=rows)continue;
        const next=row*cols+col, cost=score[q]+(i&&j?1.4143:1)*step;
        if(closed[next]||cost>=score[next]-.001||!valid(next))continue;
        if(!clear(x,z,gx(next),gz(next)))continue;
        score[next]=cost;previous[next]=q;queue.push(next);
      }
    }
    if(end<0&&(roof||nearDist>1.55))return [];
    const path:Vector3[]=end>=0?[target]:[];
    for(let q=end>=0?end:near;q!==start&&q>=0;q=previous[q])path.unshift(gxz(q));
    // Keep only corners that actually separate two clear segments.
    const corners:Vector3[]=[];let last=from;
    for(let i=0;i<path.length;i++){
      let k=i;while(k+1<path.length&&clear(last.x,last.z,path[k+1].x,path[k+1].z))k++;
      last=path[k];corners.push(last);i=k;
    }
    return corners;
  }
}
