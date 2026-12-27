import {coatOf,gulfVehicles} from "../street/vehicles";
import {commuteClearance} from "./commuteSites";
import {railClearance} from "./metroLine";
import {highwayClearance} from "./corridors";
import {Color,DoubleSide,DynamicDrawUsage,Group,InstancedMesh,Object3D,PlaneGeometry,ShaderMaterial,Vector3,type BufferGeometry} from "three";
import {EARTH_LIGHT_GLSL,earthUniforms} from "../light";
import {body,peopleMaterial,PERSON} from "../street/body";
import {Crowd,Shape,type V3} from "../street/mesh";
import type {EarthCtx,EarthFrame,SolidBox} from "../types";
import type {Neighbours} from "./neighbours";
import {DUBAI_PERSON,residentExpressions,residentScale} from "./face";
import {figure} from "./figure";
import {closeHair} from "./faceMesh";
import {figureMaterial} from "./figureMaterial";
import {loadScannedBody,type ScannedBody} from "../../person/fullScan";
import {bodyMotion,motionLayout} from "./motion";
import {COURTS} from "./sites";
import {dubaiVisitors} from "./visitors";
import type {Road} from "./city";
import {footprints,outlines} from "./groundShade";
import {ROAD} from "./streets";
import {BLOCK,noise,roadHalf,rowHalf,streetX,streetZ} from "./layout";
import {along,DubaiSignals,signalTime,WALK_START} from "./trafficSignals";
import {createSignalArt} from "./trafficSignalArt";
import {advanceLocalCar,createLocalTrafficPath,localTrafficAt,localTrafficPoints,placeLocalCar,type LocalCar,type LocalTrafficPath} from "./trafficMotion";

export function palm(short:boolean){
  const s=new Shape(),low=short,top:V3=[.51,7.0,.23];
  s.as(0,[.274,.174,.093]);
  s.bar([0,0,0],[.14,3.15,.07],.28,.228,low?5:8);s.bar([.14,3.15,.07],top,.228,.17,low?5:8);
  if(!low)for(let i=1;i<11;i++){const f=i/11;s.as(0,[.195,.117,.062]).bar([.51*f*f,7*f,.23*f*f],[.51*f*f,7*f+.07,.23*f*f],.275-f*.08,.26-f*.08,7);}
  const count=low?7:17;
  for(let n=0;n<count;n++){
    const a=n*2.39996,dx=Math.cos(a),dz=Math.sin(a),length=(2.3+noise(n,2)*1.35)*(n<3?.72:1),lift=n<3?2.45:1.32;
    const p=(f:number,k=0):[number,number,number]=>[top[0]+dx*length*f-dz*k,top[1]+lift*Math.sin(f*Math.PI*.85)-1.78*f*f,top[2]+dz*length*f+dx*k];
    const pale=n%3===0?[.145,.248,.084] as const:[.067,.180,.075] as const;s.as(0,pale);
    if(low){s.quad(p(0),p(.47,.44),p(1),p(.47,-.44));continue;}
    for(let i=0;i<7;i++){
      const f=i/7,next=(i+1)/7,start=p(f),end=p(next);
      s.bar(start,end,.043*(1-f)+.009,.02,3);
      const leafWidth=.07+.67*Math.sin((f*.84+.12)*Math.PI);
      for(const side of [-1,1]){
        for(let j=0;j<2;j++){
          const at=f+j/14, offset=.11+.035*noise(i,j,n);
          const outer=p(Math.min(1,at+offset),side*leafWidth*(.71+noise(n,i,j)*.33));
          outer[1]-=.20+.25*at;
          const rib=p(Math.min(1,at+.048),side*leafWidth*.42);
          rib[1]-=.067;
          s.quad(p(at),rib,outer,p(Math.min(1,at+.064)));
        }
      }
    }
  }
  return s.geometry();
}
function lamp(){
  const s=new Shape();s.as(0,[.28,.305,.294]);s.bar([0,0,0],[0,7.4,0],.125,.070,7);
  s.tube([[0,7.2,0],[0,7.62,0],[.36,7.83,0],[1.39,7.87,0]],.069,5);
  s.as(0,[.12,.145,.149]).box(1.31,7.79,-.17,1.98,7.89,.17,"");
  s.as(0,[.88,.84,.63]).box(1.35,7.777,-.145,1.93,7.799,.145,"");return s.geometry();
}
export function sedan(){
  const s=new Shape();s.as(1,[.85,.85,.85]);
  const outline=(x:number,y:number,w:number):V3[]=>[[x,.36,-w],[x,y,-w],[x,y,w],[x,.36,w]];
  const sections=[outline(-2.12,.76,.72),outline(-1.62,.94,.88),outline(-.75,1.0,.88),outline(.93,.94,.88),outline(1.85,.79,.82),outline(2.2,.65,.71)];
  for(let j=1;j<sections.length;j++)for(let i=0;i<4;i++){const a=sections[j-1],b=sections[j];s.quad(a[i],a[(i+1)%4],b[(i+1)%4],b[i]);}
  const rear=sections[0],nose=sections.at(-1)!;
  s.quad(rear[3],rear[2],rear[1],rear[0]);s.quad(nose[0],nose[1],nose[2],nose[3]);
  // Bumper, diffuser, plates and grille are shared by the two instanced fleets.
  s.as(1,[.78,.77,.76]).box(-2.14,.246,-.762,-1.75,.49,.762);
  s.as(0,[.11,.11,.12]).box(-2.156,.235,-.717,-2.134,.347,.717);
  s.as(0,[.78,.78,.75]).box(-2.165,.447,-.227,-2.135,.559,.227);
  s.as(0,[.08,.09,.106]).box(2.16,.338,-.419,2.218,.633,.419);
  s.as(0,[.75,.76,.74]).box(2.207,.421,-.207,2.237,.531,.207);
  s.as(0,[.16,.254,.298]);
  s.quad([-.91,.94,-.78],[-.56,1.48,-.65],[.52,1.49,-.65],[1.12,.92,-.76]);
  s.quad([-.91,.94,.78],[1.12,.92,.76],[.52,1.49,.65],[-.56,1.48,.65]);
  s.quad([.52,1.49,-.65],[.52,1.49,.65],[1.12,.92,.76],[1.12,.92,-.76]);
  s.quad([-.91,.94,-.78],[-.91,.94,.78],[-.56,1.48,.65],[-.56,1.48,-.65]);
  s.as(1,[.89,.89,.89]).quad([-.56,1.48,-.65],[-.56,1.48,.65],[.52,1.49,.65],[.52,1.49,-.65]);
  for(const side of [-1,1]){
    s.as(0,[.10,.115,.12]).bar([-.065,.95,.78*side],[-.065,1.48,.65*side],.046,.039,5);
    s.as(1).bar([-.92,.95,.78*side],[-.56,1.48,.65*side],.048,.036,5);
    s.bar([1.12,.93,.77*side],[.52,1.49,.65*side],.038,.03,5);
    s.as(0,[.73,.75,.77]).bar([-.91,.987,.79*side],[1.1,.953,.78*side],.014,.014,4);
    s.as(1).box(.744,.959,.9*side-.115,.869,1.038,.9*side+.115);
    for(const x of [-.72,.16])s.as(0,[.54,.56,.57]).box(x,.83,.884*side-.014,x+.147,.862,.884*side+.014);
    for(const x of [-1.33,1.37]){
      s.as(0,[.031,.034,.034]).bar([x,.38,side*.77],[x,.38,side*.92],.36,.36,12,true);
      s.as(0,[.41,.42,.41]).bar([x,.38,side*.918],[x,.38,side*.934],.21,.20,10,true);
    }
    s.as(0,[.91,.91,.76]).box(2.16,.60,side*.53-.105,2.21,.71,side*.53+.105,"");
    s.as(0,[.98,.099,.031]).box(-2.149,.621,side*.53-.165,-2.1,.74,side*.53+.165,"");
    s.as(0,[.71,.32,.135]).box(-2.151,.604,side*.57-.081,-2.116,.634,side*.57+.081,"");
  }
  return s.geometry();
}
export function propsMat(){return new ShaderMaterial({side:DoubleSide,uniforms:{...earthUniforms},vertexShader:`
  ${EARTH_LIGHT_GLSL}
  attribute vec4 aPaint;varying vec3 vCol;
  void main(){vec3 col=pow(aPaint.rgb/255.,vec3(2.));
  #ifdef USE_INSTANCING_COLOR
    if(aPaint.a>.5)col*=instanceColor;
  #endif
    vec3 wp=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz;
    vec3 n=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*normal.xyz);
    vCol=eAerial(col*eDiffuse(n,wp,.97),wp);
    gl_Position=projectionMatrix*viewMatrix*vec4(eBend(wp),1.);
  }`,fragmentShader:`varying vec3 vCol;void main(){gl_FragColor=vec4(vCol,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`});}
interface Loop {firstWalker:number;i:number;j:number;cx:number;cz:number;seed:number;path:LocalTrafficPath;cars:LocalCar[];last:number;}
export function streetLife(ctx:EarthCtx,roads:Road[],neighbours:Neighbours){
  const group=new Group(),mat=propsMat(),low=ctx.quality==="low",dummy=new Object3D();
  const signals=new DubaiSignals(roads),signalArt=createSignalArt(signals);
  group.add(signalArt.group);
  const instance=(g:BufferGeometry,cap:number,name:string)=>{
    const m=new InstancedMesh(g,mat,cap);m.name=name;m.count=0;m.frustumCulled=false;m.instanceMatrix.setUsage(DynamicDrawUsage);group.add(m);return m;
  };
  const closePalm=instance(palm(false),low?34:72,"Date palms, individual fronds"),farPalm=instance(palm(true),low?660:1150,"Date palm avenues");
  const lights=instance(lamp(),low?64:145,"Twin boulevard streetlights"),cars=instance(sedan(),low?135:225,"Dubai moving taxis and saloons");
  const shades=[closePalm,farPalm,lights].map(m=>outlines(ctx.renderer,m,m.name+": shadows"));for(const s of shades)group.add(s.mesh);
  const expressions=residentExpressions(),motion=bodyMotion();
  const simplerFigure=figure(true);
  const localMaterial=figureMaterial(low);
  const locals=new Crowd(low ? simplerFigure : figure(false),localMaterial,neighbours.actors.length,{...DUBAI_PERSON,...motionLayout},"Dubai regulars");
  group.add(locals.mesh);
  // Keep the original instance until all three assets have decoded. A
  // resident beyond the far boundary releases textures and pending work.
  let loading=0;
  const scans=neighbours.actors.map(a=>({
    id:a.id, distanceSq:Infinity, retryAfter:0, failures:0,
    request:undefined as AbortController|undefined, body:undefined as ScannedBody|undefined
  }));
  function release(slot:typeof scans[number]){
    slot.request?.abort();
    slot.request=undefined;
    slot.body?.dispose();
    slot.body=undefined;
    slot.failures=slot.retryAfter=0;
  }
  // Bound simultaneous downloads and image decodes. Re-evaluate priorities
  // from the live camera instead of retaining a queue after a fast trip.
  function stream(p:{x:number;y:number;z:number}){
    for(const a of neighbours.actors){
      const slot=scans[a.id];
      if(slot.body)slot.body.mesh.visible=false;
      slot.distanceSq=(a.x-p.x)**2+(a.z-p.z)**2+(a.y-p.y)**2;
      if(slot.distanceSq>145*145 && slot.request)release(slot);
    }
    if(typeof createImageBitmap!=="function")return;
    const now=performance.now();
    while(loading<2){
      let next:typeof scans[number]|undefined;
      for(const slot of scans){
        if(slot.request||slot.retryAfter>now||slot.distanceSq>=90*90)continue;
        if(!next || slot.distanceSq<next.distanceSq)next=slot;
      }
      if(!next)break;
      const slot=next,request=slot.request=new AbortController();
      loading++;
      loadScannedBody(slot.id,request.signal,low).then(body=>{
        if(request.signal.aborted){body.dispose();return;}
        body.mesh.visible=false;
        slot.body=body;
        group.add(body.mesh);
      }).catch(error=>{
        if(request.signal.aborted)return;
        slot.request=undefined;
        slot.retryAfter=performance.now()+Math.min(60000,2500*2**slot.failures++);
        if(slot.failures===1)console.warn("Resident scan unavailable",slot.id,error);
      }).finally(()=>{loading--;});
    }
  }
  // At most three close grooms, one draw. Beyond a few metres the existing
  // silhouette and the shaded clumps read the same at screen resolution.
  const strands=low?undefined:new Crowd(closeHair(),localMaterial,3,{...DUBAI_PERSON,...motionLayout},"Dubai hair strands");
  if(strands)group.add(strands.mesh);
  const pedestrians=new Crowd(body(1).geometry(),peopleMaterial(low),low?48:94,PERSON,"People on Dubai pavements");group.add(pedestrians.mesh);
  const detailed=typeof document!=="undefined"?gulfVehicles(group,low):undefined;
  const palette=Array.from({length:128},(_,k)=>k<25?new Color(.85,.69,.46):new Color(...coatOf(0,k/128,false)));
  let carCount=0;
  // A static loop is admitted only where all four streets actually exist. Cars never turn through a building.
  const stamps=new Set<string>();for(const r of roads)stamps.add(Math.round(r.ax)+","+Math.round(r.az)+","+Math.round(r.bx)+","+Math.round(r.bz));
  const has=(x:number,z:number,xx:number,zz:number)=>stamps.has(Math.round(x)+","+Math.round(z)+","+Math.round(xx)+","+Math.round(zz));
  const loops:Loop[]=[];
  for(let j=-66;j<67;j++)for(let i=-9;i<21;i++){
    const a=streetZ(j),b=streetZ(j+1),x=streetX(i,a),xx=streetX(i,b),cx=(x+xx+BLOCK)/2,cz=(a+b)/2;
    if(has(x,a,xx,b)&&has(x+BLOCK,a,xx+BLOCK,b)&&has(x,a,x+BLOCK,a)&&has(xx,b,xx+BLOCK,b))
      loops.push({firstWalker:loops.length*12,i,j,cx,cz,seed:noise(i,j,87),path:createLocalTrafficPath(i,j,signals),cars:[],last:-Infinity});
  }
  const crossingStart=loops.length*12;
  const visitors=dubaiVisitors(group,low,simplerFigure,neighbours,crossingStart+2*signals.sites.length);
  const contacts=new InstancedMesh(new PlaneGeometry(1,1).rotateX(-Math.PI/2),footprints(),cars.instanceMatrix.count+pedestrians.most+3*locals.most+visitors.cap);
  contacts.count=0;contacts.frustumCulled=false;contacts.name="Dubai vehicle and pedestrian contact shadows";contacts.renderOrder=1;group.add(contacts);
  function contact(x:number,z:number,angle:number,w:number,d:number){
    if(contacts.count>=contacts.instanceMatrix.count)return;
    dummy.position.set(x,6.18,z);dummy.scale.set(w,1,d);dummy.rotation.set(0,angle,0);dummy.updateMatrix();contacts.setMatrixAt(contacts.count++,dummy.matrix);
  }
  group.userData.trafficRoutes=loops.length;group.userData.trafficCap=cars.instanceMatrix.count;group.userData.pedestrianCap=pedestrians.most;
  group.userData.signalSites=signals.sites.map(({x,z,midblock})=>({x,z,midblock}));
  const prev=new Vector3(Infinity,0,0);let local:Loop[]=[],visibleRoads:Road[]=[];
  const add=(m:InstancedMesh,x:number,y:number,z:number,angle:number,scale:number)=>{
    if(m.count>=m.instanceMatrix.count)return;
    dummy.position.set(x,y,z);dummy.rotation.set(0,angle,0);dummy.scale.setScalar(scale);dummy.updateMatrix();m.setMatrixAt(m.count++,dummy.matrix);
  };
  const carBounds:SolidBox[]=Array.from({length:cars.instanceMatrix.count},()=>({x:0,z:0,hx:2.13,hz:.91,angle:0,y0:ROAD,y1:7.58}));
  const bins:SolidBox[][]=Array.from({length:127},()=>[]);
  const bucket=(i:number,j:number)=>((i*73856093^j*19349663)>>>0)%127;
  function query(x:number,z:number,r:number,out:SolidBox[]){
    let count=signalArt.query(x,z,r,out);
    if(r>=26){for(let i=0;i<carCount;i++){const b=carBounds[i];if(Math.abs(x-b.x)<r+2.4&&Math.abs(z-b.z)<r+2.4)out[count++]=b;}return count;}
    const bounds=r+2.5;
    for(let i=Math.floor((x-bounds)/64);i<=Math.floor((x+bounds)/64);i++)for(let j=Math.floor((z-bounds)/64);j<=Math.floor((z+bounds)/64);j++)
      for(const b of bins[bucket(i,j)])if(Math.floor(b.x/64)===i&&Math.floor(b.z/64)===j&&Math.abs(x-b.x)<bounds&&Math.abs(z-b.z)<bounds)out[count++]=b;
    return count;
  }
  const points=new Float64Array(8),at=new Float64Array(3),prior=new Float64Array(3);
  const nearCourt=(x:number,z:number,r:number)=>COURTS.some(site=>
    (x-site.x)**2+(z-site.z-6)**2<r*r);
  function cornerAt(loop:Loop,t:number,offset:number){
    localTrafficPoints(loop.i,loop.j,offset,points);
    localTrafficAt(points,t,at);
  }
  function update(f:EarthFrame){
    const p=f.camera.position;
    if(!group.visible&&p.y>3200)return;group.visible=p.y<3200;if(!group.visible){carCount=cars.count=0;for(const bin of bins)bin.length=0;return;}
    signalArt.update(f.time,p);
    if(prev.distanceToSquared(p)>35**2){
      prev.copy(p);
      local=loops.filter(l=>(l.cx-p.x)**2+(l.cz-p.z)**2<1100**2).sort((a,b)=>(a.cx-p.x)**2+(a.cz-p.z)**2-((b.cx-p.x)**2+(b.cz-p.z)**2));
      visibleRoads=roads.filter(r=>((r.ax+r.bx)*.5-p.x)**2+((r.az+r.bz)*.5-p.z)**2<1400**2).sort((a,b)=>(a.ax-p.x)**2+(a.az-p.z)**2-((b.ax-p.x)**2+(b.az-p.z)**2));
      closePalm.count=farPalm.count=lights.count=0;
      for(const r of visibleRoads){
        const dx=r.bx-r.ax,dz=r.bz-r.az,len=Math.hypot(dx,dz);if(len<40)continue;const nx=-dz/len,nz=dx/len;
        const count=r.express?6:4;
        for(let k=0;k<count;k++)for(const side of [-1,1]){
          const u=(k+.5)/count,w=(r.wide+2.1)*side,x=r.ax+dx*u+nx*w,z=r.az+dz*u+nz*w;
          if(highwayClearance(x,z,1)||railClearance(x,z,1)||commuteClearance(x,z,1))continue;
          if(Math.abs(x-COURTS[1].x)<16 && Math.abs(z-COURTS[1].z-24)<3)continue;
          const d=(p.x-x)**2+(p.z-z)**2+p.y*p.y,seed=noise(Math.floor(x),Math.floor(z));
          if(k%3===0&&d<280**2)add(lights,x,6.14,z,Math.atan2(nz*side,-nx*side),1);
          else add(d<(low?84:128)**2?closePalm:farPalm,x,6.14,z,seed*6.28,.83+.38*seed);
        }
      }
      for(const mesh of [closePalm,farPalm,lights]){mesh.instanceMatrix.needsUpdate=true;mesh.visible=mesh.count>0;}
      for(const s of shades)s.follow();
    }
    carCount=cars.count=contacts.count=0;for(const bin of bins)bin.length=0;pedestrians.open();
    locals.open();
    strands?.open();
    stream(p);
    for(const a of neighbours.actors){
      const {body:scan,distanceSq}=scans[a.id];
      if(!a.visible || distanceSq>120**2)continue;
      const o=locals.next(),d=locals.data;
      d[o]=a.x;d[o+1]=a.y;d[o+2]=a.z;d[o+3]=a.yaw;
      d[o+4]=a.phase;d[o+5]=a.walk;d[o+6]=a.seed;d[o+7]=neighbours.pose(a)%8;
      const dx=p.x-a.x,dz=p.z-a.z,horizontal=Math.hypot(dx,dz),speaking=neighbours.speaker===a;
      const turn=a.yaw-Math.atan2(-dz,dx),yaw=Math.atan2(Math.sin(turn),Math.cos(turn));
      const pitch=Math.atan2(p.y-a.y-a.eyeHeight,Math.max(horizontal,.55));
      const nearby=horizontal<4&&Math.abs(p.y-a.y-a.eyeHeight)<1.4&&Math.abs(yaw)<1.17?(1-horizontal/4)*Math.max(0,1-a.walk):0;
      expressions(d,o+8,a.id,f.time,f.dt,Math.max(-.62,Math.min(.62,yaw)),Math.max(-.32,Math.min(.29,pitch)),speaking,nearby,a.warmth);
      motion(d,o+16,a,d[o+7],f.time,f.dt);
      if(scan && (speaking || distanceSq<(low?36:64)**2)){
        scan.resident(d,o,f.time,residentScale[a.id]);
        // Reuse this pose row for the next fallback without drawing it twice.
        locals.count--;
      }else if(strands && (speaking || horizontal<5.5 && Math.abs(p.y-a.y-a.eyeHeight)<4)){
        strands.copy(d,o/locals.stride,1);
      }
      contact(a.x+.10,a.z+.08,a.yaw,.87,.57);
      if(horizontal<25){
        const c=Math.cos(a.yaw),s=Math.sin(a.yaw);
        for(let j=0;j<2;j++){
          const x=(d[o+19+j*4]+.045)*residentScale[a.id],z=(j ? .093 : -.093)*residentScale[a.id];
          contact(a.x+x*c+z*s,a.z-x*s+z*c,a.yaw,.41,.18);
        }
      }
    }
    locals.flush();
    strands?.flush();
    visitors.open(f);
    visitors.aroundShops(f,contact);
    // Locals use the protected walking interval. Their whole crossing fits before vehicles receive green.
    if(p.y<70)for(let index=0;index<signals.sites.length;index++){
      const site=signals.sites[index];
      if(Math.hypot(p.x-site.x,p.z-site.z)>110)continue;
      const leg=site.approaches[0],u=signalTime(site,f.time),w=leg.road.wide+1.55;
      for(const side of [-1,1]){
        const start=WALK_START+(side===1?1.72:.64),end=start+2*w/1.46;
        if(u<start-8||u>end+4)continue;
        const land=Math.max(0,4-(u-(start-8))*1.46),exit=Math.max(0,u-end)*1.46;
        const progress=Math.max(0,Math.min(1,(u-start)/(end-start)));
        const q=along(leg,leg.zebra+side*.59+land+exit,side*w*(1-2*progress));
        const across=u>=start&&u<end, moving=across||land>0||exit>0;
        const dx=across?leg.dz*side:leg.dx*(exit>0?1:-1),dz=across?-leg.dx*side:leg.dz*(exit>0?1:-1);
        const yaw=Math.atan2(-dz,dx),seed=noise(index,97,side);
        const y=Math.abs(w*(1-2*progress))<leg.road.wide?ROAD+.02:6.15;
        const slot=crossingStart+index*2+(side===1?1:0);
        if(visitors.street(f,q.x,q.z,yaw,seed,slot,y,moving)){
          contact(q.x,q.z,yaw,.78,.52);
          continue;
        }
        const a=pedestrians.next();if(a<0)break;
        const data=pedestrians.data;
        data[a]=q.x;data[a+1]=y;data[a+2]=q.z;
        data[a+3]=yaw;data[a+4]=f.time*5.4;data[a+5]=moving?.83:0;data[a+6]=seed;data[a+7]=side<0?1:0;
        contact(q.x,q.z,yaw,.78,.52);
      }
    }
    for(const loop of local){
      const dd=(loop.cx-p.x)**2+(loop.cz-p.z)**2;
      if(f.time-loop.last>2||f.time<loop.last){
        for(let k=0;k<3;k++){
          const phase=((loop.seed*4+k*1.32+f.time*.052)%4+4)%4;
          loop.cars[k]=placeLocalCar(loop.path,phase,f.time);
        }
      }
      loop.last=f.time;
      for(let k=0;k<3;k++)prior[k]=loop.cars[k].phase;
      for(let k=0;k<3;k++){
        const seed=noise(loop.i,loop.j,90+k),car=loop.cars[k];
        localTrafficAt(loop.path.points,car.phase,at);
        const front=(prior[(k+1)%3]-prior[k]+4)%4;
        const dx=f.focus.x-at[0],dz=f.focus.z-at[1],c=Math.cos(at[2]),s=Math.sin(at[2]),forward=dx*c-dz*s;
        const focusFactor=f.focus.y<10&&forward>-.65&&forward<22&&Math.abs(dx*s+dz*c)<2.2?Math.max(0,(forward-4.8)/17.2):1;
        const oldX=at[0],oldZ=at[1],previousSpeed=car.speed;
        advanceLocalCar(loop.path,car,.046+seed*.017,front,focusFactor,Math.min(.15,Math.max(0,f.dt)),f.time);
        localTrafficAt(loop.path.points,car.phase,at);
        car.metres=(car.metres??0)+Math.hypot(at[0]-oldX,at[1]-oldZ);
        if(carCount<carBounds.length){
          const key=Math.floor(seed*128),taxi=key<25,model=!taxi&&key%5<2?1:0;
          const box=carBounds[carCount++];
          box.hx=model?2.38:2.44;box.hz=model?.94:.92;box.y1=ROAD+(model?1.72:1.46);
          box.x=at[0];box.z=at[1];box.angle=at[2];bins[bucket(Math.floor(box.x/64),Math.floor(box.z/64))].push(box);
          if(dd<420**2)contact(at[0],at[1],at[2],4.9,2.13);
          const near=(p.x-box.x)**2+(p.z-box.z)**2+(p.y-ROAD)**2<(low?30:51)**2;
          if(near&&detailed?.push(model,box.x,ROAD+.01,box.z,box.angle,car.metres,key/128,taxi,car.speed<previousSpeed||car.speed<.002))continue;
          cars.setColorAt(cars.count,palette[key]);add(cars,box.x,ROAD+.01,box.z,box.angle,model?1.08:1.025);
        }
      }
      if(dd>255**2||p.y>115)continue;
      for(let k=0;k<12;k++){
        const seed=noise(loop.i+k,loop.j,115),phase=(f.time*(.0064+seed*.003)+seed*4)%4,seg=Math.floor(phase);
        const offset=(seg%2===0?rowHalf(loop.j+(seg===2?1:0)):roadHalf(loop.i+(seg===1?1:0)))+1.2+seed*.69;
        cornerAt(loop,phase,offset);
        if((at[0]-p.x)**2+(at[1]-p.z)**2>130**2)continue;
        if(nearCourt(at[0],at[1],35))continue;
        if(visitors.street(f,at[0],at[1],at[2],seed,loop.firstWalker+k,6.145,true)){
          contact(at[0]+.10,at[1]+.08,at[2],.82,.51);
          continue;
        }
        if(nearCourt(at[0],at[1],165)){
          const speed=Math.hypot(BLOCK,streetZ(loop.j+1)-streetZ(loop.j))*.65*(.0064+seed*.003);
          if(visitors.passing(f,at[0],at[1],at[2],seed,speed,28+Math.floor(seed*28)))
            contact(at[0]+.10,at[1]+.08,at[2],.82,.51);
          continue;
        }
        const o=pedestrians.next();if(o<0)break;const a=pedestrians.data;contact(at[0]+.10,at[1]+.08,at[2],.82,.51);
        a[o]=at[0];a[o+1]=6.145;a[o+2]=at[1];a[o+3]=at[2];a[o+4]=f.time*(4.4+seed*1.6)+seed*3;a[o+5]=.81+seed*.28;a[o+6]=seed;a[o+7]=seed>.84?1:0;
      }
    }
    // Visitors follow the promenade around the fountain; both shoes stay on the circular paving band.
    if(Math.hypot(p.x,p.z)<450&&p.y<100)for(let i=0;i<28;i++){
      const seed=noise(i,881),rx=138+(i%3)*3,rz=132+(i%3)*3,a=seed*6.283+f.time*(i%2?1:-1)*(.0072+seed*.0017);
      const x=rx*Math.cos(a),z=rz*Math.sin(a);
      if(Math.cos(a)>.48||Math.hypot(p.x-x,p.z-z)>135)continue;
      const yaw=Math.atan2(-rz*Math.cos(a),-rx*Math.sin(a))+(i%2?0:Math.PI);
      const speed=Math.hypot(rz*Math.cos(a),rx*Math.sin(a))*(.0072+seed*.0017);
      if(visitors.passing(f,x,z,yaw,seed,speed,i)){
        contact(x+.10,z+.08,yaw,.82,.51);
        continue;
      }
      const o=pedestrians.next();if(o<0)break;const data=pedestrians.data;
      data[o]=x;data[o+1]=6.16;data[o+2]=z;data[o+3]=yaw;data[o+4]=f.time*(4.7+seed*.8);data[o+5]=.92;data[o+6]=seed;data[o+7]=i%7===0?1:0;
      contact(x+.10,z+.08,yaw,.82,.51);
    }
    detailed?.flush();
    visitors.flush();
    contacts.visible=contacts.count>0;contacts.instanceMatrix.needsUpdate=true;
    cars.visible=cars.count>0;cars.instanceMatrix.needsUpdate=true;if(cars.instanceColor)cars.instanceColor.needsUpdate=true;pedestrians.flush();
  }
  const releaseResidents=()=>scans.forEach(release);
  return {group,update,query,releaseResidents,dispose(){releaseResidents();strands?.dispose();detailed?.dispose();signalArt.dispose();for(const s of shades)s.dispose();}};
}
