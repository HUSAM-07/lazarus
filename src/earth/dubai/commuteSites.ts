import {STOPS} from "./metroLine";

export const LOT_FLOOR=6.22;
export type Point={x:number;z:number};
function site(station:number,name:string,arabic:string,angle:number,distance=23){
  const e=STOPS[station].entrance;
  const s=Math.sin(angle),c=Math.cos(angle),x=e.x-s*distance,z=e.z+4-c*distance;
  return {station,name,arabic,angle,distance,x,z,
    world:(u:number,v:number)=>({x:x+c*u+s*v,z:z-s*u+c*v}),
    local:(p:Point)=>({x:c*(p.x-x)-s*(p.z-z),z:s*(p.x-x)+c*(p.z-z)})};
}
export type Site=ReturnType<typeof site>;
export const DISTRICTS=[
  {home:site(10,"Sidra Residences","مساكن سدرة",-3*Math.PI/8,25),
   office:site(9,"Dhow Studio","استوديو داو",Math.PI)},
  {home:site(16,"Alba Court","دار ألبا",-Math.PI/2),
   office:site(18,"Palm Systems","أنظمة النخيل",5*Math.PI/8)},
];
export const SITES=DISTRICTS.flatMap(d=>[d.home,d.office]);

// Keep mapped facades, procedural buildings, road props and trees off the
// same four sites. Station entrances belong to the Metro and stay in place.
export function commuteClearance(x:number,z:number,pad:number){
  for(const a of SITES){
    if(Math.abs(x-a.x)>pad+32||Math.abs(z-a.z)>pad+32)continue;
    const p=a.local({x,z});
    if(Math.abs(p.x)<12+pad&&p.z> -17-pad&&p.z<6+pad ||
      Math.abs(p.x)<5+pad&&p.z> -pad&&p.z<a.distance+pad)return true;
  }
  return false;
}
