import type {SolidGrid} from "../city/solids";
import {Batch,bright,ellipse,glass,limestone,silver,skin,teal,type P2} from "./landmarkKit";
import {solid} from "./landmarkBuildings";
import {lakeEdge,lakes} from "./lakes";

/** Waterfront promenades, sloping crown and twin curved glass shells of Almas. */
export function lakeTowers(b:Batch,near:Batch,grid:SolidGrid){
  const coping=skin(0xece2c6),granite=skin(0x7d8889),stone=skin(0xc4b9ad),iron=skin(0x465461,2);
  for(const {points} of lakes){
    for(let i=0;i<points.length;i++){
      const a=points[i],c=points[(i+1)%points.length];
      const dx=c[0]-a[0],dz=c[1]-a[1],len=Math.hypot(dx,dz),angle=-Math.atan2(dz,dx);
      const x=(c[0]+a[0])*.5,z=(c[1]+a[1])*.5;
      const sign=lakeEdge(x+dz/len,z-dx/len)<0?-1:1;
      const nx=sign*dz/len,nz=-sign*dx/len;
      b.box(x+nx*.9,z+nz*.9,len+.58,2.6,-5.3,6.08,granite,angle,coping);
      b.box(x+nx*3,z+nz*3,len+.7,5.1,5.91,6.05,stone,angle);
      near.box(x+nx*.45,z+nz*.45,len+.08,.11,7.02,7.11,iron,angle);
      for(let j=0;j<len;j+=2.6)near.cylinder(a[0]+dx*j/len+nx*.45,a[1]+dz*j/len+nz*.45,.055,.05,6,7.09,iron,5);
      solid(grid,x+nx*.45,z+nz*.45,len,.14,6,7.1,angle);
      if(i%2===0&&len>9&&lakeEdge(x+nx*5,z+nz*5)>3.8){
        near.palm(x+nx*5,z+nz*5,6,5.6+i%5,i);
        near.cylinder(x+nx*1.5,z+nz*1.5,.13,.09,6,6.8,iron,8);
        near.cylinder(x+nx*1.5,z+nz*1.5,.096,.096,6.8,6.98,bright,8);
      }
    }
  }
  const x=97.5,z=7251,base=ellipse(x,z,28,24,32);
  b.loft(base,base,6,13,teal,limestone);
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4;
    const point=(r:number,t:number):P2=>[x+r*Math.cos(a+t),z+r*Math.sin(a+t)];
    const fin=[point(18,-.45),point(31,0),point(18,.45)];
    b.loft(fin,fin,6,13.8,silver,limestone);
  }
  solid(grid,x,z,46,42,6,14);
  for(const side of [-1,1]){
    const q=x+side*5,plan=ellipse(q,z,12,16),h=side<0?298:330;
    const roof=ellipse(q,z,10.5,14);
    b.loft(plan,plan,13,h-32,side<0?glass:teal);
    b.loft(plan,roof,h-32,h,glass,silver);
    for(let k=0;k<32;k+=2){
      const [u,v]=plan[k],[a,d]=roof[k];
      near.beam([u,13,v],[u,h-32,v],.32,silver,5);
      near.beam([u,h-32,v],[a,h,d],.32,silver,5);
      b.beam([a,h,d],[q+side*7,h+16,z],.25,silver,4);
    }
    for(let y=21;y<h-32;y+=18.9)near.ring(q,z,12.22,16.22,.36,y,silver,32);
    solid(grid,q,z,20,28,13,h);
  }
  b.cylinder(x+12,z,1.3,.19,334,366,silver,8);
  b.cylinder(x+12,z,.24,.18,366,367,bright,6);
}
