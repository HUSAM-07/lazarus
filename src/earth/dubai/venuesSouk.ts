import { bright, ellipse, rectangle, skin } from "./landmarkKit";
import { brass, cream, walnut, type VenuePlot } from "./venueKit";

export const CREEK_SOUK={x:-286,z:-7105};
const clay=skin(0xc3a080), sandstone=skin(0xdfbf98), shade=skin(0x806046);
const ochre=skin(0xe1af5f), iron=skin(0x3b3d35), teal=skin(0x466c64);
const market=[
  {en:"Creek Spices",ar:"توابل الخور",bg:"#85452e",label:"Smell the saffron",text:"The stallholder opens a jar of saffron and lets you smell the fragrant threads."},
  {en:"Indigo Textiles",ar:"منسوجات النيلة",bg:"#315458",label:"Browse the woven cloth",text:"You unfold a blue handwoven runner with a repeating palm motif."},
  {en:"Copper Lane",ar:"درب النحاس",bg:"#785842",label:"Examine the brassware",text:"The merchant hands you a brass dallah engraved along its curved spout."},
  {en:"Pearl & Gold",ar:"اللؤلؤ والذهب",bg:"#4f4631",label:"Look at the pearlwork",text:"Tiny seed pearls catch the light on a gold-thread bracelet."},
  {en:"Dates of Deira",ar:"تمور ديرة",bg:"#644438",label:"Taste a date",text:"You sample a molasses-rich date from the merchant’s wooden tray."},
  {en:"Sandalwood",ar:"خشب الصندل",bg:"#56414b",label:"Sample the incense",text:"The shopkeeper fans a thread of sandalwood smoke from a small incense burner."},
  {en:"The Abra Workshop",ar:"ورشة العبرة",bg:"#3d5241",label:"Examine the abra model",text:"The underside shows the planked hull and shallow draft of a Creek abra."},
  {en:"Creek Tea",ar:"شاي الخور",bg:"#634632",label:"Order karak tea",text:"You’re handed a glass of hot karak tea with cardamom and milk."},
];

function lantern(v:VenuePlot,x:number,z:number,y:number) {
  const b=v.detail;
  b.beam([x,y+.54,z],[x,y+.26,z],.025,iron,5);
  b.cylinder(x,z,.22,.035,y+.19,y+.34,walnut,6);
  b.cylinder(x,z,.16,.20,y-.12,y+.19,bright,6);
  b.cylinder(x,z,.078,.19,y-.21,y-.12,brass,6);
  for(let j=0;j<6;j++){
    const a=j*Math.PI/3;
    b.beam([x+.161*Math.cos(a),y-.12,z+.161*Math.sin(a)],[x+.205*Math.cos(a),y+.19,z+.205*Math.sin(a)],.025,iron,4);
  }
}

function windTower(v:VenuePlot,x:number,z:number,base:number,top:number) {
  const b=v.shell,d=v.detail;
  v.block(x,z,6.25,6.25,base,top-5.1,sandstone);
  b.box(x,z,6.72,6.72,top-5.2,top-4.80,cream);
  b.box(x,z,6.8,6.8,top-5.45,top-5.21,clay);
  for(const sx of [-1,1])for(const sz of [-1,1]){
    v.block(x+sx*2.75,z+sz*2.75,1.12,1.12,top-4.8,top-.69,sandstone);
    d.box(x+sx*2.74,z+sz*2.74,1.33,1.32,top-1.21,top-.95,cream);
  }
  for(const side of [-1,1]) {
    for(const u of [-1.02,1.02]) {
      b.box(x+u,z+side*2.76,.43,.74,top-4.81,top-.92,sandstone);
      b.box(x+side*2.76,z+u,.74,.43,top-4.81,top-.92,sandstone);
    }
    b.box(x,z+side*2.79,6.42,.88,top-1.18,top-.56,clay);
    b.box(x+side*2.80,z,.88,6.29,top-1.18,top-.56,clay);
    for(const k of [-1,1]){
      d.beam([x-3.91,top-3.63,z+k*1.43],[x+3.91,top-3.63,z+k*1.43],.109,walnut,5);
      d.beam([x+k*1.75,top-2.43,z-3.91],[x+k*1.75,top-2.43,z+3.91],.109,walnut,5);
    }
  }
  b.face([[x-2.56,top-4.75,z-2.56],[x-2.56,top-.93,z-2.56],[x+2.56,top-.93,z+2.56],[x+2.56,top-4.75,z+2.56]],shade);
  b.face([[x+2.56,top-4.75,z-2.56],[x+2.56,top-.93,z-2.56],[x-2.56,top-.93,z+2.56],[x-2.56,top-4.75,z+2.56]],sandstone);
  v.block(x,z,6.99,6.94,top-.68,top-.21,sandstone);
  b.box(x,z,7.22,7.2,top-.22,top+.09,cream);
  for(const sx of [-1,1])for(const sz of [-1,1])b.box(x+sx*3.06,z+sz*3.06,1.08,1.08,top+.08,top+.73,clay);
}

function gateway(v:VenuePlot,x:number,z:number,name:string,arabic:string,face:number) {
  const b=v.shell,d=v.detail,y=v.floor, base=y+3.34;
  for(const side of [-1,1]){
    v.block(x+side*5.86,z,2.25,2.4,y,base+3.18,sandstone);
    b.box(x+side*5.86,z,2.51,2.54,y+.26,y+.58,clay);
    d.box(x+side*5.86,z,2.48,2.57,base-.22,base-.03,cream);
    lantern(v,x+side*5.86,z+face*1.38,y+3.10);
  }
  for(let i=0;i<18;i++){
    const p=(i/18)*Math.PI,q=((i+1)/18)*Math.PI;
    const point=(r:number,u:number,s:number):[number,number,number]=>[x+Math.cos(u)*r,base+Math.sin(u)*r*.63,z+s];
    for(const s of [-1,1])b.face([point(4.76,p,s),point(4.76,q,s),point(6.08,q,s),point(6.08,p,s)],i%2?clay:sandstone,[0,0,s]);
    b.face([point(4.76,p,-1),point(4.76,p,1),point(4.76,q,1),point(4.76,q,-1)],shade,[Math.cos(p),-1,0]);
    b.face([point(6.08,p,-1),point(6.08,p,1),point(6.08,q,1),point(6.08,q,-1)],cream,[Math.cos(p),1,0]);
  }
  v.block(x,z,14.03,2.49,base+3.13,base+4.08,sandstone);
  b.box(x,z,14.44,2.78,base+4.02,base+4.43,cream);
  for(let j=-5;j<=5;j++)b.box(x+j*1.23,z,.68,2.52,base+4.41,base+4.94,clay);
  v.signs.push({x,y:base+3.26,z:z+face*1.26,w:5.6,h:.77,en:name,ar:arabic,bg:"#594734",angle:face===1?0:Math.PI});
}

function stall(v:VenuePlot,direction:number,z:number,i:number) {
  const x=CREEK_SOUK.x-direction*31.1,y=v.floor,b=v.shell,d=v.detail;
  const angle=direction*Math.PI/2, stall=market[i];
  const tint=skin(Number.parseInt(stall.bg.slice(1),16));
  const px=(inward:number)=>x+inward*direction;
  const cloth=[skin(0xb05c3f),teal,skin(0xb78857),skin(0x6d3844)][i%4];
  v.block(px(-9),z,.65,16.2,y,y+6.22,clay);
  for (const side of [-1,1])v.block(px(-.1),z+side*7.83,18.1,.57,y,y+6.16,sandstone);
  v.block(px(-.18),z,18.75,16.46,y+5.68,y+6.28,sandstone);
  b.box(px(-.1),z,18.9,16.63,y+6.30,y+6.51,cream);
  b.face(rectangle(x,z,17.65,15.84).map(([cx,cz])=>[cx,y+5.665,cz]),shade,[0,-1,0]);
  for (const side of [-1,1]) {
    v.block(px(9),z+side*5.96,.66,4.12,y,y+5.73,sandstone);
    b.box(px(9.36),z+side*5.96,.38,3.81,y+.29,y+.57,clay);
    d.box(px(9.44),z+side*5.96,.17,3.8,y+3.7,y+4,cream);
    for (let k=0;k<5;k++) {
      d.box(px(9.55),z+side*(4.37+k*.68),.16,.36,y+2.20,y+3.55,walnut);
      d.box(px(9.59),z+side*(4.37+k*.68),.07,.273,y+2.31,y+3.43,shade);
    }
  }
  v.block(px(9.04),z,.75,8.2,y+4.18,y+5.73,sandstone);
  b.box(px(9.49),z,.24,7.75,y+4.43,y+5.32,tint);
  v.signs.push({x:px(9.63),y:y+4.50,z,w:5.42,h:.77,en:stall.en,ar:stall.ar,bg:stall.bg,angle});

  const edge=px(13.1), back=px(9.44);
  for (let k=0;k<20;k++) {
    const a=z-6+k*.6;
    b.face([[back,y+4.35,a],[edge,y+3.42,a],[edge,y+3.42,a+.601],[back,y+4.35,a+.601]],k%3?cloth:cream,[0,1,0]);
    d.box(edge,a+.301,.11,.599,y+3.11,y+3.43,k%3?cloth:cream);
  }
  for (const side of [-1,1]) {
    v.block(edge,z+side*5.7,.12,.12,y,y+3.43,walnut);
    d.beam([back,y+4.37,z+side*5.78],[edge,y+3.4,z+side*5.78],.057,walnut,5);
    lantern(v,px(11.95),z+side*4.35,y+2.64);
  }

  v.counter(px(3.6),z,1.45,6.75,tint);
  const labels=[skin(0xb64e24),skin(0xdda52d),skin(0x80274b),skin(0xa1874e),skin(0x657655),skin(0xe0bd85)];
  for(let j=0;j<12;j++){
    const u=z-2.75+(j%6)*1.08, a=px(3.26+Math.floor(j/6)*.59), base=y+1.04;
    if(i===0||i===4) {
      d.cylinder(a,u,.16,.27,base,base+.14,brass,14);
      d.cylinder(a,u,.25,.07,base+.14,base+.20+.043*(j%3),labels[j%6],14);
    } else if(i===1) {
      for(let k=0;k<4;k++)d.box(a,u,.35-k*.035,.69-k*.056,base+k*.09,base+(k+1)*.09,labels[(j+k)%6],angle);
    } else if(i===2||i===7) {
      d.cylinder(a,u,.095,.142,base,base+.19,ochre,10);
      d.cylinder(a,u,.143,.035,base+.19,base+.39,brass,10);
      d.beam([a,base+.24,u],[a+.25,base+.39,u],.027,brass,5);
    } else if(i===6) {
      d.loft(ellipse(a,u,.051,.34,12),ellipse(a,u,.15,.42,12),base,base+.16,walnut,clay);
      d.box(a,u,.19,.50,base+.16,base+.181,sandstone);
    } else {
      d.box(a,u,.35,.44,base,base+.039,walnut);
      d.ring(a,u,.123,.123,.021,base+.058,i===3?ochre:labels[j%6],16);
      d.cylinder(a,u,.051,.063,base+.02,base+.075,cream,9);
    }
  }
  for (let k=0;k<3;k++) {
    const sy=y+.49+k*.49;
    d.box(px(-5.7),z,.7,12.8,sy,sy+.069,walnut);
    for(let j=-10;j<=10;j++){
      const u=z+j*.58,num=j+10+k+i;
      d.cylinder(px(-5.72),u,.129,.14,sy+.07,sy+.195+(num%4)*.044,labels[num%6],8);
      d.cylinder(px(-5.72),u,.148,.15,sy+.192+(num%4)*.044,sy+.212+(num%4)*.044,cream,8);
    }
  }
  v.solid(px(-5.7),z,.7,12.8,y,y+1.72);
  b.top(rectangle(px(-.5),z,16.2,14.8),y+.008,skin(0xc0a47c));
  d.top(rectangle(px(6.75),z,3.21,4.8),y+.013,tint);
  for(const side of [-1,1]) {
    d.top(rectangle(px(6.75),z+side*2.06,2.9,.056),y+.016,ochre);
    for(let n=0;n<2;n++){
      const a=px(10.3+n*1.05),u=z+side*(6.43+.171*n);
      d.cylinder(a,u,.32,.38,y,y+.66,shade,10);
      d.cylinder(a,u,.38,.31,y+.66,y+.86,clay,10);
      d.ring(a,u,.30,.30,.048,y+.862,ochre,10);
    }
  }
  v.actions.push({x:px(5),z,label:stall.label,use:()=>stall.text});
  const look=direction===1?Math.PI:0;
  v.routes.push([{x:px(2.02),z:z+.29,wait:11,face:direction===1?0:Math.PI,pose:4}]);
  v.routes.push([{x:px(14.1),z:z+2.21},{x:px(10.6),z:z+.41},{x:px(5.59),z:z+.55,wait:4.5,face:look,pose:3},{x:px(10.9),z:z-.9},{x:px(15),z:z-2.06}]);
}

export function buildSouk(v:VenuePlot) {
  const {x,z}=CREEK_SOUK,b=v.shell,d=v.detail,y=v.floor;
  v.floorTile(x,z,132,121,skin(0xcdb395),5.6);
  v.floorTile(x,z-62,16,8,sandstone,5.6);
  v.floorTile(x,z+62,16,8,sandstone,5.93);
  v.tiles(x,z,131.4,120.4,2.16,skin(0xad9378));
  // Travertine within the lane, with a clear walk to the Creek docks.
  b.top(rectangle(x,z,20.5,118),y+.006,skin(0xe2c8a4));
  for(const s of [-1,1]){
    d.top(rectangle(x+s*8.7,z,.17,118),y+.012,clay);
    d.top(rectangle(x+s*7.96,z,.046,118),y+.012,cream);
  }
  gateway(v,x,z+52,"Dubai Creek Souk","سوق خور دبي",1);
  gateway(v,x,z-52,"Abra Landing","مرسى العبرة",-1);
  v.signs.push({x,y:9.5,z:z+50.76,w:4.9,h:.65,en:"Spices · Gold · Textiles",angle:Math.PI});
  for(const side of [-1,1]) {
    for(let i=0;i<4;i++)stall(v,side,z+[-36,-15,15,36][i],i+(side===1?0:4));
    for(const dz of [-39,17]){
      const px=x-side*35.84,pz=z+dz;
      windTower(v,px,pz,y+6.43,y+17.65+(side===1?3:0)+(dz>0?1.1:0));
      for (let k=0;k<5;k++) d.beam([px+side*3.28,y+7.9,pz-2.5+k*1.2],[px+side*4,y+7.9,pz-2.5+k*1.2],.090,walnut,5);
    }
    for(const dz of [-44,-26,25,44]) {
      const px=x+side*52.3,pz=z+dz;
      const h=4.2+((dz+44)%3)*1.04;
      v.block(px,pz,12.6,14,y,y+h,clay);
      b.box(px,pz,12.88,14.36,y+h-.20,y+h+.36,sandstone);
      for (const u of [-3.55,0,3.55]) {
        d.box(px+side*6.32,pz+u,.092,1.15,y+2.03,y+3.71,walnut);
        for(let j=-2;j<=2;j++)d.box(px+side*6.39,pz+u+j*.174,.066,.053,y+2.1,y+3.65,brass);
      }
    }
    for(const dz of [-46,-3,47]) {
      const px=x+side*(dz===-3?11.8:12.7);
      v.planter(px,z+dz,3.58,2.7,dz+side);
      v.bench(px-side*2.96,z+dz,Math.PI/2);
    }
    v.routes.push([{x:x+side*3.92,z:z+49},{x:x+side*3.55,z:z+23},{x:x+side*4.6,z:z-.70},{x:x+side*3.8,z:z-25},{x:x+side*4.16,z:z-48,wait:2,pose:1}]);
    v.routes.push([{x:x+side*7,z:z+37},{x:x+side*13,z:z+19},{x:x+side*15,z:z+5,wait:4,face:side>0?0:Math.PI,pose:3},
      {x:x+side*8.6,z:z+4}]);
  }

  // Open central courtyard with shade sails and a low cooling basin.
  b.cylinder(x,z,2.86,2.86,y,y+.59,clay,28);
  b.cylinder(x,z,2.97,2.97,y+.58,y+.69,cream,28);
  d.top(ellipse(x,z,2.7,2.7,28),y+.704,skin(0x448d8a,5));
  d.cylinder(x,z,.30,.37,y+.72,y+1.24,brass,12);
  d.cylinder(x,z,.55,.49,y+1.24,y+1.38,clay,18);
  v.solid(x,z,4.65,4.65,y,y+.7);
  for(const side of [-1,1]){
    for(const zz of [-8.5,8.5]){
      const px=x+side*10.5,pz=z+zz;
      v.block(px,pz,.25,.25,y,y+4.94,walnut);
      d.box(px,pz,.35,.36,y,y+.38,sandstone);
      lantern(v,px-side*.3,pz,y+2.40);
    }
    for(let j=0;j<8;j++){
      const a=-8.5+j*2.125,q=a+2.125;
      const h=(u:number)=>y+4.9-.73*(1-(u/8.5)**2);
      b.face([[x+side*10.52,h(a),z+a],[x+side*5.55,h(a)-.14,z+a],[x+side*5.55,h(q)-.14,z+q],[x+side*10.52,h(q),z+q]],j%2?cream:sandstone,[0,1,0]);
    }
  }
}
