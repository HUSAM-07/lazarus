import type {SolidGrid} from "../city/solids";
import {solid} from "./landmarkBuildings";
import {Batch,bright,ellipse,rectangle,silver,skin,type P2,type Tint} from "./landmarkKit";
import type {Point} from "./landmarkIslands";
import {DXB_GATE_HALL as H, DXB_GATE_PLAN} from "./gatePlan";
import type {GateDisplay} from "./gateDisplays";

const shell=skin(0xd9deda,2),steel=skin(0x9ba9ad,2),paleSteel=skin(0xcad0cd,2),slate=skin(0x293843);
const porcelain=skin(0xd4cec4,8),stone=skin(0xb5b0a6,8),darkStone=skin(0x696d6b,8),warmStone=skin(0xd4c3a6,8);
const cream=skin(0xe3ded0),oak=skin(0x92724d),navy=skin(0x243f58),blue=skin(0x31586d);
const carpet=skin(0x304f60,9),weave=skin(0x3a5e6a,9),glass=skin(0xa8cfeb);
const black=skin(0x22282a),led=skin(0xe9fff9,6),amber=skin(0xffba67,6),red=skin(0x8d2b3a);

export interface GatePassenger {
  start:P2;
  way?:readonly P2[];
  face?:number;
  seated?:boolean;
  case?:boolean;
}
export interface GateHallLayout {
  structure:Batch;
  details:Batch;
  glazing:Batch;
  displays:GateDisplay[];
  passengers:GatePassenger[];
}

export function buildGateHall(grid:SolidGrid):GateHallLayout {
  const structure=new Batch(),details=new Batch(),glazing=new Batch(),displays:GateDisplay[]=[],passengers:GatePassenger[]=[];
  const y=H.floor,mid=(H.x0+H.x1)/2,w=H.x1-H.x0,depth=H.south-H.north,z=(H.north+H.south)/2;
  const part=(x:number,z:number,w:number,d:number,y0:number,y1:number,t:Tint,roof=t)=>{
    structure.box(x,z,w,d,y0,y1,t,0,roof);
    solid(grid,x,z,w,d,y0,y1);
  };
  grid.addDeck([{x:H.x0,z,y},{x:H.x1,z,y}],depth/2);
  structure.top(rectangle(mid,z,w,depth),y,porcelain);
  structure.top(rectangle(H.entrance,H.south+9.8,12,19.6),y,warmStone);
  grid.addDeck([{x:H.entrance,z:H.south,y},{x:H.entrance,z:H.south+19.6,y}],6);

  for(const sz of [-4715,-4690,-4678,-4653]){
    details.strip([H.x0,sz],[H.x1,sz],.36,y+.014,darkStone);
    details.strip([H.x0,sz-.52],[H.x1,sz-.52],.06,y+.016,warmStone);
    details.strip([H.x0,sz+.52],[H.x1,sz+.52],.06,y+.016,warmStone);
  }
  for(let x=2487;x<H.x1;x+=12.4){
    details.strip([x,H.south],[x,H.north],.10,y+.012,stone);
    for(const sz of [-4678,-4653]){
      details.top(rectangle(x,sz,1.78,1.78,Math.PI/4),y+.025,warmStone);
      details.top(rectangle(x,sz,.86,.86,Math.PI/4),y+.027,darkStone);
    }
  }
  details.top(rectangle(H.entrance,-4639,6,12),y+.025,carpet);
  for(const s of [-1,1])details.strip([H.entrance+s*3.2,-4622],[H.entrance+s*3.2,-4659],.14,y+.028,warmStone);

  for(const wz of [H.north,H.south]){
    const isSouth=wz===H.south;
    const door0=H.entrance-4.05,door1=H.entrance+4.05;
    const spans:readonly (readonly [number,number])[]=isSouth?[[H.x0,door0],[door1,H.x1]]:[[H.x0,H.x1]];
    const normal:Point=[0,0,isSouth?1:-1];
    for(const [a,b] of spans){
      // Open the space between the frame bars with one tinted, non-occluding pane layer.
      const posts=Math.ceil((b-a)/2.8);
      for(let i=0;i<posts;i++){
        const left=a+(b-a)*i/posts,right=a+(b-a)*(i+1)/posts;
        for(const [low,high] of [[y+.66,9.65],[9.8,13.15],[13.3,16.5],[16.66,H.eave-.16]]){
          glazing.face([[left+.06,low,wz],[right-.06,low,wz],[right-.06,high,wz],[left+.06,high,wz]],glass,normal);
        }
        structure.box(left,wz,.118,.198,y+.34,H.eave,steel,0,paleSteel);
        if(i%4===0)details.box(left,wz,.28,.59,y+.2,H.eave,steel);
      }
      solid(grid,(a+b)/2,wz,b-a,.24,y,H.eave);
      structure.box((a+b)/2,wz,b-a,.60,y,y+.56,paleSteel);
      for(const h of [9.72,13.22,16.58,H.eave-.14]){
        structure.box((a+b)/2,wz,b-a,.21,h-.065,h+.07,steel);
      }
      details.box((a+b)/2,wz+(isSouth?.29:-.29),b-a,.092,H.eave-.63,H.eave-.51,led);
    }
    if(isSouth){
      for(const side of [-1,1]){
        const x=H.entrance+side*4.12;
        part(x,wz,.26,1.78,y,y+4.48,slate,silver);
        structure.box(x+side*1.2,wz+1.1,2.6,.16,y,y+4.05,steel);
        glazing.face([[x,y+.22,wz+.78],[x+side*2.55,y+.22,wz+.78],[x+side*2.55,y+3.92,wz+.78],[x,y+3.92,wz+.78]],glass,[0,0,1]);
      }
      part(H.entrance,wz+1.12,8.6,2.95,y+4.02,y+4.68,slate,silver);
      glazing.face([[door0,10.9,wz],[door1,10.9,wz],[door1,H.eave-.1,wz],[door0,H.eave-.1,wz]],glass,[0,0,1]);
      structure.box(H.entrance,wz+2.57,7.7,.07,y+4.30,y+4.41,led);
      displays.push({x:H.entrance,y:12.05,z:wz+1.8,w:12,h:3.66,panel:"entry"});
      displays.push({x:H.entrance,y:y+4.13,z:wz-.38,w:7.8,h:1.62,face:Math.PI,panel:"exit"});
    }
  }

  for(const x of [H.x0,H.x1]){
    const s=x===H.x0?1:-1;
    structure.box(x,z,.45,depth,y,H.eave,cream);
    structure.box(x+s*.35,z,.25,depth,H.eave-.92,H.eave,oak);
    structure.box(x+s*.29,z,.25,depth,y,y+.8,slate);
    for(let zz=H.north+6;zz<H.south;zz+=3.7){
      details.box(x+s*.42,zz,.23,.13,y+.85,H.eave-.93,oak);
    }
  }

  // The vaulted ceiling follows the outside shell. The paneled mezzanine and lights
  // sit along the arrivals side, leaving the central skylight above the departure spine.
  for(let x=2482;x<H.x1;x+=12.4){
    const roof=(a:number):Point=>[x,H.eave+24.21*Math.sin(a),z+48.47*Math.cos(a)];
    for(let i=0;i<24;i++){
      const a=i*Math.PI/24,b=(i+1)*Math.PI/24;
      structure.beam(roof(a),roof(b),.285,paleSteel,6);
      const v=roof(a),p=roof(b);
      if(i>1&&i<22)details.beam([v[0]+.28,v[1]-.20,v[2]],[p[0]+.28,p[1]-.20,p[2]],.065,led,5);
    }
    for(const side of [-1,1]){
      const zz=z+side*25.2;
      const cap=H.eave+20.8;
      structure.cylinder(x,zz,.47,.32,y,cap,shell,12);
      structure.cylinder(x,zz,.59,.55,y,y+.42,slate,12);
      structure.cylinder(x,zz,.32,1.29,cap-1.3,cap,shell,12);
      solid(grid,x,zz,1.08,1.08,y,cap);
      for(const s of [-1,1])details.beam([x,cap-3.8,zz],[x+s*2.98,cap+.66,zz+side*.3],.17,paleSteel,7);
      details.cylinder(x,zz,.38,.4,cap-2.3,cap-2.23,led,12);
    }
    for(const side of [-1,1]){
      const zz=z+side*8.9;
      details.beam([x,H.eave+22.8,zz],[x,H.eave-3.8,zz],.04,steel,5);
      structure.cylinder(x,zz,.62,.28,H.eave-4.04,H.eave-3.57,shell,16);
      details.cylinder(x,zz,.47,.47,H.eave-4.11,H.eave-4.035,bright,16);
      details.face(ellipse(x,zz,.47,.47,16).map(([x,z])=>[x,H.eave-4.115,z]),bright,[0,-1,0]);
    }
  }
  for(const side of [-1,1]){
    const zz=z+side*39.9;
    structure.box(mid,zz,w,4.7,H.eave-6.45,H.eave-5.94,shell,0,porcelain);
    structure.box(mid,zz-side*2.42,w,.23,H.eave-6.31,H.eave-5.87,oak);
    details.box(mid,zz-side*2.48,w,.10,H.eave-6.17,H.eave-6.10,led);
    const rail=zz-side*2.42;
    glazing.face([[H.x0,H.eave-5.9,rail],[H.x1,H.eave-5.9,rail],[H.x1,H.eave-4.72,rail],[H.x0,H.eave-4.72,rail]],glass);
    details.beam([H.x0,H.eave-4.70,rail],[H.x1,H.eave-4.70,rail],.07,steel,6);
    for(let x=H.x0+.7;x<H.x1;x+=3.72)details.beam([x,H.eave-5.92,rail],[x,H.eave-4.69,rail],.041,steel,5);
  }

  function signBoard(x:number,z:number,y:number,w:number,h:number,panel:GateDisplay["panel"],gate?:number,face=0){
    const n=Math.cos(face),m=Math.sin(face);
    details.box(x,z,w+.12,.15,y-.06,y+h+.06,slate,face,steel);
    displays.push({x:x+.080*m,y,z:z+.080*n,w,h,panel,gate,face});
  }
  signBoard(H.entrance,-4661,y+4.7,12.7,2.6,"gates");
  for(const dx of [-6.1,6.1])details.beam([H.entrance+dx,y+7.4,-4661],[H.entrance+dx,H.eave+10,-4661],.06,steel,6);
  signBoard(H.x1-8,-4676,y+4.6,10.2,2.25,"connections");
  signBoard(2694,-4662,y+3.4,8,2,"lounge");
  signBoard(2551,-4685,y+2.15,9.2,4.15,"departures");
  displays.push({x:2551,y:y+2.15,z:-4685.08,w:9.2,h:4.15,panel:"departures",face:Math.PI});
  for(const side of [-1,1])part(2551+side*4.22,-4685,.27,.68,y,y+2.18,slate);
  details.box(2551,-4685,8.7,.72,y,y+.13,steel);
  solid(grid,2551,-4685,9.7,.76,y,y+6.3);

  function seating(x:number,z:number,face:number,passengersHere:number){
    const f=Math.cos(face),len=3.95;
    const local=(u:number,v:number,h:number):Point=>[x+u*f,y+h,z+v*f];
    const box=(u:number,v:number,w:number,d:number,y0:number,y1:number,t:Tint,top=t)=>{
      const p=local(u,v,0);details.box(p[0],p[2],w,d,y+y0,y+y1,t,face,top);
    };
    for(const side of [-1,1]){
      const x2=side*1.5;
      box(x2,0,.15,.66,.045,.12,steel);
      details.beam(local(x2,-.20,.04),local(x2,.02,.41),.048,steel,6);
      details.beam(local(x2,.22,.04),local(x2,.02,.41),.048,steel,6);
    }
    details.beam(local(-len/2+.06,.02,.41),local(len/2-.06,.02,.41),.05,slate,8);
    for(let i=0;i<6;i++){
      const u=(i-2.5)*.63,p=local(u,0,0);
      details.loft(rectangle(p[0],p[2],.58,.56,face),rectangle(p[0],p[2]-.028*f,.538,.49,face),y+.425,y+.536,blue,blue);
      const corners=(v:number,h:number):Point[]=>[local(u-.274,v,h),local(u+.274,v,h)];
      const a=corners(.25,.52),b=corners(.352,1.022),c=corners(.387,1.012),d=corners(.292,.53);
      details.face([a[0],a[1],b[1],b[0]],blue,[0,0,-f]);details.face([d[1],d[0],c[0],c[1]],navy,[0,0,f]);
      details.face([b[0],b[1],c[1],c[0]],slate,[0,1,0]);
      for(const s of [-1,1]){
        const j=s===1?1:0;details.face([a[j],d[j],c[j],b[j]],navy,[s,0,0]);
      }
      if(i===0||i===5||i%2===1){
        const u2=u+(i===0?-.31:.31);
        details.beam(local(u2,.35,.68),local(u2,-.24,.68),.027,steel,6);
        details.beam(local(u2,-.24,.68),local(u2,-.24,.48),.025,steel,6);
      }
      if((i*7+passengersHere*3)%9<passengersHere){
        passengers.push({start:[p[0],p[2]-.055*f],face:face===0?Math.PI/2:-Math.PI/2,seated:true,case:(i+passengersHere)%3===0});
      }
    }
    solid(grid,x,z,len,.68,y,y+1.03);
  }

  function palmIsland(x:number,z:number,seed:number){
    part(x,z,5.9,2.35,y,y+.51,warmStone,oak);
    details.top(rectangle(x,z,5.5,1.95),y+.521,skin(0x484335));
    structure.palm(x-.88,z,y+.51,5.9,seed);
    structure.palm(x+1.4,z+.21,y+.51,5.05,seed+.3);
    for(let i=0;i<20;i++){
      const px=x-2.54+i*.27,pz=z+Math.sin(i*4.8+seed)*.67;
      details.cylinder(px,pz,.19,.06,y+.53,y+.67+Math.abs(Math.sin(i*2.1))* .14,skin(i%3===0?0x71905b:0x4f7149,7),6);
    }
  }
  for(const [i,x] of [2501,2533,2594,2652,2708].entries())palmIsland(x,-4668,i*.71);

  function gateDesk(x:number,z:number,index:number,side:number){
    const px=x+side*4.3,w=2.55;
    part(px,z,w,1.15,y,y+1.12,cream,oak);
    details.box(px,z+.58,w*.92,.12,y+.17,y+.92,navy,0,slate);
    details.box(px,z+.647,w*.89,.05,y+.18,y+.23,led);
    details.box(px+side*.25,z-.21,.54,.25,y+1.12,y+1.18,black);
    details.box(px+side*.25,z-.14,.49,.035,y+1.18,y+1.48,slate,0,steel);
    details.box(px+side*.25,z-.118,.446,.008,y+1.208,y+1.445,skin(0x94c5d1,6));
    details.box(px-side*.67,z-.05,.22,.24,y+1.12,y+1.32,slate);
    details.box(px-side*.67,z+.075,.15,.01,y+1.2,y+1.235,led);
    displays.push({x:px,y:y+.422,z:z+.65,w:w*.8,h:.44,panel:"desk",gate:index});
    if(side===1)passengers.push({start:[px,z-1.04],face:-Math.PI/2});
  }
  function belt(x:number,from:number,to:number,color:Tint){
    const n=Math.ceil((to-from)/2.35);
    for(let i=0;i<=n;i++){
      const z=from+(to-from)*i/n;
      details.cylinder(x,z,.19,.13,y,y+.10,steel,10);
      details.cylinder(x,z,.025,.033,y+.10,y+.91,steel,9);
      details.cylinder(x,z,.044,.044,y+.91,y+.963,black,9);
    }
    details.box(x,(from+to)/2,.024,to-from,y+.815,y+.862,color);
  }
  for(const [index,gate] of DXB_GATE_PLAN.entries()){
    const x=gate.x,zDesk=-4720.3,queue=index===2?red:navy;
    details.top(rectangle(x,-4703,42,23),y+.018,carpet);
    details.top(rectangle(x,-4703,39.6,21.2),y+.023,weave);
    for(const side of [-1,1]){
      details.strip([x-19.5,-4703+side*10.5],[x+19.5,-4703+side*10.5],.043,y+.029,warmStone);
      gateDesk(x,zDesk,index,side);
      belt(x+side*2.47,-4717.9,-4708.9,queue);
      belt(x+side*6.65,-4717.9,-4711.4,queue);
      for(let j=0;j<4;j++){
        const angle=(j%2===0?0:Math.PI);
        seating(x+side*10.7,-4708.2+j*4.5,angle,(index*3+side+j+6)%5+2);
        if(j!==2)seating(x+side*16.5,-4708.2+j*4.5,angle,(index+side+j*3+5)%5+1);
      }
      const z=-4691;
      part(x+side*14.2,z,.45,.48,y,y+.91,slate,silver);
      details.box(x+side*14.2,z,.34,.04,y+.62,y+.85,navy);
      details.box(x+side*14.2,z+.245,.245,.014,y+.69,y+.77,led);
    }
    part(x,-4727.3,10.7,2.2,y+3.9,y+4.57,navy,silver);
    part(x-5.16,-4727.3,.5,2.2,y,y+3.95,navy,shell);
    part(x+5.16,-4727.3,.5,2.2,y,y+3.95,navy,shell);
    details.box(x,-4727.35,9.81,.13,y,y+.27,steel);
    for(const dx of [-3.3,0,3.3])details.box(x+dx,-4727.35,.114,.18,y,y+3.91,steel);
    glazing.face([[x-4.88,y+.24,-4727.35],[x+4.88,y+.24,-4727.35],[x+4.88,y+3.90,-4727.35],[x-4.88,y+3.90,-4727.35]],glass,[0,0,1]);
    solid(grid,x,-4727.35,10.2,.23,y,y+4);
    signBoard(x,-4719.9,y+4.08,5.35,2.25,"gate",index);
    signBoard(x+5.23,-4719.92,y+4.08,4.76,2.25,"flight",index);
    signBoard(x+5.8,H.north-.45,y+8.74,5.9,2.18,"apron",index,Math.PI);
    for(const dx of [-2.46,7.41])details.beam([x+dx,y+6.39,-4719.9],[x+dx,y+14.1,-4719.9],.055,steel,5);
    if(index===2){
      details.strip([x,-4710.65],[x,-4718.3],.062,y+.035,amber);
      for(const side of [-1,1]){
        details.strip([x+side*.56,-4717.45],[x,-4718.13],.064,y+.038,amber);
        details.cylinder(x+side*2.08,-4717.5,.09,.08,y+.02,y+.041,amber,10);
      }
    }
    for(let j=0;j<4;j++){
      const sign=j%2===0?1:-1,px=x+(.8+j*.52)*sign,zz=-4712.7+j*.92;
      if(index===2&&j<2)continue;
      passengers.push({start:[px,zz],face:Math.PI/2,case:j%2===0});
    }
    for(let j=0;j<3;j++){
      const s=j===1?1:-1;
      const way:P2[]=[[x+s*(2+j*.83),-4683.4-j*.59],[x+s*(1+j*.63),-4694.8],[x+s*(1+j*.63),-4707.8-j*.65]];
      passengers.push({start:way[0],way,case:j!==2});
    }
  }
  for(let i=0;i<15;i++){
    const dx=i*13.5,from=H.x0+6+dx,to=Math.min(H.x1-6,from+44+i%3*17),zz=-4664-(i%6)*2.45;
    const way:P2[]=[[from,zz],[to,zz+Math.sin(i*.74)*1.2]];
    passengers.push({start:way[0],way,case:i%3!==2});
  }
  return {structure,details,glazing,displays,passengers};
}
