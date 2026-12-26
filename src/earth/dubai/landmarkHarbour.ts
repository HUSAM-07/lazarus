import type {SolidGrid} from "../city/solids";
import {solid} from "./landmarkBuildings";
import {Batch,bright,glass,limestone,silver,skin,type P2} from "./landmarkKit";
import {mainlandHeight,shoreDistance} from "./layout";

/** Finger pontoons and tethered cabin cruisers alongside the navigation channel. */
export function harbour(b:Batch,near:Batch,grid:SolidGrid){
  const timber=skin(0x94684c),ivory=skin(0xf3eee7),navy=skin(0x1f394a),window=skin(0x275268,1);
  function pontoon(x:number,z:number,w:number,d:number){
    b.box(x,z,w,d,-.38,.89,navy,0,timber);solid(grid,x,z,w,d,-.38,.89);
    for(const s of [-1,1])near.box(x+s*(w/2-.09),z,.18,d,.84,1,silver);
  }
  for(const [base,side] of [[6760,-1],[7082,-1],[7330,1],[7510,1],[7600,-1]]){
    let x=-628;
    for(let i=0;i<80&&shoreDistance(x,base)>-30;i++)x-=3;
    for(let i=0;i<130&&shoreDistance(x,base)<-18;i++)x+=side;
    if(shoreDistance(x,base)>-10)continue;
    pontoon(x,base,2.3,66);
    for(let j=-2;j<=2;j++){
      const z=base+j*13;
      if(mainlandHeight(x,z)>-.9)continue;
      pontoon(x-side*8,z-5.8,15,1.4);
      const length=12+(j+3)%3*2;
      const stern=x-side*2;
      const hull:P2[]=[[0,-2.38],[length*.57,-2.54],[length*.82,-1.73],[length,0],[length*.82,1.73],[length*.57,2.54],[0,2.38]];
      const plan=(s:number):P2[]=>hull.map(([u,v])=>[stern-side*(u*s+.45*(1-s)*length),z+v*s]);
      b.loft(plan(.8),plan(1),-.45,1.22,j%2?ivory:navy,ivory);
      b.loft(plan(1),plan(1.016),1.22,1.36,ivory,limestone);
      const cx=stern-side*length*.42;
      b.box(cx,z,length*.54,4.08,1.35,2.35,ivory);
      b.box(cx,z,length*.53,3.79,2.32,3.39,window,0,ivory);
      b.box(cx,z,length*.62,4.11,3.39,3.58,ivory);
      near.box(cx+side,z,2.6,2.39,3.59,4.1,glass,0,ivory);
      near.cylinder(cx,z,.06,.04,4,5.9,silver,5);
      near.cylinder(cx,z,.27,.26,5,5.23,bright,7);
      for(const s of [-1,1])near.beam([stern,1.2,z+1.5*s],[x,1,z+2.9*s],.053,timber,4);
      solid(grid,cx,z,length,5,-.45,4.11);
    }
  }
}
