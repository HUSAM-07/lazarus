import {DynamicDrawUsage,Group,InstancedMesh,Object3D,Vector3} from "three";
import type {EarthCtx,EarthFrame} from "../types";
import {Shape} from "../street/mesh";
import {Trees} from "../street/trees";
import type {Tree} from "../street/place";
import {outlines} from "./groundShade";
import {palm,propsMat} from "./life";

export type Plant={x:number;y:number;z:number;turn:number;size:number;palm:boolean};
type Row={plants:Plant[];x:number;z:number};

// The existing foliage renderer streams leaf cards in walking range and cheap
// silhouettes through the city. The park palette stays green year round.
export async function parkCanopy(ctx:EarthCtx,rows:Row[]){
  const low=ctx.quality==="low",groves=new Trees(low),trees:Tree[]=[];
  for(const row of rows){
    for(const p of row.plants){
      if(p.palm)continue;
      const seed=p.turn/(2*Math.PI);
      trees.push({x:p.x,y:p.y,z:p.z,h:7.3*p.size,r:3.32*p.size,kind:seed<.52?0:seed<.76?1:3,
        tone:(Math.floor(seed*13)+seed*.54)/13.7});
    }
  }
  await groves.plant(trees,ctx.breathe);
  const group=new Group(),make=propsMat();
  group.name="Dubai • park canopy";
  const high=new InstancedMesh(palm(false),make,low?32:84);
  high.name="Date palm fronds";
  const far=new InstancedMesh(palm(true),make,low?400:900);
  far.name="Date palm avenues";
  // Water and glass share just the closest silhouettes. Off-screen trees
  // are still visible in reflections, even when leaf cards are culled.
  const reflection=new Group(),profile=new Shape();
  profile.as(0,[.24,.15,.084]).bar([0,0,0],[0,4.1,0],.24,.12,5);
  profile.as(0,[.083,.147,.037]).bar([0,2.35,0],[0,4.7,0],.45,3.15,7);
  profile.as(0,[.143,.218,.064]).bar([0,4.7,0],[0,7.38,0],3.15,.03,7);
  const crowns=new InstancedMesh(profile.geometry(),make,low?260:620);
  const fronds=new InstancedMesh(far.geometry,make,low?150:370);
  reflection.add(crowns,fronds);
  for(const m of [crowns,fronds])m.name="Park canopy silhouette";
  const streams=[high,far,crowns,fronds];
  const shade=ctx.renderer?outlines(ctx.renderer,high,"Park palm shadows"):undefined;
  if(shade)group.add(shade.mesh);
  for(const m of streams){
    m.count=0;m.frustumCulled=false;m.instanceMatrix.setUsage(DynamicDrawUsage);
  }
  group.add(groves.object,high,far);
  const origin=new Object3D(),last=new Vector3(Infinity,0,0),candidates:{plant:Plant;d:number}[]=[];
  function update(f:EarthFrame){
    const {camera:cam}=f,p=cam.position;
    group.visible=p.y<1300;
    reflection.visible=p.y<420;
    if(!group.visible||!cam.isPerspectiveCamera)return;
    const m=cam.matrixWorld.elements;
    const half=Math.min(1.52,Math.atan(Math.tan(cam.fov*Math.PI/360)*Math.hypot(1,cam.aspect))+.06);
    groves.update(p,-m[8],-m[9],-m[10],Math.cos(half),low?1.35:1,Math.max(0,p.y-6));
    if(last.distanceToSquared(p)<5**2)return;
    last.copy(p);
    for(const m of streams)m.count=0;
    candidates.length=0;
    const range=low?300:510;
    for(const row of rows){
      if(Math.abs(p.x-row.x)>range+320||Math.abs(p.z-row.z)>range+320)continue;
      for(const plant of row.plants){
        const d=(plant.x-p.x)**2+(plant.z-p.z)**2+(plant.y+5-p.y)**2;
        if(d<(plant.palm?range**2:Math.min(340,range)**2))candidates.push({plant,d});
      }
    }
    candidates.sort((a,b)=>a.d-b.d);
    for(const {plant:q,d} of candidates){
      const mirrored=q.palm?fronds:crowns;
      const drawn=q.palm?(d<(low?65:107)**2&&high.count<high.instanceMatrix.count?high:far):null;
      if(mirrored.count===mirrored.instanceMatrix.count&&(!drawn||drawn.count===drawn.instanceMatrix.count))continue;
      origin.position.set(q.x,q.y,q.z);origin.rotation.y=q.turn;origin.scale.setScalar(q.size);
      origin.updateMatrix();
      if(mirrored.count<mirrored.instanceMatrix.count)mirrored.setMatrixAt(mirrored.count++,origin.matrix);
      if(drawn&&drawn.count<drawn.instanceMatrix.count)drawn.setMatrixAt(drawn.count++,origin.matrix);
    }
    for(const m of streams){
      m.visible=m.count>0;
      if(!m.visible)continue;
      m.instanceMatrix.clearUpdateRanges();
      m.instanceMatrix.addUpdateRange(0,m.count*16);
      m.instanceMatrix.needsUpdate=true;
    }
    shade?.follow();
  }
  return {group,update,reflection,casters:groves.casters,dispose(){
    shade?.dispose();groves.dispose();make.dispose();
    reflection.removeFromParent();reflection.clear();fronds.dispose();
    for(const m of [high,far,crowns]){m.dispose();m.geometry.dispose();}
    group.clear();
  }};
}
