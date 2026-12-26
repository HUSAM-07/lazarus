import {Vector3} from "three";
import type {Point} from "./landmarkIslands";
import {Batch,skin} from "./landmarkKit";
import {black,bolt,chrome,coat,dark,leather,light,line,metal,plate,rectZ,rubber,weave,type RoverDecals} from "./roverArt";

export const BUGGY_AXLES=[-1.38,1.38] as const;
export const BUGGY_WHEEL_RADIUS=.419;
export const BUGGY_SEAT:Point=[-.372,.835,.012];
export const BUGGY_EYE:Point=[-.372,1.515,.025];
export const BUGGY_HELM={x:-.372,y:1.197,z:-.389,rake:.43,radius:.161};

const clay=coat(0xac5036),warm=coat(0xcd754c),orange=coat(0xda8656),cage=metal(0x444947),
  chassis=metal(0x525759),bush=rubber(0x2b2f2d),darkMetal=metal(0x313639),skid=metal(0xc5b88d),
  spring=coat(0xd2a660),fabric=weave(0x423d36),seatLeather=leather(0x2c2e2c),thread=leather(0x8b7360),
  belts=weave(0xc28249),gray=skin(0x668183),headlamp=light(0xdaf4ed),rLamp=light(0xf75b50),darkLens=coat(0x5d3434);

function shock(b:Batch,base:Point,top:Point,radius:number,stretch:number){
  const a=new Vector3(...base),e=new Vector3(...top),d=e.clone().sub(a).normalize(),
    u=new Vector3(1,0,0).cross(d).normalize(),v=new Vector3().crossVectors(d,u).normalize();
  const stem=a.clone().lerp(e,.61),springBottom=a.clone().lerp(e,.14),springTop=a.clone().lerp(e,.85);
  b.beam(base,stem.toArray(),.021,chrome,10);
  b.beam(stem.toArray(),top,.038,darkMetal,12);
  b.beam(a.clone().lerp(e,.09).toArray(),a.clone().lerp(e,.16).toArray(),radius*1.05,bolt,12);
  b.beam(a.clone().lerp(e,.81).toArray(),a.clone().lerp(e,.87).toArray(),radius*1.05,skid,12);
  let last:Point=base;
  for(let i=0;i<=56;i++){
    const f=i/56,t=f*Math.PI*2*stretch;
    const p=springBottom.clone().lerp(springTop,f).addScaledVector(u,radius*Math.cos(t)).addScaledVector(v,radius*Math.sin(t)).toArray();
    if(i)b.beam(last,p,.0082,spring,6);
    last=p;
  }
  const c=top.slice() as Point;c[2]+=.113;
  const q=c.slice() as Point;q[1]-=.181;
  b.beam(c,q,.045,skid,12);
  b.beam(c,[c[0],c[1]-.043,c[2]],.048,darkMetal,10);
}

export function buggyShell(b:Batch,d:Batch,glass:Batch,decals:RoverDecals){
  const floor:[number,number][]=[[-.34,-1.741],[.34,-1.741],[.641,-.927],[.673,.867],[.499,1.652],[-.499,1.652],[-.673,.867],[-.641,-.927]];
  b.loft(floor,floor,.326,.444,darkMetal,chassis);
  b.face(floor.map(([x,z]):Point=>[x,.323,z]),skid,[0,-1,0]);
  b.box(0,-1.199,.62,.625,.408,.657,chassis);
  b.box(0,1.282,.75,.959,.427,.739,chassis);
  b.box(0,1.251,.706,.827,.639,.945,darkMetal);
  b.box(0,1.275,.598,.735,.879,1.021,gray);
  for(let i=-6;i<=6;i++)d.box(i*.043,1.22,.013,.695,1.021,1.033,darkMetal);
  d.beam([0,.53,.868],[0,.54,-1.15],.039,skid,9);
  for(const side of [-1,1]){
    const a=(x:number,y:number,z:number):Point=>[side*x,y,z];
    // Lower sill, front hoop, side roof bar and rear triangulation.
    const cageSide=[a(.653,.502,1.265),a(.689,.512,.685),a(.657,.510,-.970),a(.721,.858,-.828),
      a(.693,1.288,-.684),a(.565,1.843,-.301),a(.558,1.887,.385),a(.574,1.782,.719),a(.647,1.143,1.628),a(.653,.743,1.658)];
    line(b,cageSide,.033,cage);
    line(b,[a(.565,1.843,-.301),a(.552,1.881,-.201),a(.558,1.887,.385),a(.574,1.782,.719)],.036,cage);
    line(b,[a(.655,.502,1.279),a(.647,1.143,1.628),a(.693,1.159,.732),a(.574,1.782,.719)],.031,cage);
    line(b,[a(.659,.576,-.806),a(.680,.850,-.313),a(.666,.890,.491),a(.658,.795,.751),a(.677,.524,.835)],.027,cage);
    b.beam(a(.689,.515,.654),a(.710,.846,-.145),.023,chassis,8);
    // Sculpted side guards cover only the lower sill, leaving the cabin entirely open.
    const panel=[a(.665,.496,-.883),a(.718,.671,-.645),a(.735,.808,.035),a(.744,.869,.581),
      a(.720,.765,.768),a(.682,.548,.759)];
    plate(b,panel,clay,.026,[side,0,0]);
    b.face([a(.722,.686,-.636),a(.737,.789,.063),a(.747,.846,.564),a(.731,.770,.461),a(.713,.659,-.159)],warm,[side,0,0]);
    b.face([a(.673,.502,-.868),a(.701,.631,-.328),a(.727,.622,.618),a(.684,.554,.747)],darkMetal,[side,0,0]);
    const left=[a(.728,.673,-.205),a(.742,.700,.413),a(.748,.833,.413),a(.739,.806,-.205)];
    decals.add("buggy",side<0?left:[left[1],left[0],left[3],left[2]]);
    for(const t of [-.66,-.24,.18,.57,.74])d.beam(a(.719,.637,t),a(.734,.638,t),.0095,bolt,6);
    // Fender caps, with folded abrasion liners.
    for(const axle of BUGGY_AXLES){
      for(let i=1;i<=13;i++){
        const f=i*Math.PI/13,g=(i-1)*Math.PI/13;
        const point=(u:number,x:number):Point=>a(x,.52+.46*Math.sin(u),axle+.50*Math.cos(u));
        b.face([point(g,.675),point(g,.967),point(f,.967),point(f,.675)],axle>0?clay:warm,[0,1,0]);
        b.face([point(g,.966),point(f,.966),point(f,.998),point(g,.998)],darkMetal,[side,0,0]);
        d.beam(point(g,.974),point(f,.974),.011,darkMetal,6);
      }
    }
    // Visible wishbones, tie rods, billet hubs and long-travel coilovers.
    for(const axle of BUGGY_AXLES){
      const front=axle<0,hub=a(.815,.422,axle),lower=a(.789,.364,axle),upper=a(.779,.626,axle);
      b.beam(lower,upper,.039,darkMetal,10);
      b.beam(a(.397,.362,axle-.298),lower,.029,chassis,8);
      b.beam(a(.411,.351,axle+.272),lower,.033,chassis,8);
      b.beam(a(.467,.630,axle-.211),upper,.026,cage,8);
      b.beam(a(.467,.593,axle+.187),upper,.026,cage,8);
      b.beam(a(.411,.429,axle+(front?.111:-.091)),hub,.018,bolt,8);
      b.beam(hub,a(.881,.422,axle),.050,metal(0x424b4f),9);
      for(const p of [lower,upper])d.beam(p,[p[0]+side*.022,p[1],p[2]],.019,bolt,8);
      shock(d,a(.720,.437,axle+(front?.09:-.05)),a(front?.455:.510,front?1.051:1.145,axle+(front?.196:-.220)),.068,6.8);
    }
    // Bucket seats, padding, exposed harness webbing and adjustment guides.
    const x=side*.372;
    b.loft([[x-.24,-.360],[x+.24,-.360],[x+.22,.312],[x-.22,.312]],
      [[x-.196,-.352],[x+.196,-.352],[x+.186,.317],[x-.186,.317]],.617,.788,seatLeather,fabric);
    b.box(x,.290,.498,.162,.772,1.365,seatLeather);
    b.box(x,.341,.334,.156,1.348,1.501,seatLeather);
    d.box(x,.226,.294,.031,1.356,1.472,fabric);
    for(const s of [-1,1]){
      line(d,[[x+s*.185,.795,-.289],[x+s*.232,.843,.092],[x+s*.219,.992,.170],[x+s*.186,1.324,.216]],.035,seatLeather);
      line(d,[[x+s*.173,.801,-.268],[x+s*.219,.853,.090],[x+s*.200,.995,.170],[x+s*.171,1.307,.205]],.0042,thread);
      d.box(x+s*.111,.193,.041,.027,1.262,1.325,black);
      const x2=x+s*.114;
      plate(d,[[x2-.020,1.298,.192],[x2+.020,1.298,.192],[x2+.022,.898,.147],[x2-.021,.898,.147]],belts,.006,[0,0,-1]);
      plate(d,[[x2-.018,.910,.151],[x2+.021,.910,.151],[x2+.024,.803,-.220],[x2-.022,.803,-.220]],belts,.006,[0,0,-1]);
    }
    d.box(x,-.191,.054,.066,.803,.838,bolt);
    d.box(x,-.185,.039,.043,.836,.850,clay);
    d.beam(a(.302,.715,.414),a(.559,.719,.422),.021,bolt,7);
    // Short side mirrors on the cage shoulder.
    b.beam(a(.694,1.288,-.684),a(.832,1.337,-.715),.026,cage,8);
    b.box(side*.831,-.724,.179,.109,1.282,1.389,darkMetal);
    d.face(rectZ(side*.834,1.332,-.667,.143,.077),metal(0x94a6aa),[0,0,1]);
  }

  const join=(y:number,z:number,w:number,r:number)=>b.beam([-w,y,z],[w,y,z],r,cage,9);
  join(1.852,-.299,.569,.045);join(1.877,.391,.563,.032);join(1.772,.742,.579,.034);join(1.146,1.626,.647,.037);
  join(1.177,.767,.691,.030); join(.471,.805,.659,.034);
  b.beam([-.557,1.884,.389],[.575,1.777,.735],.026,cage,8);
  b.beam([.557,1.884,.389],[-.575,1.777,.735],.026,cage,8);
  // Partial composite roof, open at the sides and behind the seats.
  const roof:Point[]=[[-.604,1.879,-.393],[.604,1.879,-.393],[.597,1.924,.106],
    [.582,1.915,.404],[-.582,1.915,.404],[-.597,1.924,.106]];
  plate(b,roof,fabric,.027,[0,1,0]);
  d.beam([-.574,1.900,-.374],[.574,1.900,-.374],.016,clay,6);
  d.face(rectZ(0,1.804,-.358,.887,.079),black,[0,0,-1]);
  for(let i=0;i<18;i++)d.beam([-.421+i*.049,1.807,-.365],[-.395+i*.049,1.807,-.365],.0135,headlamp,7);

  buggyNose(b,d,glass,decals);
  buggyTail(b,d,decals);
}

function buggyNose(b:Batch,d:Batch,glass:Batch,decals:RoverDecals){
  const at=(x:number,y:number,z:number):Point=>[x,y,z];
  const crest:Point[]=[at(-.375,.831,-1.913),at(.375,.831,-1.913),at(.502,.955,-1.541),
    at(.513,1.113,-.914),at(.398,1.179,-.742),at(-.398,1.179,-.742),at(-.513,1.113,-.914),at(-.502,.955,-1.541)];
  for(let i=1;i<crest.length-1;i++)b.face([crest[0],crest[i],crest[i+1]],i%3===0?warm:clay,[0,1,0]);
  b.face([at(-.284,.819,-1.919),at(.284,.819,-1.919),at(.273,.556,-1.861),at(-.273,.556,-1.861)],darkMetal,[0,0,-1]);
  b.face([at(-.273,.811,-1.927),at(.273,.811,-1.927),at(.212,.630,-1.897),at(-.212,.630,-1.897)],black,[0,0,-1]);
  for(const side of [-1,1]){
    const p=(x:number,y:number,z:number):Point=>[side*x,y,z];
    plate(b,[p(.279,.824,-1.918),p(.527,.873,-1.714),p(.493,.745,-1.747),p(.336,.676,-1.913)],darkMetal,.024,[0,0,-1]);
    line(d,[p(.296,.801,-1.922),p(.449,.825,-1.834),p(.513,.840,-1.737),p(.478,.806,-1.749)],.017,headlamp);
    line(d,[p(.457,.775,-1.776),p(.363,.724,-1.897),p(.320,.720,-1.914)],.011,headlamp);
    b.face([p(.448,.844,-1.778),p(.640,.912,-1.615),p(.666,1.062,-1.359),p(.548,1.106,-.914),p(.465,1.031,-1.166)],warm,[side,1,0]);
    b.face([p(.411,.878,-1.759),p(.567,.934,-1.502),p(.521,1.059,-1.002),p(.388,.987,-1.226)],orange,[0,1,0]);
    for(let i=0;i<5;i++){
      const z=-1.271+i*.055,x=.30+i*.009;
      d.beam(p(x,1.000+i*.012,z),p(x+.101,1.011+i*.012,z-.046),.014,darkMetal,7);
    }
    b.beam(p(.401,.464,-1.945),p(.504,.464,-1.787),.030,cage,8);
    b.beam(p(.501,.463,-1.791),p(.522,.572,-1.641),.028,cage,8);
  }
  for(let row=0;row<5;row++)for(let i=-5;i<=5;i++){
    const x=i*.040+(row%2)*.015,y=.647+row*.033,z=-1.905-row*.004;
    d.beam([x-.012,y,z],[x+.019,y+.008,z],.0049,skid,5);
  }
  b.face([[-.485,.506,-1.851],[.485,.506,-1.851],[.350,.359,-1.722],[-.350,.359,-1.722]],skid,[0,0,-1]);
  b.beam([-.399,.463,-1.945],[.399,.463,-1.945],.031,cage,10);
  const strap:Point[]=[[-.023,.493,-1.945],[.025,.492,-1.945],[.014,.393,-2.012],[-.021,.396,-2.009]];
  plate(d,strap,clay,.011,[0,0,-1]);
  d.beam([-.013,.390,-2.010],[.009,.389,-2.010],.011,bolt,7);

  // Clear low wind deflector in front of the steering wheel, with the roll cage left open.
  const shield=(x:number,high:boolean):Point=>[x,high?1.377-.095*Math.abs(x):1.146,high?-.639:-.764];
  for(let i=1;i<=9;i++){
    const x=(i-1)*.119-.535,a=x+.119;
    glass.face([shield(x,false),shield(a,false),shield(a,true),shield(x,true)],darkMetal,[0,0,-1]);
    b.beam(shield(x,true),shield(a,true),.0092,darkMetal,6);
  }
  b.box(0,-.693,1.113,.295,.886,1.135,dark,0,fabric);
  b.box(-.363,-.607,.341,.105,1.163,1.331,black);
  decals.add("buggyDash",rectZ(-.363,1.250,-.551,.311,.136));
  b.box(0,-.181,.190,.572,.444,.846,darkMetal,0,fabric);
  d.beam([.003,.839,-.327],[.034,1.049,-.366],.020,bolt,8);
  d.beam([.002,1.049,-.368],[.064,1.052,-.368],.035,leather(0x323431),8);
  for(let i=0;i<4;i++)d.box(-.066+i*.045,-.106,.023,.049,.846,.871,i%2?clay:skid);
  b.box(BUGGY_SEAT[0],-.678,.496,.295,.444,.557,bush);
}

function buggyTail(b:Batch,d:Batch,decals:RoverDecals){
  b.face([[-.618,.865,1.653],[.618,.865,1.653],[.533,1.186,1.547],[-.533,1.186,1.547]],darkMetal,[0,0,1]);
  b.box(0,1.487,1.015,.221,1.100,1.192,clay);
  b.box(0,1.660,.739,.104,.745,.892,chassis);
  b.beam([-.503,.560,1.836],[.503,.560,1.836],.033,cage,10);
  b.beam([-.517,.762,1.714],[.517,.762,1.714],.030,cage,10);
  b.beam([-.507,.572,1.834],[-.389,.479,1.622],.028,cage,9);
  b.beam([.507,.572,1.834],[.389,.479,1.622],.028,cage,9);
  b.face([[-.424,.575,1.813],[.424,.575,1.813],[.308,.425,1.638],[-.308,.425,1.638]],skid,[0,0,1]);
  for(const side of [-1,1]){
    const q=(x:number,y:number,z:number):Point=>[side*x,y,z];
    plate(b,[q(.227,1.102,1.609),q(.482,1.142,1.557),q(.505,1.059,1.593),q(.266,1.047,1.638)],darkLens,.019,[0,0,1]);
    d.beam(q(.263,1.081,1.625),q(.471,1.101,1.590),.015,rLamp,7);
    d.beam(q(.259,1.067,1.635),q(.473,1.081,1.599),.0069,rLamp,7);
    line(d,[q(.292,.745,1.389),q(.333,.771,1.589),q(.360,.817,1.714)],.047,metal(0xa5a294));
    d.beam(q(.361,.817,1.699),q(.373,.825,1.746),.054,metal(0x757673),12);
    d.beam(q(.373,.825,1.747),q(.374,.826,1.753),.039,black,12);
    b.box(side*.584,1.334,.166,.412,.802,1.037,darkMetal);
    for(let j=0;j<6;j++)d.box(side*.602,1.182+j*.060,.137,.014,1.031,1.046,skid);
  }
  decals.add("plate",rectZ(0,.839,1.722,.410,.071));
  b.box(0,1.125,.809,.696,1.144,1.182,cage);
  for(let i=0;i<6;i++)d.beam([-.390,1.187,.837+i*.112],[.390,1.187,.837+i*.112],.013,skid,6);
  // Flexible aerial and pennant catch the light well above the engine bay.
  line(d,[[.616,1.174,1.619],[.607,1.616,1.658],[.590,2.001,1.708]],.009,black);
  d.face([[.590,2.000,1.706],[.591,1.958,1.966],[.599,1.849,1.888],[.599,1.852,1.686]],warm,[1,0,0]);
}
