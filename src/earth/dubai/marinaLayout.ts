import type {MarinaPeoplePlan,MarinaStop} from "./marinaPeople";

// Local metre frame of the east bank. Use the same edge for the rendering,
// contact surface, gangways, walkers and the public street entrances.
export const QUAY=2.55,START=6750,END=7570,TURN=7210;
export const quayX=(z:number)=>-528+(z-TURN)*(z<TURN?83/470:-45/370);
export const exits=[6935,7010,7072];
export const marinaVisit={id:"waterfront",name:"Dubai Marina",mark:"M",x:quayX(7068)+4.85,z:7068,lookX:quayX(7042)+3.2,lookZ:7042,streetView:true};
export const inlandLevel=(u:number)=>QUAY+Math.min(1,Math.max(0,(u-29)/25))*(6.085-QUAY);
export function quayHeight(x:number,z:number){
  if(z<START||z>END||x< -614||x> -461)return -Infinity;
  const u=x-quayX(z);
  return u<0||u>63?-Infinity:inlandLevel(u);
}
export function marinaWalks():MarinaPeoplePlan{
  function walk(a:number,b:number,u:number){
    const steps=Math.ceil(Math.abs(b-a)/12);
    const stops:MarinaStop[]=[];
    for(let j=0;j<=steps;j++){
      const z=a+(b-a)*j/steps;
      stops.push({x:quayX(z)+u+.13*Math.sin(j*1.5),z,y:QUAY,wait:j===steps?2:0});
    }
    return stops;
  }
  const walks:MarinaStop[][]=[];
  for(const start of [6764,6868,6972,7076,7180,7284,7388,7460]){
    const end=Math.min(start+122,END-5);
    walks.push(walk(start,end,2.57),walk(end,start+6,4.91),walk(start+4,end-12,9.85));
  }
  walks.push(walk(7093,6996,3.55),walk(7040,7145,4.08),walk(7049,6907,9.85));
  const gatherings=[6827,6883,6967,6992,7034,7055,7087,7111,7141,7178,7235,7283,7336,7404,7487].map((z,i)=>{
    const water=i%3!==0;
    return {x:quayX(z)+(water?1.52:11.5),z,y:QUAY,face:water?Math.PI:.5,
      kind:water?"view" as const:"chat" as const,count:water?2 as const:3 as const};
  });
  return {walks,gatherings};
}
