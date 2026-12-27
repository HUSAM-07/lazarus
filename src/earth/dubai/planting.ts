import {Color,DynamicDrawUsage,Group,InstancedMesh,Object3D,type Material,type Vector3,type WebGLRenderer} from "three";
import {commuteClearance} from "./commuteSites";
import {railClearance} from "./metroLine";
import {highwayClearance} from "./corridors";
import {outlines} from "./groundShade";
import {Shape,type V3} from "../street/mesh";
import type {SolidBox,Solids} from "../types";
import {GARDEN,PAVE,type Block} from "./streets";
import {BLOCK,ROW,noise,roadHalf,rowHalf,streetX,streetZ} from "./layout";

/** Leaves over a dark core, spread evenly on the skin of a box (round 0) or a ball (round 1). Lit as part of the whole, not one by one. */
function leafy(s:Shape,centre:V3,half:V3,round:number,n:number,size:number,tint:(k:number)=>readonly [number,number,number],kind=0){
  const [hx,hy,hz]=half,top=hx*hz,front=2*hx*hy,all=top+front+2*hz*hy;
  for(let i=0;i<n;i++){
    const r=(k:number)=>noise(i,n+Math.round(centre[0]*100),k),a=r(1)*2-1,b=r(2)*2-1;let d:V3,p:V3;
    if(round){
      const y=1-1.55*r(1),c=Math.sqrt(1-y*y),t=r(2)*Math.PI*2,in_=.86+.2*r(7);d=[Math.cos(t)*c,y,Math.sin(t)*c];
      p=[centre[0]+d[0]*hx*in_,centre[1]+d[1]*hy*in_,centre[2]+d[2]*hz*in_];
    }else{
      const f=r(8)*all,side=r(9)<.5?-1:1;
      const q:V3=f<top?[a,1,b]:f<top+front?[a,b,side]:[side,b,a];
      p=[centre[0]+q[0]*hx,centre[1]+q[1]*hy,centre[2]+q[2]*hz];
      // Edges catch light from both sides.
      d=[q[0]**5*(f>=top+front?1:.35),f<top?1:Math.max(0,q[1])**5,q[2]**5*(f<top+front&&f>=top?1:.5)];
    }
    const l=Math.hypot(...d)||1;d=[d[0]/l,d[1]/l,d[2]/l];
    // Two directions across the skin, turned at random.
    const turn=r(3)*6.28,t:V3=Math.abs(d[1])<.8?[-d[2],0,d[0]]:[1,0,0],q=Math.hypot(...t);
    const e:V3=[t[0]/q,t[1]/q,t[2]/q],f:V3=[d[1]*e[2]-d[2]*e[1],d[2]*e[0]-d[0]*e[2],d[0]*e[1]-d[1]*e[0]];
    const w=size*(.7+.6*r(4)),lift=.5*(r(5)-.25);
    const at=(x:number,y:number,o:number):V3=>{
      const xx=x*Math.cos(turn)-y*Math.sin(turn),yy=x*Math.sin(turn)+y*Math.cos(turn);
      return [p[0]+(e[0]*xx+f[0]*yy+d[0]*o)*w,Math.max(.02,p[1]+(e[1]*xx+f[1]*yy+d[1]*o)*w),p[2]+(e[2]*xx+f[2]*yy+d[2]*o)*w];
    };
    s.as(kind,[...tint(r(6))]);
    const o=s.v(at(-1,0,0),d);s.v(at(0,-.5,lift),d);s.v(at(1,0,lift*1.6),d);s.v(at(0,.5,lift),d);s.tri(o,o+1,o+2);s.tri(o,o+2,o+3);
  }
}
const green=(k:number)=>[.13+.10*k,.25+.16*k,.075+.05*k] as const;
function hedge(close:boolean){
  const s=new Shape();s.as(0,close?[.09,.155,.055]:[.15,.27,.09]).box(-1.24,0,-.36,1.24,close?.72:.82,.36);
  if(close)leafy(s,[0,.4,0],[1.27,.36,.39],0,460,.072,green);
  return s.geometry();
}
function flowers(close:boolean){
  const s=new Shape();s.as(0,[.24,.16,.10]).box(-1.25,0,-.42,1.25,.09,.42);
  leafy(s,[0,.08,0],[1.22,.13,.41],0,close?70:16,close?.09:.2,green);
  leafy(s,[0,.12,0],[1.2,.17,.39],0,close?150:24,close?.062:.17,k=>[.75+.25*k,.75+.25*k,.75+.25*k],1);
  return s.geometry();
}
function shrub(close:boolean){
  const s=new Shape();
  for(const [x,z,r] of [[-.72,.02,.5],[.12,-.04,.6],[.86,.05,.44]]){
    if(close)s.as(0,[.08,.14,.05]).box(x-r*.55,0,z-r*.55,x+r*.55,r*1.05,z+r*.55);
    leafy(s,[x,r*.72,z],[r,r*.78,r],1,close?110:22,close?.1:.27,green);
  }
  return s.geometry();
}
/** A ghaf, the desert's own shade tree: a leaning trunk that forks under a wide, loose crown. */
function ghaf(close:boolean){
  const s=new Shape(),bark=[.40,.33,.25] as const,sides=close?7:4;
  s.as(0,[.62,.59,.53]);for(const [x0,z0,x1,z1] of [[-1.15,-1.15,1.15,-.95],[-1.15,.95,1.15,1.15],[-1.15,-.95,-.95,.95],[.95,-.95,1.15,.95]])s.box(x0,0,z0,x1,.34,z1);
  s.as(0,[.36,.27,.18]).box(-.95,0,-.95,.95,.26,.95);
  s.as(0,[...bark]).bar([0,.2,0],[.12,2.0,.06],.17,.13,sides);
  const crown:[V3,number][]=[[[1.1,4.1,.4],1.45],[[-.9,4.4,-.7],1.5],[[-.2,4.0,1.35],1.25],[[.35,5.1,-.2],1.5],[[.9,4.2,-1.4],1.15],[[-1.65,3.9,.7],1.05]];
  crown.forEach(([c,r],i)=>{
    s.as(0,[...bark]).bar([.12,1.95,.06],[c[0]*.8,c[1]-.25,c[2]*.8],.085,.03,close?5:3);
    leafy(s,c,[r,r*.68,r],1,close?210:34,close?.19:.46,k=>[.17+.13*k+i*.004,.24+.15*k,.10+.07*k]);
  });
  return s.geometry();
}
function bench(){
  const s=new Shape();
  s.as(0,[.36,.35,.33]);for(const x of [-.78,.78])s.box(x-.05,0,-.22,x+.05,.42,.22);
  s.as(0,[.44,.27,.135]);for(let i=0;i<4;i++)s.box(-.95,.42,-.225+i*.118,.95,.46,-.13+i*.118,"");
  s.as(0,[.18,.19,.19]).box(1.28,0,-.2,1.68,.86,.2);s.as(0,[.62,.63,.62]).box(1.25,.86,-.23,1.71,.93,.23,"");
  return s.geometry();
}
const KINDS=[hedge,flowers,shrub,ghaf] as const,BLOOMS=[0xd43f78,0xf4f0e6,0x9b4fb8,0xe8762c,0xd8232e].map(c=>new Color(c));
const REACH=250,CLOSE=42;

/** Hedges, flower beds, shrubs and benches along the inner edge of every pavement. Drawn round the camera only. */
export class Planting{
  readonly group=new Group();
  private beds:{x:number;z:number;at:Float32Array}[]=[];
  private meshes:InstancedMesh[]=[];
  private last={x:Infinity,z:0,y:0};
  private dummy=new Object3D();
  /** Is there room for something this wide, clear of every wall? */
  private free:(x:number,z:number,r:number)=>boolean;
  private shades:ReturnType<typeof outlines>[];
  constructor(renderer:WebGLRenderer,mat:Material,solids:Solids,private low:boolean){
    this.group.name="Dubai street planting";
    const caps=low?[60,500,40,260,40,220,14,160]:[110,1100,70,560,70,480,34,420];
    KINDS.forEach((make,k)=>[true,false].forEach((close,f)=>this.mesh(make(close),mat,caps[k*2+f],["Hedges","Flower beds","Shrubs","Shade trees"][k]+(close?", leaves":""))));
    this.shades=[this.meshes[6],this.meshes[7]].map(m=>outlines(renderer,m,m.name+": shadows"));for(const s of this.shades)this.group.add(s.mesh);
    this.mesh(bench(),mat,low?40:90,"Benches and bins");
    const hits:SolidBox[]=[];
    const free=this.free=(x,z,r)=>{
      if(highwayClearance(x,z,r)||railClearance(x,z,r)||commuteClearance(x,z,r))return false;
      const n=solids.query(x,z,r,hits);
      for(let i=0;i<n;i++){
        const b=hits[i],dx=x-b.x,dz=z-b.z,c=Math.cos(b.angle),s=Math.sin(b.angle);
        if(b.y0<9&&Math.abs(dx*c-dz*s)<b.hx+r&&Math.abs(dx*s+dz*c)<b.hz+r)return false;
      }
      return true;
    };
    // The park's lawns, in the shade of their own trees.
    const lawn:number[]=[];
    for(let n=0;n<230;n++){
      const a=noise(n,1,400)*Math.PI*2,r=162+120*Math.sqrt(noise(n,2,400)),x=r*Math.cos(a),z=r*Math.sin(a);
      const ray=a/(Math.PI*2)*24,path=Math.abs(ray-Math.round(ray))*Math.PI/12*r;
      if(path<4.4||Math.abs(r-222)<5.4||Math.hypot((x-170)/98,(z-17)/120)<1||Math.abs(x)<58&&z>200||!free(x,z,2.5))continue;
      if(lawn.some((_,i)=>i%5===0&&(lawn[i]-x)**2+(lawn[i+1]-z)**2<64))continue;
      lawn.push(x,z,noise(n,3,400)*6.28,4,noise(n,4,400));
    }
    for(const west of [0,1])for(const north of [0,1]){
      const part:number[]=[];for(let i=0;i<lawn.length;i+=5)if(Number(lawn[i]<0)===west&&Number(lawn[i+1]<0)===north)part.push(...lawn.slice(i,i+5));
      if(part.length)this.beds.push({x:west?-150:150,z:north?-150:150,at:new Float32Array(part)});
    }
  }
  /** Find a place for everything, block by block. */
  async plant(blocks:readonly Block[],breathe:()=>Promise<void>){
    const free=this.free;
    for(const b of blocks){
      if(!b.whole)continue;
      const at:number[]=[],za=streetZ(b.j),wide=(i:number)=>roadHalf(i)*1.004,x=(i:number,z:number)=>streetX(i,za)+(streetX(i,za+ROW)-streetX(i,za))*(z-za)/ROW;
      const lean=Math.atan((streetX(b.i,za+ROW)-streetX(b.i,za))/ROW);
      for(let side=0;side<4;side++){
        const avenue=side<2,from=avenue?rowHalf(b.j):roadHalf(b.i),to=(avenue?ROW-rowHalf(b.j+1):BLOCK-roadHalf(b.i+1)),run=to-from-22,n=Math.floor(run/2.52);
        for(let k=0;k<n;k++){
          const bed=Math.floor(k/7),r=noise(b.i*4+side,b.j,300+bed);
          if(k%7===6||r<.2)continue; // the way through to the buildings
          const t=from+11+(k+.5)*run/n;
          let px:number,pz:number;
          if(avenue){pz=za+t;px=side?x(b.i+1,pz)-wide(b.i+1)-3.62:x(b.i,pz)+wide(b.i)+3.62;}
          else{pz=side===2?za+rowHalf(b.j)+3.62:za+ROW-rowHalf(b.j+1)-3.62;px=x(b.i,pz)+t;}
          if(!free(px,pz,.75))continue;
          const kind=r<.62?0:r<.82?1:2,seat=k%7===3&&noise(b.i*4+side,b.j,340+bed)<.3;
          at.push(px,pz,avenue?Math.PI/2+lean:0,seat?3:kind,noise(b.i,b.j,360+side*8+bed));
        }
      }
      // Trees in the open ground between the buildings.
      const w=roadHalf(b.i)+9,e=BLOCK-roadHalf(b.i+1)-9,n=rowHalf(b.j)+9,s=ROW-rowHalf(b.j+1)-9,first=at.length;
      for(let k=0;k<26&&at.length<first+60;k++){
        const pz=za+n+(s-n)*noise(b.i,b.j,420+k),px=x(b.i,pz)+w+(e-w)*noise(b.i,b.j,460+k);
        if(!free(px,pz,3.4))continue;
        let near=false;for(let q=first;q<at.length;q+=5)near||=(at[q]-px)**2+(at[q+1]-pz)**2<110;
        if(!near)at.push(px,pz,Math.floor(noise(b.i,b.j,500+k)*4)*Math.PI/2+lean,4,noise(b.i,b.j,540+k));
      }
      if(at.length)this.beds.push({x:(b.x0+b.x1)/2,z:(b.z0+b.z1)/2,at:new Float32Array(at)});
      await breathe();
    }
  }
  private mesh(g:ReturnType<typeof hedge>,mat:Material,cap:number,name:string){
    const m=new InstancedMesh(g,mat,cap);m.name=name;m.count=0;m.frustumCulled=false;m.instanceMatrix.setUsage(DynamicDrawUsage);
    m.setColorAt(0,BLOOMS[0]);this.group.add(m);this.meshes.push(m);
  }
  update(p:Vector3){
    const high=p.y>170;this.group.visible=!high;if(high)return;
    if((p.x-this.last.x)**2+(p.z-this.last.z)**2+(p.y-this.last.y)**2<8**2)return;
    this.last={x:p.x,y:p.y,z:p.z};
    const reach=this.low?160:REACH,d=this.dummy;
    for(const m of this.meshes)m.count=0;
    const near=this.beds.filter(b=>Math.abs(b.x-p.x)<reach+150&&Math.abs(b.z-p.z)<reach+150).sort((a,b)=>(a.x-p.x)**2+(a.z-p.z)**2-(b.x-p.x)**2-(b.z-p.z)**2);
    for(const {at} of near)for(let i=0;i<at.length;i+=5){
      const x=at[i],z=at[i+1],kind=at[i+3],seed=at[i+4],r=(x-p.x)**2+(z-p.z)**2;
      if(r>reach*reach)continue;
      const seat=kind===3,k=(kind===4?3:kind)*2;
      let m=this.meshes[seat?8:k+(r+p.y*p.y<CLOSE*CLOSE?0:1)];
      if(!seat&&m.count>=m.instanceMatrix.count)m=this.meshes[k+1];
      if(m.count>=m.instanceMatrix.count)continue;
      d.position.set(x,x*x+z*z<GARDEN.r**2?GARDEN.y:PAVE,z);d.rotation.set(0,at[i+2],0);if(kind===4)d.scale.setScalar(.8+.5*seed);else d.scale.set(1.02,kind===0?.8+.5*seed:.9+.3*seed,1);d.updateMatrix();
      if(kind===1)m.setColorAt(m.count,BLOOMS[Math.floor(seed*BLOOMS.length)]);
      m.setMatrixAt(m.count++,d.matrix);
    }
    for(const m of this.meshes){m.visible=m.count>0;m.instanceMatrix.needsUpdate=true;if(m.instanceColor)m.instanceColor.needsUpdate=true;}
    for(const s of this.shades)s.follow();
  }
  dispose(){for(const s of this.shades)s.dispose();}
}
