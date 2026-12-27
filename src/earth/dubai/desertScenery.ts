import {
  BufferGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, ShaderMaterial, type Vector3,
} from "three";
import type {EarthCtx} from "../types";
import {EARTH_LIGHT_GLSL,earthUniforms} from "../light";
import {easternHeight} from "./desertHeight";
import {desertTrail,DESERT_CAMP,DESERT_TRAIL} from "./desertTrail";
import {Batch,landmarkMaterial,skin,type P2} from "./landmarkKit";
import {noise} from "./layout";

const stone=[0xc2a382,0xa68c6c,0xd2b895,0xa07b61,0xc4a685].map(c=>skin(c));
const leaf=[0x8d9361,0x858951,0x989950,0x74794e,0x617352,0x8f9c64].map(c=>skin(c,7));
const twig=skin(0x948268),wood=skin(0x665747);
const size=310;
const at=(x:number,z:number)=>easternHeight(x,z);
const point=(x:number,y:number,z:number):[number,number,number]=>[x,y,z];

function rock(b:Batch,x:number,z:number,y:number,h:number,seed:number) {
  const r=h*(1+.38*Math.sin(seed)),start=seed*.24;
  const ring=(f:number,shift:number):P2[]=>Array.from({length:7},(_,i)=>{
    const a=start+i*Math.PI*2/7, runs=.81+.20*Math.sin(seed*.3+i*2.8);
    return [x+Math.cos(a)*r*f*runs+shift,z+Math.sin(a)*(r*.66)*f*runs];
  });
  b.loft(ring(.93,0),ring(1,0),y-.13*h,y+h*.39,stone[1+seed%2]);
  b.loft(ring(1,0),ring(.67,.11*h),y+h*.39,y+h*.78,stone[seed%4]);
  b.loft(ring(.67,.11*h),ring(.26,.20*h),y+h*.78,y+h,stone[(seed+2)%5],stone[(seed+3)%5]);
}

function scrub(b:Batch,x:number,z:number,y:number,h:number,seed:number) {
  const branches=6+seed%4;
  for(let j=0;j<branches;j++){
    const a=j*2.399+seed*.482,dx=Math.cos(a),dz=Math.sin(a),u=.29+.65*noise(seed,j,3);
    const ox=dx*h*u,oz=dz*h*u,hi=(.48+.6*noise(seed,j,7))*h;
    const root=point(x,y-.022,z),mid=point(x+ox*.43,y+hi*.51,z+oz*.44);
    b.beam(root,mid,h*.035,twig,4);
    b.beam(mid,point(x+ox,y+hi,z+oz),h*.021,twig,4);
    for(let k=0;k<3;k++){
      const r=(k+1)*.30,px=x+ox*r,pz=z+oz*r,py=y+hi*r;
      const q=h*(.17+.26*Math.sin(k*1.1+j*.59)**2),w=q*.16,lr=(k%2?1:-1)*.55;
      const t=point(px+dx*q+dz*q*lr,py+q*.75,pz+dz*q-dx*q*lr);
      const p=point(px-dz*w,py+q*.27,pz+dx*w);
      const c=point(px+dz*w,py+q*.22,pz-dx*w);
      b.face([point(px,py,pz),p,t,c],leaf[(seed+j+k)%leaf.length]);
      b.face([point(px,py,pz),point(px,py+q*.43,pz),t],leaf[(seed+j+k+2)%leaf.length]);
    }
  }
}

function ghaf(b:Batch,x:number,z:number,y:number,scale:number,seed:number) {
  const top=point(x+scale*.48,y+scale*2.98,z-scale*.35);
  b.beam(point(x,y-.19,z),point(x+scale*.19,y+scale*1.56,z-.03*scale),.18*scale,wood,8);
  b.beam(point(x+scale*.19,y+scale*1.56,z-.03*scale),top,.124*scale,wood,7);
  for(let k=0;k<13;k++){
    const a=k*2.4+seed*.636,dx=Math.cos(a),dz=Math.sin(a);
    const length=scale*(1.05+1.05*noise(seed,k,1)),rise=(.53+noise(seed,k,2)*1.08)*scale;
    const end=point(top[0]+dx*length,top[1]+rise,top[2]+dz*length);
    const branch=point(top[0]*.65+x*.35,top[1]-scale*(k%3)*.31,top[2]*.65+z*.35);
    b.beam(branch,end,.054*scale,wood,6);
    for(let j=0;j<8;j++){
      const g=j*2.39996+k*.46,r=(.24+noise(k,j,seed)*.67)*scale;
      const px=end[0]+Math.cos(g)*r,pz=end[2]+Math.sin(g)*r,py=end[1]+.45*scale*Math.sin(j*1.4+k);
      const t=.62*scale, perimeter=(n:number):[number,number,number]=>{
        const u=g+n*Math.PI/2;
        return point(px+Math.cos(u)*t,py+.16*scale*Math.sin(n*2.3+k),pz+Math.sin(u)*t);
      };
      for(let s=0;s<4;s++){
        const material=leaf[(j+k+s)%leaf.length],a=perimeter(s),c=perimeter(s+1);
        b.face([a,c,point(px,py+t*.68,pz)],material,[0,1,0]);
        b.face([a,point(px+.13*scale,py-t*.39,pz),c],material,[0,-1,0]);
      }
    }
  }
}

function nearTrail(x:number,z:number) {
  for(let i=1;i<DESERT_TRAIL.length;i++){
    const [ax,az]=DESERT_TRAIL[i-1], [bx,bz]=DESERT_TRAIL[i],dx=bx-ax,dz=bz-az;
    const t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz)));
    if((x-ax-t*dx)**2+(z-az-t*dz)**2<16**2)return true;
  }
  return false;
}

function blownSand() {
  const positions:number[]=[],uv:number[]=[],seeds:number[]=[],index:number[]=[];
  for(let i=0;i<112;i++){
    const x=12710+noise(i,41)*2920,z=1480+noise(i,18)*1800;
    const seed=noise(i,25),width=6+noise(i,410)*20, height=.14+noise(i,121)*.40;
    const k=positions.length/3;
    for(const [u,v] of [[0,0],[1,0],[1,1],[0,1]]){
      const px=x+width*u,pz=z-width*u*.38;
      positions.push(px,at(px,pz)+.09+v*height,pz);uv.push(u,v);seeds.push(seed);
    }
    index.push(k,k+1,k+2,k,k+2,k+3);
  }
  const g=new BufferGeometry();
  g.setAttribute("position",new Float32BufferAttribute(positions,3));g.setAttribute("uv",new Float32BufferAttribute(uv,2));
  g.setAttribute("gustSeed",new Float32BufferAttribute(seeds,1));g.setIndex(index);
  const material=new ShaderMaterial({
    uniforms:{...earthUniforms},side:DoubleSide,transparent:true,depthWrite:false,
    vertexShader:`
      ${EARTH_LIGHT_GLSL}
      attribute float gustSeed; varying vec3 wp; varying vec2 w; varying float seed;
      void main(){
        wp=position;w=uv;seed=gustSeed;
        gl_Position=projectionMatrix*viewMatrix*vec4(eBend(wp),1.);
      }`,
    fragmentShader:`
      ${EARTH_LIGHT_GLSL}
      varying vec3 wp;varying vec2 w;varying float seed;
      void main(){
        float wind=fract(.22*eTime+seed);
        float wave=max(0.,sin((w.x-wind)*3.14159+1.57));
        wave*=.36+.64*pow(.5+.5*sin(w.x*33.+w.y*13.-eTime*3.3+seed*29.),3.);
        float edges=sin(w.x*3.14159)*sin(w.y*3.14159);
        float d=distance(cameraPosition,wp);
        float alpha=edges*wave*.116*(1.-smoothstep(64.,280.,d))*smoothstep(3.,12.,d);
        vec3 c=eAerial(vec3(.81,.613,.363),wp);
        gl_FragColor=vec4(c,alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new Mesh(g,material);mesh.name="Low windblown sand";mesh.renderOrder=5;
  return mesh;
}

export async function desertScenery(ctx:EarthCtx) {
  const group=new Group(),material=landmarkMaterial();
  group.name="Eastern Dubai dune field";
  const trail=desertTrail(material),dust=blownSand();
  group.add(trail,dust);
  const edge=new Batch();
  for(let i=0;i<128;i++){
    const x=12660+noise(831,i)*227,z=1607+noise(215,i)*258-129;
    if(nearTrail(x,z))continue;
    const scale=.15+noise(i,328)*.52;
    if(i%3===0)rock(edge,x,z,at(x,z),scale,i);
    else scrub(edge,x,z,at(x,z),scale,i);
  }
  // A few sheltered trees are enough to frame the approach.
  for(const [x,z] of [[12702,1587],[12719,1647],[12722,1650],[12838,1711]]){
    ghaf(edge,x,z,at(x,z),.83,x+z);
  }
  const lowBrush=edge.mesh("Trailhead ghaf and scrub",material);
  group.add(lowBrush);
  // The coast cannot see any of these 288 shrub and rock batches. Keep
  // the original deterministic geometry, and build only the approach ring.
  const tiles=Array.from({length:18*16},(_,id)=>({
    i:id%16,j:Math.floor(id/16),mesh:undefined as Mesh|undefined,empty:false,
  }));
  function generate(i:number,j:number){
    const x=12700+i*size,z=-1020+j*size;
    const a=new Batch(),n=6+Math.floor(noise(i,j,197)*8);
    for(let k=0;k<n;k++){
      const seed=i*569+j*499+k*13;
      const px=x+size*noise(i*31+k,j,5),pz=z+size*noise(i,j*23+k,9);
      const y=at(px,pz),sl=Math.hypot(at(px+3,pz)-at(px-3,pz),at(px,pz+3)-at(px,pz-3))/6;
      if(sl>.24||px<12875||nearTrail(px,pz)||Math.hypot(px-DESERT_CAMP.x,pz-DESERT_CAMP.z)<30)continue;
      if(k===0 && y>13 && y<39 && sl<.11 && noise(i,j,103)>.44)ghaf(a,px,pz,y,.58+.28*noise(seed,k),seed);
      else if(k%3===0){
        for(let a0=0;a0<4;a0++){
          const xx=px+(noise(seed,a0,33)-.5)*7,zz=pz+(noise(seed,a0,64)-.5)*5;
          rock(a,xx,zz,at(xx,zz),.095+.39*noise(seed,a0,57),seed+a0);
        }
      }else{
        for(let a0=0;a0<5;a0++){
          const xx=px+(noise(seed,a0,34)-.5)*12,zz=pz+(noise(seed,a0,11)-.5)*8;
          scrub(a,xx,zz,at(xx,zz),.27+.72*noise(seed,a0,15),seed+a0);
        }
      }
    }
    const mesh=a.mesh("Interdune shrubs and sandstone",material);

    if(!mesh.geometry.getAttribute("position").count){mesh.geometry.dispose();return;}
    mesh.matrixAutoUpdate=false;
    group.add(mesh);
    return mesh;
  }
  return {group,update(p:Vector3){
    const local=p.x>11600&&p.x<19000&&p.z>-2900&&p.z<6800&&p.y<1600;
    group.visible=local;
    if(!local)return;
    lowBrush.visible=(p.x-12740)**2+(p.z-1632)**2<860**2;
    const reach=ctx.quality==="low"?660:990;
    const until=performance.now()+1.4;
    // Only allocate ahead of the camera and keep an extra band behind
    // it, so a U-turn cannot rebuild the same bushes every frame.
    do{
      let nearest:typeof tiles[number]|undefined,best=(reach+570)**2;
      for(const a of tiles){
        const d=(p.x-12700-(a.i+.5)*size)**2+(p.z+1020-(a.j+.5)*size)**2+(.8*p.y)**2;
        if(a.mesh){
          if(d>(reach+1100)**2){
            a.mesh.removeFromParent();a.mesh.geometry.dispose();a.mesh=undefined;
          }else a.mesh.visible=d<reach**2;
        }else if(!a.empty&&d<best){best=d;nearest=a;}
      }
      if(!nearest)break;
      nearest.mesh=generate(nearest.i,nearest.j);
      if(nearest.mesh)nearest.mesh.visible=best<reach**2;
      else nearest.empty=true;
    }while(performance.now()<until);
    trail.visible=p.x<16100&&p.z>400&&p.z<4500&&p.y<1100;
    dust.visible=p.x>12640&&p.x<16100&&p.z>1100&&p.z<3800&&p.y<175;
  }};
}
