import type {Point} from "./landmarkIslands";
import {Batch,bright,rectangle,silver,skin,type Tint} from "./landmarkKit";

export type CraftKind="flybridge"|"sport"|"sail"|"tender";
export interface Yacht {
  x:number;z:number;angle:number;length:number;beam:number;kind:CraftKind;livery:number;
}

const enamel=skin(0xf0eee4),cream=skin(0xe3dfd2),chrome=skin(0xb9cbcd,2),teak=skin(0xad815b),
  grain=skin(0x6b5743),window=skin(0x284656,1),black=skin(0x1b303a),
  green=skin(0x89fbb6,6),red=skin(0xff7856,6),linen=skin(0xe6d4b3),cloth=skin(0x59666a),
  rope=skin(0xc3ac86),rubber=skin(0x30373b),cap=skin(0xa2adb0,2),draft=skin(0x2e4547);
const paints=[enamel,enamel,skin(0x244752,2),skin(0x7d9b9c,2),enamel,skin(0x394b52,2)];
const stripes=[skin(0x3e6371,2),skin(0x888476,2),skin(0xb5c3bf,2)];
const stations=[
  [0,.805,0],[.035,.890,.005],[.107,.968,.012],[.211,1,.041],[.345,.994,.075],[.487,.961,.104],
  [.604,.885,.159],[.707,.760,.238],[.790,.626,.318],[.867,.466,.472],[.925,.288,.625],[.968,.140,.786],
  [.991,.045,.912],[1,.012,1],
] as const;

function line(b:Batch,points:Point[],r:number,t:Tint,n=6){
  for(let i=1;i<points.length;i++)b.beam(points[i-1],points[i],r,t,n);
}

/** Lying at nominal sea level, local longitudinal coordinate running from transom to stem. */
export function yacht(body:Batch,near:Batch,v:Yacht) {
  const {x,z,angle,length:L,beam:B,kind,livery}=v,c=Math.cos(angle),s=Math.sin(angle);
  const at=(u:number,w:number,y:number):Point=>[x+u*c+w*s,y,z-u*s+w*c];
  const point=(t:number,w:number,y:number)=>at(t*L,w*B*.5,y);
  const span=(t:number)=>{
    let i=1;while(i<stations.length-1&&t>stations[i][0])i++;
    const a=stations[i-1],b=stations[i],k=(t-a[0])/(b[0]-a[0]);
    return [a[1]+(b[1]-a[1])*k,a[2]+(b[2]-a[2])*k] as const;
  };
  const small=kind==="tender",sailing=kind==="sail",fly=kind==="flybridge";
  const floor=small?.69:1.08+L*.022,deck=(t:number)=>floor+span(t)[1]*(small?.31:.58);
  const section=(t:number,side:number)=>{
    const [w,bow]=span(t),h=deck(t),low=-(small?.36:.69)+bow*.66;
    return [
      point(t+.031*bow,w*.048*side,low),
      point(t+.011*bow,w*.59*side,low+(h-low)*.221),
      point(t,w*.839*side,-.132+bow*.17),
      point(t,w*.888*side,.138+bow*.10),
      point(t,w*.929*side,.219+bow*.098),
      point(t,w*.972*side,h-.244),
      point(t,w*.992*side,h-.119),
      point(t,w*side,h-.053),
      point(t,w*.989*side,h),
    ];
  };
  const color=paints[livery%paints.length],trim=stripes[livery%3];
  const finish=[draft,draft,color,trim,color,color,chrome,enamel];
  for(let i=1;i<stations.length;i++){
    const a=stations[i-1][0],b=stations[i][0],wa=stations[i-1][1],wb=stations[i][1],ha=deck(a),hb=deck(b);
    for(const side of [-1,1]){
      const p=section(a,side),q=section(b,side);
      for(let j=1;j<p.length;j++)body.face([p[j-1],q[j-1],q[j],p[j]],finish[j-1],[side*s,.08,side*c]);
      body.face([point(a,wa*.987*side,ha),point(b,wb*.987*side,hb),point(b,wb*.82*side,hb+.019),
        point(a,wa*.82*side,ha+.019)],enamel,[0,1,0]);
    }
    const h=(u:number)=>u<.21?deck(u)+.018:deck(u)+.03;
    body.face([point(a,-wa*.82,h(a)),point(b,-wb*.82,h(b)),point(b,wb*.82,h(b)),point(a,wa*.82,h(a))],
      a<.26?teak:a>.73&&sailing?teak:enamel,[0,1,0]);
  }
  const p=section(0,-1),q=section(0,1);
  for(let j=1;j<p.length;j++)body.face([p[j-1],q[j-1],q[j],p[j]],finish[j-1],[-c,0,s]);
  const box=(batch:Batch,u:number,w:number,l:number,d:number,y0:number,y1:number,t:Tint,top=t)=>{
    const [px,,pz]=at(u,w,0);batch.box(px,pz,l,d,y0,y1,t,angle,top);
  };
  const transom=small?.68:Math.min(1.38,L*.076),platform=small?.31:floor-.62;
  box(body,-transom*.49,0,transom,B*.771,platform-.125,platform,enamel,teak);
  for(let i=0;i<6;i++){
    const [px,,pz]=at(-transom*.94+i*transom/6,0,0);
    near.top(rectangle(px,pz,.017,B*.747,angle),platform+.006,grain);
  }
  for(const side of [-1,1]){
    for(let i=0;i<3;i++)box(near,.075+i*.19,side*B*.298,.213,.362,platform+i*(floor-platform)/3,
      platform+i*(floor-platform)/3+.086,teak);
    const tie=side*B*.355;
    box(near,L*.075,tie,.228,.112,floor+.055,floor+.099,chrome);
    box(near,L*.074,tie,.362,.053,floor+.092,floor+.154,chrome);
    const nav=side<0?green:red;
    box(near,L*.607,side*B*.414,.157,.088,deck(.61)+.355,deck(.61)+.415,nav);
    for(const t of small?[.35,.66]:[.165,.422,.64]){
      const [w]=span(t),a=point(t,w*side*1.036,deck(t)-.218);
      near.beam(point(t,w*side*.95,deck(t)+.077),a,.015,rope,5);
      near.cylinder(a[0],a[2],.10,.18,.279,deck(t)-.365,linen,8);
      near.cylinder(a[0],a[2],.18,.086,deck(t)-.365,deck(t)-.216,linen,8);
      near.cylinder(a[0],a[2],.181,.176,deck(t)-.58,deck(t)-.54,cap,8);
    }
    const rail=sailing?.59:small?.34:.68;
    const railPts=[.762,.815,.871,.923,.964,.987];
    const rails=railPts.map(t=>point(t,span(t)[0]*side*.943,deck(t)+rail));
    line(near,rails,small?.017:.025,chrome);
    for(let i=0;i<rails.length-1;i++){
      const [ax,,az]=rails[i],t=railPts[i];
      near.beam([ax,deck(t)+.006,az],rails[i],.020,chrome,5);
      if(sailing)near.beam([ax,deck(t)+.29,az],[rails[i+1][0],deck(railPts[i+1])+.29,rails[i+1][2]],.013,silver,5);
    }
    if(!small){
      for(const t of [.318,.425,.540]){
        const spanW=span(t)[0]*.988*side,lo=deck(t)-.667,hi=lo+.254,f=t+.068;
        body.face([point(t,spanW,lo),point(f,span(f)[0]*.988*side,lo+.065),
          point(f,span(f)[0]*.988*side,hi),point(t,spanW,hi-.034)],window,[s*side,0,c*side]);
      }
    }
  }
  for(let i=0;i<9;i++){
    const [px,,pz]=at(.18+i*.217,0,0);
    near.top(rectangle(px,pz,.014,B*.754,angle),floor+.023,grain);
  }
  const pads=small?1.18:sailing?1.63:2.12;
  for(const side of [-1,1]){
    const w=side*B*.112;
    box(near,L*.790,w,pads,B*.211,deck(.777)+.075,deck(.79)+.19,linen);
    box(near,L*.824,w,pads*.19,B*.195,deck(.79)+.19,deck(.815)+.252,linen);
  }
  box(near,L*.910,0,.267,.396,deck(.91)+.015,deck(.91)+.061,cap);
  near.beam(point(.946,0,deck(.947)+.037),point(.991,0,deck(.989)-.11),.043,chrome,7);
  if(small){
    for(const side of [-1,1]){
      const edge=stations.map(([t,w])=>point(t,side*w,deck(t)-.157));
      line(body,edge,.211,black,9);
      box(body,-.165,side*B*.214,.60,.423,.159,.866,rubber);
      box(near,-.161,side*B*.214,.414,.437,.773,.817,cap);
      box(near,L*.265,side*B*.174,.614,.518,floor+.068,floor+.329,linen);
    }
    box(body,L*.50,0,.642,.744,floor+.024,floor+.785,enamel);
    box(body,L*.557,0,.164,.694,floor+.785,floor+1.189,window);
    box(near,L*.471,0,.246,.564,floor+.795,floor+.829,cloth);
    near.beam(point(.46,-.203,floor+.818),point(.446,-.184,floor+1.035),.029,chrome,7);
    return;
  }

  // Sloping waist, dark glazing ribbons, and a cambered roof lifted clear of the side decks.
  const raised=fly?1.61:sailing?.93:1.39;
  const cabin=[
    [.202,.701,.188,.674,.96],[.290,.811,.288,.752,1.0],[.433,.810,.423,.750,1.03],
    [.553,.737,.541,.650,1.002],[.655,.655,.619,.565,.90],[.729,.508,.660,.462,.756],
  ] as const;
  const bottom=(v:typeof cabin[number],side:number)=>point(v[0],v[1]*side,deck(v[0])-.063);
  const top=(v:typeof cabin[number],side:number)=>point(v[2],v[3]*side,deck(.45)+raised*v[4]+.276);
  for(let i=1;i<cabin.length;i++){
    const a=cabin[i-1],q=cabin[i];
    for(const side of [-1,1]){
      const lo=bottom(a,side),mid=bottom(q,side),hi=top(a,side),to=top(q,side);
      const lift=(p:Point,v:Point,t:number):Point=>[p[0]+(v[0]-p[0])*t,p[1]+(v[1]-p[1])*t,p[2]+(v[2]-p[2])*t];
      const o=lift(lo,hi,.273),n=lift(mid,to,.269),u=lift(lo,hi,.896),w=lift(mid,to,.892);
      body.face([lo,mid,n,o],enamel,[side*s,0,side*c]);
      body.face([o,n,w,u],window,[side*s,0,side*c]);
      body.face([u,w,to,hi],enamel,[side*s,0,side*c]);
      line(near,[o,n],.021,cap,5);
      if(i!==1)near.beam(n,to,.041,black,6);
    }
    const [aL,aR,bL,bR]=[top(a,-1),top(a,1),top(q,-1),top(q,1)];
    const h=(p:Point,r:Point):Point=>[(p[0]+r[0])*.5,p[1]+.093,(p[2]+r[2])*.5];
    body.face([aL,bL,h(bL,bR),h(aL,aR)],enamel,[0,1,0]);
    body.face([h(aL,aR),h(bL,bR),bR,aR],enamel,[0,1,0]);
  }
  for(const [end,face] of [[cabin[0],-1],[cabin[cabin.length-1],1]] as const){
    const l=(u:number,t:number):Point=>{
      const a=bottom(end,u),b=top(end,u);
      return [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
    };
    for(let i=0;i<6;i++){
      const a=(i-3)/3,b=(i-2)/3;
      body.face([l(a,0),l(b,0),l(b,.214),l(a,.214)],cream,[face*c,0,-face*s]);
      body.face([l(a,.214),l(b,.214),l(b,.918),l(a,.918)],window,[face*c,0,-face*s]);
      body.face([l(a,.918),l(b,.918),l(b,1),l(a,1)],enamel,[face*c,0,-face*s]);
      if(i%2===0)near.beam(l(a,.215),l(a,.936),.034,cap,6);
    }
  }

  const cabinY=deck(.45)+raised+.40,bridge=cabinY+(fly?.67:.31);
  for(const side of [-1,1]){
    if(sailing)continue;
    box(near,L*.36,side*B*.21,1.27,.667,cabinY-.035,cabinY+.283,linen);
    box(near,L*.31,side*B*.23,.256,.718,cabinY+.255,cabinY+.644,linen);
    box(body,L*.542,side*B*.164,.622,.86,cabinY,cabinY+.516,cream);
    box(body,L*.569,side*B*.165,.145,.838,cabinY+.505,cabinY+.753,window);
  }
  if(fly){
    // Pipe supports with a low oversized radar arch dark on the underside.
    const crown=cabinY+1.508;
    for(const side of [-1,1]){
      const w=side*B*.278;
      line(body,[at(L*.300,w,bridge-.21),at(L*.345,w*1.05,crown-.143),at(L*.498,w*.939,crown)],.108,enamel,8);
      line(near,[at(L*.265,w*.95,cabinY+.016),at(L*.270,w*.95,cabinY+.656),at(L*.491,w*.98,cabinY+.656)],.023,chrome,5);
    }
    const hood=(w:number,u:number,y:number)=>at(L*u,B*w,y);
    const lid=[hood(-.351,.276,crown),hood(-.395,.322,crown+.018),hood(-.366,.515,crown+.028),
      hood(-.292,.571,crown),hood(.292,.571,crown),hood(.366,.515,crown+.028),hood(.395,.322,crown+.018),hood(.351,.276,crown)];
    body.face(lid,enamel,[0,1,0]);
    body.face(lid.map(([a,y,b]):Point=>[a,y-.087,b]),black,[0,-1,0]);
    for(let i=0;i<lid.length;i++){
      const p=lid[i],q=lid[(i+1)%lid.length];
      body.face([p,q,[q[0],q[1]-.087,q[2]],[p[0],p[1]-.087,p[2]]],cream);
    }
    box(near,L*.398,0,.318,.527,crown+.03,crown+.236,enamel);
    box(near,L*.399,0,.125,1.36,crown+.235,crown+.345,silver);
    near.beam(at(L*.37,-B*.172,crown),at(L*.368,-B*.169,crown+.86),.017,chrome,5);
    near.beam(at(L*.43,B*.212,crown),at(L*.40,B*.227,crown+.99),.014,chrome,5);
  } else if(sailing){
    const mast=cabinY+7.22+L*.11,step=L*.532;
    near.beam(at(step,0,deck(.53)+.55),at(step,0,mast),.064,chrome,9);
    near.beam(at(step,0,cabinY+.94),at(L*.252,0,cabinY+.94),.047,chrome,7);
    near.beam(at(step-.04,0,cabinY+1.001),at(L*.265,0,cabinY+.994),.116,cloth,8);
    for(const side of [-1,1])near.beam(at(step,0,mast-.461),at(L*.472,side*B*.427,deck(.49)+.219),.013,chrome,5);
    near.beam(at(step,0,mast),at(L*.943,0,deck(.943)+.31),.013,chrome,5);
    near.beam(at(step,0,mast-.15),at(L*.037,0,deck(.036)+.31),.013,chrome,5);
    box(near,step,0,.216,.113,mast-.045,mast+.066,bright);
  } else {
    box(near,L*.448,0,.481,1.07,bridge-.17,bridge+.011,black);
    box(near,L*.44,0,.124,1.259,bridge+.003,bridge+.121,silver);
    near.beam(at(L*.41,B*.214,cabinY-.10),at(L*.40,B*.211,bridge+.947),.017,chrome,6);
    box(near,L*.34,0,.274,.49,cabinY-.052,cabinY+.298,enamel);
  }
}
