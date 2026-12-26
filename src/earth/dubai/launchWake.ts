import {BufferGeometry,DoubleSide,DynamicDrawUsage,Float32BufferAttribute,Mesh,ShaderMaterial} from "three";
import {EARTH_LIGHT_GLSL,earthUniforms} from "../light";

interface Sample {x:number;z:number;dx:number;dz:number;time:number;power:number}
const HISTORY=52,CROSS=5,INTERVAL=.155,LIFE=7.5;
const empty=():Sample=>({x:0,z:0,dx:0,dz:0,time:0,power:0});

export class LaunchWake {
  private path=Array.from({length:HISTORY},empty);
  private head=0;
  private count=0;
  private next=0;
  private pending=empty();
  private geometry=new BufferGeometry();
  private position=new Float32BufferAttribute(new Float32Array((HISTORY+1)*CROSS*3),3).setUsage(DynamicDrawUsage);
  private foam=new Float32BufferAttribute(new Float32Array((HISTORY+1)*CROSS*3),3).setUsage(DynamicDrawUsage);
  private material=new ShaderMaterial({
    side:DoubleSide,transparent:true,depthWrite:false,uniforms:earthUniforms,
    vertexShader:`
      ${EARTH_LIGHT_GLSL}
      attribute vec3 wakeFoam;
      varying vec3 vFoam,vWorld;
      void main() {
        vWorld=position;
        vFoam=wakeFoam;
        gl_Position=projectionMatrix*viewMatrix*vec4(eBend(position),1.);
      }`,
    fragmentShader:`
      ${EARTH_LIGHT_GLSL}
      varying vec3 vFoam,vWorld;
      void main() {
        float side=vFoam.x,age=vFoam.y,strength=vFoam.z;
        float chop=.5+.23*sin(vWorld.x*4.2+vWorld.z*6.9-eTime*3.1)
          +.19*sin(vWorld.z*13.4-vWorld.x*9.7+eTime*1.1)+.11*cos(vWorld.x*23.4+vWorld.z*16.1);
        float large=.67+.33*sin(vWorld.x*1.32-vWorld.z*2.13+length(vWorld.xz)*.5);
        float fan=exp(-pow((abs(side)-.72)/.107,2.))*smoothstep(.0,.07,age)*(1.-age*.63);
        float wash=exp(-pow(side/(.22+.13*age),2.))*exp(-2.8*age);
        float flecks=smoothstep(.26,.78,chop*large+wash*.48+fan*.24);
        float opacity=(fan*.72+wash*.90)*flecks*strength*(1.-smoothstep(.55,1.,age));
        if(opacity<.008)discard;
        vec3 colour=eSunAt(0.)*mix(vec3(.48,.68,.66),vec3(.82,.91,.89),wash*.66+chop*.21);
        gl_FragColor=vec4(eAerial(colour,vWorld),opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  readonly mesh=new Mesh(this.geometry,this.material);

  constructor(){
    const indices=[];
    for(let row=0;row<HISTORY;row++)for(let i=0;i<CROSS-1;i++){
      const a=row*CROSS+i,b=a+CROSS;
      indices.push(a,a+1,b,b,a+1,b+1);
    }
    this.geometry.setIndex(indices);
    this.geometry.setAttribute("position",this.position);
    this.geometry.setAttribute("wakeFoam",this.foam);
    this.mesh.frustumCulled=false;
    this.mesh.renderOrder=6;
    this.mesh.name="Curving launch wake";
    this.clear();
  }

  clear(){
    this.head=this.count=this.next=0;
    this.mesh.visible=false;
  }

  update(x:number,z:number,heading:number,speed:number,time:number){
    const live=Math.abs(speed)>.65;
    const dx=Math.sin(heading),dz=-Math.cos(heading),astern=speed<0?-4.3:4.8;
    const sample=this.pending;
    sample.x=x-dx*astern;sample.z=z-dz*astern;
    sample.dx=-dz;sample.dz=dx;sample.time=time;sample.power=Math.min(1,Math.abs(speed)/7.7);
    if(live && time>=this.next){
      Object.assign(this.path[this.head],sample);
      this.head=(this.head+1)%HISTORY;
      this.count=Math.min(HISTORY,this.count+1);
      this.next=time+INTERVAL;
    }
    let rows=0;
    if(live)this.row(rows++,sample,time);
    for(let i=0;i<this.count;i++){
      const old=this.path[(this.head-1-i+HISTORY)%HISTORY];
      if(time-old.time>LIFE)break;
      if(live&&time===old.time)continue;
      this.row(rows++,old,time);
    }
    this.mesh.visible=rows>1;
    this.geometry.setDrawRange(0,Math.max(0,rows-1)*(CROSS-1)*6);
    this.position.needsUpdate=this.foam.needsUpdate=true;
  }

  private row(row:number,s:Sample,time:number){
    const age=time-s.time,width=1.06+age*(.64+4.15*s.power);
    for(let i=0;i<CROSS;i++){
      const u=i/(CROSS-1)*2-1,k=row*CROSS+i;
      this.position.setXYZ(k,s.x+s.dx*u*width,.036,s.z+s.dz*u*width);
      this.foam.setXYZ(k,u,age/LIFE,s.power);
    }
  }

  dispose(){
    this.mesh.removeFromParent();
    this.geometry.dispose();this.material.dispose();
  }
}
