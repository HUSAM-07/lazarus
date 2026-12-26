import {forRoads} from "./city";
import {coastX,waterways} from "./layout";
import {islandStrips,shorePoint} from "./landmarkIslands";
/** A map base in world metres, x to the right and z down. The caller adds labels and vehicle markers. */
export function paintDubai(ctx:CanvasRenderingContext2D){
  ctx.save();ctx.fillStyle="#123f4a";ctx.fillRect(-12000,-12000,24000,24000);
  ctx.fillStyle="#625f4e";ctx.beginPath();ctx.moveTo(12000,-12000);
  for(let z=-12000;z<=12000;z+=60)ctx.lineTo(coastX(z),z);
  ctx.lineTo(12000,12000);ctx.closePath();ctx.fill();
  ctx.strokeStyle="#123f4a";ctx.lineCap="round";
  for(const creek of waterways)for(let i=1;i<creek.length;i++){
    const a=creek[i-1],b=creek[i];ctx.lineWidth=a[2]+b[2];ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();
  }
  ctx.fillStyle="#888069";for(const {path,top} of islandStrips){
    ctx.beginPath();for(let i=0;i<path.length;i++){const p=shorePoint(path,i,-1,true,top);if(!i)ctx.moveTo(p[0],p[2]);else ctx.lineTo(p[0],p[2]);}
    for(let i=path.length-1;i>=0;i--){const p=shorePoint(path,i,1,true,top);ctx.lineTo(p[0],p[2]);}ctx.closePath();ctx.fill();
  }
  ctx.lineCap="butt";forRoads(r=>{ctx.strokeStyle=r.express?"#cca977":"#909182";ctx.lineWidth=r.express?29:10;ctx.beginPath();ctx.moveTo(r.ax,r.az);ctx.lineTo(r.bx,r.bz);ctx.stroke();});
  ctx.fillStyle="#74766b";ctx.fillRect(400,-5700,3800,1400);
  ctx.fillStyle="#b9b6a6";ctx.fillRect(670,-5234,3170,48);
  ctx.restore();
}
