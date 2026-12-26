import type {SolidGrid} from "../city/solids";
import type {Point} from "./landmarkIslands";
import {Batch,asphalt,bright,ellipse,glass,gold,grass,limestone,pool,rectangle,silver,skin,teal,type P2} from "./landmarkKit";

export function solid(grid:SolidGrid,x:number,z:number,w:number,d:number,y0:number,y1:number,angle=0){
  grid.add({x,z,hx:w/2,hz:d/2,y0,y1,angle});
}
const pale=skin(0xe5d9c5);
function wingPlan(angle:number,length:number,r:number):P2[]{
  const c=Math.cos(angle),s=Math.sin(angle),from=r*.29,end=Math.max(from+1,length-r);
  const point=(t:number,l:number):P2=>[l*c-r*Math.sin(t)*s+r*Math.cos(t)*c,l*s+r*Math.sin(t)*c+r*Math.cos(t)*s];
  const ring:P2[]=[];
  for(let i=0;i<=8;i++)ring.push(point(-Math.PI/2+i*Math.PI/8,end));
  for(let i=0;i<=8;i++)ring.push(point(Math.PI/2+i*Math.PI/8,from));
  return ring;
}

/** Three buttressed wings step back in succession round the central core. */
export function burj(main:Batch,close:Batch,grid:SolidGrid){
  const disk=ellipse(0,0,101,96,48);
  main.loft(disk,ellipse(0,0,96,90,48),6,9.1,limestone,pale);
  solid(grid,0,0,115,116,6,9.1);
  const angles=[.24,.24+2*Math.PI/3,.24+4*Math.PI/3];
  for(const angle of angles){
    const base=wingPlan(angle,94,21);
    main.loft(base,wingPlan(angle,92,19),9.1,20,teal,pale);
    main.loft(wingPlan(angle,95,21),wingPlan(angle,95,21),18.6,20.2,silver,pale);
  }
  const roof=[477,536,591],phase=[0,2,1];
  for(let arm=0;arm<3;arm++){
    const angle=angles[arm],steps=9+phase[arm],c=Math.cos(angle),s=Math.sin(angle);
    for(let i=0;i<steps;i++){
      const f=i/steps,f2=(i+1)/steps,y0=20+(roof[arm]-20)*f,y1=20+(roof[arm]-20)*f2;
      const length=80*Math.pow(1-f,.83)+9,r=15.4*(1-f*.60),topL=length-1.2,topR=r-.3;
      const foot=wingPlan(angle,length,r),top=wingPlan(angle,topL,topR);
      main.loft(foot,top,y0,y1,arm===1?glass:skin(0x82a8b7,1),silver);
      main.loft(wingPlan(angle,topL+.4,topR+.4),top,y1-1.55,y1+.35,silver,silver);
      solid(grid,length*.46*c,length*.46*s,length*.93,r*1.75,y0,y1,-angle);
      // Vertical stainless fins along the curved outer nose give the tower its silvery edge.
      for(let j=-2;j<=2;j++){
        const t=j*Math.PI/6;
        const u=length-r+r*Math.cos(t),v=r*Math.sin(t);
        const x=u*c-v*s,z=u*s+v*c;
        const u1=topL-topR+topR*Math.cos(t),v1=topR*Math.sin(t);
        close.beam([x,y0,z],[u1*c-v1*s,y1,u1*s+v1*c],.26,silver,4);
      }
    }
  }
  const spine=[[9,25],[190,22],[340,18],[475,14],[560,11],[605,8.8],[636,7.6],[660,5.3],[700,3.75],[730,2.38],[765,1.56],[804,.83],[834,.27]];
  for(let i=1;i<spine.length;i++){
    const [y,r]=spine[i-1],[top,r1]=spine[i];
    main.cylinder(0,0,r,r1,y,top,i<7?glass:silver,24,silver);
    solid(grid,0,0,r1*1.66,r1*1.66,y,top);
    if(i>4)main.cylinder(0,0,r1+.64,r1+.56,top-2,top,silver,16);
  }
  main.cylinder(0,0,.33,.24,832,834.4,bright,8);
  const lake=ellipse(170,17,79,101,48);
  main.top(ellipse(170,17,89,111,48),6.15,pale);
  main.top(lake,6.3,pool);
  main.ring(170,17,81,103,2,6.4,limestone);
  const plaza=skin(0xb6a790);
  for(let i=0;i<3;i++)close.ring(0,0,116+i*9,109+i*9,1.4,6.21,plaza);
  for(let n=0;n<36;n++){
    const a=n*Math.PI/18;
    if(Math.cos(a)>.73)continue;
    const x=134*Math.cos(a),z=128*Math.sin(a);
    close.top(ellipse(x,z,4.6,4.6,10),6.23,grass);
    close.palm(x,z,6.24,9+(n%3),a+.32);
  }
  for(let n=0;n<35;n++){
    const a=-1.04+n*.062,x=160+42*Math.cos(a),z=10+67*Math.sin(a);
    close.ring(x,z,1.85,1.85,.28,6.41,skin(0xa6e5dd),10);
  }
}

/** Glazed wings behind a double-curved fabric atrium, diagrid ribs and cantilevered landing disc. */
export function sail(main:Batch,close:Batch,grid:SolidGrid){
  const x=-1720,z=2770,white=skin(0xf0f1e8,2),fabric=skin(0xebe8d9),rib=skin(0xd4d6c8);
  main.top(ellipse(x,z,66,63),5.14,pale);
  main.loft(ellipse(x,z,60,51),ellipse(x,z,55,47),5.15,15,pale,pale);
  const half=(t:number)=>Math.max(2.5,43*(1-t**1.63)+6*Math.sin(Math.PI*t));
  const front=(t:number)=>21+26*Math.sin(Math.PI*t*.94)-32*t*t;
  const back=(t:number)=>-40+24*t;
  const y=(t:number)=>15+t*278;
  for(let i=0;i<16;i++){
    const a=i/16,b=(i+1)/16;
    const rim=(t:number):P2[]=>[[x+back(t),z],[x+front(t)-10,z-half(t)],[x+front(t),z-half(t)*.90],[x+front(t),z+half(t)*.90],[x+front(t)-10,z+half(t)]];
    main.loft(rim(a),rim(b),y(a),y(b),teal,i===15?silver:undefined);
    for(const side of [-1,1]){
      const profile=(t:number,u:number,offset=0):Point=>[x+front(t)+.8+11*Math.sin(Math.PI*t+.1)*(1-u*u)+offset,y(t),z+side*half(t)*u];
      for(let j=0;j<6;j++){
        const u=j/6,v=(j+1)/6,m=(a+b)/2;
        // The fabric pillows out between each pair of horizontal tension cables.
        const belly=(at:number)=>2.5*Math.sin(Math.PI*at)*Math.sin(Math.PI*(a+b)/2);
        main.face([profile(a,u),profile(a,v),profile(m,v,belly(v)),profile(m,u,belly(u))],fabric,[1,0,0]);
        main.face([profile(m,u,belly(u)),profile(m,v,belly(v)),profile(b,v),profile(b,u)],skin(0xf1eee3),[1,0,0]);
        close.beam(profile(a,u,.27),profile(a,v,.27),.32,rib,5);
      }
      const shoulder=(t:number):Point=>profile(t,.995,1.4);
      main.beam(shoulder(a),shoulder(b),1.6,white,6);
      if(side===1)main.beam(profile(a,0,1),profile(b,0,1),1.05,white,6);
      const outer=(t:number):Point=>[x+front(t)-8,y(t),z+side*half(t)];
      main.beam(outer(a),outer(b),1.88,white,7);
      main.beam([x+back(a),y(a),z],[x+back(b),y(b),z],2.95,white,8);
      if(i%3===1)main.beam([x+back(a)+1,y(a)+2,z],[x+front(b)-8,y(b),z+side*half(b)],1.83,white,7);
      const flank=(t:number,u:number):Point=>[x+back(t)+(front(t)-back(t)-8)*u,y(t),z+side*(half(t)*u+1.7)];
      if(i%4===0&&i<12){
        const next=(i+4)/16;
        main.beam(flank(a,.07),flank(next,1),2.2,white,8);
        main.beam(flank(a,1),flank(next,.07),1.85,white,8);
      }
    }
    const depth=front(b)-back(b);
    solid(grid,x+back(b)+depth*.64,z,depth*.69,half(b)*1.45,y(a),y(b));
    solid(grid,x+back(b)+depth*.20,z,depth*.38,half(b)*.65,y(a),y(b));
  }
  main.beam([x+back(.88),y(.88),z],[x-7,325,z],2.15,white,8);
  main.beam([x-7,325,z],[x-4,327,z],.65,silver,8);
  main.beam([x+front(.65),y(.65),z],[x+64,217,z],2.4,white,8);
  main.beam([x+28,186,z],[x+58,216,z],2.3,white,8);
  main.cylinder(x+66,z,14.5,15.5,216,218,white,36,skin(0x648678));
  close.ring(x+66,z,12.5,12.5,.55,218.03,bright,32);
  for(const dz of [-1.6,1.6])close.box(x+66,z+dz,6,.55,218.03,218.08,bright);
  close.box(x+66,z,.52,3.75,218.03,218.08,bright);
  solid(grid,x+66,z,21,21,216,218);
  main.loft(rectangle(x-33,z,17,46),rectangle(x-33,z,20,53),193,199,silver,glass);
  // A narrow arched causeway meets the mainland. Its drivable top slopes gently at both ends.
  const line=[{x:-1650,y:5.13,z},{x:-1616,y:7,z},{x:-1540,y:8.2,z},{x:-1450,y:6.15,z}];
  for(let i=1;i<line.length;i++){
    const a=line[i-1],b=line[i];
    main.face([[a.x,a.y,z-5.5],[b.x,b.y,z-5.5],[b.x,b.y,z+5.5],[a.x,a.y,z+5.5]],asphalt,[0,1,0]);
    for(const side of [-1,1])main.beam([a.x,a.y+.6,z+side*5.7],[b.x,b.y+.6,z+side*5.7],.35,silver,4);
  }
  grid.addDeck(line,5.5);
}

export function frame(main:Batch,close:Batch,grid:SolidGrid){
  const x=810,z=-2320,ornament=skin(0xf7ce75,2);
  main.top(ellipse(x,z,86,61),6.1,grass);
  main.top(rectangle(x,z,108,32),6.17,limestone);
  for(const side of [-1,1]){
    const px=x+side*43;
    main.box(px,z,11.5,17,6.17,155.7,gold,0,ornament);
    main.box(px,z,5.6,18,12,146,skin(0xbb954e,3));
    for(const dz of [-8.8,8.8]){
      main.box(px+side*5.5,z+dz,.9,.65,6.2,156,ornament);
      main.box(px-side*5.5,z+dz,.9,.65,6.2,156,ornament);
      for(let i=0;i<17;i++){
        const y=13+i*8;
        close.beam([px-4.8,y,z+dz],[px+4.8,y+6,z+dz],.25,ornament,4);
        close.beam([px+4.8,y+6,z+dz],[px-4.8,y+12,z+dz],.25,ornament,4);
      }
    }
    solid(grid,px,z,11.6,17,6,156);
  }
  main.box(x,z,98,17,144,156,gold,0,ornament);
  main.box(x,z,74,17.4,146.9,151.8,glass);
  for(const dz of [-8.8,8.8])for(const y of [144.4,153.5,155.8])main.box(x,z+dz,97,.8,y,y+.48,ornament);
  solid(grid,x,z,98,17,144,156);
  for(let i=0;i<16;i++){
    const a=i*Math.PI/8,px=x+72*Math.cos(a),pz=z+48*Math.sin(a);
    close.palm(px,pz,6.14,7.8,i);
  }
}
