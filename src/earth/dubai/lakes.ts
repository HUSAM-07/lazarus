// Simplified OpenStreetMap shoreline rings. See /earth/dubai-atlas.txt.
import outlines from "./lakes.json";
export const lakes=Object.values(outlines).map(points=>{
  const x=points.map(p=>p[0]),z=points.map(p=>p[1]);
  return {points,x0:Math.min(...x),x1:Math.max(...x),z0:Math.min(...z),z1:Math.max(...z)};
});

/** Signed metres from the lake wall. Fast reject for the rest of the city. */
export function lakeEdge(x:number,z:number){
  if(x< -145||x>335||z<6230||z>7630)return Infinity;
  let best=Infinity;
  for(const {points,x0,x1,z0,z1} of lakes){
    if(x<x0-125||x>x1+125||z<z0-125||z>z1+125)continue;
    let inside=false;
    for(let i=0,j=points.length-1;i<points.length;j=i++){
      const a=points[j],b=points[i],dx=b[0]-a[0],dz=b[1]-a[1];
      if((a[1]>z)!==(b[1]>z) && x<a[0]+dx*(z-a[1])/dz)inside=!inside;
      const u=Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz)));
      best=Math.min(best,(x-a[0]-u*dx)**2+(z-a[1]-u*dz)**2);
    }
    if(inside)return -Math.sqrt(best);
  }
  return Math.sqrt(best);
}
