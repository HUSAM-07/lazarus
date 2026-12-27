import type {SolidGrid} from "../city/solids";
import {crescentPoint,DUBAI_PALM_ATLANTIS,dubaiIslandHeight,ROYAL_THETA,type Point} from "./landmarkIslands";
import {Batch,bright,silver,skin} from "./landmarkKit";
import {QUAY,quayX} from "./marinaLayout";
import {mainlandHeight} from "./layout";

type DockPoint = {x:number;y:number;z:number};
type DockId = "marina"|"palm"|"royal"|"creek";

export interface LaunchDock {
  id:DockId;
  name:string;
  land:DockPoint;
  pier:DockPoint;
  berth:DockPoint;
  nx:number;
  nz:number;
  yaw:number;
}

const level=1.16,pierHalf=1.93;
export const MARINA_EXIT:[number,number]=[-638,6930];
function dock(id:DockId,name:string,land:DockPoint,x:number,z:number,reversed=false):LaunchDock {
  const length=Math.hypot(x-land.x,z-land.z),nx=(x-land.x)/length,nz=(z-land.z)/length;
  const pier={x,y:level,z};
  const berth={x:x+5.7*nx,y:0,z:z+5.7*nz};
  const s=reversed?-1:1;
  // Face the first channel marker at the Marina. The new finger pontoons
  // occupy what used to be open water straight along the shoreline.
  const yaw=id==="marina"?Math.atan2(MARINA_EXIT[0]-berth.x,berth.z-MARINA_EXIT[1]):Math.atan2(s*nz,s*nx);
  return {id,name,land,pier,berth,nx,nz,yaw};
}
const royalLand=crescentPoint(ROYAL_THETA,30.4),royalPier=crescentPoint(ROYAL_THETA,73.5);
const palm=DUBAI_PALM_ATLANTIS;
export const LAUNCH_DOCKS:readonly LaunchDock[]=[
  dock("marina","Dubai Marina",{x:quayX(7010)+.32,y:QUAY+.012,z:7010},-591,7010,true),
  dock("palm","Atlantis, The Palm",{x:palm.x-28,y:4.82,z:palm.z},palm.x-75,palm.z,true),
  dock("royal","Atlantis The Royal",{x:royalLand.x,y:4.82,z:royalLand.z},royalPier.x,royalPier.z,true),
  dock("creek","Dubai Creek • Souk",{x:-286,y:6.12,z:-7185},-286,-7272),
];

const fascia=skin(0x566160),deck=skin(0xc1a383),endgrain=skin(0x997858),rubber=skin(0x263b40),
  pontoon=skin(0x4d656a),housing=skin(0x4d5147),enamel=skin(0x125c67),warning=skin(0xe6b16d);

const SIGN_TEXT={marina:"MARINA",palm:"THE PALM",royal:"THE ROYAL",creek:"SOUK PIER"};
const LETTERS:Record<string,number[]>={
  A:[14,17,17,31,17,17,17], E:[31,16,16,30,16,16,31], H:[17,17,17,31,17,17,17],
  I:[31,4,4,4,4,4,31], K:[17,18,20,24,20,18,17], L:[16,16,16,16,16,16,31],
  M:[17,27,21,21,17,17,17], N:[17,25,21,19,17,17,17], O:[14,17,17,17,17,17,14],
  P:[30,17,17,30,16,16,16], R:[30,17,17,30,20,18,17], S:[15,16,16,14,1,1,30],
  T:[31,4,4,4,4,4,4], U:[17,17,17,17,17,17,14], Y:[17,17,10,4,4,4,4],
};

export function buildLaunchDocks(main:Batch,detail:Batch,grid:SolidGrid,only?:LaunchDock){
  for(const dock of only?[only]:LAUNCH_DOCKS){
    const {land,pier,nx,nz}=dock,angle=Math.atan2(nx,nz),length=Math.hypot(land.x-pier.x,land.z-pier.z);
    const at=(t:number,side:number,y:number):Point=>[land.x+nx*t+nz*side,y,land.z+nz*t-nx*side];
    const half=1.54;
    // Keep the gangway over the flat sand lip before descending in one straight line.
    let grade=(land.y-level)/length;
    for(let t=1;t<length-1;t++){
      for(const side of [-half,0,half]){
        const [x,,z]=at(t,side,0),height=Math.max(mainlandHeight(x,z),dubaiIslandHeight(x,z));
        grade=Math.max(grade,(Math.min(land.y,height+.09)-level)/(length-t));
      }
    }
    const center=(t:number)=> {
      const [x,,z]=at(t,0,0);
      return {x,z,y:Math.min(land.y,level+(length-t)*grade)};
    };
    const breaks=[0,Math.max(0,length-(land.y-level)/grade),length],distances=[0];
    for(let i=1;i<breaks.length;i++){
      const a=breaks[i-1],span=breaks[i]-a,n=Math.ceil(span/4.3);
      for(let j=1;j<=n;j++)distances.push(a+span*j/n);
    }
    const points=distances.map(center),steps=points.length-1;
    grid.addDeck(points,half);
    for(let i=1;i<=steps;i++){
      const a=distances[i-1],b=distances[i],h=points[i-1].y,k=points[i].y;
      main.face([at(a,-half,h),at(b,-half,k),at(b,half,k),at(a,half,h)],deck,[0,1,0]);
      for(const side of [-1,1]){
        const edge=side*half;
        main.face([at(a,edge,h),at(a,edge,h-.24),at(b,edge,k-.24),at(b,edge,k)],fascia,[side*nz,0,-side*nx]);
        if(i===1||i===steps)continue;
        const rail=side*(half-.08),p=at(a,rail,h+1.02),q=at(b,rail,k+1.02);
        detail.beam(at(a,rail,h),p,.049,silver,6);
        detail.beam(p,q,.042,silver,6);
        detail.beam(at(a,rail,h+.48),at(b,rail,k+.48),.018,silver,5);
        if(i%5===0){
          const [x,,z]=at(a,rail,0);
          detail.cylinder(x,z,.088,.088,h+.87,h+1.14,housing,8);
          detail.cylinder(x,z,.08,.08,h+1.05,h+1.11,bright,8);
        }
        const [x,,z]=at((a+b)*.5,rail,0);
        grid.add({x,z,hx:.05,hz:(b-a)*.5,angle,y0:Math.min(h,k)+.38,y1:Math.max(h,k)+1.1});
      }
      if(i%3===0&&b<length-3){
        const {x,z,y}=points[i],bed=Math.max(mainlandHeight(x,z),dubaiIslandHeight(x,z));
        if(bed<y-.5){
          main.cylinder(x,z,.34,.34,Math.max(-6,bed-.3),y-.21,pontoon,9);
          main.box(x,z,3.14,.32,y-.41,y-.23,fascia,angle);
          grid.add({x,z,hx:.34,hz:.34,angle,y0:Math.max(-6,bed-.3),y1:y-.21});
        }
      }
    }
    // Individual boards stay in a separate detail batch. The wide strip is continuous at a distance.
    const n=Math.floor(length/.34);
    for(let i=2;i<n;i++){
      const a=i*length/n,b=a+.018;
      const h=center(a).y+.011,k=center(b).y+.011;
      detail.face([at(a,-half,h),at(b,-half,k),at(b,half,k),at(a,half,h)],endgrain,[0,1,0]);
    }
    main.box(pier.x,pier.z,25,2*pierHalf,-.62,.88,pontoon,angle,rubber);
    main.box(pier.x,pier.z,25.3,2*pierHalf+.2,.86,level,fascia,angle,deck);
    grid.add({x:pier.x,z:pier.z,hx:12.65,hz:pierHalf+.1,angle,y0:-.62,y1:level});
    for(let i=-38;i<=38;i++){
      const [x,,z]=at(length,i*.32,0);
      detail.box(x,z,.018,2*pierHalf,level,level+.009,endgrain,angle);
    }
    for(const side of [-1,1]){
      for(const along of [-10.8,0,10.8]){
        const [x,,z]=at(length+side*(pierHalf-.2),along,0);
        detail.box(x,z,.43,.215,level,level+.14,silver,angle);
        detail.box(x,z,.61,.115,level+.13,level+.22,silver,angle);
        const [fx,,fz]=at(length+side*(pierHalf+.16),along,0);
        main.box(fx,fz,1.63,.25,.28,.68,rubber,angle);
      }
      const [x,,z]=at(length,side*11.4,0);
      main.cylinder(x,z,.23,.23,-4.9,2.54,pontoon,10);
      main.cylinder(x,z,.36,.36,.87,1.34,rubber,12);
      main.cylinder(x,z,.25,.19,2.48,2.68,warning,10);
      grid.add({x,z,hx:.23,hz:.23,angle,y0:-5,y1:2.68});
      for(const end of [-1,1]){
        const [sx,,sz]=at(length+end*1.49,side*12.1,0);
        detail.cylinder(sx,sz,.15,.135,level,2.07,housing,7);
        detail.cylinder(sx,sz,.129,.12,2.07,2.26,bright,9);
        detail.cylinder(sx,sz,.17,.15,2.26,2.32,silver,9);
      }
    }
    // A conspicuous teal gangway marker and its twin amber lamps identify each stop from the water.
    for(const side of [-1,1]){
      const [x,,z]=at(length-5,side*1.52,0),y=center(length-5).y;
      detail.cylinder(x,z,.06,.06,y,y+2.45,silver,7);
      detail.cylinder(x,z,.133,.105,y+2.45,y+2.63,bright,10);
    }
    const [x,,z]=at(length-5,0,0),y=center(length-5).y;
    main.box(x,z,3.2,.17,y+2.02,y+2.39,enamel,angle);
    const label=SIGN_TEXT[dock.id],size=.036,centered=label.length*3;
    for(const face of [-1,1])for(let i=0;i<label.length;i++){
      const glyph=LETTERS[label[i]];
      if(!glyph)continue;
      for(let row=0;row<7;row++)for(let col=0;col<5;col++){
        if(!(glyph[row]&(1<<(4-col))))continue;
        const t=length-5+face*.088,u=(i*6+col-centered)*size*face,v=y+2.320-row*size;
        detail.face([at(t,u,v),at(t,u+size*face,v),at(t,u+size*face,v-size),at(t,u,v-size)],bright,[nx*face,0,nz*face]);
      }
    }
  }
}
