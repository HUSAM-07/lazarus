import type {SolidGrid} from "../city/solids";
import {LINKS,STANDS} from "../airport/plan";
import {solid} from "./landmarkBuildings";
import {Batch,asphalt,bright,ellipse,glass,pool,rectangle,silver,skin,type P2,type Tint} from "./landmarkKit";
import type {Point} from "./landmarkIslands";
import {AIRLINER_BOARDING,AIRLINER_RUNWAY} from "./airportRunways";
import {airportAccess} from "./airportAccess";
import {DXB_GATE_HALL} from "./gatePlan";

export const DXB={runwayZ:-5210,taxiZ:-5050,padX:2300,padZ:-4590,padY:6.16,runwayY:6.15};
const runway=skin(0x44484b,4),apron=skin(0xadaca4,4),yellow=skin(0xd3ab42),white=skin(0xe4e3d9),ink=skin(0x364749);
const letters:Record<string,string>={
  A:"010101111101101",B:"110101110101110",D:"110101101101110",I:"111010010010111",U:"101101101101111",X:"101101010101101",
  C:"111100100100111",L:"100100100100111",N:"101111111111101",R:"110101110101101",T:"111010010010010",Y:"101101010010010",H:"101101111101101",P:"110101110100100","0":"111101101101111","1":"010110010010111","2":"111001111100111",
  "3":"111001111001111","4":"101101111001001","5":"111100111001111","6":"111100111101111","7":"111001010010010",
  "8":"111101111101111","9":"111101111001111",
};
function stamp(b:Batch,text:string,p:Point,right:Point,up:Point,unit:number,t:Tint){
  const point=(u:number,v:number):Point=>[p[0]+unit*(u*right[0]+v*up[0]),p[1]+unit*(u*right[1]+v*up[1]),p[2]+unit*(u*right[2]+v*up[2])];
  for(let k=0;k<text.length;k++){
    const mask=letters[text[k]];if(!mask)continue;
    for(let row=0;row<5;row++)for(let i=0;i<3;i++){
      if(mask[row*3+i]!=="1")continue;
      const u=k*4+i,v=4-row;
      b.face([point(u,v),point(u+1,v),point(u+1,v+1),point(u,v+1)],t);
    }
  }
}
function terminal(b:Batch,near:Batch,grid:SolidGrid,x0:number,x1:number,z:number,r:number,walkable=false){
  const len=x1-x0,mid=(x0+x1)*.5,base=6.19,eave=base+14,n=24,rz=r+2,ry=25;
  const nBands=Math.ceil(len/13),cool=skin(0x3d6a7d,1),glaze=skin(0x557c8b,1),aluminium=skin(0xadbcc3,2);
  const led=skin(0xf4c986,6),navy=skin(0x243943),cap=skin(0x687b82,2);
  const radius=(x:number)=>rz*(.76+.24*Math.min(1,Math.min(x-x0,x1-x)/38)**.7);
  const roof=(x:number,a:number,d=0):Point=>[x,eave+(ry+d)*Math.sin(a),z+(radius(x)+d)*Math.cos(a)];
  const seams=Array.from({length:nBands+1},(_,j)=>x0+j*len/nBands);
  if(walkable)seams.push(DXB_GATE_HALL.x0,DXB_GATE_HALL.x1);
  seams.sort((a,b)=>a-b);
  for(let j=0;j<seams.length-1;j++){
    const a=seams[j],c=seams[j+1],inside=walkable&&a>=DXB_GATE_HALL.x0&&c<=DXB_GATE_HALL.x1;
    for(let i=0;i<n;i++){
      const t=i*Math.PI/n,u=(i+1)*Math.PI/n,normal:Point=[0,Math.sin((u+t)/2),Math.cos((u+t)/2)];
      const skylight=(i>=10&&i<=13||i===4||i===19)&&j>2&&j<nBands-3&&j%9!==0;
      b.face([roof(a,t),roof(c,t),roof(c,u),roof(a,u)],skylight?glaze:i%6===1?aluminium:silver,normal);
      if(j%2===0||skylight){
        near.face([roof(a,t,.16),roof(a+.49,t,.16),roof(a+.49,u,.16),roof(a,u,.16)],skylight?cap:white,normal);
      }
    }
    if(inside)continue;
    for(const side of [-1,1]){
      const facade=(x:number,y:number,offset=0):Point=>[x,y,z+side*(radius(x)-1+offset)];
      b.face([facade(a,base),facade(c,base),facade(c,eave),facade(a,eave)],j%3===0?cool:glaze,[0,0,side]);
      for(const [y,h] of [[base+.2,2.4],[base+8,.28],[eave-.55,.9]]){
        b.face([facade(a,y,.17),facade(c,y,.17),facade(c,y+h,.17),facade(a,y+h,.17)],y>eave-1?navy:aluminium,[0,0,side]);
      }
      near.face([facade(a+1,base+5,.22),facade(c-1,base+5,.22),facade(c-1,base+5.2,.22),facade(a+1,base+5.2,.22)],led,[0,0,side]);
      near.beam(facade(a,base,0.34),facade(a,eave,.34),.22,silver,5);
      near.beam(facade(c-2.4,base,1.8),facade(c-2.4,eave+.48,.4),.14,cap,5);
    }
  }
  for(const x of [x0,x1]){
    const side=x===x0?-1:1;
    const vertices:Point[]=[[x,base,z+radius(x)],[x,base,z-radius(x)]];
    for(let i=n;i>=0;i--)vertices.push(roof(x,i*Math.PI/n));
    b.face(vertices,cool,[side,0,0]);
    for(let i=-5;i<=5;i++){
      const t=i/6,y=eave+ry*Math.sqrt(1-t*t);
      near.beam([x+side*.42,base,z+t*radius(x)],[x+side*.42,y,z+t*radius(x)],.17,aluminium,5);
    }
  }
  // Approximate the roof with progressively narrower collision terraces.
  for(let i=0;i<8;i++){
    const a=i/8*Math.PI/2,c=(i+1)/8*Math.PI/2;
    const y0=i===0?base:eave+Math.sin(a)*ry,y1=eave+Math.sin(c)*ry,w=Math.cos(a)*rz*2;
    if(i===0&&walkable){
      const west=DXB_GATE_HALL.x0,east=DXB_GATE_HALL.x1;
      solid(grid,(x0+32+west)/2,z,west-x0-32,w,y0,y1);
      solid(grid,(x1-32+east)/2,z,x1-32-east,w,y0,y1);
      // The occupied lower level is hollow. A thin roof deck preserves rooftop collision.
      solid(grid,(west+east)/2,z,east-west,w,y1-.25,y1);
    }else solid(grid,mid,z,len-64,w,y0,y1);
    solid(grid,x0+16,z,32,w*.84,y0,y1);solid(grid,x1-16,z,32,w*.84,y0,y1);
  }
}

function stripRunway(b:Batch,grid:SolidGrid,x0:number,x1:number,z:number,west:string,east:string){
  const mid=(x0+x1)/2,len=x1-x0;
  const shoulder=skin(0x737779,4),navGreen=skin(0x69e5ac,6),navRed=skin(0xee4c41,6);
  b.top(rectangle(mid,z,len+60,90),6.075,skin(0x9d9787,4));
  b.top(rectangle(mid,z,len+36,80),6.105,shoulder);
  b.top(rectangle(mid,z,len,62),6.15,runway);
  grid.addDeck([{x:x0,z,y:6.15},{x:x1,z,y:6.15}],31);
  for(const side of [-1,1]){
    const edge=z+side*29.4;
    b.strip([x0,edge],[x1,edge],.39,6.188,white);
    b.strip([x0,z+side*33.6],[x1,z+side*33.6],.125,6.144,yellow);
    for(let x=x0+5;x<x1; x+=49){
      b.top(ellipse(x,z+side*32,.63,.63,6),6.245,x>x1-270||x<x0+270?skin(0xffcf76,6):bright);
    }
  }
  for(let x=x0+128;x<x1-125;x+=58)b.strip([x,z],[x+28,z],.37,6.194,white);
  for(const [threshold,d,mark] of [[x0+24,1,west],[x1-24,-1,east]] as const){
    for(let i=-5;i<=5;i++){
      if(i===0)continue;
      const offset=i*4.8;
      b.strip([threshold+d*11,z+offset],[threshold+d*49,z+offset],1.05,6.203,white);
    }
    stamp(b,mark,[threshold+d*63,6.217,z-d*11],[0,0,d],[d*1.45,0,0],2.3,white);
    for(const side of [-1,1]){
      b.top(rectangle(threshold+d*313,z+side*17,45,7),6.206,white);
      for(let i=1;i<=4;i++){
        for(let k=0;k<Math.max(1,4-i);k++){
          b.top(rectangle(threshold+d*(149+i*145),z+side*(17+k*2.7),23,1.68),6.207,white);
        }
      }
      for(let i=0;i<6;i++){
        b.top(ellipse(threshold,z+side*(4+i*4.65),.72,.72,8),6.267,navGreen);
        b.top(ellipse(threshold+d*.95,z+side*(4+i*4.65),.37,.37,6),6.273,navRed);
      }
    }
    for(let i=1;i<=13;i++){
      const x=threshold-d*i*23;
      for(const dz of i%4===0?[-15,-10,-5,0,5,10,15]:[-2.6,0,2.6]){
        b.top(ellipse(x,z+dz,.61,.61,6),6.31,i%4===0?bright:skin(0xf8dfae,6));
      }
    }
    for(let i=0;i<4;i++){
      const x=threshold+d*285,z2=z-49-i*3.7;
      b.box(x,z2,1.15,1.55,6.11,6.66,i<2?navRed:white,0,i<2?navRed:bright);
    }
    // Rubber build-up on the touchdown zones, broken into streaks so paint remains visible.
    for(let i=0;i<22;i++){
      const w=.13+(i%6)*.09,s=threshold+d*(220+(i*83)%450),lane=(i%2?1:-1)*(3+(i*27)%9*.61);
      b.strip([s,z+lane],[s+d*(43+(i*17)%70),z+lane],w,6.167,skin(i%3===0?0x33393a:0x3a4041,4));
    }
  }
}

function passengerBridge(b:Batch,near:Batch,grid:SolidGrid,a:Point,c:Point){
  const dx=c[0]-a[0],dz=c[2]-a[2],l=Math.hypot(dx,dz),u=-dz/l*1.55,v=dx/l*1.55;
  const edge=(p:Point,s:number,h:number):Point=>[p[0]+u*s,p[1]+h,p[2]+v*s];
  for(const side of [-1,1]){
    b.face([edge(a,side,-.9),edge(c,side,-.9),edge(c,side,1.48),edge(a,side,1.48)],glass,[u*side,0,v*side]);
    near.beam(edge(a,side,-1.08),edge(c,side,-1.08),.115,silver,5);
    near.beam(edge(a,side,1.49),edge(c,side,1.49),.097,silver,5);
    for(let i=1;i<6;i++){
      const t=i/6,p:Point=[a[0]+dx*t,a[1]+(c[1]-a[1])*t,a[2]+dz*t];
      near.beam(edge(p,side,-.97),edge(p,side,1.49),.105,silver,5);
    }
  }
  for(const h of [-1,1.5])b.face([edge(a,-1,h),edge(c,-1,h),edge(c,1,h),edge(a,1,h)],silver,[0,Math.sign(h),0]);
  b.cylinder(c[0],c[2],1.65,1.91,c[1]-1.37,c[1]+1.49,ink,12,silver);
  b.cylinder(c[0],c[2],.26,.19,6.16,c[1]-1.31,silver,7);
  near.box(c[0]-.9,c[2],.84,1.75,6.19,6.72,skin(0x393f3b),0,yellow);
  near.box(c[0]+.9,c[2],.84,1.75,6.19,6.72,skin(0x393f3b),0,yellow);
  solid(grid,c[0],c[2],.6,.6,6.16,c[1]+1.48);
  for(let i=0;i<4;i++){
    const t=(i+.5)/4,y=a[1]+(c[1]-a[1])*t;
    solid(grid,a[0]+dx*t,a[2]+dz*t,Math.abs(dx)*.25+3.1,Math.abs(dz)*.28+3.1,y-1.3,y+1.55);
  }
}

export function airfield(b:Batch,near:Batch,grid:SolidGrid){
  const {runwayZ:z,taxiZ:tz,padX:px,padZ:pz}=DXB;
  const north=AIRLINER_RUNWAY;
  b.top(rectangle(2300,-5052,3780,1150),6.04,skin(0xb09a7f,4));
  airportCampus(b,near,grid);
  airportAccess(b,grid);
  stripRunway(b,grid,530,4070,z,"12R","30L");
  stripRunway(b,grid,north.x0,north.x1,north.z,"12L","30R");
  const crossTaxi=-5349;
  b.top(rectangle(2300,crossTaxi,3450,32),6.116,asphalt);
  b.strip([575,crossTaxi],[4025,crossTaxi],.31,6.182,yellow);
  grid.addDeck([{x:575,z:crossTaxi,y:6.116},{x:4025,z:crossTaxi,y:6.116}],16);
  for(let x=610;x<4025;x+=48){
    for(const s of [-1,1])b.top(ellipse(x,crossTaxi+s*16.6,.44,.44,6),6.235,skin(0x6494dc,6));
  }
  for(const x of [659,1198,1780,2635,3412,3872]){
    for(const [from,to] of [[z-31,crossTaxi],[crossTaxi,north.z+31]]){
      b.strip([x,from],[x,to],14.8,6.123,asphalt);
      b.strip([x,from],[x,to],.28,6.186,yellow);
      for(let j=0;j<4;j++)b.strip([x-12,to-j*1.25],[x+12,to-j*1.25],.125,6.19,yellow);
    }
  }
  const board=AIRLINER_BOARDING;
  b.top(rectangle(board.x,board.z+7,66,20),6.135,apron);
  for(const s of [-1,1])b.strip([board.x+s*6,board.z-3],[board.x+s*6,board.z+7],.15,6.194,yellow);
  stamp(near,"A380",[board.x-5.9,6.22,board.z+6],[1,0,0],[0,0,-1],.74,yellow);
  for(const x of [board.x-6,board.x+6])b.beam([x,6.14,board.z+8],[x,8.48,board.z+8],.10,silver,6);
  b.box(board.x,board.z+8,13,.25,7,8.5,ink);
  b.top(rectangle(2300,tz,3435,32),6.115,asphalt);
  b.strip([584,tz],[4015,tz],.30,6.18,yellow);
  grid.addDeck([{x:581,z:tz,y:6.115},{x:4018,z:tz,y:6.115}],16);
  for(const link of LINKS){
    const x=link-4700;
    b.strip([x,z],[x,tz+28],15.6,6.12,asphalt);
    b.strip([x,z+31],[x,tz+28],.29,6.195,yellow);
    for(let k=0;k<4;k++)b.strip([x-13,z+80+k*1.8],[x+13,z+80+k*1.8],.2,6.20,yellow);
  }
  // Aprons connect actual taxi routes from the gate stops and the freight stands.
  for(const [x,w] of [[2780,1230],[1230,660]]){
    b.top(rectangle(x,-4874,w,358),6.13,apron);
    grid.addDeck([{x:x-w/2,z:-4874,y:6.13},{x:x+w/2,z:-4874,y:6.13}],179);
  }
  b.top(rectangle(px,pz,198,166),6.16,apron);
  grid.addDeck([{x:px-99,z:pz,y:6.16},{x:px+99,z:pz,y:6.16}],83);
  b.top(ellipse(px,pz,58,58,64),6.18,skin(0x777e7b,4));
  b.ring(px,pz,53,53,.85,6.205,yellow,64);
  b.ring(px,pz,29,29,1.1,6.205,white);
  stamp(b,"H",[px-6.2,6.22,pz+10.4],[1,0,0],[0,0,-1],4.15,white);
  // Paint only inside the spacecraft clearance circle. The pickup sign and its posts stand beyond it.
  const pickup=skin(0x3d7771),pickupLine=skin(0xe6cf87);
  b.top(rectangle(2355,pz,7.3,11.4),6.225,pickup);
  for(const side of [-1,1]){
    b.strip([2355+side*3.65,pz-5.7],[2355+side*3.65,pz+5.7],.13,6.25,white);
    b.strip([2325.5,pz+side*2.5],[2348.7,pz+side*2.5],.11,6.251,pickupLine);
  }
  b.strip([2351.4,pz-5.7],[2358.6,pz-5.7],.13,6.25,white);
  for(const x of [2327,2334,2341,2348]){
    b.strip([x-1.1,pz-1.5],[x+.63,pz],.24,6.25,pickupLine);
    b.strip([x+.63,pz],[x-1.1,pz+1.5],.24,6.25,pickupLine);
  }
  stamp(b,"CAR",[2346,6.27,pz+4.4],[0,0,1],[1,0,0],.62,white);
  stamp(b,"P1",[2353.5,6.26,pz-7.1],[1,0,0],[0,0,-1],.55,white);
  for(let z=pz+11;z< -4510;z+=15){
    b.strip([2355,z-2.8],[2355,z+2.8],.16,6.23,yellow);
    b.strip([2355,z+2.8],[2353.7,z+1.2],.19,6.23,yellow);
    b.strip([2355,z+2.8],[2356.3,z+1.2],.19,6.23,yellow);
  }
  stamp(b,"CITY",[2357.1,6.251,pz+29],[-1,0,0],[0,0,1],.60,white);
  for(const dz of [-3.2,3.2]){
    b.beam([2384,6.16,-4563+dz],[2384,10.8,-4563+dz],.12,silver,6);
    solid(grid,2384,-4563+dz,.24,.24,6.16,10.8);
  }
  near.box(2384.08,-4563,.22,8.7,8.2,10.45,ink);
  for(let i=0;i<12;i++){const a=i*Math.PI/6;near.top(ellipse(px+57*Math.cos(a),pz+57*Math.sin(a),.4,.4,6),6.24,skin(0x65c9a3,6));}
  b.top(rectangle(2355,-4405,24,210),6.12,asphalt);
  b.strip([2355,-4510],[2355,-4300],.18,6.19,yellow);
  grid.addDeck([{x:2355,z:-4510,y:6.12},{x:2355,z:-4300,y:6.12}],12);
  // Two-way curb road and the taxi/crew apron share a paved exit beside the landing pad.
  const curb:P2[]=[[2355,-4460],[2420,-4518],[2450,-4582],[2490,-4613],[3215,-4613],[3273,-4591],[3370,-4555]];
  for(let i=1;i<curb.length;i++){
    b.strip(curb[i-1],curb[i],9.3,6.17,asphalt);
    near.strip(curb[i-1],curb[i],.16,6.205,yellow);
  }
  b.strip([2220,-4586],[2194,-4770],8,6.16,apron);
  b.strip([2220,-4586],[2194,-4770],.17,6.193,yellow);
  b.top(rectangle(2824,-4629,747,15),6.20,skin(0xcabfb0));
  // Separate canopies keep the glazed barrel exposed along the land-side terminal frontage.
  for(let k=0;k<4;k++){
    const x=2540+k*181;
    b.box(x,-4631,151,12,14.8,15.5,silver);
    for(let j=0;j<7;j++){
      const px=x-65+j*21;
      near.beam([px,6.2,-4631],[px+3.5,15,-4626],.32,silver,5);
      near.beam([px,6.2,-4631],[px-3.5,15,-4635],.32,silver,5);
      near.box(px,-4634.1,5.1,2.8,6.2,8.7,glass,0,silver);
    }
  }
  // Baggage tractors, dollies and buses at the gate line lend roof-height scale to the ramp.
  for(let k=0;k<12;k++){
    const x=2502+k*57,z=-4787-(k%3)*4.5;
    const paint=k%3===1?skin(0xd8b968):skin(0xd6d5c6);
    near.box(x,z,2,3.6,6.2,7.35,paint);
    near.box(x,z+.55,1.7,1.35,7.34,8.5,glass,0,white);
    for(let j=0;j<3;j++){
      const zz=z-4-j*3.4;
      near.box(x,zz,1.7,2.85,6.35,6.75,ink);
      near.box(x,zz,1.45,2.3,6.75,7.57,paint);
    }
  }
  terminal(b,near,grid,2440,3244,-4682,47,true);
  terminal(b,near,grid,3310,3700,-4684,40);
  b.box(3277,-4680,66,14,11.3,18,glass,0,silver);solid(grid,3277,-4680,66,14,11.3,18);
  stamp(near,"DUBAI",[2771,13.2,-4729.13],[-1,0,0],[0,1,0],1.06,white);
  for(const [index,gate] of STANDS.entries()){
    const x=gate.x-4700,z0=-4730,stop=-4760;
    passengerBridge(b,near,grid,[x-19,15.75,z0+1],[x-4.7,11.65,stop-7]);
    if(gate.kind==="wide"||index===2)passengerBridge(b,near,grid,[x-30,18.9,z0+1],[x-8.1,13.3,stop-19.8]);
    const half=gate.kind==="wide"?29:22,tip=z0-114;
    near.strip([x,stop+1],[x,-4935],.28,6.175,yellow);
    near.strip([x-2.9,stop-3],[x+2.9,stop-3],.27,6.18,yellow);
    const perimeter=skin(0xb44937);
    for(const s of [-1,1]){
      near.strip([x+s*half,z0-12],[x+s*half,tip+8],.18,6.171,perimeter);
      near.strip([x+s*half,tip+8],[x+s*(half-6),tip],.18,6.171,perimeter);
      for(let j=0;j<8;j++){
        const z=z0-11-j*4.3;
        near.strip([x+s*half,z],[x+s*(half+2.5),z-2.3],.10,6.189,white);
      }
    }
    stamp(near,"A"+(index+1),[x-3.4,6.19,z0-22],[1,0,0],[0,0,-1],.77,yellow);
    near.box(x-6,z0-1,7,.6,16,19.7,ink);
    stamp(near,"A"+(index+1),[x-3.4,16.3,z0-1.32],[-1,0,0],[0,1,0],.54,bright);
  }
  for(const x of [980,1280,1505]){
    b.box(x,-4735,100,56,6.13,20.2,skin(0xc2bcb0),0,silver);
    b.box(x,-4763.1,81,.5,6.14,17,skin(0x657376,2));
    solid(grid,x,-4735,100,56,6.1,20.2);
  }
  const towerX=2020,towerZ=-4662,shaft=skin(0xd0bb99),cab=skin(0x345762,1);
  b.cylinder(towerX,towerZ,13.4,13.4,6.14,11.3,limestoneTint,16);
  b.cylinder(towerX,towerZ,9.0,5.8,11.3,60.1,shaft,16);
  b.cylinder(towerX,towerZ,5.8,10.55,60.1,66.9,shaft,16);
  b.cylinder(towerX,towerZ,10.55,14.1,66.9,69.7,silver,16);
  b.cylinder(towerX,towerZ,14.1,16.0,69.7,76.3,cab,16);
  b.cylinder(towerX,towerZ,16.3,16.3,76.3,77.35,silver,16);
  b.cylinder(towerX,towerZ,16.3,12.9,77.35,79.1,silver,16);
  b.cylinder(towerX,towerZ,12.9,7.8,79.1,80.4,silver,16);
  for(let i=0;i<16;i++){
    const a=i*Math.PI/8,c=Math.cos(a),s=Math.sin(a);
    near.beam([towerX+c*14.1,69.7,towerZ+s*14.1],[towerX+c*16.07,76.4,towerZ+s*16.07],.17,silver,6);
  }
  b.beam([towerX,80.4,towerZ],[towerX,93,towerZ],.24,silver,7);
  b.beam([towerX-2.1,90.1,towerZ],[towerX+2.1,90.1,towerZ],.13,silver,5);
  near.cylinder(towerX,towerZ,.29,.29,93,93.6,skin(0xf35447,6),8);
  solid(grid,towerX,towerZ,18,18,6.1,66.9);solid(grid,towerX,towerZ,29,29,66.9,80.4);
  b.top(ellipse(towerX+21,towerZ+18,8,7),6.16,pool);
  for(let i=0;i<13;i++){
    const x=2465+i*63;
    near.palm(x,-4619,6.1,8+(i%3),i*.42);
    near.palm(x,-4610,6.1,7+(i%4),i+.1);
  }
  for(const x of [1000,1480,2540,2970,3135]){
    b.beam([x,6.13,-4909],[x,28.8,-4909],.34,silver,6);
    b.box(x,-4909,5.4,1.9,28.5,29.1,silver,0,bright);
  }
}
// Surveyed terminal extents in a runway-aligned frame. Keep the working
// taxiway and the spaceport's arrival circle free of terminal geometry.
function airportCampus(b:Batch,near:Batch,grid:SolidGrid){
  const paint=skin(0xc1bfb4,4),steel=skin(0xa9b5b8,2),tint=skin(0x405b70,1),red=skin(0xad4636);
  const forecourt=(x:number,z:number,w:number,d:number)=>{
    b.top(rectangle(x,z,w,d),6.09,paint);
    for(const side of [-1,1])near.strip([x-w/2,z+side*(d/2-5)],[x+w/2,z+side*(d/2-5)],.18,6.18,white);
  };
  const road=(a:P2,c:P2,w=7)=>{
    b.strip(a,c,w,6.14,asphalt);near.strip(a,c,.14,6.21,yellow);
  };
  // Terminal 2, freight apron and the Emirates engineering hangars.
  forecourt(2290,-5825,3650,437);
  road([492,-5638],[4100,-5638],15);
  for(const x of [588,1530,2410,3340,4000]){
    road([x,-5526],[x,-5638],15);
    for(const s of [-1,1])road([x,-5598],[x+s*65,-5638],12);
  }
  road([546,-5941],[3414,-5941]);
  for(let x=724;x<1350;x+=75){
    b.box(x,-5847,75,69,6.09,16.4,tint,0,steel);
    b.box(x,-5847,75,76,16.4,17.2,silver);
    solid(grid,x,-5847,75,69,6,17.2);
    b.box(x,-5847,42,42,17.2,20.5,steel,0,white);
    for(const side of [-1,1]){
      b.box(x,-5847+side*38,65,11,11,11.5,steel);
      for(let i=-3;i<=3;i++)near.box(x+i*10,-5847+side*36,.53,1,6,16.6,white);
    }
    near.strip([x,-5655],[x,-5783],.2,6.16,yellow);
    for(let s=-1;s<=1;s+=2)near.strip([x+s*32,-5680],[x+s*32,-5795],.16,6.17,red);
  }
  for(const x of [2020,2160,2300,2440,3545,3660,3775,3890,4005]){
    const large=x>3400,z=large?-5894:-5873,w=large?110:135,h=large?36:21;
    b.box(x,z,w,91,6,h,steel,0,white);
    solid(grid,x,z,w,91,6,h);
    b.box(x,z+45.7,w-7,.6,6.16,h-4,ink);
    b.box(x,z+46.1,w-11,.35,6.18,h-5,large?steel:tint);
    b.box(x,z+46,w,.87,h-3.3,h-1.2,red);
    for(let i=-4;i<=4;i++){
      near.box(x+i*(w-20)/9,z+46.4,.29,.46,6.15,h-5,white);
      b.box(x+i*(w-20)/9,z,2.2,74,h,h+.32,tint);
    }
    near.strip([x,-5662],[x,z+51],.22,6.165,yellow);
  }
  // Terminal 1 and the C gates west of the hangar / tower complex.
  forecourt(1449,-4664,1222,657);
  terminal(b,near,grid,1310,1937,-4543,37);
  terminal(b,near,grid,1105,1905,-4644,30);
  for(let x=1155;x<1900;x+=92){
    const a:P2=[x,-4676],c:P2=[x+22,-4705];
    b.box(a[0],a[1],10,11,6.1,19,tint,0,steel);
    b.beam([a[0],15,a[1]],[c[0],11,c[1]],2.7,steel,6);
    b.cylinder(c[0],c[1],1,1,6.1,12,ink,6);
  }
  for(const x of [1420,1610,1800])b.box(x,-4595,17,55,10.2,19,tint,0,steel);
  road([935,-4468],[2140,-4468],11);road([2140,-4468],[2355,-4413]);
  // Landside arrivals, car parks and Emirates headquarters.
  b.box(3169,-4514,225,77,6,31,tint,0,steel);solid(grid,3169,-4514,225,77,6,31);
  for(let j=0;j<6;j++)near.box(3169,-4514,227,79,10+3.7*j,10.7+3.7*j,white);
  for(const cx of [1245,1566,1900,2670,2910,3550]){
    const z=cx<2100?-4394:-4510;
    forecourt(cx,z,216,116);
    road([cx-100,z-48],[cx+100,z-48],5);
    for(let j=0;j<4;j++){
      const zz=z-25+j*21;
      b.box(cx,zz,182,9,9.28,9.53,white);
      for(let i=0;i<13;i++){
        const x=cx-86+i*14;
        near.box(x,zz,.29,.39,6,9.32,steel);
        for(let k=0;k<4;k++){
          if((i+j+k)%4===0)continue;
          const xx=x+k*3.1+1.55;
          near.box(xx,zz,1.86,4.37,6.22,7.13,[silver,tint,ink,white,red][(i+k*3+j)%5]);
          near.box(xx,zz,1.78,2.54,7.10,7.63,tint,0,silver);
        }
      }
    }
  }
}

const limestoneTint=skin(0xc1bcae);
