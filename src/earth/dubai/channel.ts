import {LAUNCH_DOCKS,MARINA_EXIT} from "./launchDocks";

type Point={x:number;z:number};
const [marina,palm,royal,creek]=LAUNCH_DOCKS;
// A marked channel from the Marina mouth around the outside of the Palm.
// Keep the launch on the seaward side of the two hotel landings.
const channel:Point[]=[];
const via=(...points:[number,number][])=>points.forEach(([x,z])=>channel.push({x,z}));
const stops:number[]=[];
function berth(p:Point){stops.push(channel.length);channel.push(p);}
berth(marina.berth);
via(MARINA_EXIT,[-690,6740],[-830,6410],[-1030,6160],[-1320,6020],[-1740,5890],
    [-2320,5850],[-2920,5680],[-3380,5380],[-3540,5030]);
berth(palm.berth);
via([-3520,4520],[-3410,4280],[-3190,4050]);
berth(royal.berth);
via([-2780,3690],[-2280,3490],[-2060,3310],[-2040,2580],[-2100,1000],
    [-2170,-6950],[-1950,-7750],[-1140,-7750],[-460,-7480],[-286,-7390]);
berth(creek.berth);

export const ports=LAUNCH_DOCKS.map((d,i)=>({name:d.name,mark:"MARC"[i],x:d.berth.x,z:d.berth.z}));
export function passage(p:Point,index:number){
  let best=Infinity,along=0,closest=p;
  for(let i=0;i<channel.length-1;i++){
    const a=channel[i],b=channel[i+1],dx=b.x-a.x,dz=b.z-a.z;
    const u=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.z-a.z)*dz)/(dx*dx+dz*dz)));
    const x=a.x+u*dx,z=a.z+u*dz,d=(x-p.x)**2+(z-p.z)**2;
    if(d<best){best=d;along=i+u;closest={x,z};}
  }
  const end=stops[index],dir=along<=end?1:-1;
  const route=[closest];
  for(let i=dir>0?Math.ceil(along):Math.floor(along);i!==end;i+=dir)route.push(channel[i]);
  route.push(channel[end]);
  return route;
}
