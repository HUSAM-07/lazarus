import type {Point} from "./landmarkIslands";
import {bright,ellipse,rectangle,silver,skin,type Batch,type P2,type Tint} from "./landmarkKit";
import type {VenuePlot} from "./venueKit";

const stone=skin(0xdad2c3),travertine=skin(0xc9bfac),grooves=skin(0xc3bdae);
const warmWhite=skin(0xf4e7cf),ceiling=skin(0xe5e2dc),steel=skin(0xaab8b9,2);
const ink=skin(0x242c30),charcoal=skin(0x3d474d,2),shadow=skin(0x1e2529);
const oak=skin(0x9e7551),oakEdge=skin(0xb99064),walnut=skin(0x5b4736);
const clearGlass=skin(0xa7cad1,1),paper=skin(0xd7d7ce),navy=skin(0x354e60),fabric=skin(0x7d8987);
const carpet=skin(0x696f6a),darkCarpet=skin(0x555d58),lightCarpet=skin(0x767d74);
const screen=skin(0x1d2d39,6),screenLine=skin(0x65a89f,6),screenText=skin(0x8facae,6),screenBlue=skin(0x497fb0,6);
const page=skin(0xa9c1c2,6),on=skin(0x4bd2a2,6),lineLight=skin(0xffe1ac,6);
const palettes=[
  {bronze:skin(0xa6815d,2),trim:skin(0xc7a57c,2),glass:[skin(0x496875,1),skin(0x59787f,1),skin(0x63848a,1)],cloth:skin(0xa27b64),sign:"#25383f",floors:8},
  {bronze:skin(0x8b674d,2),trim:skin(0xbf9472,2),glass:[skin(0x496e77,1),skin(0x416870,1),skin(0x527b7d,1)],cloth:skin(0x798876),sign:"#253b37",floors:9},
  {bronze:skin(0xb29978,2),trim:skin(0xd0b895,2),glass:[skin(0x4a687d,1),skin(0x55778c,1),skin(0x3e5b6c,1)],cloth:skin(0x77849e),sign:"#243440",floors:10},
] as const;
type Palette=typeof palettes[number];

function bevel(x:number,z:number,w:number,d:number,r:number):P2[]{
  const a=w/2,c=d/2;
  r=Math.min(r,w*.44,d*.44);
  return [
    [x-a+r,z-c],[x+a-r,z-c],[x+a,z-c+r],[x+a,z+c-r],
    [x+a-r,z+c],[x-a+r,z+c],[x-a,z+c-r],[x-a,z-c+r],
  ];
}

function frame(plot:VenuePlot,name:string,arabic:string,style:Palette){
  const {shell:b,detail:d,glazing:g,floor:y}=plot;
  const cap=y+4.63,roof=y+4.92;
  plot.floorTile(0,-7.5,20,15,stone,5.90);
  plot.tiles(0,-7.5,19.64,14.64,1.22,grooves);

  for(const side of [-1,1]){
    const x=side*5.84;
    plot.block(x,-.123,8.28,.246,y,y+.27,travertine);
    plot.solid(x,-.135,8.28,.16,y+.27,cap);
    g.face([[side*1.70,y+.27,-.108],[side*9.98,y+.27,-.108],[side*9.98,cap-.15,-.108],[side*1.70,cap-.15,-.108]],clearGlass,[0,0,1]);
    for(const a of [1.775,3.78,5.81,7.84,9.85]){
      const w=a===1.775?.137:.104;
      b.box(side*a,-.16,w,.32,y,cap,style.bronze,0,style.trim);
      plot.solid(side*a,-.16,w,.32,y,cap);
    }
    b.box(x,-.142,8.28,.223,y+2.37,y+2.46,style.bronze);
    b.box(x,-.136,8.28,.248,cap-.18,cap,style.bronze);
    d.box(x,-.028,8.27,.039,y+.27,y+.317,style.trim);

    const sx=side*9.86;
    plot.block(sx,-7.63,.28,14.52,y,y+.39,travertine);
    plot.solid(sx,-7.63,.18,14.52,y+.39,cap);
    for(let i=0;i<7;i++){
      const z0=-.36-i*2.0714,z1=z0-2.0714;
      g.face([[side*9.865,y+.39,z0],[side*9.865,y+.39,z1],[side*9.865,cap-.13,z1],[side*9.865,cap-.13,z0]],clearGlass,[side,0,0]);
      b.box(side*9.80,z0,.38,.115,y,cap,style.bronze);
      if(i===0||i===3||i===6)b.box(side*9.68,z0,.62,.42,y,cap,style.trim);
    }
    d.box(side*9.83,-7.61,.19,14.48,y+2.38,y+2.47,style.bronze);
    b.box(side*9.83,-7.61,.34,14.48,cap-.16,cap,style.bronze);
  }
  plot.block(0,-14.87,19.97,.26,y,cap,travertine);
  d.box(0,-14.718,19.50,.045,y+.03,y+.18,style.bronze);
  d.box(0,-14.720,19.50,.047,y+3.89,y+4.11,walnut);

  // Header and transom leave precisely 3.40 × 3.20 m for the slide-door rig.
  plot.block(0,-.177,3.40,.354,y+3.20,y+3.38,style.bronze);
  g.face([[-1.70,y+3.38,-.095],[1.70,y+3.38,-.095],[1.70,cap-.095,-.095],[-1.70,cap-.095,-.095]],clearGlass,[0,0,1]);
  plot.solid(0,-.14,3.40,.18,y+3.38,cap);
  b.box(0,-.216,19.95,.42,cap-.125,roof,style.bronze,0,style.trim);
  d.box(0,-.018,19.84,.029,cap-.070,cap-.022,lineLight);
  plot.block(0,-7.51,19.87,14.98,cap,roof,ceiling);
  b.face(rectangle(0,-7.51,19.83,14.94).map(([x,z]):Point=>[x,cap-.009,z]),warmWhite,[0,-1,0]);

  const signZ=-.005;
  b.box(0,-.068,6.77,.107,y+3.53,y+4.49,style.bronze,0,style.trim);
  plot.signs.push({x:0,y:y+3.58,z:signZ,w:6.62,h:.84,en:name,ar:arabic,bg:style.sign});
  for(const s of [-1,1]){
    d.box(s*2.05,-.086,.164,.121,y+1.51,y+2.08,steel);
    d.box(s*2.05,-.022,.143,.007,y+1.65,y+1.88,lineLight);
  }

  for(const side of [-1,1]){
    const sx=side*3.45;
    for(const z of [-2.34,-6.64,-10.63]){
      b.box(sx,z,.285,3.16,cap-.50,cap-.39,charcoal);
      d.box(sx,z,.17,2.93,cap-.511,cap-.493,bright);
      for(const dz of [-1.35,1.35])d.beam([sx,cap-.45,z+dz],[sx,cap-.028,z+dz],.017,steel,5);
    }
  }
  for(const z of [-2.4,-6.0,-9.61,-13.1]){
    for(const x of [-8.3,-1.9,1.9,8.3]){
      d.cylinder(x,z,.087,.089,cap-.057,cap-.016,charcoal,10);
      d.face(ellipse(x,z,.067,.067,10).map(([px,pz]):Point=>[px,cap-.060,pz]),bright,[0,-1,0]);
    }
  }
  // A flush stone strip ties the office aisle to the street without entering the door gap.
  for(const s of [-1,1])d.strip([s*1.46,-.02],[s*1.46,-6.68],.031,y+.009,style.trim);
}

function tower(plot:VenuePlot,p:Palette,variant:number){
  const {shell:b,detail:d,floor:y}=plot,feet=y+4.91,pitch=3.47;
  const mass=(floor:number)=>{
    const step=floor>=p.floors-2?(variant===1?.58:.42):0;
    const accent=variant===2&&floor>=5?.42:0;
    return {x:variant===1?-step*.43:accent*.19,z:-7.54-step*.20,w:19.26-step-accent,d:14.05-step*.68,b:variant===0?.66:.86};
  };
  for(let k=0;k<p.floors;k++){
    const a=mass(k),y0=feet+k*pitch,y1=y0+pitch;
    const plan=bevel(a.x,a.z,a.w,a.d,a.b);
    const rim=bevel(a.x,a.z,a.w+.21,a.d+.23,a.b+.04);
    plot.solid(a.x,a.z,a.w,a.d,y0,y1);
    b.loft(rim,rim,y0,y0+.23,p.bronze,p.trim);
    for(let i=0;i<plan.length;i++){
      const q=plan[i],r=plan[(i+1)%plan.length];
      const span=Math.hypot(r[0]-q[0],r[1]-q[1]),isShoulder=span<2;
      const count=isShoulder?1:Math.max(1,Math.round(span/1.76));
      const at=(f:number,h:number,pad=0):Point=>{
        const x=q[0]+f*(r[0]-q[0]),z=q[1]+f*(r[1]-q[1]);
        const dx=(r[1]-q[1])/span,dz=(q[0]-r[0])/span;
        return [x+pad*dx,h,z+pad*dz];
      };
      const out:Point=[(q[0]+r[0])*.5-a.x,0,(q[1]+r[1])*.5-a.z];
      for(let j=0;j<count;j++){
        const l=j/count,m=(j+1)/count;
        const tint=p.glass[(Math.floor(j/3)+Math.floor(k/3)+i)%p.glass.length];
        const lane=isShoulder&&variant===1?p.trim:tint;
        b.face([at(l,y0+.22),at(m,y0+.22),at(m,y1),at(l,y1)],lane,out);
        b.face([at(l,y0+.25,.008),at(m,y0+.25,.008),at(m,y0+.64,.008),at(l,y0+.64,.008)],skin(0x536265,2),out);
        const major=isShoulder||j%4===(variant===2?2:0);
        const w=Math.min(.16/span,(m-l)*.18),offset=major?.094:.014,color=major?p.bronze:charcoal;
        d.face([at(l,y0+.16,offset),at(l+w,y0+.16,offset),at(l+w,y1,offset),at(l,y1,offset)],color,out);
        if(major)d.face([at(l,y0+.16,0),at(l,y0+.16,offset),at(l,y1,offset),at(l,y1,0)],p.trim);
        if(i===4&&j%4===1&&(j+k)%3!==0){
          // Faint blinds and lit offices read through the darker facade glazing after sunset.
          const low=y0+1.49,high=low+.46;
          d.face([at(l+.11*(m-l),low,.012),at(m-.08*(m-l),low,.012),at(m-.08*(m-l),high,.012),at(l+.11*(m-l),high,.012)],skin(0x88938a,1),out);
        }
      }
    }
  }
  const h=feet+p.floors*pitch,a=mass(p.floors-1);
  const roof=bevel(a.x,a.z,a.w+.20,a.d+.20,a.b+.05);
  b.loft(roof,roof,h-.04,h+.26,p.bronze,travertine);
  plot.solid(a.x,a.z,a.w+.18,a.d+.18,h-.04,h+.26);
  const coping=bevel(a.x,a.z,a.w-.10,a.d-.10,a.b);
  for(let i=0;i<coping.length;i++){
    const q=coping[i],r=coping[(i+1)%coping.length];
    d.beam([q[0],h+.52,q[1]],[r[0],h+.52,r[1]],.058,p.trim,5);
    const count=Math.max(1,Math.round(Math.hypot(r[0]-q[0],r[1]-q[1])/2.2));
    for(let j=0;j<count;j++){
      const t=j/count,x=q[0]+(r[0]-q[0])*t,z=q[1]+(r[1]-q[1])*t;
      d.beam([x,h+.25,z],[x,h+.515,z],.036,p.bronze,5);
    }
  }
  const crownX=variant===1?-3:2.8;
  plot.block(crownX,-9.95,6.6,6.23,h+.24,h+1.97,mechanicalScreen);
  b.box(crownX,-9.95,6.79,6.44,h+1.94,h+2.12,p.bronze,0,p.trim);
  for(let i=-5;i<=5;i++){
    const x=crownX+i*.54;
    d.box(x,-6.826,.035,.027,h+.48,h+1.77,steel);
    for(const v of [.63,.88,1.13,1.38,1.63])d.box(x,-6.797,.47,.019,h+v,h+v+.031,charcoal);
  }
  for(const x of [a.x-2.1,a.x+2.1]){
    b.box(x,-11.88,2.16,1.65,h+.27,h+.87,steel);
    b.box(x,-11.88,1.94,1.49,h+.87,h+.925,charcoal);
  }
}
const mechanicalScreen=skin(0x888c86,2);

function cushion(b:Batch,x:number,z:number,w:number,d:number,y:number,h:number,t:Tint){
  b.loft(bevel(x,z,w,d,.07),bevel(x,z,w-.035,d-.033,.075),y,y+h,t,t);
}

function pot(plot:VenuePlot,x:number,z:number,r:number,seed:number){
  const {detail:d,floor:y}=plot;
  const h=r*1.69;
  d.cylinder(x,z,r*.76,r,y,y+h,travertine,11);
  d.cylinder(x,z,r*.945,r*1.055,y+h-.032,y+h+.025,warmWhite,11);
  d.top(ellipse(x,z,r*.84,r*.84,12),y+h+.028,skin(0x4a4234));
  plot.solid(x,z,2*r,2*r,y,y+h);
  const leaves=[skin(0x3b624e,7),skin(0x4b7854,7),skin(0x689061,7)];
  for(let i=0;i<11;i++){
    const a=seed+i*2.39996,u=Math.cos(a),v=Math.sin(a);
    const c=y+h+.23+.38*(i%5),spread=r*(.73+(i%3)*.7),length=.28+(i%4)*.075;
    const end:Point=[x+u*spread,c,z+v*spread];
    d.beam([x,y+h,z],end,.012,walnut,4);
    d.face([end,[end[0]+u*length*.63-v*.105,c+.10,end[2]+v*length*.63+u*.105],[end[0]+u*length,c-.085,end[2]+v*length],[end[0]+u*length*.59+v*.091,c+.08,end[2]+v*length*.59-u*.091]],leaves[i%3],[0,1,0]);
  }
}

function lobby(plot:VenuePlot,p:Palette){
  const {shell:b,detail:d,floor:y}=plot;
  const cx=-5.27,cz=-2.46,width=3.7,depth=1.02;
  const body=bevel(cx,cz,width,depth,.17);
  b.loft(body,body,y+.062,y+.996,walnut,oak);
  d.loft(bevel(cx,cz,width-.18,depth-.19,.15),body,y+.012,y+.075,charcoal);
  d.loft(bevel(cx,cz,width+.12,depth+.11,.17),bevel(cx,cz,width+.08,depth+.08,.17),y+.983,y+1.043,travertine,warmWhite);
  plot.solid(cx,cz,width+.06,depth+.08,y,y+1.04);
  for(let j=0;j<27;j++){
    d.box(cx-1.67+j*.128,cz+.519,.045,.063,y+.108,y+.953,oak);
  }
  d.box(cx,cz+.555,3.32,.017,y+.099,y+.127,lineLight);
  d.box(cx+.74,cz-.14,.54,.19,y+1.044,y+1.076,charcoal);
  d.beam([cx+.74,y+1.073,cz-.14],[cx+.74,y+1.235,cz-.14],.025,charcoal,6);
  d.box(cx+.74,cz-.137,.61,.07,y+1.221,y+1.548,ink,0,steel);
  d.box(cx+.74,cz-.174,.572,.01,y+1.242,y+1.523,screen);
  d.box(cx+.53,cz-.180,.102,.006,y+1.402,y+1.477,screenLine);
  d.box(cx-.88,cz+.27,.68,.28,y+1.044,y+1.056,paper);
  d.box(cx-1.02,cz+.269,.281,.027,y+1.056,y+1.061,steel);
  d.cylinder(cx-1.22,cz-.14,.079,.104,y+1.044,y+1.17,charcoal,10);
  d.cylinder(cx-1.22,cz-.14,.042,.060,y+1.173,y+1.38,p.cloth,8);
  d.box(cx,cz+.562,1.48,.039,y+.524,y+.871,p.bronze,0,p.trim);
  plot.signs.push({x:cx,y:y+.554,z:cz+.584,w:1.40,h:.285,en:"Reception",ar:"الاستقبال",bg:p.sign});
  const receipt=-5.51;
  d.box(receipt,-3.31,.52,.48,y+.05,y+.41,charcoal);
  cushion(d,receipt,-3.31,.57,.54,y+.41,.103,fabric);
  d.box(receipt,-3.558,.55,.070,y+.506,y+.90,fabric);
  plot.solid(receipt,-3.31,.57,.54,y+.40,y+.513);
  plot.solid(receipt,-3.558,.55,.08,y+.50,y+.90);

  d.top(bevel(5.72,-2.32,5.88,2.92,.267),y+.009,lightCarpet);
  const sx=7.64,sz=-2.28;
  // A two-seat sofa faces the small reception coffee table.
  cushion(d,sx,sz,.87,2.30,y+.095,.287,p.cloth);
  for(const z of [sz-.544,sz+.544])cushion(d,sx-.067,z,.69,1.035,y+.366,.117,fabric);
  d.box(sx+.382,sz,.16,2.29,y+.32,y+.907,p.cloth);
  for(const z of [sz-1.085,sz+1.085]){
    cushion(d,sx-.073,z,.83,.13,y+.373,.24,p.cloth);
    d.box(sx,z,.62,.107,y+.021,y+.124,charcoal);
  }
  plot.solid(sx,sz,.89,2.30,y+.09,y+.49);
  plot.solid(sx+.382,sz,.16,2.29,y+.32,y+.91);
  const lx=3.60,lz=-2.38;
  cushion(d,lx,lz,.85,.89,y+.12,.26,p.cloth);
  cushion(d,lx+.033,lz,.75,.82,y+.371,.111,fabric);
  d.box(lx-.35,lz,.17,.91,y+.31,y+.883,p.cloth);
  for(const z of [lz-.325,lz+.325])d.box(lx,z,.61,.09,y+.035,y+.122,charcoal);
  plot.solid(lx,lz,.85,.89,y+.10,y+.49);
  plot.solid(lx-.35,lz,.17,.91,y+.31,y+.883);
  const tx=5.63,tz=-2.28;
  d.cylinder(tx,tz,.275,.18,y+.047,y+.099,charcoal,14);
  d.cylinder(tx,tz,.096,.096,y+.095,y+.403,p.bronze,10);
  d.cylinder(tx,tz,.425,.47,y+.40,y+.456,travertine,24);
  plot.solid(tx,tz,.93,.93,y+.399,y+.456);
  d.box(tx-.155,tz-.060,.338,.23,y+.456,y+.484,navy,.16);
  d.box(tx-.155,tz-.059,.304,.192,y+.484,y+.489,paper,.16);
  d.cylinder(tx+.165,tz+.128,.087,.108,y+.457,y+.539,p.cloth,10);
  d.cylinder(tx+.165,tz+.128,.078,.078,y+.533,y+.54,skin(0x71553f),10);
  pot(plot,-8.86,-2.72,.35,2.1);
  pot(plot,8.91,-2.85,.39,3.2);
  pot(plot,8.96,-8.25,.32,.89);
  pot(plot,-8.93,-8.37,.36,1.38);
}

function pixels(b:Batch,x:number,z:number,y:number,w:number,h:number,index:number,tilt=0){
  const pt=(u:number,v:number,offset=.0):Point=>[x+w*(u-.5),y+h*v,z-tilt*v+offset];
  function fill(l:number,r:number,lo:number,hi:number,t:Tint,offset=.002){
    b.face([pt(l,lo,offset),pt(r,lo,offset),pt(r,hi,offset),pt(l,hi,offset)],t,[0,0,1]);
  }
  fill(0,1,0,1,screen,0);
  fill(.035,.965,.89,.963,screenBlue);
  fill(.053,.235,.914,.937,page);
  fill(.048,.222,.09,.855,navy);
  for(let i=0;i<6;i++){
    const v=.78-i*.106;
    fill(.067,.194-(i%3)*.019,v,v+.021,i===index%6?screenLine:screenText,.004);
  }
  if(index%2===0){
    for(let i=0;i<9;i++){
      const v=.113+i*.081;
      fill(.251,.929,v,v+.009,screenBlue,.004);
      fill(.271,.425+(i%4)*.052,v+.023,v+.040,screenText,.005);
      fill(.771,.894-(i%3)*.024,v+.023,v+.040,i%3?screenText:screenLine,.005);
    }
  }else{
    for(let i=0;i<7;i++){
      const u=.284+i*.095,v=.25+.535*(.5+.5*Math.sin(3.13+i*.99+index*.23));
      fill(u,u+.040,.124,v,i%2?screenLine:screenBlue,.004);
      fill(u+.001,u+.041,v+.027,v+.055,screenText,.005);
    }
    fill(.246,.942,.105,.12,screenText,.004);
  }
}

function chair(plot:VenuePlot,x:number){
  const {detail:d,floor:y}=plot,z=-9.50;
  const use=skin(0x3d464a),mesh=skin(0x52605e),thread=skin(0x68716d);
  for(let i=0;i<5;i++){
    const a=(i+.5)*Math.PI*2/5,dx=Math.cos(a),dz=Math.sin(a),r=.249;
    d.beam([x,y+.107,z],[x+dx*r,y+.064,z+dz*r],.019,charcoal,6);
    const px=x+dx*r,pz=z+dz*r;
    d.beam([px-dz*.027,y+.037,pz+dx*.027],[px+dz*.027,y+.037,pz-dx*.027],.037,shadow,9);
  }
  d.cylinder(x,z,.031,.032,y+.091,y+.394,steel,10);
  d.cylinder(x,z,.055,.043,y+.108,y+.282,charcoal,9);
  const seat=bevel(x,z,.50,.478,.081);
  d.loft(seat,bevel(x,z-.016,.479,.433,.080),y+.392,y+.465,use,mesh);
  plot.solid(x,z,.50,.478,y+.392,y+.465);
  const backZ=z+.274;
  for(const side of [-1,1]){
    d.beam([x+side*.169,y+.394,z+.190],[x+side*.198,y+.782,backZ+.033],.026,charcoal,6);
    d.beam([x+side*.213,y+.417,z-.114],[x+side*.244,y+.598,z-.075],.016,charcoal,6);
    d.box(x+side*.242,z-.024,.069,.254,y+.579,y+.628,use);
    plot.solid(x+side*.242,z-.024,.069,.254,y+.579,y+.628);
  }
  for(let i=0;i<7;i++){
    const u=i/7,v=(i+1)/7;
    const p=(t:number,k:number,thick=0):Point=>[x+k*(.223+.022*Math.sin(t*Math.PI)),y+.574+.516*t,backZ+.063*t+thick-.05*Math.sin(t*Math.PI)];
    d.face([p(u,-1),p(u,1),p(v,1),p(v,-1)],i%3===1?thread:mesh,[0,0,-1]);
    d.face([p(u,1,.038),p(u,-1,.038),p(v,-1,.038),p(v,1,.038)],use,[0,0,1]);
    for(const s of [-1,1])d.beam(p(u,s,.017),p(v,s,.017),.015,charcoal,5);
  }
  plot.solid(x,backZ+.027,.482,.115,y+.574,y+1.09);
}

function workstation(plot:VenuePlot,x:number,i:number,p:Palette){
  const {shell:b,detail:d,floor:y}=plot;
  const z=-10.48,top=y+.74,w=2.26,dep=1.14;
  d.loft(bevel(x,z,w,dep,.085),bevel(x,z,w-.022,dep-.03,.071),y+.691,top,oakEdge,warmWhite);
  plot.solid(x,z,w,dep,y+.69,top);
  for(const side of [-1,1]){
    const sx=x+side*.985;
    for(const dz of [-.445,.445]){
      b.box(sx,z+dz,.085,.080,y+.012,top-.04,charcoal,0,p.bronze);
      plot.solid(sx,z+dz,.085,.081,y+.012,top-.04);
    }
    b.box(sx,z,.083,.96,y+.020,y+.075,charcoal);
    b.box(sx,z,.084,.96,top-.12,top-.050,charcoal);
  }
  b.box(x,z-.430,1.94,.078,top-.19,top-.055,charcoal);
  const mat=skin(0x656967);
  d.top(bevel(x,-10.068,.694,.323,.07),top+.004,mat);

  // The home-row key centers are at -10.03 for the shared sitting animation.
  const keyboardZ=-10.087,bottom=top+.022;
  d.loft(bevel(x,keyboardZ,.327,.276,.024),bevel(x,keyboardZ,.321,.264,.024),top+.005,bottom,steel,charcoal);
  d.box(x,-9.978,.079,.044,bottom,bottom+.006,paper);
  for(let r=0;r<4;r++)for(let k=0;k<12;k++){
    const px=x+(k-5.5)*.0203,pz=-10.03-r*.035;
    d.box(px,pz,.0144,.018,bottom,bottom+.008,k===0||k===11?ink:skin(0x414951));
  }
  const hinge=-10.224,base=bottom+.012,lift=.223,back=.048,hw=.171;
  d.face([[x-hw,base,hinge],[x+hw,base,hinge],[x+hw,base+lift,hinge-back],[x-hw,base+lift,hinge-back]],charcoal,[0,0,1]);
  d.face([[x+hw,base,hinge-.018],[x-hw,base,hinge-.018],[x-hw,base+lift,hinge-back-.018],[x+hw,base+lift,hinge-back-.018]],steel,[0,0,-1]);
  pixels(d,x,hinge-.002,base+.011,.316,lift-.025,i,back-.006);

  const mx=x+(i%2===0?.322:-.276),mz=-10.72;
  d.loft(bevel(mx,mz,.323,.251,.052),bevel(mx,mz,.284,.228,.044),top+.004,top+.047,charcoal);
  d.box(mx,mz,.068,.078,top+.044,top+.267,charcoal);
  d.loft(bevel(mx,mz,.69,.064,.016),bevel(mx,mz,.685,.061,.016),top+.210,top+.641,ink,i===0?silver:charcoal);
  pixels(d,mx,mz+.034,top+.229,.651,.391,i+1);
  d.box(mx+.257,mz+.036,.025,.012,top+.216,top+.226,on);

  const bookX=x+.75;
  for(let j=0;j<2;j++) d.box(bookX,-10.51,.255-j*.021,.319-j*.020,top+.007+j*.023,top+.027+j*.025,j?navy:p.cloth,j*.11);
  d.box(bookX+.057,-10.53,.146,.024,top+.057,top+.062,paper,.11);
  d.beam([bookX-.071,top+.065,-10.35],[bookX+.077,top+.065,-10.57],.009,pen,7);
  const cupX=x-.80,cupZ=-10.20;
  d.cylinder(cupX,cupZ,.048,.061,top+.004,top+.119,p.cloth,12);
  d.ring(cupX,cupZ,.055,.056,.006,top+.120,stone,12);
  d.top(ellipse(cupX,cupZ,.046,.045,12),top+.121,walnut);
  for(let j=0;j<5;j++){
    const a=-Math.PI*.5+j*Math.PI/5,b=a+Math.PI/5;
    const v=(t:number):Point=>[cupX-.053-.034*Math.cos(t),top+.070+.030*Math.sin(t),cupZ];
    d.beam(v(a),v(b),.010,p.cloth,5);
  }
  d.box(x-.365,-10.12,.081,.14,top+.006,top+.010,mat);
  d.loft(bevel(x-.365,-10.12,.062,.111,.024),bevel(x-.365,-10.113,.051,.095,.020),top+.01,top+.035,charcoal,steel);
  d.beam([mx,top+.03,-10.855],[mx-.14,top-.15,-10.952],.010,shadow,5);
  chair(plot,x);
}
const pen=skin(0x37585a,2);

function studio(plot:VenuePlot,p:Palette,variant:number){
  const {shell:b,detail:d,floor:y}=plot;
  d.top(rectangle(0,-10.31,16.25,6.97),y+.009,carpet);
  for(let i=-8;i<=8;i++){
    const x=i*.9;
    for(let j=0;j<8;j++){
      const z=-13.418+j*.886;
      d.top(rectangle(x,z,.891,.876),y+.012,(i*9+j*5+variant+80)%8===0?lightCarpet:(i+j*3+80)%6===0?darkCarpet:carpet);
    }
  }
  for(const side of [-1,1])d.strip([side*8.16,-6.82],[side*8.16,-13.78],.024,y+.015,p.trim);
  for(const [i,x] of [-6,-2,2,6].entries())workstation(plot,x,i,p);

  plot.block(0,-14.23,15.5,.81,y+.04,y+.906,walnut);
  b.box(0,-14.22,15.61,.87,y+.896,y+.973,warmWhite);
  for(let j=0;j<13;j++){
    const x=(j-6)*1.12;
    d.box(x,-13.822,1.103,.042,y+.121,y+.874,j%4===0?oak:travertine);
    d.box(x+.294,-13.783,.162,.041,y+.721,y+.759,p.bronze);
  }
  for(const [j,x] of [-5.28,0,5.28].entries()){
    const z=-14.688,w=3.65,h=1.39,lo=y+1.55;
    b.box(x,z,w,.075,lo,lo+h,p.bronze,0,p.trim);
    d.box(x,z+.044,w-.123,.015,lo+.061,lo+h-.06,skin(0x71837d));
    const point=(u:number,v:number):Point=>[x+(u-.5)*(w-.13),lo+.071+(h-.15)*v,z+.057];
    const tones=[skin(0xbab19a),skin(0xdac9a7),skin(0x5b7976),skin(0x425e62),skin(0x8c9685)];
    for(let layer=0;layer<4;layer++){
      for(let i=0;i<18;i++){
        const l=i/18,m=(i+1)/18;
        const height=(u:number)=>.30+layer*.136+.073*Math.sin(u*10+layer*.89+j*2)+.041*Math.cos(u*4.8+layer*.57);
        const bottom=Math.max(0,layer*.13-.15);
        d.face([point(l,bottom),point(m,bottom),point(m,height(m)),point(l,height(l))],tones[(j+layer)%tones.length],[0,0,1]);
      }
    }
    d.box(x,z+.061,w-.18,.011,lo+h-.047,lo+h-.028,artLight);
    for(const s of [-1,1]){
      d.cylinder(x+s*.98,-14.29,.051,.078,y+.971,y+1.149,p.cloth,8);
      d.cylinder(x+s*.98,-14.29,.082,.070,y+1.139,y+1.221,travertine,9);
    }
  }
}
const artLight=skin(0xf5d99d,6);

/** The walkable lobby and studio are local to the venue, with the street facing +Z. */
export function buildOffice(plot:VenuePlot,name:string,arabic:string,variant:number){
  const index=Number.isFinite(variant)?((Math.trunc(variant)%palettes.length)+palettes.length)%palettes.length:0;
  const style=palettes[index];
  frame(plot,name,arabic,style);
  tower(plot,style,index);
  lobby(plot,style);
  studio(plot,style,index);
}
