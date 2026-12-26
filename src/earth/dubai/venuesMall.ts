import { Batch, bright, ellipse, rectangle, silver, skin } from "./landmarkKit";
import { brass, chalk, cream, walnut, type VenuePlot } from "./venueKit";

const bronze=skin(0x8b6848,2), facade=skin(0xc1b29b);
const glass=skin(0x39788a,1), skyGlass=skin(0x729da9,1);
const marble=skin(0xe2d8ca), inset=skin(0xb5a693);
const retail=[
  {x:18, name:"Riwaq Perfumes", ar:"رواق للعطور", bg:"#4d434a", item:"Sample oud", message:"The perfumer offers you a blotter of smoky oud and rose."},
  {x:53, name:"Palm Editions", ar:"إصدارات النخيل", bg:"#2b524e", item:"Collect a fountain postcard", message:"A postcard of the Burj Lake fountain is yours to take."},
  {x:88, name:"Dune Ceramics", ar:"كثبان للخزف", bg:"#845b43", item:"Browse the ceramics", message:"The artisan turns a sea-green bowl to show you its hand-painted glaze."},
  {x:123, name:"The Date Counter", ar:"ركن التمور", bg:"#73553d", item:"Taste a date", message:"You try a soft, caramel-sweet khalas date."},
  {x:158, name:"Harbour Coffee", ar:"قهوة المرفأ", bg:"#365854", item:"Order cardamom coffee", message:"Your cup of coffee arrives with cardamom and a date on the side."},
  {x:193, name:"Gulf Studio", ar:"استوديو الخليج", bg:"#425165", item:"Browse the prints", message:"The shopkeeper shows you a print of dhows crossing Dubai Creek."},
];

function pendant(b:Batch,x:number,z:number,top:number,bottom:number) {
  b.beam([x,top,z],[x,bottom,z],.023,bronze,4);
  b.cylinder(x,z,.32,.14,bottom-.34,bottom,brass,10);
  b.cylinder(x,z,.27,.29,bottom-.38,bottom-.34,bright,10);
}

function stock(b:Batch,x:number,z:number,y:number,shop:number,i:number) {
  const colours=[
    [0xad4162,0xa18649,0x2d6163,0x9b5d2d],
    [0x406064,0xa65c43,0x617a88,0xe8d1aa],
    [0x3a8982,0xad6857,0xe4d1af,0x785a65],
    [0x9c683c,0x524537,0xbb8f53,0x885439],
    [0x567579,0xc49366,0x5c5c48,0xe1d5ae],
    [0x718e9c,0x81605e,0x856a4f,0xccad78],
  ];
  const colour=skin(colours[shop][i%4]);
  if (shop===1||shop===5) {
    b.box(x,z,.35,.11,y,y+.29+i%3*.07,colour);
    b.box(x,z+.058,.28,.014,y+.061,y+.10,chalk);
    return;
  }
  if (shop===2) {
    b.cylinder(x,z,.081,.186,y,y+.15,colour,12);
    b.ring(x,z,.17,.17,.023,y+.151,cream,12);
    return;
  }
  if(shop===0) {
    b.box(x,z,.15,.14,y,y+.27+i%3*.047,colour);
    b.box(x,z,.071,.071,y+.27+i%3*.047,y+.32+i%3*.047,brass);
    return;
  }
  b.cylinder(x,z,.11,.119,y,y+.122+i%3*.045,colour,9);
  b.cylinder(x,z,.113,.114,y+.122+i%3*.045,y+.148+i%3*.045,chalk,9);
}

function mallShop(v:VenuePlot,shop:typeof retail[number],i:number) {
  const b=v.shell,d=v.detail,y=v.floor,x=shop.x,front=-156,back=-183.8;
  const tint=skin(Number.parseInt(shop.bg.slice(1),16));
  b.top(rectangle(x,-170,33.6,27.6),y+.007,skin(i%2?0xd4bba1:0xcab29a));
  b.box(x,front,34.3,.92,10.22,13.92,cream);
  b.box(x,front+.52,33.9,.2,10.65,12.48,tint);
  b.box(x,front+.57,33.4,.09,12.5,12.59,brass);
  b.face(rectangle(x,-169.98,33.45,27.19).map(([px,pz])=>[px,13.92,pz]),chalk,[0,-1,0]);
  v.signs.push({x,y:10.78,z:front+.65,w:8.4,h:1.52,en:shop.name,ar:shop.ar,bg:shop.bg});
  v.block(x,back,34,.42,y,13.95,tint);
  for(const s of [-1,1]) {
    v.block(x+s*17,-169.95,.38,28.03,y,13.95,cream);
    v.block(x+s*10.5,front,13,.43,y,y+.50,bronze);
    v.solid(x+s*10.5,front,13,.17,y+.5,10.22);
    v.glazing.face([[x+s*4, y+.5,front],[x+s*17,y+.5,front],[x+s*17,9.77,front],[x+s*4,9.77,front]],skyGlass,[0,0,1]);
    d.box(x+s*10.5,front,12.8,.092,9.77,10.22,bronze);
    for(let k=0;k<7;k++) {
      const px=x+s*(4.05+2.15*k);
      d.box(px,front,.072,.20,y+.5,10.12,brass);
      if(k<6) {
        d.box(px+s*.67,front-.89,1.01,1.36,y+.008,y+.62,tint);
        stock(d,px+s*.67,front-.89,y+.63,i,k);
      }
    }
    // Door wings and display panes leave an eight-metre-wide entrance.
    b.box(x+s*4.18,front,.44,.66,y,10.24,bronze);
    for(const lx of [x+s*15.12,x+s*10.3]) {
      v.block(lx,-176,.88,10.2,y,y+.49,tint);
      for(let row=0;row<3;row++) {
        const level=y+.50+row*.48;
        d.box(lx,-176,.88,9.95,level,level+.052,walnut);
        d.box(lx,-176,.93,9.95,level-.019,level-.002,bright);
        for(let n=0;n<10;n++) stock(d,lx,-180.24+n*.93,level+.054,i,n+row);
      }
      for(const dz of [-4.94,4.94])d.box(lx,-176+dz,.78,.11,y+.49,y+1.71,walnut);
    }
  }
  v.counter(x,-176.3,7.75,1.35,tint);
  for(let k=0;k<9;k++) stock(d,x-2.75+k*.68,-176.38,y+1.038,i,k);
  d.box(x+2.81,-176.11,.42,.33,y+1.039,y+1.30,walnut);
  d.box(x+2.81,-175.931,.33,.014,y+1.136,y+1.24,bright);
  for(const dx of [-11,-5,5,11]) for(const z of [-161.1,-169.7,-180.5]) pendant(d,x+dx,z,13.91,10.32);
  for (const s of [-1,1]) d.top(rectangle(x+s*3.4,-166,.046,18.9),y+.014,bronze);
  v.actions.push({x,z:-174.5,label:shop.item,use:()=>shop.message});

  v.routes.push([{x:x+(i%2?1:-1),z:-178.11,wait:12,face:-Math.PI/2,pose:4}]);
  v.routes.push([
    {x:x-2,z:-151.1},{x:x-1.3,z:-159.3},{x:x-1.2,z:-173.9,wait:5+i%3*.3,face:Math.PI/2,pose:3},
    {x:x+1.7,z:-174.25},{x:x+2.6,z:-160.3},{x:x+4.9,z:-151.2},
  ]);
}

export function buildMall(v:VenuePlot) {
  const b=v.shell,d=v.detail,y=v.floor;
  v.floorTile(105,-141,218,99,marble);
  v.floorTile(158,-91,97,14,cream);
  v.tiles(105,-141,217.7,98.7,2.8,inset);
  v.tiles(158,-91,96.6,13.65,2.8,inset);
  const zline=-144;
  // An open gallery between the glazed entrances at both ends.
  for (const [x,width] of [[54,115],[191,46.4]]) {
    v.block(x,-144,width,87.8,15.33,16.02,cream);
    b.box(x,-144,width-.9,86.5,16.01,17.52,facade);
    b.box(x,-144,width-3.4,83,17.48,18.09,cream);
    b.face(rectangle(x,-144,width,87.8).map(([px,pz])=>[px,15.31,pz]),chalk,[0,-1,0]);
    for (let px=x-width/2+6;px<x+width/2-4;px+=8.8) {
      d.box(px,zline,.067,17,14.88,15.09,bronze);
      d.box(px,zline,.13,15.8,14.862,14.89,bright);
    }
  }
  v.block(106,-186.5,216,1.5,y,15.52,facade);
  b.box(106,-186.8,216,1.2,13.56,14.56,glass);
  for(const x of [-3.1,212.1]) {
    for(const [z,len] of [[-169.4,33.8],[-117.1,32.6]])v.block(x,z,1.34,len,y,15.48,facade);
    b.box(x,zline,1.34,16.4,10.84,15.5,glass);
    const out=x<0?-1:1;
    for(const dz of [-7.8,7.8])v.block(x,zline+dz,1.52,.61,y,11.01,bronze);
    v.signs.push({x:x+.72*out,y:11.28,z:zline,w:8.7,h:1.8,en:"Dubai Mall",ar:"دبي مول",angle:out*Math.PI/2});
  }
  // Lake-side facade: stone pilasters, two-storey glazing and a deep arcade canopy.
  for(const [lo,hi] of [[-3,114],[166,213]]) {
    const x=(lo+hi)/2, span=hi-lo;
    v.block(x,-100,span,1.24,y,7.2,facade);
    v.block(x,-100,span,.63,7.2,13,skyGlass);
    v.block(x,-100,span,1.85,13,15.43,cream);
    b.box(x,-97.65,span+1.08,5.2,13.35,13.77,bronze);
    d.box(x,-95.13,span,.11,13.37,13.43,bright);
    for(let px=lo+1.4;px<hi-1;px+=5.4) {
      b.box(px,-99.42,.57,.97,y,15.93,cream);
      b.box(px,-99.36,.63,1.08,y,y+.37,facade);
      d.box(px,-96.25,.104,2.88,13.29,13.4,brass);
      if((Math.round((px-lo)/5.4)%2)===0) {
        v.block(px,-96.05,.37,.43,y,13.4,bronze);
        d.cylinder(px,-95.98,.23,.23,9.18,9.46,bright,8);
      }
    }
  }
  for(const row of [[-153.6,10.94],[-133.2,10.94]]) {
    const z=row[0],h=row[1];
    b.box(105,z,213.2,.27,h,h+.19,brass);
    for(let x=5;x<212;x+=11.5) {
      const rx = x>116 && x<167 ? x-3.4 : x;
      v.block(rx,z,.45,.49,y,15.3,cream);
      d.box(rx,z,.56,.60,y,y+.51,bronze);
    }
  }

  // The fountain entrance projects from the facade with an open central portal
  // and a curved, ribbed skylight above the gallery.
  const atriumX=140;
  const rib=(u:number,z:number):[number,number,number]=>[atriumX+27*Math.sin(u),16.05+8.6*Math.cos(u),z];
  for(let j=0;j<=10;j++) {
    const z=-176.8+j*8.82;
    for (let k=0;k<14;k++) {
      const a=(k/14-.5)*Math.PI,q=((k+1)/14-.5)*Math.PI;
      const p=rib(a,z),r=rib(q,z);
      b.beam(p,r,.21,silver,5);
      if(j<10) {
        b.face([p,r,rib(q,z+8.82),rib(a,z+8.82)],k%3===1?skyGlass:glass,[0,1,0]);
        d.beam(p,rib(a,z+8.82),.066,silver,4);
        // Thin collision slabs follow the individual sections of the vault.
        const cw=Math.abs(r[0]-p[0]);
        if(cw>.02)v.solid((r[0]+p[0])/2,z+4.41,cw,8.82,(r[1]+p[1])/2-.18,(r[1]+p[1])/2+.15);
      }
    }
  }
  for (const s of [-1,1]) {
    const px=atriumX+s*23.1;
    v.block(px,-91,6.3,6.6,y,17.62,glass);
    b.box(px,-87.57,6.86,.36,y,17.72,cream);
    for(const dx of [-2.53,-.78,.78,2.53])d.box(px+dx,-87.28,.105,.19,y,17.4,silver);
    v.block(atriumX+s*14.3,-90.85,.68,5.85,y,15.98,bronze);
  }
  b.box(atriumX,-89.1,36.5,2.1,11.3,14.05,cream);
  b.box(atriumX,-87.91,35.8,.48,11.61,13.65,bronze);
  v.signs.push({x:atriumX,y:11.67,z:-87.65,w:14,h:1.91,en:"Dubai Mall",ar:"دبي مول",bg:"#243f46"});
  v.signs.push({x:atriumX,y:9.31,z:-100.24,w:10.4,h:1.68,en:"Grand Atrium",ar:"الردهة الكبرى"});
  v.signs.push({x:atriumX,y:9.31,z:-100.25,w:10.4,h:1.68,en:"Fountain Promenade",ar:"ممشى النافورة",angle:Math.PI});
  for(const s of [-1,1])b.box(atriumX+s*13.25,-89.7,.21,2.77,11.21,11.32,bright);

  // Suspended crystal sculpture over a stone mosaic in the glazed atrium.
  for(let n=0;n<86;n++){
    const a=n*2.399963, radius=.30+Math.sqrt(n/85)*6.1;
    const px=atriumX+radius*Math.cos(a),pz=-115.5+radius*Math.sin(a);
    const bottom=15.05+radius*.49+.68*Math.sin(n*1.76);
    d.beam([px,24.12,pz],[px,bottom+.8,pz],.012,silver,3);
    d.cylinder(px,pz,.045,.255,bottom,bottom+.45,n%3?skyGlass:bright,5);
    d.cylinder(px,pz,.255,.035,bottom+.45,bottom+.87,n%3?silver:bright,5);
  }
  d.top(ellipse(atriumX,-115.5,8.1,8.1,48),y+.014,inset);
  for(let i=0;i<6;i++)d.ring(atriumX,-115.5,7.8-i*.91,7.8-i*.91,.042,y+.016,brass,48);
  for(let i=0;i<40;i++){
    const a=i*Math.PI/20, px=atriumX+6.45*Math.cos(a), pz=-115.5+6.45*Math.sin(a);
    d.top(rectangle(px,pz,2.60,.042,-a),y+.017,cream);
  }
  for (const shop of retail)mallShop(v,shop,retail.indexOf(shop));
  for(const x of [18,50,82,193]){
    v.signs.push({x,y:9.92,z:-130.07,w:7.9,h:1.51,en:x===193?"Lake Terrace":"Dining Gallery",ar:x===193?"شرفة البحيرة":"ردهة المطاعم"});
    v.planter(x,-126.3,5.4,2.05,x,false);
    for(const dz of [-118.2,-106.2]) {
      b.cylinder(x,dz,.16,.17,y,y+.84,bronze,9);
      b.cylinder(x,dz,1.11,1.12,y+.83,y+.93,cream,18);
      v.solid(x,dz,1.98,1.98,y,y+.92);
      for(const side of [-1,1]) {
        v.bench(x+side*2,dz,Math.PI/2);
        d.cylinder(x+side*.33,dz-.16,.071,.09,y+.93,y+1.11,chalk,8);
      }
      pendant(d,x,dz,15.33,10.13);
    }
  }
  for(const [x,z,rot] of [[104,-123,0],[120,-105,Math.PI/2],[162,-105,Math.PI/2],[175,-123,0],[113,-91,0],[183,-91,0],[126,-87,0],[162,-87,0]]){
    if(z!==-87)v.planter(x,z,3.2,2,rot+x);
    else v.bench(x,z,rot);
  }

  // Routes through the lobby, the full shopping gallery and both exits.
  v.routes.push(
    [{x:138,z:-86,wait:1},{x:138,z:-111},{x:136,z:-144},{x:113,z:-147},{x:88,z:-147},{x:87,z:-152,wait:4,face:Math.PI/2,pose:3}],
    [{x:147,z:-86},{x:149,z:-116},{x:150,z:-144},{x:176,z:-143},{x:195,z:-145,wait:2,face:Math.PI/2,pose:1}],
    [{x:204,z:-141},{x:172,z:-141},{x:136,z:-140},{x:103,z:-141,wait:4,face:Math.PI/2,pose:3}],
    [{x:7,z:-144},{x:36,z:-145},{x:62,z:-144},{x:78,z:-143,wait:4,face:Math.PI/4,pose:1}],
    [{x:156,z:-110,wait:6,face:Math.PI,pose:1}],
    [{x:131,z:-109,wait:6,face:-.4,pose:5}],
  );
}
