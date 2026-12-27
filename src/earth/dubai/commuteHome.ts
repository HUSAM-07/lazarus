import {ellipse,rectangle,silver,skin,type Tint} from "./landmarkKit";
import {chalk,cream,walnut,type VenuePlot} from "./venueKit";

const palettes=[
  {stone:0xe6d5bd,trim:0xb6a18a,metal:0x97795a,glass:0x65919b,hall:0x436461,sign:"#304a48",levels:6},
  {stone:0xded0b8,trim:0x9e927f,metal:0x8c7054,glass:0x6493a5,hall:0x786252,sign:"#4c4238",levels:7},
  {stone:0xd6cbbc,trim:0xb9a494,metal:0x886a56,glass:0x698794,hall:0x516a77,sign:"#344850",levels:5},
] as const;
const oak=skin(0x695046),oakLight=skin(0xae8862),brown=skin(0x544439),glass=skin(0x8ea6a6,1),
  marble=skin(0xdad2c5),shellWhite=skin(0xece3d1),floorGrout=skin(0xbeb0a0),
  warm=skin(0xffdfac,6),shade=skin(0xf0cda6),rim=skin(0xbb9460,2),
  blue=skin(0x4d7075),terracotta=skin(0xa66b54),clay=skin(0xc28869),dirt=skin(0x514c3b);
const apartments=[-6,-2,2,6] as const;
type Palette=(typeof palettes)[number];

function pot(v:VenuePlot,x:number,z:number,y:number,r:number,h:number,seed:number,tall=false){
  const d=v.detail;
  d.cylinder(x,z,r*.72,r,y,y+h,clay,12);
  d.cylinder(x,z,r*.94,r*.94,y+h-.021,y+h+.005,dirt,12);
  d.cylinder(x,z,r*1.025,r*1.023,y+h-.043,y+h+.014,terracotta,12);
  v.solid(x,z,r*1.8,r*1.8,y,y+h);
  if(tall){
    d.palm(x,z,y+h,2.04,seed);
    v.solid(x,z,.15,.15,y+h,y+h+1.9);
  }else for(let i=0;i<6;i++){
    const t=i*2.4+seed,px=x+Math.sin(t)*r*.46,pz=z+Math.cos(t)*r*.46;
    const up=.13+(i%4)*.067;
    d.beam([x,y+h,z],[px,y+h+up,pz],.016,skin(0x587053,7),5);
    d.cylinder(px,pz,r*.23,r*.08,y+h+up-.03,y+h+up+.12,i%2?skin(0x6f8356,7):skin(0x4a7160,7),6);
  }
}

function pendant(v:VenuePlot,x:number,z:number,top:number,end:number,radius:number){
  const d=v.detail;
  d.beam([x,top,z],[x,end,z],.012,rim,6);
  d.cylinder(x,z,.064,.064,top-.054,top+.002,brown,8);
  d.cylinder(x,z,radius*.64,radius,end-.174,end,shade,12);
  d.cylinder(x,z,radius*.82,radius*.80,end-.178,end-.169,warm,12);
}

function picture(v:VenuePlot,x:number,z:number,y:number,w:number,h:number,sample:number,angle=0){
  const d=v.detail,s=Math.sin(angle),c=Math.cos(angle);
  const q=(u:number,dep:number)=>[x+c*u+s*dep,z-s*u+c*dep] as const;
  d.box(x,z,w+.055,.046,y-.028,y+h+.029,rim,angle);
  const [fx,fz]=q(0,.028);
  d.box(fx,fz,w,.012,y,y+h,cream,angle);
  const colours=[skin(0x577574),skin(0xa98468),skin(0xcdab7a),skin(0x6a7777)];
  for(let i=0;i<5;i++){
    const dx=(i-2)*w*.149,wave=.27+.07*Math.sin(sample+i*1.91),[px,pz]=q(dx,.038+i*.001);
    d.box(px,pz,w*.158,.005,y+h*.185,y+h*(.185+wave),colours[(i+sample)%4],angle);
  }
  const [ax,az]=q(w*.22,.049);
  d.box(ax,az,w*.194,.006,y+h*.686,y+h*.737,oakLight,angle);
}

function fixedGlazing(v:VenuePlot,x:number,z:number,w:number,a:number,b:number,framing:Tint){
  const d=v.detail,half=w/2;
  v.glazing.face([[x-half,a,z],[x+half,a,z],[x+half,b,z],[x-half,b,z]],glass,[0,0,1]);
  v.solid(x,z,w,.07,a,b);
  for(const dx of [-half,0,half])d.box(x+dx,z,.055,.11,a,b,framing);
  for(const y of [a,b-.05])d.box(x,z,w+.055,.113,y,y+.05,framing);
}

function lobbySofa(v:VenuePlot,x:number,z:number,side:number,cloth:Tint){
  const d=v.detail,y=v.floor;
  v.solid(x,z,.95,2.61,y,y+.58);
  v.solid(x+side*.386,z,.178,2.61,y+.60,y+.995);
  d.box(x,z,.86,2.55,y+.08,y+.27,oak);
  d.box(x,z,.91,2.65,y+.25,y+.43,cloth);
  for(const dx of [-.30,.30])for(const dz of [-1.048,1.048])d.cylinder(x+dx,z+dz,.037,.033,y,y+.105,rim,7);
  for(let i=-1;i<=1;i++){
    const at=z+i*.817;
    d.loft(rectangle(x-side*.027,at,.866,.789),rectangle(x-side*.027,at,.792,.744),y+.424,y+.585,cloth,cloth);
    d.loft(rectangle(x+side*.335,at,.173,.783),rectangle(x+side*.361,at,.135,.746),y+.577,y+.968,cloth,cloth);
  }
  for(const dz of [-1.237,1.237])d.box(x,z+dz,.89,.155,y+.415,y+.766,cloth);
  d.box(x+side*.223,z+.735,.235,.392,y+.586,y+.860,terracotta,-side*.28);
  d.box(x+side*.183,z-.625,.243,.357,y+.587,y+.811,cream,side*.25);
}

function loungeTable(v:VenuePlot,x:number,z:number){
  const y=v.floor,d=v.detail;
  v.solid(x,z,.71,1.21,y,y+.488);
  d.cylinder(x,z,.226,.204,y,y+.423,walnut,12);
  d.loft(ellipse(x,z,.369,.63,18),ellipse(x,z,.358,.615,18),y+.418,y+.487,marble,marble);
  d.box(x+.081,z-.187,.221,.341,y+.487,y+.514,terracotta,.17);
  d.box(x-.075,z-.153,.173,.248,y+.515,y+.537,cream,-.13);
  d.cylinder(x+.037,z+.268,.072,.097,y+.487,y+.694,blue,10);
  d.cylinder(x+.037,z+.268,.051,.056,y+.695,y+.733,blue,10);
  for(const side of [-1,1])d.beam([x+.036,y+.704,z+.269],[x+.037+side*.139,y+.896,z+.263+side*.027],.01,skin(0x6d8058,7),5);
}

function lobby(v:VenuePlot,p:Palette,name:string,arabic:string){
  const {shell:b,detail:d,floor:y}=v,metal=skin(p.metal,2),wall=skin(p.stone),stoneTrim=skin(p.trim),cloth=skin(p.hall);
  v.floorTile(0,-7.5,20,15,marble,5.9);
  v.tiles(0,-4.49,19.39,8.91,1.15,floorGrout);
  v.block(0,-7.50,19.99,15,y+4.09,y+4.42,wall);
  b.face(rectangle(0,-7.507,19.50,14.52).map(([x,z])=>[x,y+4.088,z]),chalk,[0,-1,0]);
  for(const side of [-1,1]){
    v.block(side*9.785,-7.50,.43,15,y,y+4.14,wall);
    v.block(side*8.685,-.262,2.17,.48,y,y+4.13,wall);
    v.block(side*2.028,-.216,.65,.422,y,y+3.24,metal);
    v.block(side*4.988,-.262,5.27,.48,y,y+.436,stoneTrim);
    fixedGlazing(v,side*4.981,-.118,5.29,y+.451,y+3.201,metal);
    for(const j of [3.13,6.813]){
      d.box(side*j,-.093,.092,.154,y+.435,y+3.218,metal);
    }
    d.box(side*4.989,-.171,5.38,.19,y+2.928,y+2.978,rim);
    d.box(side*9.539,-5.945,.036,6.26,y+.032,y+.141,oak);
    d.box(side*9.539,-6.32,.038,4.48,y+3.113,y+3.192,metal);
    d.box(side*9.505,-6.32,.022,4.18,y+3.124,y+3.153,warm);
    v.block(side*8.809,-6.993,1.08,3.466,y,y+.404,stoneTrim);
    b.box(side*8.809,-6.993,1.14,3.53,y+.404,y+.451,cream);
    pot(v,side*8.756,-8.11,y+.454,.331,.404,side+2);
    for(let i=0;i<6;i++){
      const z=-7.515+i*.253;
      d.box(side*8.965,z,.49,.18,y+.452,y+.519,skin(i%2?0xab846b:0x71857c),side*.032);
    }
    for(const z of [-7.72,-5.79])picture(v,side*9.549,z,y+1.115,1.18,1.46,side+2,-side*Math.PI/2);
    d.top(ellipse(side*5.18,-1.895,2.06,1.443,28),y+.007,skin(0xb9a891));
    d.ring(side*5.18,-1.895,2.01,1.395,.038,y+.009,stoneTrim,28);
    lobbySofa(v,side*5.982,-1.855,side,cloth);
    loungeTable(v,side*4.628,-1.850);
    pot(v,side*7.915,-2.18,y,.452,.523,side+7,true);
    const x=side*2.406;
    d.top(rectangle(x,-2.152,.038,4.22),y+.007,rim);
    d.top(rectangle(side*1.639,-1.04,.032,1.81),y+.012,rim);
    for(const z of [-2.31,-5.38,-7.48]){
      pendant(v,side*4.293,z,y+4.08,y+3.15,.222);
      d.box(side*7.617,z,.36,.36,y+4.033,y+4.087,metal);
    }
  }
  v.block(0,-.228,20,.456,y+3.223,y+4.11,wall);
  d.box(0,-.061,3.578,.124,y+3.20,y+3.31,metal);
  d.box(0,-.049,3.47,.048,y+3.311,y+3.337,warm);
  d.box(0,-.038,8.03,.071,y+3.348,y+3.972,metal);
  v.signs.push({x:0,y:y+3.405,z:0,w:7.84,h:.504,en:name,ar:arabic,bg:p.sign});
  d.top(rectangle(0,-1.04,3.24,1.815),y+.008,skin(0x53615b));
  for(let z=-1.895;z<-.14;z+=.065)d.top(rectangle(0,z,3.13,.012),y+.009,skin(0x717b70));
  d.top(ellipse(0,-5.252,1.585,1.585,48),y+.006,shellWhite);
  for(const r of [1.52,1.37,.753,.416])d.ring(0,-5.252,r,r,.017,y+.008,metal,40);
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4,x=.64*Math.cos(a),z=-5.252+.64*Math.sin(a);
    d.top(rectangle(x,z,.91,.051,-a),y+.011,rim);
  }
  for(const [x,z] of [[-1.1,-2.73],[1.1,-2.73],[-1.1,-7.32],[1.1,-7.32]]){
    d.beam([x,y+4.086,z],[x*.61,y+3.19,z],.012,rim,5);
  }
  for(const z of [-2.73,-7.32]){
    for(const side of [-1,1])d.beam([side*.59,y+3.229,z-1.02],[side*.59,y+3.229,z+1.02],.017,rim,6);
    d.beam([-.59,y+3.230,z-1.02],[.59,y+3.230,z-1.02],.017,rim,6);
    d.beam([-.59,y+3.230,z+1.02],[.59,y+3.230,z+1.02],.017,rim,6);
    d.box(0,z,1.201,.021,y+3.211,y+3.236,warm);
    d.box(0,z,1.177,.139,y+3.229,y+3.272,metal);
  }
}
function kitchen(v:VenuePlot,x:number,style:Tint){
  const y=v.floor,d=v.detail,p=x-1.488,z=-10.613;
  v.block(p,z,.747,1.717,y,y+.947,style);
  d.box(p+.008,z,.788,1.754,y+.937,y+1.011,marble);
  d.box(p-.358,z,.025,1.681,y+1.013,y+1.582,cream);
  for(let i=0;i<3;i++){
    const tz=z-.565+i*.565;
    d.box(p+.378,tz,.022,.546,y+.087,y+.914,style);
    d.beam([p+.401,y+.735,tz-.113],[p+.401,y+.735,tz+.107],.011,rim,5);
  }
  for(let i=0;i<9;i++){
    const tz=z-.775+i*.178;
    d.box(p-.347,tz,.011,.012,y+1.026,y+1.574,oakLight);
  }
  const sink=z+.436;
  d.box(p-.043,sink,.432,.399,y+1.013,y+1.035,silver);
  d.box(p-.042,sink,.322,.288,y+1.036,y+1.039,skin(0x75878b,2));
  d.beam([p-.267,y+1.034,sink],[p-.266,y+1.263,sink],.015,rim,7);
  d.beam([p-.266,y+1.261,sink],[p-.104,y+1.260,sink],.014,rim,7);
  d.box(p+.014,z-.428,.457,.440,y+1.009,y+1.029,brown);
  for(const dz of [-.104,.09])d.ring(p+.024,z-.428+dz,.086,.084,.011,y+1.032,silver,12);
  d.cylinder(p+.042,z-.160,.081,.066,y+1.013,y+1.133,terracotta,10);
  d.cylinder(p+.061,z+.108,.044,.049,y+1.012,y+1.085,cream,9);
  v.block(p,-11.661,.746,.695,y,y+1.759,skin(0xc1c8c1,2));
  d.box(p+.375,-11.66,.019,.690,y+1.121,y+1.141,brown);
  d.beam([p+.405,y+1.286,-11.868],[p+.405,y+1.628,-11.868],.015,silver,6);
  d.beam([p+.405,y+.799,-11.868],[p+.405,y+1.048,-11.868],.015,silver,6);
}

function windowAndBed(v:VenuePlot,x:number,cloth:Tint,style:Tint){
  const y=v.floor,d=v.detail,b=v.shell;
  fixedGlazing(v,x,-14.819,2.68,y+.992,y+2.522,rim);
  for(const side of [-1,1]){
    v.block(x+side*1.633,-14.854,.590,.278,y+.931,y+2.63,cream);
    d.box(x+side*1.379,-14.641,.219,.133,y+1.049,y+2.642,style);
    for(let i=0;i<5;i++)d.beam([x+side*(1.286+i*.041),y+1.075,-14.562],
      [x+side*(1.282+i*.041),y+2.627,-14.563],.013,style,5);
  }
  d.beam([x-1.583,y+2.615,-14.654],[x+1.583,y+2.615,-14.654],.020,rim,6);
  const bed=x-.687,z=-13.537;
  v.solid(bed,z,1.59,1.997,y,y+.64);
  d.box(bed,z,1.572,1.989,y+.045,y+.332,oak);
  d.loft(rectangle(bed,z,1.542,1.964),rectangle(bed,z,1.486,1.935),y+.295,y+.502,shellWhite,shellWhite);
  d.box(bed,-14.508,1.619,.104,y+.318,y+.994,style);
  d.box(bed,-14.479,1.571,.064,y+.993,y+1.043,rim);
  d.loft(rectangle(bed,z+.221,1.534,1.40),rectangle(bed,z+.209,1.445,1.29),y+.501,y+.589,cloth,cloth);
  for(const side of [-1,1]){
    const p=bed+side*.346;
    d.loft(rectangle(p,-14.216,.584,.418),rectangle(p,-14.215,.51,.347),y+.509,y+.616,shellWhite,shellWhite);
    d.beam([bed+side*.729,y+.545,z-.41],[bed+side*.729,y+.545,z+.881],.013,style,6);
  }
  for(const k of [0,.037,.083])d.box(bed,z+.64+k,1.437,.014,y+.589,y+.602,oakLight);
  const table=x+.642;
  v.block(table,-14.215,.450,.513,y,y+.557,oak);
  d.box(table,-14.216,.472,.541,y+.556,y+.590,marble);
  d.cylinder(table,-14.235,.049,.032,y+.590,y+.882,rim,8);
  d.cylinder(table,-14.235,.127,.085,y+.864,y+1.032,shade,12);
  d.cylinder(table,-14.235,.108,.108,y+.860,y+.868,warm,10);
  const desk=x+1.44;
  v.solid(desk,-13.347,.76,1.182,y,y+.78);
  d.box(desk,-13.347,.743,1.165,y+.721,y+.786,oakLight);
  for(const dx of [-.288,.288])for(const dz of [-.496,.496])
    d.box(desk+dx,-13.347+dz,.062,.061,y,y+.721,oak);
  v.solid(x+.798,-13.314,.47,.464,y,y+.89);
  d.box(x+.798,-13.314,.447,.428,y+.377,y+.474,style);
  d.box(x+.589,-13.316,.063,.422,y+.465,y+.913,style);
  for(const dx of [-.175,.175])for(const dz of [-.159,.159])
    d.box(x+.798+dx,-13.314+dz,.049,.048,y,y+.389,oak);
  d.box(desk,-13.323,.326,.206,y+.786,y+.811,blue);
  d.box(desk+.034,-13.337,.238,.161,y+.813,y+.841,cream,-.109);
  d.cylinder(desk+.187,-13.679,.063,.056,y+.787,y+.885,terracotta,9);
  d.box(desk+.268,-13.357,.128,.104,y+1.063,y+1.146,rim);
  d.beam([desk+.268,y+.787,-13.358],[desk+.268,y+1.106,-13.357],.015,rim,7);
  b.top(rectangle(x,-12.438,3.167,.83),y+.007,oakLight);
  d.top(rectangle(x,-12.438,3.062,.715),y+.010,cloth);
  for(const side of [-1,1])d.top(rectangle(x,-12.438+side*.289,3.061,.011),y+.011,cream);
}

function homes(v:VenuePlot,p:Palette){
  const {shell:b,detail:d,floor:y}=v,tint=skin(p.stone),wall=skin(p.trim),header=skin(p.metal,2);
  const front=-9.09,doorHeight=2.30,unitCeiling=3.244;
  let last=-9.56;
  for(const [i,x] of apartments.entries()){
    const from=x-.675,to=x+.675;
    v.block((last+from)/2,front,from-last,.164,y,y+unitCeiling,wall);
    last=to;
    v.block(x,front,1.35,.164,y+doorHeight,y+unitCeiling,wall);
    for(const side of [-1,1]){
      const u=x+side*.723;
      d.box(u,-9.056,.094,.239,y,y+2.351,oak);
      d.box(x+side*.704,-8.934,.022,.031,y+.025,y+2.344,rim);
    }
    d.box(x,-9.056,1.539,.24,y+doorHeight,y+doorHeight+.048,oak);
    d.box(x,-8.929,1.538,.018,y+doorHeight+.047,y+doorHeight+.063,rim);
    d.box(x,-8.971,.607,.054,y+2.436,y+2.663,header);
    v.signs.push({x,y:y+2.447,z:-8.937,w:.57,h:.209,en:"0"+(i+1),bg:p.sign});
    d.top(rectangle(x,-9.061,1.345,.221),y+.006,rim);

    const style=skin([0x71887f,0x8d7867,0xa58071,0x587681][i]);
    const cloth=skin([0x879a97,0xa79580,0xb18f86,0x6d8f97][i]);
    b.top(rectangle(x,-11.864,3.86,5.682),y+.005,skin(0xc7ad8e));
    for(let j=1;j<14;j++)d.top(rectangle(x-1.91+j*.269,-11.860,.012,5.642),y+.0065,oakLight);
    kitchen(v,x,style);
    windowAndBed(v,x,cloth,style);
    // A low reading bench and curtain on the wall leave the arrival aisle unobstructed.
    const bench=x+1.445;
    v.solid(bench,-11.015,.748,1.523,y,y+.565);
    v.solid(bench+.306,-11.015,.107,1.494,y+.557,y+.883);
    d.box(bench,-11.015,.745,1.498,y+.022,y+.405,style);
    d.loft(rectangle(bench,-11.015,.745,1.501),rectangle(bench,-11.015,.699,1.454),y+.398,y+.546,cloth,cloth);
    d.box(bench+.295,-11.016,.133,1.486,y+.541,y+.870,style);
    d.box(bench+.244,-10.545,.184,.304,y+.546,y+.773,cream,.21);
    picture(v,x+1.904,-10.908,y+1.205,.766,.572,i,-Math.PI/2);
    pendant(v,x+.137,-10.511,y+3.199,y+2.62,.151);
    pendant(v,x-.268,-13.670,y+3.199,y+2.651,.195);
    pot(v,x+1.46,-12.111,y,.204,.267,i+.34);
    d.box(x,-9.702,.885,.619,y+.007,y+.013,style);
    for(const side of [-1,1])d.box(x+side*.415,-9.702,.013,.615,y+.014,y+.017,cream);
  }
  v.block((last+9.56)/2,front,9.56-last,.164,y,y+unitCeiling,wall);
  for(const x of [-8,-4,0,4,8])v.block(x,-12.012,.172,5.682,y,y+unitCeiling,tint);
  for(const edge of [-8.82,8.82])v.block(edge,-14.847,1.638,.296,y,y+unitCeiling,tint);
  v.block(0,-14.850,16.12,.299,y,y+.990,tint);
  v.block(0,-14.850,16.12,.299,y+2.509,y+unitCeiling,tint);
  v.block(0,-11.975,16.21,5.94,y+unitCeiling,y+unitCeiling+.107,tint);
  b.face(rectangle(0,-11.989,16.03,5.892).map(([x,z])=>[x,y+unitCeiling-.002,z]),chalk,[0,-1,0]);
  // A long indirect light above the oak frames gives the apartment row a visible endpoint.
  d.box(0,-8.932,14.212,.083,y+2.878,y+2.943,oak);
  d.box(0,-8.889,14.054,.016,y+2.882,y+2.903,warm);
  for(const x of [-6,-2,2,6]){
    d.box(x,-8.927,.267,.123,y+2.769,y+2.806,rim);
    d.box(x,-8.893,.221,.093,y+2.755,y+2.771,warm);
  }
}

function upperStoreys(v:VenuePlot,p:Palette,variant:number){
  const {shell:b,detail:d,floor:y}=v,stone=skin(p.stone),stoneTrim=skin(p.trim),metal=skin(p.metal,2),
    blueGlass=skin(p.glass,1),warmGlass=skin(0xbda782,1),glazed=skin(0x83a9ad,1);
  const start=y+4.415,step=3.035,roof=start+p.levels*step,coreFront=-1.575;
  v.block(0,-8.182,19.06,13.212,start,roof,stone);
  b.box(0,-.84,19.96,1.64,start-.175,start+.18,stoneTrim);
  d.box(0,-.035,19.61,.07,start-.155,start-.112,warm);
  for(let i=0;i<p.levels;i++){
    const floor=start+i*step,ceiling=floor+2.763;
    const outer=[[-9.86,-1.819],[9.86,-1.819],[9.86,-.397],[9.47,-.045],
      [-9.47,-.045],[-9.86,-.397]] as [number,number][];
    b.loft(outer,outer,floor-.132,floor+.189,stone,cream);
    v.solid(0,-.92,19.71,1.72,floor-.13,floor+.189);
    b.box(0,-.454,19.40,.785,floor+.188,floor+.204,shellWhite);
    b.box(0,-.071,19.03,.087,floor+.177,floor+.303,stoneTrim);
    for(const center of [-7.15,-2.4,2.4,7.15]){
      const warmUnit=(i+Math.round(center*3)+variant*2)%6===0;
      b.box(center,coreFront+.029,3.613,.059,floor+.379,ceiling,warmUnit?warmGlass:blueGlass);
      d.box(center,coreFront+.066,3.666,.057,floor+.307,floor+.383,metal);
      d.box(center,coreFront+.066,3.666,.057,ceiling-.02,ceiling+.034,metal);
      for(const sub of [-1.783,-.346,.402,1.783])d.box(center+sub,coreFront+.074,.048,.093,floor+.377,ceiling,metal);
      d.box(center-.662,coreFront+.081,.379,.022,floor+.41,ceiling-.042,warmUnit?skin(0xb6a489):skin(0x799492,1));
      if(warmUnit)d.box(center+.627,coreFront+.065,.867,.030,floor+2.452,floor+2.523,warm);
      const x=center+(((i+variant)%2)?1.34:-1.34);
      d.box(x,-.584,.962,.408,floor+.198,floor+.499,stoneTrim);
      d.box(x,-.584,.973,.421,floor+.484,floor+.518,cream);
      for(let k=0;k<5;k++){
        const px=x-.394+k*.192,z=-.584+Math.sin(i+center+k*2.2)*.057;
        d.cylinder(px,z,.101,.048,floor+.510,floor+.640+(k%3)*.052,skin(k%2?0x627c51:0x7f8b60,7),7);
      }
      v.solid(x,-.584,.967,.412,floor+.19,floor+.50);
    }
    for(const x of [-9.53,-4.81,0,4.81,9.53]){
      b.box(x,-1.449,.372,.303,floor+.181,ceiling+.128,stone);
      if((x<=0)===(variant%2===0))continue;
      for(let slat=1;slat<=5;slat++){
        d.box(x+(slat-.5)*.114,-1.292,.046,.283,floor+.212,ceiling+.039,metal);
      }
    }
    for(const side of [-1,1]){
      const x=side*9.606;
      b.box(x,-8.206,.155,12.32,floor-.127,floor+.163,stone);
      for(const z of [-11.79,-8.25,-4.67]){
        b.box(side*9.533,z,.064,1.953,floor+.748,ceiling-.186,blueGlass);
        d.box(side*9.576,z,.072,1.979,floor+.687,floor+.758,metal);
        for(const dz of [-.953,0,.953])d.box(side*9.577,z+dz,.097,.048,floor+.757,ceiling-.158,metal);
      }
      b.box(side*9.578,-2.996,.18,.46,floor+.202,ceiling+.118,stoneTrim);
    }
    for(const x of [-6.32,-2.118,2.118,6.32]){
      b.box(x,-14.810,2.894,.09,floor+.625,ceiling-.182,blueGlass);
      d.box(x,-14.862,2.962,.076,floor+.589,floor+.68,metal);
      for(const dx of [-1.434,0,1.434])d.box(x+dx,-14.875,.063,.078,floor+.65,ceiling-.15,metal);
    }
    // Slim bronze handrails cap blue balcony glazing with a real perimeter collider.
    v.solid(0,-.069,19.02,.098,floor+.19,floor+1.27);
    for(let j=0;j<16;j++){
      const x=-9.486+j*1.262;
      d.box(x,-.091,.041,.091,floor+.192,floor+1.272,metal);
      if(j===15)continue;
      const z=-.072,z0=floor+.396,z1=floor+1.191;
      v.glazing.face([[x+.025,z0,z],[x+1.232,z0,z],[x+1.232,z1,z],[x+.025,z1,z]],glazed,[0,0,1]);
    }
    b.box(0,-.08,19.09,.083,floor+1.196,floor+1.261,metal);
    for(const side of [-1,1]){
      v.solid(side*9.545,-.866,.13,1.596,floor+.189,floor+1.25);
      d.box(side*9.545,-.873,.083,1.63,floor+1.196,floor+1.261,metal);
      v.glazing.face([[side*9.545,floor+.396,-1.641],[side*9.545,floor+.396,-.133],
        [side*9.545,floor+1.191,-.133],[side*9.545,floor+1.191,-1.641]],glazed,[side,0,0]);
    }
  }
  v.block(0,-7.478,19.55,14.871,roof-.064,roof+.244,stoneTrim);
  for(const z of [-.188,-14.767])v.block(0,z,19.51,.23,roof+.244,roof+1.219,stone);
  for(const side of [-1,1]){
    v.block(side*9.666,-7.503,.227,14.63,roof+.244,roof+1.219,stone);
    b.box(side*9.666,-7.498,.318,14.66,roof+1.191,roof+1.265,metal);
    for(const z of [-3.73,-7.44,-11.22]){
      b.box(side*8.513,z,1.212,1.381,roof+.239,roof+.791,stone);
      d.top(rectangle(side*8.513,z,1.092,1.271),roof+.793,dirt);
      d.palm(side*8.513,z,roof+.80,p.levels===7?1.36:2.26,side+z);
    }
  }
  b.box(0,-9.537,6.145,5.065,roof+.246,roof+1.699,stone);
  b.box(0,-9.537,6.553,5.462,roof+1.654,roof+1.828,stoneTrim);
  for(let i=0;i<10;i++)d.box((i-4.5)*.555,-6.995,.107,.194,roof+.492,roof+1.504,metal);
}

/** The local origin is the centre of the entrance. The west and east walls enclose the walkable ground floor. */
export function buildHome(plot:VenuePlot,name:string,arabic:string,variant:number){
  const i=Math.abs(Math.trunc(variant))%palettes.length,p=palettes[i];
  lobby(plot,p,name,arabic);
  homes(plot,p);
  upperStoreys(plot,p,i);
}
