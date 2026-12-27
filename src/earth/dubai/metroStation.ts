import {
  BufferGeometry, CanvasTexture, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Group,
  InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, SRGBColorSpace,
} from "three";
import {withEarthLight} from "../light";
import type {Point} from "./landmarkIslands";
import {Batch,bright,landmarkMaterial,rectangle,silver,skin} from "./landmarkKit";

const SIDES=[-1,1] as const;
const CENTERS=Array.from({length:5},(_,i)=>(i-2)*17.5).flatMap(z=>[z-4.5,z+4.5]);
const PLATFORM_Z=52,EDGE=4,DOOR=.9,SCREEN_TOP=2.76;
const cream=skin(0xe7decf,8),stone=skin(0xb6b7b0,8),warm=skin(0xcaad7e,8);
const quartz=skin(0xefeadc,8),charcoalTile=skin(0x656d68,8),wayfinding=skin(0xc8a15a,11);
const maple=[skin(0xc9a77d,10),skin(0xd4b48b,10),skin(0xc29e75,10)] as const;
const led=skin(0xffebc7,6),whiteLed=skin(0xe3f5fb,6),tactile=skin(0xf3c247,9);
const frame=skin(0x435963,2),steel=skin(0xb8c1c3,2),pewter=skin(0x667981,2);
const navy=skin(0x233748),ink=skin(0x263b42),railDark=skin(0x41474a,4),glassTint=skin(0xa4c1ca,1);
const brass=skin(0xb08758,2),chamfer=skin(0xdcba7d,2),roofColors=[
  skin(0xa77d4d,2),skin(0xc49868,2),skin(0xd1a977,2),skin(0xe1bc88,2),skin(0xe6c89b,2),
];
const redLed=skin(0xf37060,6),greenLed=skin(0x64dfb8,6);
const tile=(batch:Batch,x:number,z:number,w:number,d:number,y:number,t:ReturnType<typeof skin>)=>
  batch.top(rectangle(x,z,w,d),y,t);

function stationLight(){
  const material=landmarkMaterial(),compile=material.onBeforeCompile,key=material.customProgramCacheKey();
  material.customProgramCacheKey=()=>key+"|metro-station-v2";
  material.onBeforeCompile=(shader,renderer)=>{
    compile.call(material,shader,renderer);
    shader.fragmentShader=shader.fragmentShader
      .replace("#include <color_fragment>",`#include <color_fragment>
        if (dSurface > 7.5 && dSurface < 8.5) {
          vec2 tile = dTile / vec2(.76, .76);
          float seam = max(dubaiLine(tile.x,.009),dubaiLine(tile.y,.009));
          float tone = .95 + .09 * fract(sin(dot(floor(tile),vec2(147.1,193.7)))*14378.3453);
          float mica = fract(sin(dot(floor(dTile*42.),vec2(73.1,39.7)))*21365.738);
          float detail = 1.-smoothstep(.004,.018,length(fwidth(dTile)));
          diffuseColor.rgb *= tone * (1. - .40 * seam) * (1. + (mica-.5)*detail*.13);
        } else if (dSurface > 8.5 && dSurface < 9.5) {
          vec2 t = fract(dTile/.117) - .5;
          float dotShade = 1. - smoothstep(.19,.27,length(t));
          float f = 1.-smoothstep(.012,.10,length(fwidth(dTile)));
          diffuseColor.rgb *= .88 + .23 * dotShade * f;
        } else if (dSurface > 9.5 && dSurface < 10.5) {
          float grain = sin(dTile.x*89.+sin(dTile.y*2.5)*1.16);
          float scale = 1.-smoothstep(.012,.065,abs(fwidth(dTile.x)));
          float seam = dubaiLine(dTile.x/.37,.012);
          diffuseColor.rgb *= .97 + .048*grain*scale - .10*seam;
        } else if (dSurface > 10.5) {
          float rib = cos(6.2831853*dTile.x/.062);
          float detail = 1.-smoothstep(.004,.028,abs(fwidth(dTile.x)));
          diffuseColor.rgb *= 1. + .13*max(0.,rib)*detail;
        }`)
      .replace("#include <roughnessmap_fragment>",`#include <roughnessmap_fragment>
        if (dSurface > 7.5 && dSurface < 8.5) roughnessFactor = .26;
        if (dSurface > 9.5 && dSurface < 10.5) roughnessFactor = .54;`)
      .replace("#include <emissivemap_fragment>",`#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * (dSurface>9.5 && dSurface<10.5?.105:.076);`);
  };
  return material;
}

const glazingMaterial=(opacity:number)=>withEarthLight(new MeshStandardMaterial({
  color:0x9bb9c5,roughness:.24,metalness:.1,transparent:true,depthWrite:false,side:DoubleSide,opacity,
}));

type SignTile="station"|"one"|"two"|"exit"|"entry"|"edge"|"lift";
interface Sign {x:number;y:number;z:number;w:number;h:number;tile:SignTile;facing?:number}
const signRows:SignTile[]=["station","one","two","exit","entry","edge","lift"];

function signs(places:Sign[]){
  if(typeof document==="undefined")return;
  const width=768,height=252;
  const canvas=document.createElement("canvas");
  canvas.width=width;canvas.height=height*signRows.length;
  const c=canvas.getContext("2d");
  if(!c)return;
  function write(text:string,x:number,y:number,px:number,color:string,max:number,rtl=false){
    c!.font=`700 ${px}px Arial, sans-serif`;c!.fillStyle=color;
    c!.textAlign=rtl?"right":"left";c!.direction=rtl?"rtl":"ltr";
    c!.fillText(text,x,y,max);
  }
  function paint(i:number,bg:string){
    c!.setTransform(1,0,0,1,0,height*i);c!.fillStyle=bg;c!.fillRect(0,0,width,height);
  }
  function emblem(x:number,y:number){
    c!.fillStyle="#c82538";c!.beginPath();c!.roundRect(x,y,156,156,16);c!.fill();
    c!.strokeStyle="#f6f7f2";c!.lineWidth=11;c!.lineJoin="round";c!.lineCap="round";
    c!.beginPath();c!.moveTo(x+31,y+115);c!.lineTo(x+31,y+43);c!.lineTo(x+78,y+82);c!.lineTo(x+125,y+43);c!.lineTo(x+125,y+115);c!.stroke();
  }
  for(const i of [1,2]){
    paint(i,"#1c3449");
    c.fillStyle="#bf2939";c.fillRect(16,16,172,220);
    write(String(i),59,186,159,"#ffffff",113);
    write(i===1?"الرصيف ١":"الرصيف ٢",741,78,56,"#eef3ef",514,true);
    write(`Platform ${i}`,221,151,70,"#eef3ef",502);
    c!.fillStyle="#406079";c!.fillRect(222,169,513,2);
    write(i===1?"Towards DMCC":"Towards Airport Terminal 3",223,220,34,"#b2d2e4",512);
    c!.fillStyle="#ff6472";c!.fillRect(692,192,45,39);
  }
  paint(3,"#24504e");
  c.strokeStyle="#f0f8ee";c.lineWidth=9;c.strokeRect(27,49,137,155);
  c.beginPath();c.moveTo(61,91);c.lineTo(92,60);c.lineTo(123,91);c.moveTo(92,59);c.lineTo(92,187);c.moveTo(60,154);c.lineTo(92,187);c.lineTo(124,154);c.stroke();
  write("مصعد إلى الشارع",741,82,57,"#eaf5ee",551,true);
  write("Lift to street",195,179,71,"#eaf5ee",548);
  paint(5,"#233f58");
  c.fillStyle="#e2b443";c.fillRect(15,16,14,220);
  write("يرجى الوقوف خلف الخط الأصفر",741,87,46,"#edf5f3",678,true);
  write("Stand behind the yellow line",56,175,49,"#eef5f0",681);
  paint(6,"#275253");
  c!.lineWidth=13;c!.strokeStyle="#edf7f1";c!.lineCap="round";c!.lineJoin="round";
  c!.beginPath();c!.moveTo(49,120);c!.lineTo(99,69);c!.lineTo(150,120);
  c!.moveTo(99,77);c!.lineTo(99,184);c!.stroke();
  write("مخرج المصعد",740,89,57,"#eff9f5",528,true);
  write("Street lift",201,180,71,"#eff9f5",518);

  const vertices:number[]=[],uv:number[]=[],indices:number[]=[];
  for(const {x,y,z,w,h,facing=0,tile} of places){
    const n=vertices.length/3,dx=Math.cos(facing)*w*.5,dz=-Math.sin(facing)*w*.5;
    const row=signRows.indexOf(tile),v=1-((row+1)*height-3)/canvas.height,top=v+(height-6)/canvas.height;
    vertices.push(x-dx,y,z-dz,x+dx,y,z+dz,x+dx,y+h,z+dz,x-dx,y+h,z-dz);
    uv.push(.004,v,.996,v,.996,top,.004,top);indices.push(n,n+1,n+2,n,n+2,n+3);
  }
  const g=new BufferGeometry();
  g.setAttribute("position",new Float32BufferAttribute(vertices,3));g.setAttribute("uv",new Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeBoundingSphere();
  const map=new CanvasTexture(canvas);map.colorSpace=SRGBColorSpace;map.anisotropy=4;
  const material=withEarthLight(new MeshBasicMaterial({map,toneMapped:false}),{unlit:true});
  const mesh=new Mesh(g,material);mesh.name="Bilingual Dubai Metro signs";
  let previous="";
  function setStop(name:string,arabic:string,code:string){
    const key=[name,arabic,code].join("\0");
    if(key===previous)return;
    previous=key;
    paint(0,"#172e41");
    emblem(25,39);
    write(arabic,740,78,57,"#f5f3ed",530,true);
    write(name,218,155,64,"#f5f3ed",525);
    write(code,220,211,34,"#ffc87d",162);
    write("Red Line",432,211,34,"#aec3cd",307);
    paint(4,"#153143");
    emblem(26,39);
    write("مترو دبي",734,78,57,"#f6f7f4",516,true);
    write("Dubai Metro",215,160,70,"#f6f7f4",527);
    write(name,216,213,31,"#fac378",525);
    map.needsUpdate=true;
  }
  return {mesh,setStop,dispose(){g.dispose();material.dispose();map.dispose();}};
}

function board(batch:Batch,places:Sign[],sign:Sign){
  const {x,y,z,w,h,tile,facing=0}=sign,nx=Math.sin(facing),nz=Math.cos(facing);
  batch.box(x,z,w+.14,.13,y-.065,y+h+.065,navy,facing,steel);
  places.push({x:x+.067*nx,y,z:z+.067*nz,w,h,tile,facing});
}

/** Box arches taper into the cantilevered, glazed track portals at either end. */
function stationShell(body:Batch,glass:Batch,places:Sign[]){
  const length=54,rings=30,sectors=30;
  const section=(z:number)=>{
    const s=Math.abs(z/length);
    return {width:12.35-3.4*s**3.65,eave:4.02+1.25*s*s,peak:11.7-4.65*s**2.35};
  };
  const roof=(z:number,a:number,offset=0):Point=>{
    const s=section(z);
    return [(s.width+offset)*Math.cos(a),s.eave+(s.peak-s.eave+offset)*Math.sin(a)**.89,z];
  };
  const normal=(a:number):Point=>[Math.cos(a),Math.sin(a),0];
  for(let i=0;i<rings;i++){
    const a=-length+2*length*i/rings,b=-length+2*length*(i+1)/rings;
    for(let j=0;j<sectors;j++){
      const l=j*Math.PI/sectors,r=(j+1)*Math.PI/sectors,m=(l+r)*.5;
      const skylight=i>5&&i<rings-6&&(j===14||j===15)&&i%6!==0;
      const panel=Math.round(4*Math.sin(m)**.67)-(i%5===1?1:0);
      const color=roofColors[Math.max(0,Math.min(roofColors.length-1,panel))];
      (skylight?glass:body).face([roof(a,l),roof(b,l),roof(b,r),roof(a,r)],skylight?glassTint:color,normal(m));
      if(i%2===0||skylight){
        body.face([roof(a,l,.026),roof(a+.061,l,.026),roof(a+.061,r,.026),roof(a,r,.026)],skylight?steel:brass,normal(m));
      }
      if(i>2&&i<rings-3&&((j>=5&&j<=11)||(j>=18&&j<=24))){
        // Warm acoustic ceiling lining sits behind the box arches and leaves the skylight clear.
        body.face([roof(a+.037,l,-.108),roof(b-.037,l,-.108),
          roof(b-.037,r,-.108),roof(a+.037,r,-.108)],maple[(j+i%3)%maple.length],normal(m));
      }
      if(i%2===0){
        const start=roof(a,l,-.21),end=roof(a,r,-.21);
        body.beam(start,end,.138,paleRib,5);
        if(j===4||j===25)body.beam([start[0],start[1]-.10,start[2]],[end[0],end[1]-.10,end[2]],.028,whiteLed,5);
      }
    }
    for(const side of SIDES){
      const s=section(a),t=section(b);
      const e=(z:number,offset:number)=>roof(z,side===1?0:Math.PI,offset);
      const edgeA=e(a,.1),edgeB=e(b,.1);
      body.beam([edgeA[0],edgeA[1]+.04,a],[edgeB[0],edgeB[1]+.04,b],.145,chamfer,7);
      const x0=s.width-.22,x1=t.width-.22,floor=-.69;
      const p=(z:number,v:number)=>z===a?[side*x0,v,a] as Point:[side*x1,v,b] as Point;
      glass.face([p(a,floor+.34),p(b,floor+.34),p(b,t.eave-.11),p(a,s.eave-.11)],glassTint,[side,0,0]);
      body.face([p(a,floor),p(b,floor),p(b,floor+.34),p(a,floor+.34)],steel,[side,0,0]);
      body.beam(p(a,floor),p(a,s.eave),.077,pewter,5);
      for(const f of [.085,.45,.82]){
        body.beam(p(a,floor+(s.eave-floor)*f),p(b,floor+(t.eave-floor)*f),.041,frame,5);
      }
      if(i%3===0)body.beam(p(a,floor),p(b,t.eave),.075,paleRib,6);
      body.strip([side*(x0-.42),a],[side*(x1-.42),b],.34,-1.03,railDark);
    }
  }
  for(const end of SIDES){
    const z=end*length,s=section(z),facing=end===1?0:Math.PI;
    const cap=(x:number)=>{
      const u=Math.acos(Math.max(-1,Math.min(1,x/s.width)));
      return roof(z,u,-.04);
    };
    // Leave the two train apertures clear from rail level to 4.45 m.
    const boundaries=[-s.width,-7.44,-3.86,3.86,7.44,s.width];
    for(const [i,x0] of boundaries.slice(0,-1).entries()){
      const x1=boundaries[i+1],base=i===1||i===3?4.45:0;
      const count=Math.ceil((x1-x0)/.92);
      for(let j=0;j<count;j++){
        const a=x0+(x1-x0)*j/count,b=x0+(x1-x0)*(j+1)/count,c=cap(b),d=cap(a);
        glass.face([[a,base,z],[b,base,z],c,d],glassTint,[0,0,end]);
        body.beam([a,base,z],d,.071,steel,5);
      }
      body.beam([x0,base,z],[x1,base,z],.093,frame,5);
    }
    for(const x of [-7.44,-3.86,3.86,7.44])body.beam([x,-1.14,z],cap(x),.144,paleRib,7);
    board(body,places,{x:0,y:4.43,z:z+end*.16,w:8.4,h:1.69,tile:"station",facing});
    for(const x of [-8.02,8.02]){
      body.box(x,z,.23,.58,2.9,3.26,frame);
      body.box(x,z+end*.31,.18,.043,3,3.083,whiteLed);
    }
  }
  for(const side of SIDES){
    const x=side*12.22,facing=side*Math.PI/2;
    board(body,places,{x,y:2.0,z:0,w:7.45,h:1.8,tile:"station",facing});
  }
}
const paleRib=skin(0xd0c3b2,2);

function lift(body:Batch,glass:Batch,places:Sign[],z:number,facing:1|-1,street:boolean){
  const w=street?3.62:2.55,d=street?3.52:2.86,h=street?4.03:3.23,face=z+facing*d/2;
  const angle=facing===1?0:Math.PI,dw=street?1.82:1.62;
  const s=(x:number,y:number,z:number):Point=>[x,y,z];
  body.box(0,z,w+.17,d+.13,-.08,0,stone,0,cream);
  body.box(0,z,w+.25,d+.26,h-.45,h-.17,frame,0,steel);
  body.loft(rectangle(0,z,w+(street?.34:.55),d+.47),rectangle(0,z,w+.07,d+.17),h-.15,h,brass,chamfer);
  body.box(0,z,w-.02,d-.04,h-.52,h-.46,led);
  for(const side of SIDES){
    const x=side*(w/2-.07);
    for(const end of SIDES)body.box(x,z+end*(d/2-.07),.142,.143,0,h-.36,pewter,0,steel);
    glass.face([s(x,.14,z-d/2),s(x,.14,z+d/2),s(x,h-.53,z+d/2),s(x,h-.53,z-d/2)],glassTint,[side,0,0]);
    body.box(x,z,.105,d,.0,.18,frame);body.box(x,z,.078,d,1.02,1.085,steel);
    body.box(side*(dw/2+.055),face,.104,.185,0,2.42,steel,0,silver);
    body.box(side*(dw/2+(w-dw)/4),face,(w-dw)/2-.14,.078,0,.26,frame);
    const a=side*(dw/2+.111),b=side*(w/2-.075);
    glass.face([s(a,.22,face),s(b,.22,face),s(b,2.44,face),s(a,2.44,face)],glassTint,[0,0,facing]);
    body.box(side*dw*.251,face-facing*.039,dw*.497,.087,.014,2.36,steel,0,pewter);
    body.box(side*dw*.251,face+facing*.009,dw*.445,.012,.12,.94,pewter);
    body.box(side*dw*.251,face+facing*.010,dw*.381,.014,1.01,1.71,ink);
    glass.face([s(side*dw*.06,1.02,face+facing*.020),s(side*dw*.44,1.02,face+facing*.020),s(side*dw*.44,1.7,face+facing*.020),s(side*dw*.06,1.7,face+facing*.020)],glassTint,[0,0,facing]);
  }
  const back=z-facing*d/2;
  glass.face([s(-w/2,.15,back),s(w/2,.15,back),s(w/2,h-.52,back),s(-w/2,h-.52,back)],glassTint,[0,0,-facing]);
  body.box(0,back,w,.102,0,.16,frame);body.box(0,back,w,.10,1.02,1.085,steel);
  body.box(0,face,w,.172,2.36,2.48,frame,0,silver);
  body.box(.5*dw+.20,face+facing*.036,.16,.105,.92,1.26,navy,0,steel);
  body.box(.5*dw+.20,face+facing*.092,.068,.014,1.08,1.146,greenLed);
  body.box(0,face+facing*.09,.46,.04,2.42,2.50,greenLed);
  tile(body,0,face+facing*.52,dw+.23,.30,.011,tactile);
  board(body,places,{x:0,y:street?2.67:2.56,z:face+facing*.074,w:w-.14,h:street?1.05:.60,tile:street?"entry":"exit",facing:angle});
}

function platform(body:Batch,glass:Batch,places:Sign[]){
  body.box(0,0,2*EDGE,2*PLATFORM_Z,-1.28,0,frame,0,cream);
  tile(body,0,0,3.93,2*PLATFORM_Z,.006,quartz);
  tile(body,0,0,.196,84.8,.011,wayfinding);
  for(const z of [-39.25,39.25]){
    tile(body,0,z,.48,.56,.013,tactile);
  }
  // A deep two-sided hanging station board anchors each end of the platform view.
  for(const side of SIDES){
    const z=side*19.67, facing=side===1?Math.PI:0;
    board(body,places,{x:0,y:3.27,z,w:4.98,h:1.27,tile:"station",facing});
    places.push({x:0,y:3.27,z:z+side*.068,w:4.98,h:1.27,tile:"lift",facing:facing+Math.PI});
    for(const x of [-2.19,2.19])body.beam([x,4.53,z],[x,7.74,z],.035,steel,6);
    body.box(0,z,4.91,.071,3.222,3.250,whiteLed);
  }
  for(const side of SIDES){
    tile(body,side*(EDGE-.54),0,.28,2*PLATFORM_Z,.014,tactile);
    tile(body,side*(EDGE-.235),0,.028,2*PLATFORM_Z,.014,ink);
    tile(body,side*1.99,0,.072,2*PLATFORM_Z,.012,warm);
    tile(body,side*2.17,0,.210,2*PLATFORM_Z,.008,stone);
    tile(body,side*3.927,0,.118,2*PLATFORM_Z,.009,charcoalTile);
    const x=side*EDGE;
    body.box(x,0,.15,104,SCREEN_TOP-.18,SCREEN_TOP+.075,navy);
    body.box(x-side*.09,0,.025,104,SCREEN_TOP-.09,SCREEN_TOP-.055,whiteLed);
    let start=-52;
    const fixed=(a:number,b:number)=>{
      const step=Math.ceil((b-a)/2.1);
      body.box(x,(a+b)/2,.103,b-a,-.01,.14,frame,0,steel);
      for(let i=0;i<step;i++){
        const l=a+i*(b-a)/step,r=a+(i+1)*(b-a)/step;
        if(r-l<.10)continue;
        const z0=l+.034,z1=r-.034,x1=x+side*.038;
        glass.face([[x1,.136,z0],[x1,.136,z1],[x1,2.58,z1],[x1,2.58,z0]],glassTint,[side,0,0]);
        body.box(x,l,.115,.085,.03,2.61,pewter,0,steel);
        body.box(x,(l+r)*.5,.124,.13,.93,.98,steel);
        body.box(x+side*.04,(l+r)*.5,.022,r-l-.07,.644,.667,pewter);
        body.box(x+side*.041,(l+r)*.5,.019,r-l-.075,1.107,1.136,frame);
      }
      body.box(x,b,.118,.082,0,2.61,pewter,0,steel);
    };
    for(const z of CENTERS){
      fixed(start,z-DOOR-.038);
      start=z+DOOR+.038;
      body.box(x,z,.10,2*DOOR,-.021,.022,pewter,0,steel);
      body.box(x-side*.088,z,.018,.18,2.594,2.628,redLed);
      const marker=x-side*1.18;
      for(const dir of SIDES){
        const dz=z+DOOR*dir;
        body.strip([marker,dz+dir*.43],[marker+side*.264,dz+dir*.43],.026,.020,warm);
        const f=(a:number,b:number)=>body.strip([x-side*a,dz+dir*b],[x-side*(a-.39),dz+dir*(b-.41)],.035,.022,cream);
        f(.87,.45);f(.87,.76);
      }
    }
    fixed(start,52);
    for(const z of [-33,-11,11,33]){
      board(body,places,{x:x-side*.105,y:2.80,z,w:3.9,h:1.0,tile:side===1?"one":"two",facing:-side*Math.PI/2});
      body.beam([x-side*.06,3.82,z-.98],[x-side*.06,5.21,z-.98],.042,steel,5);
      body.beam([x-side*.06,3.82,z+.98],[x-side*.06,5.21,z+.98],.042,steel,5);
    }
    for(const z of [-26,0,26]){
      board(body,places,{x:x-side*.014,y:1.21,z,w:2.15,h:.45,tile:"edge",facing:-side*Math.PI/2});
      const point=x-side*.116;
      body.box(point,z+1.48,.098,.25,1.14,1.61,frame,0,steel);
      body.box(point-side*.056,z+1.48,.019,.174,1.463,1.548,greenLed);
      body.box(point-side*.056,z+1.48,.019,.112,1.203,1.301,redLed);
    }
    for(const z of [-36,-19,0,19,36]){
      const rail=side*2.93;
      body.box(rail,z,.269,6.48,6.143,6.279,frame,0,steel);
      body.box(rail,z,.171,6.14,6.094,6.152,led);
      for(const s of SIDES)body.box(rail+s*.086,z,.038,6.26,6.105,6.143,paleRib);
      for(const d of [-2.48,2.48])body.beam([rail,6.23,z+d],[rail,8.87,z+d],.035,steel,5);
    }
  }
  lift(body,glass,places,-45,1,false);
  lift(body,glass,places,45,-1,false);
}

function screenLeaves(bodyMaterial:MeshStandardMaterial,glassMaterial:MeshStandardMaterial){
  const b=new Batch(),glass=new Batch(),top=2.59,lo=.16,dw=DOOR-.012;
  b.box(0,0,.068,dw,0,lo,frame,0,steel);
  b.box(0,0,.070,dw,top-.13,top,frame,0,steel);
  for(const side of SIDES)b.box(0,side*(dw/2-.04),.074,.08,lo-.014,top-.10,frame,0,steel);
  b.box(0,0,.076,dw-.11,1.031,1.118,pewter,0,silver);
  glass.face([[0,lo, -dw/2+.07],[0,lo,dw/2-.07],[0,top-.13,dw/2-.07],[0,top-.13,-dw/2+.07]],glassTint,[1,0,0]);

  const n=CENTERS.length*4,m=new Matrix4(),positions=[NaN,NaN];
  const opaque=new InstancedMesh(b.mesh("Door leaf",bodyMaterial).geometry,bodyMaterial,n);
  const pane=new InstancedMesh(glass.mesh("Door pane",glassMaterial).geometry,glassMaterial,n);
  opaque.name="Metro sliding platform screen doors";
  pane.name="Metro sliding platform door glazing";
  pane.renderOrder=14;
  for(const mesh of [opaque,pane]){
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled=false;
  }
  function setDoors(side:1|-1,open:number){
    const i=side===1?1:0,u=Number.isFinite(open)?Math.min(1,Math.max(0,open)):0;
    if(positions[i]===u)return;
    positions[i]=u;
    CENTERS.forEach((z,j)=>SIDES.forEach((hand,k)=>{
      const slot=2*(i*CENTERS.length+j)+k;
      m.makeTranslation(side*(EDGE-.0635),0,z+hand*(DOOR*.5+u*DOOR));
      opaque.setMatrixAt(slot,m);pane.setMatrixAt(slot,m);
    }));
    opaque.instanceMatrix.needsUpdate=pane.instanceMatrix.needsUpdate=true;
  }
  setDoors(-1,0);setDoors(1,0);
  return {opaque,pane,setDoors,dispose(){
    for(const mesh of [opaque,pane]){mesh.geometry.dispose();mesh.dispose();}
  }};
}

export function createMetroStation(name:string,arabic:string,code:string){
  const group=new Group(),b=new Batch(),g=new Batch(),places:Sign[]=[];
  stationShell(b,g,places);
  platform(b,g,places);
  const material=stationLight(),windowMaterial=glazingMaterial(.205),doorMaterial=glazingMaterial(.30);
  const shell=b.mesh("Metro station seashell, platform and lifts",material);
  const windows=g.mesh("Metro station glazing",windowMaterial);
  windows.renderOrder=9;
  const leaves=screenLeaves(material,doorMaterial),sign=signs(places);
  group.add(shell,windows,leaves.opaque,leaves.pane);
  if(sign)group.add(sign.mesh);
  const setStop=(name:string,arabic:string,code:string)=>{
    group.name=`Dubai Metro · ${name}`;
    sign?.setStop(name,arabic,code);
  };
  setStop(name,arabic,code);
  return {group,setDoors:leaves.setDoors,setStop,dispose(){
    sign?.dispose();leaves.dispose();
    shell.geometry.dispose();windows.geometry.dispose();
    material.dispose();windowMaterial.dispose();doorMaterial.dispose();
    group.removeFromParent();group.clear();
  }};
}

export function createMetroEntrance(name:string,arabic:string,code:string){
  const group=new Group(),b=new Batch(),g=new Batch(),places:Sign[]=[];
  lift(b,g,places,0,1,true);
  const x=-1.45,z=1.91;
  b.beam([x,0,z],[x,3.82,z],.074,frame,6);
  board(b,places,{x:0,y:4.03,z:1.23,w:3.70,h:1.08,tile:"station"});
  b.box(0,1.19,3.94,.15,3.94,4.10,brass,0,chamfer);
  b.box(0,1.31,3.45,.018,3.99,4.04,bright);
  const material=stationLight(),windowMaterial=glazingMaterial(.24);
  const tower=b.mesh("Metro street-level glazed lift",material),windows=g.mesh("Metro street lift glazing",windowMaterial);
  windows.renderOrder=9;
  const sign=signs(places);
  group.add(tower,windows);if(sign)group.add(sign.mesh);
  const setStop=(name:string,arabic:string,code:string)=>{
    group.name=`Dubai Metro street entrance · ${name}`;
    sign?.setStop(name,arabic,code);
  };
  setStop(name,arabic,code);
  return {group,setStop,dispose(){
    sign?.dispose();tower.geometry.dispose();windows.geometry.dispose();
    material.dispose();windowMaterial.dispose();group.removeFromParent();group.clear();
  }};
}
