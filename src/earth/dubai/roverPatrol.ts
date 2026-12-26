import type {Point} from "./landmarkIslands";
import {Batch,skin} from "./landmarkKit";
import {black,chrome,coat,dark,leather,light,line,metal,rectZ,rubber,type RoverDecals} from "./roverArt";

export const PATROL_AXLES=[-1.55,1.525] as const;
export const PATROL_WHEEL_RADIUS=.419;
export const PATROL_SEAT:Point=[-.465,.945,-.255];
export const PATROL_EYE:Point=[-.465,1.629,-.247];
export const PATROL_HELM={x:-.465,y:1.309,z:-.655,rake:.36,radius:.183};

const bodyPaint=coat(0xd8cfba),hoodPaint=coat(0xe0d7c4),roofPaint=coat(0x2c3339),trim=metal(0x8a8e8c),
  lacquer=coat(0x262c31),grill=metal(0x515758),alloy=metal(0xa6aaa4),under=rubber(0x282b2a),
  windowSeal=rubber(0x30343a),headlight=light(0xe3f7ff),tailLight=light(0xe34144),tailLens=coat(0x521f28),
  cabin=leather(0x583035),tuft=leather(0x703e44),seam=leather(0x976069),wood=skin(0x714b43);

// Half-width, belt, and sill heights across the front end, fenders, doors and tail.
const STATIONS=[
  [-2.63,.824,1.294,.644],[-2.55,.920,1.353,.555],[-2.42,.972,1.387,.457],[-2.23,1.005,1.403,.431],
  [-1.61,1.022,1.408,.438],[-1.12,1.004,1.386,.455],[-.62,1.004,1.357,.441],[-.12,1.008,1.348,.419],
  [.58,1.012,1.348,.418],[1.57,1.021,1.359,.427],[2.14,1.011,1.353,.469],[2.41,.989,1.329,.478],
  [2.57,.919,1.279,.52],[2.621,.839,1.212,.595],
] as const;

function shellAt(z:number){
  let hi=1;
  while(hi<STATIONS.length-1 && z>STATIONS[hi][0])hi++;
  const a=STATIONS[hi-1],b=STATIONS[hi],t=(z-a[0])/(b[0]-a[0]);
  return {x:a[1]+(b[1]-a[1])*t,belt:a[2]+(b[2]-a[2])*t,sill:a[3]+(b[3]-a[3])*t};
}
/** Cut the profiles right through the fender. The tyres never sit inside a painted wall. */
function sillAt(z:number,sill:number){
  for(const axle of PATROL_AXLES){
    const d=z-axle,r=.505;
    if(Math.abs(d)<=r+.001)return Math.max(sill,PATROL_WHEEL_RADIUS+Math.sqrt(Math.max(0,r*r-d*d)));
  }
  return sill;
}

export function patrolShell(b:Batch,details:Batch,glass:Batch,sideGlass:Batch,decals:RoverDecals){
  const samples=[...STATIONS.map(s=>s[0]),-1.117,2.39,
    ...PATROL_AXLES.flatMap(z=>Array.from({length:15},(_,i)=>z+.505*Math.cos(i*Math.PI/14)))].sort((a,b)=>a-b);
  b.box(0,0,1.27,4.62,.29,.73,under);
  // Sculpt the lower air dam and front skid plate under the V grille.
  b.box(0,-2.387,1.52,.45,.36,.59,lacquer,0,under);
  b.box(0,-2.588,1.32,.095,.432,.487,trim);
  for(const side of [-1,1]){
    b.box(side*.773,-2.459,.253,.207,.493,.623,under,side*.27);
    details.box(side*.668,-2.594,.21,.036,.501,.53,alloy);
  }
  for(const side of [-1,1]){
    const contour=(z:number):Point[]=>{
      const h=shellAt(z),bottom=sillAt(z,h.sill);
      return [[side*(h.x-.085),bottom-.01,z],[side*(h.x-.027),bottom,z],
        [side*h.x,Math.max(bottom+.052,h.belt-.224),z],
        [side*(h.x-.014),h.belt-.048,z],[side*(h.x-.071),h.belt,z]];
    };
    let prev=contour(samples[0]);
    for(let i=1;i<samples.length;i++){
      const z=samples[i],q=contour(z);
      if(z-samples[i-1]<1e-5){prev=q;continue;}
      for(let j=1;j<q.length;j++)b.face([prev[j-1],q[j-1],q[j],prev[j]],j===1?under:bodyPaint,[side,0,0]);
      const old=prev[4],top=q[4];
      if(z<=-1.117){
        const ridge=(p:Point):Point=>[side*.60,p[1]+.039,p[2]];
        b.face([old,top,ridge(top),ridge(old)],bodyPaint,[0,1,0]);
        b.face([ridge(old),ridge(top),[0,top[1]+.032,z],[0,old[1]+.032,old[2]]],hoodPaint,[0,1,0]);
        details.beam(ridge(old),ridge(top),.0028,trim,4);
      }else if(z>2.39){
        b.face([old,top,[0,top[1],z],[0,old[1],old[2]]],bodyPaint,[0,1,0]);
      }else{
        b.face([old,top,[side*(Math.abs(top[0])-.068),top[1]-.019,z],
          [side*(Math.abs(old[0])-.068),old[1]-.019,old[2]]],bodyPaint,[0,1,0]);
      }
      prev=q;
    }
    // Arch lip, dark wheel well, and the thin stepped running board.
    for(const axle of PATROL_AXLES){
      const p=(r:number,t:number,offset=0):Point=>{
        const z=axle+r*Math.cos(t),y=PATROL_WHEEL_RADIUS+r*Math.sin(t);
        return [side*(shellAt(z).x-.010+offset),y,z];
      };
      for(let i=1;i<=20;i++){
        const a=(i-1)*Math.PI/20,t=i*Math.PI/20;
        const i0=p(.505,a,.012),i1=p(.505,t,.012),o0=p(.552,a,.016),o1=p(.552,t,.016);
        b.face([i0,i1,o1,o0],lacquer,[side,0,0]);
        b.face([i0,i1,[side*.665,i1[1]-.015,i1[2]],[side*.665,i0[1]-.015,i0[2]]],under,[0,-1,0]);
        details.beam(p(.514,a,.002),p(.514,t,.002),.0041,trim,5);
      }
    }
    b.box(side*.998,-.025,.102,1.93,.367,.441,dark,0,alloy);
    for(let i=0;i<21;i++)details.box(side*1.025,-.90+i*.085,.050,.012,.441,.446,under);
    for(const z of [-.946,.215,1.243]){
      const h=shellAt(z),x=side*(h.x+.009),y0=Math.max(h.sill,sillAt(z,h.sill));
      line(details,[[side*(h.x-.067),h.belt+.002,z],[side*h.x,h.belt-.104,z+.02],[x,Math.max(.91,y0+.033),z+.064],
        [side*(h.x-.012),y0+.004,z+.084]],.0055,windowSeal);
    }
    for(const z of [-.224,.877]){
      const x=side*(shellAt(z).x-.009);
      details.box(x, z,.028,.207,1.198,1.243,lacquer);
      details.box(x+side*.019,z,.023,.155,1.207,1.232,chrome);
      details.box(x+side*.030,z-.061,.007,.028,1.210,1.227,dark);
    }
    for(const [z0,z1] of [[-.97,.235],[.258,.962]]){
      line(details,[[side*1.007,.596,z0],[side*1.009,.598,z1]],.009,trim);
      line(details,[[side*1.012,.593,z0],[side*1.011,.595,z1]],.004,under);
    }
    const fin=side*1.021;
    details.box(fin,-.95,.01,.213,1.047,1.181,lacquer);
    for(let i=0;i<4;i++)details.box(fin+side*.008,-.95,.01,.181,1.06+i*.03,1.069+i*.03,alloy);
    // The A-pillar mirror houses the repeater and has an inset reflective glass.
    const mount:Point=[side*.91,1.381,-.994],mirror:Point=[side*1.065,1.476,-.895];
    b.beam(mount,mirror,.050,dark,9);
    b.loft([[side*.973,-1.055],[side*1.150,-1.071],[side*1.173,-.951],[side*1.141,-.799],[side*.986,-.776]],
      [[side*.973,-1.038],[side*1.147,-1.043],[side*1.160,-.945],[side*1.132,-.808],[side*.983,-.799]],1.420,1.553,lacquer,bodyPaint);
    details.face([[side*.989,1.449,-.778],[side*1.124,1.449,-.806],[side*1.124,1.530,-.806],[side*.989,1.530,-.778]],metal(0x89949c),[0,0,1]);
    details.beam([side*1.16,1.475,-.959],[side*1.144,1.474,-1.058],.008,headlight,5);
    // Blacked-out pillars, with a continuous window surround.
    const bottom=[[-1.112,1.386,.919],[-.898,1.357,.935],[.024,1.349,.953],[1.092,1.359,.962],[2.315,1.352,.916]];
    const upper=[[-.420,1.894,.824],[-.198,1.929,.831],[.024,1.931,.841],[1.092,1.927,.832],[2.133,1.860,.787]];
    for(let i=1;i<bottom.length;i++){
      const a=bottom[i-1],c=bottom[i],d=upper[i],e=upper[i-1];
      const p:[Point,Point,Point,Point]=[[side*a[2],a[1],a[0]],[side*c[2],c[1],c[0]],
        [side*d[2],d[1],d[0]],[side*e[2],e[1],e[0]]];
      sideGlass.face(p,lacquer,[side,0,0]);
      b.beam(p[0],p[1],.027,lacquer,7);b.beam(p[2],p[3],.029,roofPaint,7);
      details.beam([p[0][0]+side*.007,p[0][1]-.022,p[0][2]],[p[1][0]+side*.007,p[1][1]-.022,p[1][2]],.008,chrome,5);
      if(i===1||i===2||i===3)b.beam(p[0],p[3],i===1?.044:i===2?.022:.048,lacquer,8);
      if(i===4){
        b.beam(p[0],p[3],.041,lacquer,7);b.beam(p[1],p[2],.061,lacquer,8);
        b.face([p[1],[side*.875,1.371,2.423],[side*.781,1.859,2.203],p[2]],roofPaint,[side,0,0]);
      }
    }
  }

  const windshield=(u:number,top:boolean):Point=>[u*(top?.824:.915),top?1.891+.019*(1-u*u):1.386+.022*(1-u*u),
    (top?-.420:-1.118)-.026*(1-u*u)];
  let lo=windshield(-1,false),hi=windshield(-1,true);
  for(let i=1;i<=14;i++){
    const u=i/7-1,a=windshield(u,false),c=windshield(u,true);
    glass.face([lo,a,c,hi],lacquer,[0,0,-1]);
    b.beam(lo,a,.023,windowSeal,6);b.beam(hi,c,.021,roofPaint,6);
    lo=a;hi=c;
  }
  for(const side of [-1,1]){
    const start:Point=[side*.12,1.414,-1.12],end:Point=[side*.60,1.48,-1.027];
    details.beam(start,end,.008,black,6);details.beam([end[0]-.18,end[1],end[2]],[end[0]+.18,end[1],end[2]],.008,black,5);
    // A rectangular roof, shaped at the roof rails with a glazed centre and a contrasting floating surround.
    b.face([[side*.64,1.964,-.37],[side*.84,1.935,-.33],[side*.84,1.935,1.43],[side*.64,1.964,1.43]],roofPaint,[0,1,0]);
    b.face([[side*.64,1.963,1.43],[side*.84,1.933,1.43],[side*.78,1.875,2.18],[side*.61,1.901,2.18]],roofPaint,[0,1,0]);
    details.beam([side*.715,1.965,-.15],[side*.698,1.947,1.73],.027,alloy,7);
  }
  b.face([[-.84,1.935,-.43],[.84,1.935,-.43],[.64,1.966,-.26],[-.64,1.966,-.26]],roofPaint,[0,1,0]);
  b.face([[-.64,1.966,-.27],[.64,1.966,-.27],[.64,1.966,1.46],[-.64,1.966,1.46]],coat(0x263a43),[0,1,0]);
  b.face([[-.64,1.967,1.46],[.64,1.967,1.46],[.62,1.908,2.20],[-.62,1.908,2.20]],roofPaint,[0,1,0]);
  details.beam([-.68,1.971,.72],[.68,1.971,.72],.009,windowSeal,5);
  b.face([[-.796,1.878,2.16],[.796,1.878,2.16],[.765,1.838,2.185],[-.765,1.838,2.185]],lacquer,[0,0,1]);
  b.face([[-.939,1.382,2.427],[.939,1.382,2.427],[.875,1.415,2.415],[-.875,1.415,2.415]],lacquer,[0,0,1]);
  for(const side of [-1,1]){
    b.face([[side*.796,1.878,2.16],[side*.939,1.382,2.427],[side*.874,1.415,2.415],
      [side*.765,1.838,2.185]],lacquer,[0,0,1]);
  }
  sideGlass.face([[-.765,1.840,2.185],[.765,1.840,2.185],[.875,1.414,2.415],[-.875,1.414,2.415]],roofPaint,[0,0,1]);
  b.box(0,2.211,1.57,.162,1.851,1.909,roofPaint);
  details.box(0,2.296,.86,.022,1.862,1.886,tailLight);

  patrolNose(b,details,decals);
  patrolTail(b,details,decals);
  patrolCabin(b,details,decals);
}

function patrolNose(b:Batch,d:Batch,decals:RoverDecals){
  const z=-2.634;
  b.face(rectZ(0,.965,z+.047,1.66,.650),bodyPaint,[0,0,-1]);
  b.face([[-.792,.600,z+.067],[.791,.600,z+.067],[.914,.809,z+.031],[-.911,.809,z+.031]],lacquer,[0,0,-1]);
  const outer:Point[]=[[-.825,1.330,z+.020],[.825,1.330,z+.020],[.699,.861,z-.006],[.595,.801,z-.008],[-.595,.801,z-.008],[-.699,.861,z-.006]];
  b.face(outer,chrome,[0,0,-1]);
  b.face([[-.781,1.312,z+.008],[.781,1.312,z+.008],[.650,.868,z-.011],[.572,.829,z-.014],[-.572,.829,z-.014],[-.650,.868,z-.011]],dark,[0,0,-1]);
  for(let row=0;row<12;row++){
    const y=.859+row*.037,w=.617+row*.0134;
    d.beam([-w,y,z-.021],[w,y,z-.021],row%3===0?.0088:.0049,row%3===0?alloy:grill,6);
    for(let i=-12;i<=12;i++){
      const x=i*.057+(row%2)*.026;
      if(Math.abs(x)>w-.022)continue;
      d.face([[x-.02,y-.012,z-.028],[x+.013,y-.012,z-.028],[x+.021,y+.011,z-.033],[x-.013,y+.011,z-.033]],grill,[0,0,-1]);
    }
  }
  for(const side of [-1,1]){
    const p=(x:number,y:number,depth=0):Point=>[side*x,y,z+.065+(x-.73)*.47+depth];
    b.face([p(.741,1.326),p(.942,1.33),p(1.007,1.258),p(.963,1.047),p(.831,1.016),p(.786,1.094)],lacquer,[0,0,-1]);
    line(d,[p(.761,1.310,-.015),p(.896,1.312,-.020),p(.952,1.277,-.018),p(.953,1.205,-.018),p(.910,1.173,-.018),p(.856,1.178,-.018)],.012,headlight);
    line(d,[p(.925,1.165,-.019),p(.951,1.142,-.017),p(.942,1.085,-.017),p(.902,1.061,-.018),p(.830,1.060,-.018)],.009,headlight);
    for(const y of [1.210,1.239,1.269]){
      d.face([p(.781,y),p(.872,y+.005),p(.872,y+.021),p(.780,y+.017)],metal(0xb0c0c1),[0,0,-1]);
      d.beam(p(.779,y+.012,-.016),p(.822,y+.017,-.016),.0046,headlight,5);
    }
    b.face([p(.744,.970,.012),p(.967,.997,.008),p(.972,.689,.008),p(.728,.729,.01)],bodyPaint,[0,0,-1]);
    b.face([p(.760,.855,.008),p(.940,.879,.005),p(.923,.739,0),p(.776,.730,.003)],dark,[0,0,-1]);
    d.beam(p(.791,.786,-.004),p(.901,.797,-.002),.010,alloy,7);
    d.beam(p(.791,.809,-.004),p(.900,.816,-.002),.010,alloy,7);
  }
  b.face([[-.682,.609,z+.042],[.682,.609,z+.042],[.512,.535,z+.097],[-.512,.535,z+.097]],alloy,[0,0,-1]);
  for(let i=0;i<4;i++)d.beam([-.55,.641+i*.031,z+.037],[.55,.641+i*.031,z+.037],.006,grill,6);
  d.face(rectZ(0,1.115,z-.037,.193,.170),lacquer,[0,0,-1]);
  const badge=rectZ(0,1.115,z-.040,.218,.218),plate=rectZ(0,.783,z-.031,.486,.083);
  const front=(p:Point[])=>[p[1],p[0],p[3],p[2]];
  decals.add("nissan",front(badge));
  d.face(rectZ(0,.783,z-.028,.510,.100),black,[0,0,-1]);
  decals.add("plate",front(plate));
}

function patrolTail(b:Batch,d:Batch,decals:RoverDecals){
  const z=2.618;
  b.face(rectZ(0,.911,z-.009,1.77,.607),bodyPaint,[0,0,1]);
  b.face([[-.916,1.355,z-.055],[.916,1.355,z-.055],[.834,1.187,z+.012],[-.834,1.187,z+.012]],lacquer,[0,0,1]);
  b.face([[-.837,1.335,z-.031],[.837,1.335,z-.031],[.836,1.253,z+.009],[-.836,1.253,z+.009]],tailLens,[0,0,1]);
  d.beam([-.828,1.290,z+.020],[.828,1.290,z+.020],.014,tailLight,8);
  for(const side of [-1,1]){
    b.face([[side*.802,1.365,z-.042],[side*.981,1.373,z-.127],[side*.964,1.028,z-.103],[side*.811,1.028,z+.009]],tailLens,[0,0,1]);
    line(d,[[side*.808,1.289,z+.021],[side*.899,1.288,z-.016],[side*.929,1.253,z-.028],
      [side*.927,1.112,z-.025],[side*.872,1.095,z-.004]],.012,tailLight);
    line(d,[[side*.870,1.264,z+.009],[side*.879,1.234,z+.002],[side*.879,1.154,z+.002],[side*.833,1.138,z+.012]],.0065,tailLight);
    b.face([[side*.808,.905,z+.008],[side*.950,.943,z-.046],[side*.929,.767,z-.009],[side*.818,.720,z+.020]],bodyPaint,[0,0,1]);
    d.beam([side*.627,.702,z+.028],[side*.855,.731,z+.014],.012,tailLens,5);
  }
  b.face([[-.902,.759,z-.003],[.902,.759,z-.003],[.873,.583,z+.009],[.730,.550,z-.010],[-.730,.550,z-.010],[-.873,.583,z+.009]],lacquer,[0,0,1]);
  b.face([[-.731,.689,z+.013],[.731,.689,z+.013],[.516,.569,z-.013],[-.516,.569,z-.013]],alloy,[0,0,1]);
  d.face(rectZ(0,.925,z+.012,.528,.111),black,[0,0,1]);
  decals.add("plate",rectZ(0,.925,z+.015,.486,.083));
  decals.add("patrol",rectZ(0,1.111,z+.017,.793,.137));
  decals.add("nissan",rectZ(0,1.220,z+.022,.123,.123));
  b.box(0,2.591,.175,.154,.368,.497,black);
  b.box(0,2.637,.08,.087,.399,.466,metal(0x747570));
}

function patrolCabin(b:Batch,d:Batch,decals:RoverDecals){
  b.box(0,.595,1.765,3.62,.603,.664,under);
  // Dashboard: one sweeping visor covers the instrument and navigation tiles.
  b.box(0,-.997,1.802,.416,1.044,1.253,cabin,0,dark);
  b.loft([[-.897,-1.120],[.897,-1.120],[.897,-.800],[-.897,-.800]],
    [[-.848,-1.100],[.848,-1.100],[.849,-.837],[-.849,-.837]],1.252,1.390,dark,black);
  b.face(rectZ(-.272,1.347,-.794,.784,.169),black,[0,0,1]);
  decals.add("dash",rectZ(-.272,1.347,-.791,.749,.142));
  d.beam([-.851,1.167,-.787],[.846,1.167,-.787],.0098,chrome,8);
  d.beam([-.845,1.158,-.784],[.844,1.158,-.784],.0057,light(0x63c8c2),6);
  for(const x of [-.796,.0,.143,.735]){
    d.face(rectZ(x,1.231,-.785,.126,.057),black,[0,0,1]);
    for(let i=0;i<4;i++)d.beam([x-.056,1.209+i*.013,-.780],[x+.056,1.209+i*.013,-.780],.0035,alloy,6);
  }
  b.box(0,-.16,.354,.86,.660,1.069,wood,0,lacquer);
  b.box(0,.263,.325,.375,1.069,1.144,cabin);
  for(const x of [-.098,.098]){
    d.cylinder(x,.006,.067,.065,1.068,1.072,chrome,14);
    d.cylinder(x,.006,.055,.055,1.072,1.075,black,14);
  }
  for(let i=0;i<5;i++)d.box(-.116+i*.057,-.402,.042,.12,1.065,1.088,alloy);
  d.cylinder(0,-.226,.045,.046,1.066,1.115,lacquer,18,alloy);
  for(const side of [-1,1]){
    b.box(side*.872,.488,.107,3.037,.656,1.374,cabin,0,dark);
    d.box(side*.810,.474,.044,2.969,1.163,1.228,wood);
    d.beam([side*.806,1.164,-1.01],[side*.806,1.164,1.95],.005,light(0x63c8c2),6);
    for(const z of [-.35,1.095]){
      d.box(side*.804,z,.058,.288,1.093,1.161,black);
      d.beam([side*.767,1.147,z-.094],[side*.767,1.147,z+.095],.0082,chrome,7);
      d.box(side*.814,z,.051,.213,.964,1.059,cabin);
    }
    const x=side*.465,z=-.27;
    b.box(x,z,.527,.555,.67,.872,black);
    b.loft([[x-.261,z-.300],[x+.261,z-.300],[x+.261,z+.290],[x-.261,z+.290]],
      [[x-.247,z-.295],[x+.247,z-.295],[x+.247,z+.276],[x-.247,z+.276]],.853,.922,cabin,tuft);
    b.box(x,z+.260,.525,.140,.92,1.432,cabin);
    b.box(x,z+.302,.371,.141,1.397,1.550,cabin);
    for(const s of [-1,1]){
      d.beam([x+s*.210,.922,z-.24],[x+s*.216,.941,z+.206],.041,cabin,8);
      d.beam([x+s*.218,.968,z+.171],[x+s*.192,1.363,z+.187],.039,cabin,8);
      d.beam([x+s*.197,1.369,z+.184],[x+s*.197,.974,z+.162],.0051,seam,5);
    }
    for(let row=0;row<6;row++)for(let col=0;col<4;col++){
      const u=x+(col-1.5)*.082,y=1.004+row*.057,back=z+.188;
      d.beam([u-.039,y,back],[u,y+.033,back],.0023,seam,4);
      d.beam([u,y+.033,back],[u+.039,y,back],.0023,seam,4);
    }
    b.box(x,1.145,.510,.51,.68,.895,cabin);
    b.box(x,1.374,.514,.145,.882,1.357,cabin);
    b.box(x,1.403,.304,.139,1.350,1.489,tuft);
  }
  b.box(0,2.02,1.542,.46,.73,.912,cabin);
  b.box(0,2.21,1.542,.13,.89,1.294,cabin);
  for(const x of [-.46,0,.46])d.box(x,2.231,.29,.142,1.292,1.411,tuft);
  b.box(0,-.373,.158,.039,1.679,1.747,black);
  d.face(rectZ(0,1.717,-.349,.144,.049),metal(0x87969a),[0,0,1]);
}
