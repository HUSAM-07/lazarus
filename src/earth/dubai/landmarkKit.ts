import {cityProbe,localGlass} from "./reflections";
import {BufferGeometry,Color,DoubleSide,BufferAttribute,InterleavedBuffer,InterleavedBufferAttribute,Mesh,MeshStandardMaterial} from "three";
import {INDIRECT_DONE,withEarthLight} from "../light";
import type {Point} from "./landmarkIslands";

export type P2=[number,number];
export const SURFACE={plain:0,glass:1,silver:2,gold:3,asphalt:4,water:5,light:6,leaf:7} as const;
export interface Tint {colour:number;finish:number}
export const skin=(colour:number,finish:number=SURFACE.plain):Tint=>({colour,finish});
export const limestone=skin(0xd4bfa0),sand=skin(0xe4c89f),concrete=skin(0xa7a5a1),silver=skin(0xd0d5d6,2);
export const glass=skin(0x5395ae,1),teal=skin(0x237e91,1),gold=skin(0xcc9b42,3),asphalt=skin(0x53585a,4);
export const bright=skin(0xfef5db,6),pool=skin(0x2ca3a5,5),grass=skin(0x71854b);

export function landmarkMaterial(){
  const m=new MeshStandardMaterial({vertexColors:true,side:DoubleSide,roughness:.8,metalness:.06});
  m.onBeforeCompile=s=>{
    Object.assign(s.uniforms,cityProbe);
    s.vertexShader=s.vertexShader.replace("#include <common>",`#include <common>
      attribute float aFinish; attribute vec2 aTile; varying float dSurface; varying vec2 dTile;`)
      .replace("#include <begin_vertex>","#include <begin_vertex>\n dSurface=aFinish;dTile=aTile;");
    s.fragmentShader=s.fragmentShader.replace("#include <common>",`#include <common>
      ${localGlass}
      varying float dSurface;varying vec2 dTile;
      float dSpeck(vec2 p){
        vec3 q=fract(vec3(p.xyx)*.1031);
        q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float dubaiLine(float val,float width){
        float dx=max(fwidth(val),0.0001),d=abs(fract(val+.5)-.5);
        return (1.-smoothstep(width,width+dx,d))*max(0.,1.-dx*1.8);
      }`)
      .replace("#include <color_fragment>",`#include <color_fragment>
        if(dSurface>.5 && dSurface<1.5){
          vec2 tile=dTile/vec2(1.65,3.85);
          float sill=dubaiLine(tile.y,.063),bar=dubaiLine(tile.x,.027);
          float shade=.95+.042*sin(floor(tile.x*.22)*1.71+floor(tile.y*.5)*.45);
          diffuseColor.rgb=mix(diffuseColor.rgb*shade,vec3(.44,.49,.50),max(sill*.77,bar*.60));
        } else if(dSurface>2.5 && dSurface<3.5) {
          vec2 q=dTile/4.8;
          float motif=max(dubaiLine(q.x*.7+q.y,.027),dubaiLine(q.x*.7-q.y,.027));
          diffuseColor.rgb*=1.-motif*.43;
        } else if(dSurface>3.5 && dSurface<4.5) {
          float seam=max(dubaiLine(dTile.x/12.,.002),dubaiLine(dTile.y/12.,.002));
          diffuseColor.rgb*=1.-seam*.28;
        } else if(dSurface>4.5 && dSurface<5.5){
          diffuseColor.rgb*=.95+.04*sin(dTile.y*1.1+sin(dTile.x*.62));
        } else if(dSurface>9.5&&dSurface<10.5){
          vec2 p=vEarthWp.xz;
          float u=p.x+528.-(p.y-7210.)*(p.y<7210.?83./470.:-45./370.);
          vec2 tile=vec2(u/.51,p.y/.276);
          tile.x+=.5*mod(floor(tile.y),2.);
          float aa=length(fwidth(p));
          float stripe=1.-smoothstep(.28,.29+aa,min(abs(u-1.2),abs(u-5.89)));
          float inlay=1.-smoothstep(.024,.035+aa,abs(abs(u-5.89)-.41));
          float cut=max(dubaiLine(tile.x,.009),dubaiLine(tile.y,.013));
          float fine=(dSpeck(floor(p*99.))-.5)*(1.-smoothstep(.012,.046,aa));
          float variation=(dSpeck(floor(tile))-.5)*(1.-smoothstep(.16,.49,aa));
          vec3 pale=vec3(.628,.501,.402);
          diffuseColor.rgb=mix(pale,vec3(.30,.192,.147),max(stripe,inlay));
          float wear=sin(p.x*.5+sin(p.y*.8))*sin(p.y*.24);
          diffuseColor.rgb*=(1.+.041*wear+.119*variation+.24*fine)*(1.-.19*cut);
          // Soft contact of the retaining wall with the paving.
          diffuseColor.rgb*=.72+.28*smoothstep(.11,.81,u);
        } else if(dSurface>7.5&&dSurface<9.5){
          vec2 p=vEarthWp.xz;
          float samples=length(fwidth(p));
          float fine=(dSpeck(floor(p*58.))-.5)*(1.-smoothstep(.009,.036,samples));
          if(dSurface<8.5){
            float turf=(dSpeck(floor(p*vec2(21.,34.)))-.5)*(1.-smoothstep(.018,.072,samples));
            float cut=smoothstep(-.1,.1,sin(dot(p,vec2(.747,.389))));
            float dPatch=sin(p.x*.8+sin(p.y*2.))*sin(p.y*.54);
            diffuseColor.rgb*=.91+cut*.076+.083*dPatch+.43*turf+.51*fine;
          }else{
            vec2 block=p/vec2(.52,.26);
            block.x+=.5*mod(floor(block.y),2.);
            float joint=max(dubaiLine(block.x,.005),dubaiLine(block.y,.009));
            diffuseColor.rgb*=(.95+.11*dSpeck(floor(block))+.34*fine)*(1.-.36*joint);
          }
        }`)
      .replace("#include <roughnessmap_fragment>",`#include <roughnessmap_fragment>
        if(dSurface>.5 && dSurface<3.5)roughnessFactor=mix(.22,.39,step(1.5,dSurface));
        if(dSurface>4.5 && dSurface<5.5)roughnessFactor=.16;
        if(dSurface>10.5)roughnessFactor=dSurface<11.5?.21:.15;`)
      .replace("#include <metalnessmap_fragment>",`#include <metalnessmap_fragment>
        if(dSurface>.5 && dSurface<3.5)metalnessFactor=mix(.43,.58,step(1.5,dSurface));
        if(dSurface>4.5 && dSurface<5.5)metalnessFactor=.34;
        if(dSurface>10.5)metalnessFactor=dSurface<11.5?.69:.28;`)
      .replace("#include <emissivemap_fragment>",`#include <emissivemap_fragment>
        if(dSurface>5.5 && dSurface<6.5) totalEmissiveRadiance+=diffuseColor.rgb*1.4;`);
  };
  m.customProgramCacheKey=()=>"dubai-landmark-facades-v2";
  withEarthLight(m);
  const lit=m.onBeforeCompile;
  m.onBeforeCompile=(s,r)=>{
    lit.call(m,s,r);
    // In the shade of the towers, their sunlit walls send some light back.
    s.fragmentShader=s.fragmentShader.replace("#include <opaque_fragment>", `
      if((dSurface>.5&&dSurface<1.5)||(dSurface>4.5&&dSurface<5.5)||dSurface>10.5){
        vec3 dir=normalize(vEarthWp-cameraPosition);
        vec3 worldNormal=inverseTransformDirection(normal,viewMatrix);
        vec3 ray=reflect(dir,worldNormal);
        float grazing=pow(1.-min(1.,abs(dot(worldNormal,dir))),3.);
        vec3 glint=cityReflection(vEarthWp,ray,outgoingLight);
        outgoingLight=mix(outgoingLight,glint,((dSurface>10.5?.49:.35)+.42*grazing)*dWeight);
        if(dSurface>10.5)outgoingLight+=vec3(1.,.87,.58)*pow(max(dot(ray,eSunDir),0.),147.)*.93*eLit;
      }
      #include <opaque_fragment>`).replace(INDIRECT_DONE,`iblIrradiance+=eSunAt(vEarthWp.y)*.055*(1.-eLit);\n${INDIRECT_DONE}`);
  };
  return m;
}
export const ellipse=(x:number,z:number,rx:number,rz:number,n=32):P2[]=>Array.from({length:n},(_,i)=>[x+rx*Math.cos(i*Math.PI*2/n),z+rz*Math.sin(i*Math.PI*2/n)]);
export function rectangle(x:number,z:number,w:number,d:number,angle=0):P2[]{
  const s=Math.sin(angle),c=Math.cos(angle);
  return [[-w/2,-d/2],[w/2,-d/2],[w/2,d/2],[-w/2,d/2]].map(([u,v])=>[x+u*c+v*s,z-u*s+v*c]);
}
export function average(p:P2[]):P2{
  let x=0,z=0;for(const v of p){x+=v[0];z+=v[1];}return [x/p.length,z/p.length];
}

/** Bake an entire precinct into one indexed draw, including all colours, mullions and materials. */
export class Batch {
  // A single vertex stream instead of five expanding arrays of doubles.
  // Keep every component at the original GPU precision, including tile UVs.
  private vertices=new Float32Array(12*128);
  private index=new Uint32Array(192);
  private count=0;
  private indices=0;
  private colours=new Map<number,Color>();
  face(points:Point[],s:Tint,out?:Point){
    const [a,b,c]=points;
    const bx=b[0]-a[0],by=b[1]-a[1],bz=b[2]-a[2],cx=c[0]-a[0],cy=c[1]-a[1],cz=c[2]-a[2];
    let nx=by*cz-bz*cy,ny=bz*cx-bx*cz,nz=bx*cy-by*cx;
    const l=Math.hypot(nx,ny,nz);if(l<1e-8)return;
    nx/=l;ny/=l;nz/=l;const flip=!!out&&nx*out[0]+ny*out[1]+nz*out[2]<0;
    if(flip){nx=-nx;ny=-ny;nz=-nz;}
    let col=this.colours.get(s.colour);if(!col){col=new Color(s.colour);this.colours.set(s.colour,col);}
    const start=this.count,slab=Math.abs(ny)>.85,t=Math.hypot(nx,nz)||1;
    this.count+=points.length;
    if(this.count*12>this.vertices.length){
      const larger=new Float32Array(Math.max(this.vertices.length*2,this.count*12));
      larger.set(this.vertices);this.vertices=larger;
    }
    const count=this.indices+(points.length-2)*3;
    if(count>this.index.length){
      const larger=new Uint32Array(Math.max(this.index.length*2,count));
      larger.set(this.index);this.index=larger;
    }
    const buffer=this.vertices;
    let p=start*12;
    for(let i=0;i<points.length;i++){
      const point=points[i],x=point[0],y=point[1],z=point[2];
      buffer[p++]=x;buffer[p++]=y;buffer[p++]=z;
      buffer[p++]=nx;buffer[p++]=ny;buffer[p++]=nz;
      buffer[p++]=col.r;buffer[p++]=col.g;buffer[p++]=col.b;
      buffer[p++]=s.finish;buffer[p++]=slab?x:(x*nz-z*nx)/t;buffer[p++]=slab?z:y;
    }
    for(let i=1;i<points.length-1;i++){
      this.index[this.indices++]=start;
      this.index[this.indices++]=start+(flip?i+1:i);
      this.index[this.indices++]=start+(flip?i:i+1);
    }
  }
  top(plan:P2[],y:number,s:Tint){
    // An airport slab several kilometres across needs interior vertices to follow the planet curve.
    // All pavement layers use the same maximum spacing, so their centimetre offsets remain ordered.
    if(plan.length===4){
      const [a,b,c,d]=plan,dist=(p:P2,q:P2)=>Math.hypot(q[0]-p[0],q[1]-p[1]);
      const nx=Math.max(1,Math.ceil(Math.max(dist(a,b),dist(c,d))/60)),nz=Math.max(1,Math.ceil(Math.max(dist(b,c),dist(d,a))/60));
      if(nx>1||nz>1){
        const point=(u:number,v:number):Point=>[(1-v)*(a[0]+u*(b[0]-a[0]))+v*(d[0]+u*(c[0]-d[0])),y,(1-v)*(a[1]+u*(b[1]-a[1]))+v*(d[1]+u*(c[1]-d[1]))];
        for(let j=0;j<nz;j++)for(let i=0;i<nx;i++)this.face([point(i/nx,j/nz),point((i+1)/nx,j/nz),point((i+1)/nx,(j+1)/nz),point(i/nx,(j+1)/nz)],s,[0,1,0]);
        return;
      }
    }
    this.face(plan.map(([x,z])=>[x,y,z]),s,[0,1,0]);
  }
  loft(from:P2[],to:P2[],y0:number,y1:number,s:Tint,roof?:Tint){
    const [xm,zm]=average(from);
    for(let i=0;i<from.length;i++){
      const j=(i+1)%from.length,a=from[i],b=from[j],c=to[j],d=to[i];
      this.face([[a[0],y0,a[1]],[b[0],y0,b[1]],[c[0],y1,c[1]],[d[0],y1,d[1]]],s,[(a[0]+b[0])/2-xm,0,(a[1]+b[1])/2-zm]);
    }
    if(roof)this.top(to,y1,roof);
  }
  box(x:number,z:number,w:number,d:number,y0:number,y1:number,s:Tint,angle=0,roof=s){
    const plan=rectangle(x,z,w,d,angle);this.loft(plan,plan,y0,y1,s,roof);
  }
  cylinder(x:number,z:number,r0:number,r1:number,y0:number,y1:number,s:Tint,n=12,roof=s){
    this.loft(ellipse(x,z,r0,r0,n),ellipse(x,z,r1,r1,n),y0,y1,s,roof);
  }
  beam(a:Point,b:Point,r:number,s:Tint,n=5){
    const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2],l=Math.hypot(dx,dy,dz);if(!l)return;
    const h=Math.hypot(dx,dz),ux=h?-dz/h:1,uz=h?dx/h:0,vx=dy*uz/l,vy=(dz*ux-dx*uz)/l,vz=-dy*ux/l;
    const ring=(p:Point,i:number):Point=>{const t=i*Math.PI*2/n,c=r*Math.cos(t),si=r*Math.sin(t);return [p[0]+ux*c+vx*si,p[1]+vy*si,p[2]+uz*c+vz*si];};
    for(let i=0;i<n;i++){const a0=ring(a,i),a1=ring(a,i+1);this.face([a0,a1,ring(b,i+1),ring(b,i)],s,[a0[0]+a1[0]-2*a[0],a0[1]+a1[1]-2*a[1],a0[2]+a1[2]-2*a[2]]);}
  }
  strip(a:P2,b:P2,half:number,y:number,s:Tint){
    const dx=b[0]-a[0],dz=b[1]-a[1],l=Math.hypot(dx,dz)||1,u=-dz/l*half,v=dx/l*half;
    this.top([[a[0]+u,a[1]+v],[b[0]+u,b[1]+v],[b[0]-u,b[1]-v],[a[0]-u,a[1]-v]],y,s);
  }
  ring(x:number,z:number,rx:number,rz:number,width:number,y:number,s:Tint,n=48){
    const a=ellipse(x,z,rx,rz,n),b=ellipse(x,z,rx-width,rz-width,n);
    for(let i=0;i<n;i++){const j=(i+1)%n;this.top([a[i],a[j],b[j],b[i]],y,s);}
  }
  palm(x:number,z:number,y:number,h:number,rotation:number){
    const lean=Math.sin(rotation)*h*.105;
    this.beam([x,y,z],[x+lean,y+h,z],h*.042,skin(0x917045),6);
    for(let n=0;n<8;n++){
      const t=n*Math.PI/4+rotation,dx=Math.cos(t),dz=Math.sin(t),l=h*(.41+.07*Math.cos(n*2.3));
      const at=(f:number,w:number,height:number):Point=>[x+lean+dx*l*f-dz*w,y+h+height*h,z+dz*l*f+dx*w];
      const leaf=skin(n%3===0?0x798b46:n%3===1?0x4f7548:0x5d8049,7);
      const root=at(0,0,0),mid=at(.53,0,.13),tip=at(1,0,-.125),a=at(.56,.095*h,.08),b=at(.56,-.095*h,.08);
      this.face([root,a,mid],leaf,[0,1,0]);this.face([root,mid,b],leaf,[0,1,0]);
      this.face([mid,a,tip],leaf,[0,1,0]);this.face([mid,tip,b],leaf,[0,1,0]);
    }
  }
  pack(){
    const ids=this.index.subarray(0,this.indices);
    return {vertices:this.vertices.slice(0,this.count*12),indices:this.count>65535?ids.slice():new Uint16Array(ids)};
  }
  mesh(name:string,material:MeshStandardMaterial){
    return Batch.unpack(this.pack(), name, material);
  }
  static unpack(buffers:ReturnType<Batch["pack"]>,name:string,material:MeshStandardMaterial){
    const g=new BufferGeometry();
    const data=new InterleavedBuffer(buffers.vertices,12);
    for(const [key,offset,stride] of [["position",0,3],["normal",3,3],["color",6,3],["aFinish",9,1],["aTile",10,2]] as const)
      g.setAttribute(key,new InterleavedBufferAttribute(data,stride,offset));
    g.setIndex(new BufferAttribute(buffers.indices,1));
    g.computeBoundingSphere();
    const m=new Mesh(g,material);m.name=name;return m;
  }
}
