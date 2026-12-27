import {quayHeight} from "./marinaLayout";
import {lakeEdge} from "./lakes";
import {DESERT_ROAD_END,easternHeight} from "./desertHeight";
// The game's coastal corridor. Coordinates are metres in the city's local landing frame.
export const BLOCK=174,ROW=158;
export const clamp=(v:number,a=0,b=1)=>Math.max(a,Math.min(b,v));
export function noise(a:number,b:number,c=0){let n=Math.imul(a+1349,1664525)^Math.imul(b+9287,1013904223)^Math.imul(c+37,1597334677);n=Math.imul(n^(n>>>15),2246822507);return ((n^(n>>>13))>>>0)/4294967296;}
export const coastX=(z:number)=>-1540+91*Math.sin((z-4300)/1350)+51*Math.sin((z-4400)/560)+16*Math.sin(z/242);
export const bend=(z:number)=>93*Math.sin(z/1600)+31*Math.sin(z/870);
export const streetX=(i:number,z:number)=>i*BLOCK-80+bend(z);
export const streetZ=(j:number)=>j*ROW-67;
export const highway=(i:number)=>i===-2||i===12;
export const roadHalf=(i:number)=>highway(i)?16.3:i%4===0?9.5:6.6;
export const rowHalf=(j:number)=>j%5===0?8.4:5.6;
export const airportSite=(x:number,z:number,pad=0)=>Math.abs(x-2300)<1900+pad&&Math.abs(z+5190)<890+pad;
export function protectedSite(x:number,z:number,pad=0){
  return lakeEdge(x,z)<6+pad||Math.hypot(x-97.5,z-7251)<38+pad||airportSite(x,z,pad)||Math.abs(x+286)<72+pad&&Math.abs(z+7105)<62+pad||Math.hypot(x,z)<290+pad||Math.hypot(x-810,z+2320)<110+pad||
    (Math.abs(x+398)<70+pad && Math.abs(z-6964)<70+pad)||Math.abs(x+1520)<125+pad&&Math.abs(z-2770)<85+pad||
    Math.abs(x+1525)<90+pad&&Math.abs(z-4700)<85+pad;
}
const creek=[[-1850,-7750,160],[-1140,-7750,145],[-460,-7480,155],[180,-7210,150],[1100,-7050,190],[2100,-7180,190],[3350,-7100,310],[4350,-6470,330],[4790,-5190,270],[4770,-3500,130],[4230,-2600,115],[3800,-2060,66]];
const marina=[[-1740,5890,92],[-1320,6020,86],[-1030,6160,87],[-830,6410,83],[-690,6740,82],[-620,7210,95],[-670,7580,100],[-830,7870,83],[-1180,8020,80],[-1650,8230,90]];
// Dubai Water Canal / Business Bay. The run inland follows the mapped
// banks before joining the compressed Ras Al Khor end of the game creek.
const canal=[[-1840,986,77],[-1150,902,58],[-550,884,56],[-270,766,54],[108,690,52],
  [360,528,61],[512,352,56],[763,252,64],[864,92,65],[791,-115,56],[935,-437,64],
  [1321,-734,85],[1436,-1055,107],[1554,-1412,72],[1660,-1665,79],[2190,-2020,131],
  [2640,-1790,250],[3060,-1800,350],[3470,-2010,242],[3840,-2063,88]];
export const waterways=[creek,marina,canal];
function ribbon(x:number,z:number,nodes:number[][]){
  let d=Infinity;
  for(let i=1;i<nodes.length;i++){
    const a=nodes[i-1],b=nodes[i],dx=b[0]-a[0],dz=b[1]-a[1];
    const u=clamp(((x-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz));
    const px=x-a[0]-dx*u,pz=z-a[1]-dz*u;
    d=Math.min(d,Math.sqrt(px*px+pz*pz)-(a[2]+u*(b[2]-a[2])));
  }
  return d;
}
export function canalEdge(x:number,z:number){
  return z<1360&&z> -2640&&x<4170?ribbon(x,z,canal):Infinity;
}
function originalShore(x:number,z:number) {
  let d=x-coastX(z);
  if(z>-8240&&z< -1870&&x<5310)d=Math.min(d,ribbon(x,z,creek));
  if(z>5530&&z<8530&&x< -310)d=Math.min(d,ribbon(x,z,marina));
  return d;
}
export function shoreDistance(x:number,z:number){return Math.min(originalShore(x,z),canalEdge(x,z));}
export function mainlandHeight(x:number,z:number) {
  const quay=quayHeight(x,z);
  if(quay>-Infinity)return quay;
  const lake=lakeEdge(x,z);
  if(lake<3)return Math.max(-5,lake*2);
  const d=shoreDistance(x,z);
  if(d<65)return Math.max(-32,Math.min(6,d*.112));
  if(airportSite(x,z,65))return 6;
  const inland=x>DESERT_ROAD_END?easternHeight(x,z):6;
  const ridge=clamp((Math.abs(z)-15300)/4500);
  if(!ridge)return inland;
  const wave=.5+.5*Math.sin(x*.0049+z*.0012+1.8*Math.sin(z*.0028)+.7*Math.sin(x*.0022-z*.001));
  const dunes=(10+59*wave**2.5+44*(.5+.5*Math.sin((x+z*.38)*.0012))**3)*ridge*ridge;
  return Math.max(inland,6+dunes);
}
export function urban(x:number,z:number) {
  return x<3950+270*Math.sin(z/1600)&&Math.abs(z)<11000+930*Math.sin(x/810) && originalShore(x,z)>70;
}
