import {skin,bright,silver,type Tint} from "./landmarkKit";
import {VenuePlot,cream,brass,chalk,walnut} from "./venueKit";
import {quayX,QUAY as y} from "./marinaLayout";

const trim=skin(0x403936),iron=skin(0x24272a),pearl=skin(0xe7ceae),bronze=skin(0x956d47);
const windows=skin(0x54808c,1),pane=skin(0x2f5a60,12),shade=skin(0x20363d);
const soffit=skin(0x9b704d),turf=skin(0x4c723b,7),ivory=skin(0xf1dfc4),lit=skin(0xffdb91,6);
const tenants=[
  // Adapted from the Marina Walk, mall and Pier 7 entries in the local OSM extract.
  [6782,"Café Bateel","بتيل","#36442d","Date coffee and a pair of Medjool dates, served on the terrace."],
  [6824,"Costa Coffee","كوستا كوفي","#722938","The barista pours a flat white."],
  [6852,"Nando’s","ناندوز","#1e3636","Your peri-peri order is ready."],
  [6894,"Zaatar W Zeit","زعتر وزيت","#536329","A hot zaatar wrap comes out of the oven."],
  [6950,"Freshwell","فريش ويل","#14494b","You pick up a cold bottle of water."],
  [6981,"Marina Market","سوق المارينا","#20394a","The fruit counter offers a slice of melon."],
  [7031,"Bistro Des Arts","بيسترو دي آرت","#792e22","You take an espresso out to the terrace."],
  [7051,"Starbucks","ستاربكس","#0c4b3b","Your iced latte is ready."],
  [7088,"MANGO","مانجو","#17191c","A linen summer collection fills the window."],
  [7105,"Waitrose","ويتروز","#495831","You take a bag of fresh fruit."],
  [7122,"adidas","أديداس","#222428","You try a pair of running shoes."],
  [7139,"Reel Cinemas","ريل سينما","#352b46","The next screening starts in twenty minutes."],
  [7236,"La Gaufrette","لا غوفريت","#753f29","The baker wraps a warm croissant."],
  [7270,"Bazerkan","بازركان","#3a4e57","You sample warm manakish."],
  [7321,"Carrefour","كارفور","#214361","You buy a fresh orange juice."],
  [7362,"Xclusive Bistro","إكسكلوسيف بيسترو","#273744","A table opens up beside the water."],
  [7408,"Life Pharmacy","لايف","#265450","You pick up sunscreen for the walk."],
  [7470,"Marina Mini Mart","مارينا ميني مارت","#575231","You buy a chilled lemonade."],
  [7535,"Sarpino’s","ساربينوز","#63272a","You collect a takeaway pizza."],
] as const;

// Local x points inland, local z runs along the facade. Centre door, counter
// and view through the shop follow the same transform as the collision boxes.
function shop(plot:VenuePlot,t:typeof tenants[number],index:number){
  const [z,name,ar,bg,note]=t,m=plot.shell,b=plot.detail;
  const mall=z>7078&&z<7150,food=index<8||index===12||index===13||index===15||index===18;
  const angle=Math.atan(quayX(z+.5)-quayX(z-.5)),c=Math.cos(angle),s=Math.sin(angle);
  const base=quayX(z)+(mall?18.7+3.1*Math.cos((z-7114)*.043):18.85);
  const at=(u:number,v=0)=>[base+c*u+s*v,z-s*u+c*v] as const;
  function block(u:number,v:number,w:number,d:number,f:number,h:number,tint:Tint,solid=false,near=false){
    const [x,q]=at(u,v);
    (near?b:m).box(x,q,w,d,y+f,y+h,tint,angle);
    if(solid)plot.solid(x,q,w,d,y+f,y+h,angle);
  }
  const edge=mall?7.7:6.56,accent=skin(parseInt(bg.slice(1),16));
  block(3.4,0,7,edge*2,4.8,5.32,cream,true);
  block(6.82,0,.29,edge*2,0,4.86,walnut,true);
  block(3.35,0,6.9,edge*2,.002,.028,skin(0xd6c1a6,9));
  for(const side of [-1,1]){
    block(3.4,side*edge,7.2,.34,0,4.86,cream,true);
    block(0,side*(edge-.24),.72,.83,0,5.25,pearl,true);
    const [wx,wz]=at(0,side*(edge*.5+.29));
    const [x1,z1]=at(0,side*1.11),[x2,z2]=at(0,side*(edge-.51));
    plot.solid(wx,wz,.082,edge-1.64,y,y+3.78,angle);
    plot.glazing.face([[x1,y+.17,z1],[x2,y+.17,z2],[x2,y+3.78,z2],[x1,y+3.78,z1]],pane,[-c,0,s]);
    block(.02,side*(edge*.5+.29),.15,edge-1.64,0,.176,trim);
    block(.63,side*(edge*.5+.54),.84,edge-2.19,.02,.38,soffit,true,true);
    block(.64,side*(edge*.5+.54),.78,edge-2.19,.38,.431,cream,false,true);
    for(let j=0;j<5;j++){
      const v=side*(2.14+j*(edge-3.5)/4);
      const tone=[accent,brass,turf,ivory,bronze][(j+index)%5];
      const [xp,zp]=at(.6,v);
      if(food){
        b.cylinder(xp,zp,.15,.22,y+.43,y+.7,ivory,10);
        for(let n=0;n<8;n++){
          const a=n*2.4+j*1.78,dx=Math.cos(a),dz=Math.sin(a),h=y+1.16+.26*Math.cos(n*1.7);
          b.face([[xp,y+.68,zp],[xp+.21*dx-.091*dz,h-.22,zp+.21*dz+.091*dx],
            [xp+.35*dx,h,zp+.35*dz],[xp+.21*dx+.091*dz,h-.22,zp+.21*dz-.091*dx]],n%2?turf:skin(0x77974b,7),[0,1,0]);
        }
      }else{
        const high=.68+(j%3)*.17;
        block(.62,v,.45,.54,.43,high,tone,false,true);
        block(.62,v,.475,.576,high,high+.053,brass,false,true);
        block(.62,v,.39,.4,high+.05,high+.35,ivory,false,true);
      }
    }
    for(let i=0;i<4;i++)block(-.069,side*(1.2+i*(edge-1.75)/3),.127,.085,0,3.84,brass,false,true);
    for(const h of [.15,2.89,3.72])block(-.06,side*(edge*.5+.29),.15,edge-1.62,h,h+.061,trim,false,true);
    block(.02,side*1.19,.27,.14,0,3.83,iron,true);
    for(let j=1;j<6;j++){
      block(3.52,side*(edge-.43),5.2,.52,j*.46,j*.46+.05,soffit,false,true);
      for(let i=0;i<8;i++){
        const tc=[ivory,bronze,accent,shade,turf,cream,walnut][(i+j+index)%7];
        block(1.36+i*.63,side*(edge-.49),.46,.31,j*.46+.052,j*.46+.2+(i*31+j*3)%7*.027,tc,false,true);
      }
    }
  }
  block(.06,0,.18,edge*2-1,3.72,4.84,accent);
  block(-.13,0,.6,edge*2,4.78,4.93,brass);
  block(0,0,.15,2.44,2.88,3.75,pane);
  plot.signs.push({x:base-.055,y:y+3.78,z:z+s*.056,w:5.5,h:.97,angle:angle-Math.PI/2,en:name,ar,bg});
  block(4.46,0,1,6,0,.98,walnut,true);
  block(4.46,0,1.07,6.1,.98,1.08,ivory);
  for(const i of [-2,0,2]){
    const [x,p]=at(3.64,i);
    b.cylinder(x,p,.016,.016,y+2.91,y+4.83,trim,6);
    b.cylinder(x,p,.285,.107,y+2.75,y+2.96,bronze,9);
    b.cylinder(x,p,.24,.24,y+2.72,y+2.76,lit,9);
    block(4.4,i,.29,.41,1.09,1.39,i?accent:iron,false,true);
  }
  // The server and register stay behind the same solid counter in world space.
  const clerk=(v:number,pose:number,wait:number)=>{
    const [x,p]=at(5.63,v);
    return {x,z:p,pose,wait,face:angle+Math.PI};
  };
  plot.routes.push([clerk(-.79,5,7+index%3),clerk(.84,3,3+index%5)]);
  block(6.53,0,.16,edge*1.84,1.42,3.57,accent,false,true);
  block(6.41,0,.21,edge*1.84,1.33,1.46,bronze,false,true);
  block(6.42,0,.13,edge*1.84,3.48,3.57,lit,false,true);
  for(let j=-2;j<=2;j++){
    const v=j*1.46;
    block(6.37,v,.08,1.31,1.79,3.15,iron,false,true);
    block(6.30,v,.042,1.07,2.91,2.983,lit,false,true);
    for(let g=0;g<6;g++){
      block(6.312,v-.14,.04,.53+.19*Math.cos(g*4.3+j),1.96+.134*g,1.985+.134*g,pearl,false,true);
      block(6.312,v+.418,.04,.122,1.96+.134*g,1.985+.134*g,pearl,false,true);
    }
  }
  const [mx,mz]=at(6.22);
  const board=food ? ["Espresso   ·   Flat white   ·   Iced latte","Coffee   ·   Tea   ·   Pastries","Grill   ·   Salads   ·   Sides","Manakish   ·   Wraps   ·   Juices"][index%4]
    : index===11?"Tickets   ·   Now showing":index===8||index===10?"New arrivals   ·   Summer collection":index===16?"Health   ·   Personal care":"Fruit   ·   Drinks   ·   Fresh produce";
  plot.signs.push({x:mx,z:mz,y:y+2.18,w:4.41,h:.86,angle:angle-Math.PI/2,en:board,bg});
  for(let i=-14;i<=14;i++)block(3.945,i*.20,.072,.04,.07,.935,soffit,false,true);
  block(3.932,0,.032,5.94,.853,.882,lit,false,true);
  for(const side of [-1,1]){
    block(3.2,side*(edge-.8),6.21,.072,4.67,4.82,lit,false,true);
    block(3.2,side*(edge-1.33),6.31,.086,4.65,4.84,brass,false,true);
  }
  const [xx,zz]=at(3.02);
  plot.actions.push({x:xx,z:zz,y,reach:2.23,label:"Visit "+name,use:()=>note});
  if(!food)return;
  // Canvas awnings, ribbed underside, evening bulbs and cafe tables.
  const color=index%3===0?accent:ivory;
  block(-1.06,0,2.19,edge*1.89,3.19,3.28,color);
  block(-2.11,0,.11,edge*1.9,3.04,3.26,color);
  for(let j=-4;j<=4;j++){
    const v=j*edge*.197;
    block(-1,v,2.02,.038,3.15,3.2,bronze,false,true);
    block(-2.146,v,.052,.13,2.99,3.05,lit,false,true);
  }
  for(const dir of [-1,1]){
    const v=3.61*dir;
    const [x,p]=at(-3.68,v);
    plot.solid(x,p,1.44,2.33,y,y+.85,angle);
    b.cylinder(x,p,.23,.067,y,y+.72,iron,7);
    b.cylinder(x,p,.55,.55,y+.72,y+.791,walnut,14,pearl);
    for(const off of [-.3,.3]){
      const [cupX,cupZ]=at(-3.68,v+off);
      b.cylinder(cupX,cupZ,.112,.12,y+.792,y+.812,ivory,10);
      b.cylinder(cupX,cupZ,.039,.058,y+.813,y+.916,ivory,10,walnut);
    }
    for(const side of [-1,1]){
      block(-3.68,v+.84*side,.51,.49,.432,.51,accent,false,true);
      for(let slat=0;slat<4;slat++)block(-3.68,v+side*(1.04+.019*slat),.52,.039,.591+.083*slat,.66+.083*slat,woodTint(index),false,true);
      for(const l of [-1,1]){
        const u=-3.68+l*.203;
        for(const k of [-1,1])block(u,v+.84*side+k*.19,.041,.037,0,.44,trim,false,true);
        const [x1,z1]=at(u,v+1.03*side),[x2,z2]=at(u,v+1.104*side);
        b.beam([x1,y+.5,z1],[x2,y+.914,z2],.021,trim,5);
      }
    }
    if(dir>0){
      b.cylinder(x,p,.039,.039,y+.78,y+2.82,walnut,7);
      for(let k=0;k<12;k++){
        const pt=(l:number,r:number,h:number):[number,number,number]=>[x+r*Math.sin(Math.PI*l/6),y+h,p+r*Math.cos(Math.PI*l/6)];
        const cloth=k%2&&index%2===0?accent:ivory;
        b.face([pt(k,0,2.94),pt(k,1.53,2.46),pt(k+.5,1.51,2.41)],cloth,[0,1,0]);
        b.face([pt(k,0,2.94),pt(k+.5,1.51,2.41),pt(k+1,1.53,2.46)],cloth,[0,1,0]);
        b.beam([x,y+2.86,p],pt(k,1.53,2.46),.016,soffit,3);
      }
    }
  }
}
const woodTint=(i:number)=>i%2?soffit:walnut;

function pierSeven(plot:VenuePlot){
  const z=7178,x=quayX(z)+32,r=14.3,m=plot.shell,b=plot.detail;
  const ring=skin(0x9e7e65,11);
  m.cylinder(x,z,13.75,13.75,1.4,5.9,bronze,48);
  // Thin tangent boxes retain the round edge as you walk around it.
  for(let k=0;k<24;k++){
    const a=k*Math.PI/12;
    plot.solid(x+13.38*Math.sin(a),z+13.38*Math.cos(a),3.7,.84,y,37,a);
  }
  for(let j=0;j<7;j++){
    const base=5.9+j*4.27;
    m.cylinder(x,z,r,r,base,base+3.95,shade,48);
    m.cylinder(x,z,r+2.08,r+2.08,base-.46,base+.07,ring,56);
    m.cylinder(x,z,r+2.1,r+2.1,base+.08,base+.19,chalk,56);
    m.cylinder(x,z,r+1.91,r+1.91,base+.2,base+1.08,pane,56);
    for(let k=0;k<52;k++){
      const a=k*Math.PI/26,c=Math.cos(a),s=Math.sin(a);
      b.box(x+s*r,z+c*r,.127,.177,base,base+3.95,k%5===0?bright:bronze,a);
      if(k%2)b.box(x+s*16.17,z+c*16.17,.05,.06,base,base+1.15,silver,a);
    }
  }
  m.cylinder(x,z,r+2.5,r+2.6,35.25,35.79,pearl,64);
  m.cylinder(x,z,r+2.6,r+2.6,35.8,35.88,lit,64);
  m.cylinder(x,z,9,8,35.9,38.65,trim,42);
  for(let j=0;j<112;j++){
    const a=j*Math.PI/56;
    b.box(x+16.32*Math.sin(a),z+16.32*Math.cos(a),.071,.34,6.02,16.21,steelTint,a);
  }
  m.box(x-5,z-24,6.2,21,9.45,13.24,windows);
  for(const h of [9.4,13.24])m.box(x-5,z-24,6.68,21,h,h+.38,chalk);
  plot.solid(x-5,z-24,6.65,21,9.4,13.62);
  plot.signs.push({x:x-16.69,y:8.3,z,w:7.2,h:1.83,angle:-Math.PI/2,en:"P I E R   7",bg:"#25272c"});
  plot.signs.push({x:x-13.8,y:3.36,z,w:5,h:1.31,angle:-Math.PI/2,en:"PIER 7   /   DINING",ar:"المطاعم",bg:"#503829"});
  plot.actions.push({x:x-14.95,z,y,reach:2.6,label:"Read the Pier 7 directory",use:()=>"Pier 7 · The Scene, Cargo, Mama Zonia, Asia Asia and Atelier M"});
}
const steelTint=skin(0xb9bdbe,11);

function mallFacade(plot:VenuePlot){
  const m=plot.shell,b=plot.detail;
  // Bow the upper mall wall around the terrace. The bays follow the tangent.
  const rim=(z:number)=>quayX(z)+16.5+4.81*Math.cos((z-7114)*.039);
  for(let k=0;k<12;k++){
    const z=7075.5+k*7,x=rim(z),angle=Math.atan((rim(z+1)-rim(z-1))/2);
    const dx=Math.cos(angle),dz=-Math.sin(angle);
    function section(u:number,w:number,base:number,h:number,t:Tint,d=7.15){
      m.box(x+u*dx,z+u*dz,w,d,base,base+h,t,angle);
    }
    // The lower mall runs behind the storefronts. It also supports the roof
    // where walkways open between tenants.
    const cx=quayX(z)+36;
    plot.block(cx,z,12.25,7.29,1,7.59,trim,Math.atan(83/470));
    section(11,22.15,7.52,19.6,pearl);
    section(9,25.52,7.5,.65,cream);
    section(-.2,.3,8.45,9.2,windows,6.58);
    section(-.54,.81,8.15,10.47,cream,.49);
    section(-.12,.62,19.38,5.89,windows);
    section(-.11,1.11,18.67,.71,ivory);
    section(-.36,1.16,25.21,.86,ivory);
    section(-1,1.9,26.3,.12,lit);
    if(k%3===1){
      const logos=[["M A N G O","#422d29"],["Waitrose","#424d2e"],["adidas","#1d2534"],["Reel Cinemas","#572638"]][(k-1)/3];
      section(-.91,.31,13.4,2.01,brass,6.69);
      section(-.87,.2,15.4,.67,lit,6.5);
      plot.signs.push({x:x-1.09*dx,z:z-1.09*dz,y:13.53,w:6.44,h:1.72,angle:angle-Math.PI/2,en:logos[0],bg:logos[1]});
    }
    for(let j=-2;j<=2;j++){
      const shift=j*1.36;
      b.box(x-.32*dx+shift*Math.sin(angle),z-.32*dz+shift*Math.cos(angle),.21,.07,19,25.12,silver,angle);
    }
    if(k===0||k===3||k===8||k===11)plot.planter(x-2.08,z,1.57,2.25,k,false);
  }
  plot.signs.push({x:rim(7114)-1.43,y:25.01,z:7114,w:18,h:1.82,angle:Math.atan(.176)-Math.PI/2,en:"D U B A I   M A R I N A   M A L L",ar:"دبي مارينا مول",bg:"#6d4d32"});
}

export function buildFrontage(plot:VenuePlot,a:number,b:number){
  const m=plot.shell,detail=plot.detail;
  if(a===7110){mallFacade(plot);pierSeven(plot);}
  if(a<=7010&&b>7010){
    // Twin panels under the wayfinding canopy face visitors arriving by boat
    // and people coming down from the boulevard.
    const x=quayX(7010)+18.6,z=7010;
    for(const sign of [-1,1]){
      m.cylinder(x,z+4.23*sign,.19,.106,y,y+4.32,bronze,10);
      plot.solid(x,z+4.23*sign,.39,.39,y,y+4.32);
    }
    m.box(x,z,1.52,9.88,y+4.22,y+4.51,trim);
    m.box(x,z,1.70,10.16,y+4.51,y+4.60,bronze);
    m.box(x,z,1.22,8.02,y+3.10,y+4.24,shade);
    detail.box(x,z,1.25,8.08,y+3.05,y+3.11,lit);
    plot.signs.push({x:x-.638,y:y+3.12,z,w:7.98,h:1.10,en:"←  MARINA WALK       MARINA MALL  ·  PIER 7  →",ar:"ممشى المارينا        دبي مارينا مول",angle:-Math.PI/2,bg:"#143646"},
      {x:x+.638,y:y+3.12,z,w:7.98,h:1.10,en:"DUBAI MARINA    /    MINA 07   ↑",ar:"مرسى دبي",angle:Math.PI/2,bg:"#143646"});
  }
  for(const [j,t] of tenants.entries())if(t[0]>=a&&t[0]<b)shop(plot,t,j);
  // Podium walls and residential terraces, broken by the access to the
  // original Marina service court and two routes back to the upper boulevard.
  for(let z=a+9;z<b-4;z+=18){
    if(Math.abs(z-7010)<20||Math.abs(z-7246)<16||Math.abs(z-7420)<14||z>7064&&z<7200)continue;
    const angle=Math.atan(quayX(z+.5)-quayX(z-.5)),x=quayX(z)+34,n=Math.floor(z/18);
    const h=14+n%3*4,side=n%2?cream:pearl;
    plot.block(x,z,12,18.38,1,h,side,angle);
    m.box(x-7,z,11,18.37,8,13.9,windows,angle);
    m.box(x-6.62,z,12,18.4,7.7,8.18,ivory,angle);
    if(h>16)m.box(x-6,z,10,18.36,14,h-.39,pane,angle);
    for(let l=-2;l<=2;l++){
      const p=x-12.46+Math.sin(angle)*l*3.55,q=z+6.42*Math.sin(angle)+Math.cos(angle)*l*3.55;
      detail.box(p,q,.66,.36,8.16,h-.08,side,angle);
    }
    if(n%4===1&&z<7390){
      const height=72+17*(n%6);
      plot.block(x+4,z,24,23,h,height,windows,angle);
      for(let k=h;k<height;k+=3.66)m.box(x+4,z,26.3,24,k,k+.44,side,angle);
      m.box(x+4,z,23,20,height,height+3.12,side,angle);
    }
  }
}
