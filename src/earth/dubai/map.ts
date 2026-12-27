import {paintHighways} from "./corridors";
import {lakes} from "./lakes";
import {connector,type Survey} from "./atlas";
import {forRoads} from "./city";
import {coastX,waterways} from "./layout";
import {islets,islandStrips,shorePoint} from "./landmarkIslands";
/** A map base in world metres, x to the right and z down. The caller adds labels and vehicle markers. */
export async function paintDubai(ctx:CanvasRenderingContext2D,survey?:Survey,breathe?:()=>Promise<void>){
  ctx.save();ctx.fillStyle="#123f4a";ctx.fillRect(-16000,-16000,32000,32000);
  ctx.fillStyle="#625f4e";ctx.beginPath();ctx.moveTo(16000,-16000);
  for(let z=-16000;z<=16000;z+=60)ctx.lineTo(coastX(z),z);
  ctx.lineTo(16000,16000);ctx.closePath();ctx.fill();
  ctx.strokeStyle="#123f4a";ctx.lineCap="round";
  for(const creek of waterways)for(let i=1;i<creek.length;i++){
    const a=creek[i-1],b=creek[i];ctx.lineWidth=a[2]+b[2];ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();
  }
  ctx.fillStyle="#123f4a";
  for(const {points} of lakes){
    ctx.beginPath();for(const p of points)ctx.lineTo(p[0],p[1]);ctx.closePath();ctx.fill();
  }
  ctx.fillStyle="#888069";for(const {path,top} of islandStrips){
    ctx.beginPath();for(let i=0;i<path.length;i++){const p=shorePoint(path,i,-1,true,top);if(!i)ctx.moveTo(p[0],p[2]);else ctx.lineTo(p[0],p[2]);}
    for(let i=path.length-1;i>=0;i--){const p=shorePoint(path,i,1,true,top);ctx.lineTo(p[0],p[2]);}ctx.closePath();ctx.fill();
  }
  for(const ring of islets){
    ctx.beginPath();for(const [x,z] of ring)ctx.lineTo(x,z);ctx.closePath();ctx.fill();
  }
  if(breathe)await survey?.drawAll(ctx,false,breathe);
  else survey?.draw(ctx);
  ctx.lineCap="butt";forRoads(r=>{if(survey&&!connector(r))return;ctx.strokeStyle=r.express?"#cca977":"#909182";ctx.lineWidth=r.express?29:10;ctx.beginPath();ctx.moveTo(r.ax,r.az);ctx.lineTo(r.bx,r.bz);ctx.stroke();});
  ctx.fillStyle="#74766b";ctx.fillRect(400,-6080,3800,1780);
  ctx.fillStyle="#b9b6a6";ctx.fillRect(670,-5234,3170,48);ctx.fillRect(510,-5526,3580,62);
  paintHighways(ctx);
  ctx.restore();
}
