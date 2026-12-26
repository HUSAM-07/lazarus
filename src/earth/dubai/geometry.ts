import {BufferGeometry, Float32BufferAttribute, Vector3} from "three";
export type P=[number,number,number];
export class Surface {
  pos:number[]=[];norm:number[]=[];uv:number[]=[];attr:number[]=[];index:number[]=[];
  plane(points:P[],kind:number,tone:number,seed:number,uv:number[],reverse=false){
    if(points.length<3)return;
    const a=points[0],b=points[1],c=points[2];
    const ax=b[0]-a[0],ay=b[1]-a[1],az=b[2]-a[2],bx=c[0]-a[0],by=c[1]-a[1],bz=c[2]-a[2];
    let nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx;const n=(reverse?-1:1)/Math.max(.0001,Math.hypot(nx,ny,nz));nx*=n;ny*=n;nz*=n;
    const start=this.pos.length/3;
    for(let i=0;i<points.length;i++){this.pos.push(...points[i]);this.norm.push(nx,ny,nz);this.uv.push(uv[i*2],uv[i*2+1]);this.attr.push(kind,tone,seed);}
    for(let i=1;i<points.length-1;i++)this.index.push(start,start+(reverse?i+1:i),start+(reverse?i:i+1));
  }
  quad(a:P,b:P,c:P,d:P,kind:number,tone:number,seed:number,w=1,h=1){this.plane([a,b,c,d],kind,tone,seed,[0,0,w,0,w,h,0,h]);}
  surface(x:number,z:number,w:number,d:number,y:number,kind:number,tone:number=0,seed=0){
    this.quad([x-w,y,z+d],[x+w,y,z+d],[x+w,y,z-d],[x-w,y,z-d],kind,tone,seed,w*2,d*2);
  }
  tower(cx:number,cz:number,rx:number,rz:number,y:number,top:number,sides:number,cut:number,scale:number,kind:number,tone:number,seed:number,angle=0,topAngle=angle,tilt=0){
    const base:P[]=[],roof:P[]=[];const c=Math.cos(angle),s=Math.sin(angle),ct=Math.cos(topAngle),st=Math.sin(topAngle);
    const p=(u:number,v:number,h:number,k:number):P=>[cx+(u*rx*c+v*rz*s)*k,h,cz+(-u*rx*s+v*rz*c)*k];
    const ring=sides===4?[[-1,1],[1,1],[1,-1],[-1,-1]]:sides===8?[[-1,1-cut],[-1+cut,1],[1-cut,1],[1,1-cut],[1,-1+cut],[1-cut,-1],[-1+cut,-1],[-1,-1+cut]]:Array.from({length:sides},(_,i)=>[Math.cos(-i*2*Math.PI/sides),Math.sin(-i*2*Math.PI/sides)]);
    for(const [u,v] of ring){base.push(p(u,v,y,1));roof.push([cx+(u*rx*ct+v*rz*st)*scale,top+u*tilt,cz+(-u*rx*st+v*rz*ct)*scale]);}
    for(let i=0;i<ring.length;i++){const j=(i+1)%ring.length,a=base[i],b=base[j];this.quad(a,b,roof[j],roof[i],kind,tone,seed,Math.hypot(b[0]-a[0],b[2]-a[2]),top-y);}
    this.plane(roof,6,tone,seed,roof.flatMap(p=>[p[0]-cx,p[2]-cz]));
  }
  geometry(){const g=new BufferGeometry();g.setAttribute("position",new Float32BufferAttribute(this.pos,3));g.setAttribute("normal",new Float32BufferAttribute(this.norm,3));g.setAttribute("uv",new Float32BufferAttribute(this.uv,2));g.setAttribute("dStyle",new Float32BufferAttribute(this.attr,3));g.setIndex(this.index);g.computeBoundingSphere();return g;}
}
export const UP=new Vector3(0,1,0);
