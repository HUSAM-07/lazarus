import type {SolidGrid} from "../city/solids";
import {LINKS,STANDS} from "../airport/plan";
import {solid} from "./landmarkBuildings";
import {Batch,asphalt,bright,ellipse,glass,pool,rectangle,silver,skin,type P2,type Tint} from "./landmarkKit";
import type {Point} from "./landmarkIslands";

export const DXB={runwayZ:-5210,taxiZ:-5050,padX:2300,padZ:-4590,padY:6.16,runwayY:6.15};
const runway=skin(0x44484b,4),apron=skin(0xadaca4,4),yellow=skin(0xd3ab42),white=skin(0xe4e3d9),ink=skin(0x364749);
const letters:Record<string,string>={
  A:"010101111101101",B:"110101110101110",D:"110101101101110",I:"111010010010111",U:"101101101101111",X:"101101010101101",
  C:"111100100100111",R:"110101110101101",T:"111010010010010",Y:"101101010010010",H:"101101111101101",P:"110101110100100","0":"111101101101111","1":"010110010010111","2":"111001111100111",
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
function terminal(b:Batch,near:Batch,grid:SolidGrid,x0:number,x1:number,z:number,r:number){
  const len=x1-x0,mid=(x0+x1)*.5,base=6.19,eave=base+13;
  b.box(mid,z,len,r*2,base,eave,glass,0,silver);
  const n=18,rz=r+2,ry=23;
  const arch=(x:number,theta:number,extra=0):Point=>[x,eave+(ry+extra)*Math.sin(theta),z+(rz+extra)*Math.cos(theta)];
  const bands=Math.ceil(len/22);
  for(let j=0;j<bands;j++){
    const a=x0+j*len/bands,c=x0+(j+1)*len/bands;
    for(let i=0;i<n;i++){
      const t=i*Math.PI/n,u=(i+1)*Math.PI/n;
      const roof=(i===7||i===8||i===9||i===10)&&j%9>1?glass:(i%5===1?skin(0xb7c4c8,2):silver);
      b.face([arch(a,t),arch(c,t),arch(c,u),arch(a,u)],roof,[0,Math.sin((u+t)/2),Math.cos((u+t)/2)]);
      if(j%2===0)near.face([arch(a,t,.13),arch(a+.85,t,.13),arch(a+.85,u,.13),arch(a,u,.13)],white,[0,Math.sin((u+t)/2),Math.cos((u+t)/2)]);
    }
  }
  for(const x of [x0,x1]){
    const vertices:Point[]=[];for(let i=0;i<=n;i++)vertices.push(arch(x,i*Math.PI/n));
    b.face(vertices,glass,[x===x0?-1:1,0,0]);
  }
  // The barrel vault has progressively narrower collision terraces.
  for(let i=0;i<8;i++){
    const a=i/8*Math.PI/2,c=(i+1)/8*Math.PI/2;
    solid(grid,mid,z,len,Math.cos(a)*rz*2,i===0?base:eave+Math.sin(a)*ry,eave+Math.sin(c)*ry);
  }
  for(let i=0;i<Math.floor(len/18);i++){
    const x=x0+7+18*i;
    near.box(x,z-r-.1,1.1,1.1,base,eave+1,silver);
    near.box(x,z+r+.1,1.1,1.1,base,eave+1,silver);
  }
}

export function airfield(b:Batch,near:Batch,grid:SolidGrid){
  const {runwayZ:z,taxiZ:tz,padX:px,padZ:pz}=DXB;
  b.top(rectangle(2300,-4990,3750,700),6.04,skin(0xb09a7f));
  b.top(rectangle(2300,z,3580,83),6.09,skin(0x767773,4));
  b.top(rectangle(2300,z,3540,62),6.15,runway);
  grid.addDeck([{x:530,z,y:6.15},{x:4070,z,y:6.15}],31);
  for(const side of [-1,1]){
    b.strip([530,z+side*29.8],[4070,z+side*29.8],.43,6.19,white);
    for(let i=0;i<70;i++)b.top(ellipse(538+i*51,z+side*32,.56,.56,5),6.27,bright);
  }
  for(let x=619;x<3990;x+=62)b.strip([x,z],[x+28,z],.44,6.21,white);
  for(const [x,side,mark] of [[550,1,"09"],[4050,-1,"27"]] as const){
    for(let i=-7;i<=7;i++)if(i!==0){
      const offset=(i-Math.sign(i)*.35)*3.5;
      b.strip([x+side*10,z+offset],[x+side*42,z+offset],.94,6.205,white);
    }
    stamp(b,mark,[x+side*65,6.23,z-side*10.5],[0,0,side],[side*1.65,0,0],3,white);
    for(const s of [-1,1]){
      b.top(rectangle(x+side*310,z+s*17,44,7),6.205,white);
      for(let k=1;k<=4;k++)b.top(rectangle(x+side*(140+k*152),z+s*20,23,2),6.206,white);
      for(let i=0;i<6;i++)b.top(ellipse(x,z+s*(4+i*4.8),.7,.7,6),6.27,skin(0x6fe68d,6));
    }
  }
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
  terminal(b,near,grid,2440,3244,-4682,47);
  terminal(b,near,grid,3310,3700,-4684,40);
  b.box(3277,-4680,66,14,11.3,18,glass,0,silver);solid(grid,3277,-4680,66,14,11.3,18);
  stamp(near,"DUBAI",[2771,13.2,-4729.13],[-1,0,0],[0,1,0],1.06,white);
  for(const [index,gate] of STANDS.entries()){
    const x=gate.x-4700,z0=-4730,stop=-4760;
    const left:P2=[x-7,z0],right:P2=[x-4,stop+6];
    b.beam([left[0],15,left[1]],[right[0],11.3,right[1]],2.05,silver,4);
    b.cylinder(right[0],right[1],2.4,2.4,7.1,13.2,glass,10,silver);
    near.strip([x,stop+1],[x,-4935],.28,6.175,yellow);
    near.strip([x-2.9,stop-3],[x+2.9,stop-3],.27,6.18,yellow);
    near.box(x-6,z0-1,7,.6,16,19.7,ink);
    stamp(near,"A"+(index+1),[x-3.4,16.3,z0-1.32],[-1,0,0],[0,1,0],.54,bright);
    solid(grid,(left[0]+right[0])/2,(left[1]+right[1])/2,3.8,25,9.8,15.9);
  }
  for(const x of [980,1280,1505]){
    b.box(x,-4735,100,56,6.13,20.2,skin(0xc2bcb0),0,silver);
    b.box(x,-4763.1,81,.5,6.14,17,skin(0x657376,2));
    solid(grid,x,-4735,100,56,6.1,20.2);
  }
  const towerX=2020,towerZ=-4662;
  b.cylinder(towerX,towerZ,12,6.1,6.14,57,limestoneTint,12);
  b.cylinder(towerX,towerZ,7.4,12.6,55,61,silver,12);
  b.cylinder(towerX,towerZ,12.6,14.1,61,70,glass,12);
  b.cylinder(towerX,towerZ,14.4,11,70,72,silver,12);
  b.beam([towerX,72,towerZ],[towerX,85,towerZ],.32,silver,6);
  solid(grid,towerX,towerZ,12,12,6.1,57);solid(grid,towerX,towerZ,19,19,55,72);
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
const limestoneTint=skin(0xc1bcae);
