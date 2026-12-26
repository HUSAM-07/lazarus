import type {Metro} from "./metro";
import {DWELL,STOPS} from "./metroLine";
import {arrival} from "./metroSchedule";

export function routePanel(g:CanvasRenderingContext2D,size:number,metro:Metro){
  const s=metro.service,k=s.direction,at=metro.platform>=0?metro.platform:s.state.stop;
  const first=at>=0?at:s.state.next;
  const time=Math.max(0,Math.ceil(metro.aboard?arrival(first,k)-s.time:s.wait(first)));
  const dwell=at>=0&&s.state.stop===at?Math.ceil(DWELL-s.state.dwell):0;
  g.setTransform(2,0,0,2,0,0);g.fillStyle="#0a202d";g.fillRect(0,0,size,size);
  g.textAlign="left";g.textBaseline="middle";
  g.fillStyle="#ee5356";g.fillRect(10,10,11,11);
  g.font="bold 11px system-ui";g.fillStyle="#fff";g.fillText("RED LINE",28,16);
  g.fillStyle="#b9d5de";g.textAlign="right";g.fillText((metro.aboard?"To ":"For ")+STOPS[s.terminal].code,size-10,16);
  g.textAlign="left";g.fillStyle="#fff";g.font="600 12px system-ui";
  g.fillText(at===s.terminal?"Last stop":dwell>0?"Departs in "+dwell+" s":(at>=0?"Train in ":"Next stop in ")+time+" s",10,36);
  g.strokeStyle="#ee5356";g.lineWidth=3;g.beginPath();g.moveTo(16,59);g.lineTo(16,59+Math.min(4,Math.abs(first-s.terminal))*24);g.stroke();
  for(let j=0;j<5;j++){
    const id=first+j*k,a=STOPS[id];if(!a)break;
    const y=59+j*24,selected=metro.aboard&&id===metro.destination;
    g.fillStyle=selected?"#ffd28e":j?"#d3e5ed":"#fff";
    g.beginPath();g.arc(16,y,j?4:6,0,2*Math.PI);g.fill();
    if(j===0){g.fillStyle="#eb4044";g.beginPath();g.arc(16,y,3,0,2*Math.PI);g.fill();g.fillStyle="#fff";}
    g.font=j?"500 11px system-ui":"bold 11px system-ui";
    g.fillText(a.code+"  "+a.name,28,y,size-35);
  }
  const goal=STOPS[metro.aboard?metro.destination:s.terminal];
  return (metro.aboard?"T  ·  ":"To ")+goal.name;
}
