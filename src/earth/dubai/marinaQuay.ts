import {Group, InstancedMesh, Object3D, type Mesh, type MeshStandardMaterial} from "three";
import {dressQuay} from "./marinaLight";
import type {EarthCtx, EarthFrame, SolidBox} from "../types";
import type {CitySolids} from "./city";
import {Batch,bright,landmarkMaterial,skin} from "./landmarkKit";
import type {Point} from "./landmarkIslands";
import {VenuePlot,venueSigns,type VenueSign} from "./venueKit";
import {QUAY as Y,START,END,TURN,quayX,exits,inlandLevel} from "./marinaLayout";
import {outlines} from "./groundShade";
import {noise} from "./layout";
import {buildFrontage} from "./marinaShops";

const cement=skin(0xb7997d),ledge=skin(0xe4d1b5),road=skin(0xd5bc9e,10);
const oxide=skin(0x4a5257),steel=skin(0xc2c6cb,11),stone=skin(0xb39070),soil=skin(0x443628);
const dark=skin(0x263e42),red=skin(0xe54519),wood=skin(0x94633c);
const plants=[skin(0x637426,7),skin(0x405724,7),skin(0x799339,7)];
const heading=(z:number)=>Math.atan(quayX(z+.5)-quayX(z-.5));
const point=(z:number,u:number,h=0):Point=>[quayX(z)+u,Y+h,z];
const slope=(z:number,u:number):Point=>[quayX(z)+u,inlandLevel(u),z];

// Small counter-rotated ribs and drooping leaves break up the outline against
// the sky. Only nearby palms draw individual leaflets.
function datePalm(high:boolean,material:MeshStandardMaterial){
  const b=new Batch(),n=high?23:14,bark=skin(0x86634b),husk=skin(0x997654);
  b.cylinder(0,0,.294,.194,0,6.55,bark,high?16:9);
  if(high)for(let j=0;j<35;j++){
    const y=.19+j*.18,r=.288-j*.0027;
    // Staggered scars from the previous fronds, each with a lifted lip.
    const pt=(a:number,d:number,h:number):Point=>[d*Math.cos(a),y+h,d*Math.sin(a)];
    for(let i=0;i<10;i++){
      const a=(i+.5*(j%2))*Math.PI/5,tone=noise(i,j,14)>.5?husk:skin(0x715339);
      const base=pt(a,r+.005,-.134),lip=pt(a,r+.041,.109);
      const l=pt(a-.314,r+.026,.012),q=pt(a+.314,r+.026,.012);
      b.face([base,l,lip],tone,[Math.cos(a),0,Math.sin(a)]);
      b.face([base,lip,q],bark,[Math.cos(a),0,Math.sin(a)]);
    }
  }
  b.cylinder(0,0,.22,.48,5.9,6.52,bark,9);
  for(let i=0;i<n;i++){
    const a=i*2.39996,c=Math.cos(a),s=Math.sin(a),row=i/n;
    const span=(1.58+2.51*Math.sin(row*2.13))*(.89+.19*noise(i,2));
    const top=2.75-row*4.7,arch=1.43+noise(15,i)*.38;
    const p=(t:number,v=0,h=0):Point=>[t*c*span-s*v,6.44+t*top+arch*4*t*(1-t)+h,t*s*span+c*v];
    const tint=skin([0x51602c,0x455d28,0x697733,0x52733b,0x657337][i%5],7);
    const steps=high?8:3;
    for(let k=0;k<steps;k++){
      const t=k/steps,u=(k+1)/steps;
      const d=(v:number)=>.082+.355*Math.sin(v*2.997);
      if(high)b.beam(p(t),p(u),.027*(1.25-t),plants[0],3);
      for(const sign of [-1,1]){
        const mid=high?.135:1;
        b.face([p(t),p(t,sign*d(t)*mid,-.085),p(u,sign*d(u)*mid,-.085),p(u)],tint,[0,1,0]);
        if(!high)continue;
        for(let f=0;f<3;f++){
          const j=t+f/(3*steps),w=d(j)*sign,tip=j+(1-j)*.19;
          const shade=plants[(i+f+k)%3],sag=.23+.19*noise(i,f,k);
          const reach=w*(1+.42*noise(k,i,f));
          b.face([p(j),p(tip,reach,-sag),p(tip+.013,reach*.82,-sag*.74),p(j+.043)],f===1?shade:tint,[0,1,0]);
        }
      }
    }
  }
  return b.mesh("Date palm",material).geometry;
}

function rail(plot:VenuePlot,a:number,b:number){
  const main=plot.shell,fine=plot.detail;
  if(exits.some(z=>(a+b)*.5>z-1.6&&(a+b)*.5<z+1.6))return;
  const z=(a+b)*.5,span=Math.hypot(b-a,quayX(b)-quayX(a));
  plot.solid(quayX(z)+.205,z,.24,span+.02,Y,Y+1.172,heading(z));
  main.beam(point(a,.27,1.14),point(b,.27,1.14),.062,steel,6);
  for(let j=0;j<6;j++){
    const h=.135+j*.15,u=.122+.122*h*h;
    fine.beam(point(a,u,h),point(b,u,h),.019,steel,4);
  }
  const count=Math.ceil(span/1.97);
  for(let j=0;j<count;j++){
    const zz=a+(b-a)*j/count;
    const foot=point(zz,.38),elbow=point(zz,.128,.64),tip=point(zz,.27,1.126);
    main.beam(foot,elbow,.06,oxide,4);main.beam(elbow,tip,.056,oxide,4);
    fine.face([foot,point(zz,.068),elbow,tip],steel,[0,0,1]);
    fine.box(foot[0]-.086,zz,.37,.19,Y,Y+.06,oxide,heading(zz));
  }
}

function lifering(b:Batch,z:number){
  const at=(i:number):Point=>point(z+.334*Math.cos(i*Math.PI/10),.39,.678+.334*Math.sin(i*Math.PI/10));
  for(let i=0;i<20;i++)b.beam(at(i),at(i+1),.079,i%5?red:bright,6);
}
function paving(plot:VenuePlot,a:number,b:number){
  const main=plot.shell;
  for(const [l,r] of [[0,29],[29,54],[54,63]]){
    main.face([slope(a,l),slope(a,r),slope(b,r),slope(b,l)],road,[0,1,0]);
    for(const z of [a,b])if(z===START||z===END){
      const p=slope(z,l),q=slope(z,r);
      main.face([p,q,[q[0],-1,z],[p[0],-1,z]],cement,[0,0,z===START?-1:1]);
    }
  }
  main.face([point(a,0),point(b,0),point(b,0,-5),point(a,0,-5)],cement,[-1,0,0]);
  for(const [u,v,h,d,t] of [[-.22,.4,.006,-.22,ledge],[0,-.085,-.29,-.46,oxide],[0,-.04,-2.03,-2.85,dark]] as const){
    main.face([point(a,u,h),point(a,v,h),point(b,v,h),point(b,u,h)],t,[0,1,0]);
    main.face([point(a,u,h),point(b,u,h),point(b,u,d),point(a,u,d)],t,[-1,0,0]);
  }
  rail(plot,a,b);
}
function streetDetail(plot:VenuePlot,z:number,i:number){
  const b=plot.detail,m=plot.shell,x=quayX(z)+7.13,a=heading(z);
  m.box(x,z,1.66,4.46,Y,Y+.343,stone,a);
  m.box(x,z,1.73,4.54,Y+.327,Y+.446,ledge,a);
  m.box(x,z,1.5,4.29,Y+.44,Y+.47,soil,a);
  plot.solid(x,z,1.69,4.52,Y,Y+.68,a);
  plot.solid(x,z,.51,.51,Y+.3,Y+6.75,a);
  for(let j=0;j<53;j++){
    const t=z+((j%14)-6.5)*.282+.173*noise(i,j),xx=quayX(t)+6.49+.34*Math.floor(j/14)+.202*noise(j,i,7);
    for(let k=0;k<9;k++){
      const l=.09+.26*noise(j,k,i),ang=k*2.41+j;
      const h=.14+.297*noise(i,j,k),u=Math.cos(ang),v=Math.sin(ang);
      const leaf=(len:number,w:number,h:number):Point=>[xx+u*len-v*w,Y+.46+h,t+v*len+u*w];
      const w=.035+.028*noise(k,i,48);
      b.face([leaf(0,0,0),leaf(l*.58,w,h*.86),leaf(l,0,h),leaf(l*.58,-w,h*.76)],plants[(j+k)%3],[0,1,0]);
    }
    if(j%4===i%3){
      const petal=skin(i%3?0xbf3a66:0xf6dcbb,7);
      for(let k=0;k<7;k++){
        const dx=.066*Math.cos(k*2.4),dz=.066*Math.sin(k*2.4),h=Y+.81+.09*noise(k,j,i);
        b.face([[xx,Y+.65,t],[xx+dx-dz*.5,h,t+dz+dx*.5],[xx+dx+dz*.5,h+.027,t+dz-dx*.5]],petal,[0,1,0]);
      }
    }
  }
  if(i%2===0){
    const zz=z+3.57,xx=quayX(zz)+7.14;
    m.cylinder(xx,zz,.142,.071,Y,Y+5.8,oxide,8);
    m.cylinder(xx,zz,.195,.156,Y,Y+.44,steel,8);
    m.cylinder(xx,zz,.26,.44,Y+5.7,Y+5.92,bright,12);
    m.cylinder(xx,zz,.56,.16,Y+5.94,Y+6.12,oxide,12);
    plot.solid(xx,zz,.26,.26,Y,Y+5.7);
    lifering(b,z+1.9);
  }else{
    const j=z+4.43,xx=quayX(j)+7.16;
    plot.bench(xx,j,a-Math.PI/2);
    for(let k=0;k<3;k++)b.box(xx+.301,j,.088,2.6,Y+.586+k*.115,Y+.681+k*.115,wood,a);
    for(const side of [-1,1]){
      const x0=quayX(j+side*1.1)+7.4;
      b.box(x0,j+side*1.1,.057,.051,Y+.37,Y+.89,oxide,a);
    }
  }
}

export async function createQuay(ctx:EarthCtx,grid:CitySolids){
  const group=new Group(),mat=landmarkMaterial(),low=ctx.quality==="low";
  group.name="Dubai Marina • east promenade";
  const signs:VenueSign[]=[],palms:{x:number;z:number;size:number;turn:number}[]=[];
  const glass=landmarkMaterial();
  glass.transparent=true;glass.opacity=.32;glass.depthWrite=false;glass.forceSinglePass=true;
  const staff:VenuePlot["routes"]=[];
  const segments:{main:Mesh;trim:Mesh;glass:Mesh;z:number}[]=[];
  const actions:VenuePlot["actions"]=[];
  const solids:SolidBox[]=[];
  const recording={add(b:SolidBox){grid.add(b);solids.push(b);}};
  const bounds=[START,6870,6990,7110,TURN,7330,7450,END];
  for(let i=1;i<bounds.length;i++){
    const a=bounds[i-1],b=bounds[i],plot=new VenuePlot(recording,Y);
    const points=[a,b,...exits.flatMap(x=>[x-1.6,x+1.6]).filter(z=>z>a&&z<b)];
    for(let z=a+12;z<b-3;z+=12)if(!exits.some(p=>Math.abs(p-z)<2.1))points.push(z);
    points.sort((a,b)=>a-b);
    for(let j=1;j<points.length;j++)paving(plot,points[j-1],points[j]);
    for(let z=a+6;z<b;z+=14){
      if(exits.some(q=>Math.abs(q-z)<8)||Math.abs(z-7210)<7||z>b-5)continue;
      const n=palms.length;
      palms.push({x:quayX(z)+7.13,z,size:.88+noise(n,51)*.32,turn:n*2.397});
      streetDetail(plot,z,n);
    }
    if(a===START||b===END){
      const end=a===START?a+.16:b-.16,x=quayX(end);
      plot.rail([x+.22,end],[x+29,end],Y);
      for(let k=29;k<54;k+=2.5){
        const y1=inlandLevel(k),y2=inlandLevel(k+2.5);
        plot.solid(x+k+1.25,end,2.5,.14,y1,y2+1.1);
        for(const h of [.46,.79,1.12])plot.shell.beam([x+k,y1+h,end],[x+k+2.5,y2+h,end],.036,steel,5);
        plot.shell.cylinder(x+k,end,.052,.052,y1,y1+1.13,oxide,5);
      }
    }
    buildFrontage(plot,a,b);
    actions.push(...plot.actions);signs.push(...plot.signs);
    const main=plot.shell.mesh("Marina promenade "+a,mat);
    const trim=plot.detail.mesh("Marina promenade fixtures "+a,mat);
    main.matrixAutoUpdate=trim.matrixAutoUpdate=false;
    const glazing=plot.glazing.mesh("Marina shop glass "+a,glass);
    glazing.matrixAutoUpdate=false;
    staff.push(...plot.routes);
    group.add(main,trim,glazing);
    segments.push({main,trim,glass:glazing,z:(a+b)*.5});
    await ctx.breathe();
  }
  const maps=dressQuay(mat,solids,low);
  solids.length=0;
  const lettering=venueSigns(signs,"Dubai Marina • shop fronts and wayfinding");
  if(lettering)group.add(lettering.mesh);
  const close=new InstancedMesh(datePalm(true,mat),mat,low?6:11);
  const distant=new InstancedMesh(datePalm(false,mat),mat,palms.length);
  const leafShadow=ctx.renderer?outlines(ctx.renderer,close,"Marina palm shadows",Y+.016):null;
  for(const m of [close,distant]){m.name="Marina palms";m.frustumCulled=false;m.count=0;group.add(m);}
  if(leafShadow)group.add(leafShadow.mesh);
  const obj=new Object3D();
  let lastX=Infinity,lastZ=Infinity,lastY=Infinity;
  function update(f:EarthFrame){
    const {x,y,z}=f.camera.position;
    const near=Math.abs(x+556)<(low?580:820)&&z>START-540&&z<END+540&&y<390;
    if(Math.abs(x+556)<1650&&z>START-1200&&z<END+1200&&y<920)maps?.approach();
    if(lettering)lettering.mesh.visible=near;
    for(const q of segments){
      const d=(x-quayX(q.z))**2+(z-q.z)**2+(y-Y)**2;
      q.main.visible=d<(low?1400:2450)**2;
      q.glass.visible=d<(low?175:296)**2;
      q.trim.visible=d<(low?110:162)**2;
    }
    if((lastX-x)**2+(lastZ-z)**2+(lastY-y)**2<6**2)return;
    lastX=x;lastZ=z;lastY=y;
    close.count=distant.count=0;
    for(const p of palms){
      const d=(x-p.x)**2+(z-p.z)**2+(y-8)**2;
      if(d>(low?480:780)**2)continue;
      const mesh=d<(low?34:65)**2&&close.count<close.instanceMatrix.count?close:distant;
      obj.position.set(p.x,Y+.455,p.z);obj.scale.setScalar(p.size);obj.rotation.y=p.turn;
      obj.updateMatrix();mesh.setMatrixAt(mesh.count++,obj.matrix);
    }
    for(const m of [close,distant]){m.visible=m.count>0;m.instanceMatrix.needsUpdate=true;}
    leafShadow?.follow();
  }
  return {group,actions,staff,floor:Y+.028,casters:segments.map(q=>q.main),update,dispose(){
    lettering?.dispose();leafShadow?.dispose();
    for(const q of segments){q.main.geometry.dispose();q.trim.geometry.dispose();q.glass.geometry.dispose();}
    for(const m of [close,distant]){m.dispose();m.geometry.dispose();}
    glass.dispose();maps?.dispose();mat.dispose();group.removeFromParent();group.clear();
  }};
}
