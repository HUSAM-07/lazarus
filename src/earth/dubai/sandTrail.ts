import {BufferAttribute,BufferGeometry,Points,ShaderMaterial,type Vector3} from "three";
import type {HeightField} from "../types";
import {EARTH_LIGHT_GLSL,earthUniforms} from "../light";
import {noise} from "./layout";

// Fixed pool. No texture fetches or allocations in the tyre wake.
export class SandTrail {
  private readonly count=86;
  private readonly xyz=new BufferAttribute(new Float32Array(this.count*3),3);
  private readonly ttl=new BufferAttribute(new Float32Array(this.count),1);
  private next=0;
  private carry=0;
  readonly mesh:Points<BufferGeometry,ShaderMaterial>;
  constructor(){
    const g=new BufferGeometry();g.setAttribute("position",this.xyz);g.setAttribute("life",this.ttl);
    const m=new ShaderMaterial({transparent:true,depthWrite:false,uniforms:{...earthUniforms},vertexShader:`
      ${EARTH_LIGHT_GLSL}
      attribute float life; varying float alpha; varying vec3 sand;
      void main(){
        alpha=life*.30; sand=eAerial(vec3(.59,.34,.16)*eDiffuse(vec3(0.,1.,0.),position,.87),position);
        gl_Position=projectionMatrix*viewMatrix*vec4(eBend(position),1.);
        gl_PointSize=clamp((1.26-life)*960./max(.1,gl_Position.w),1.,124.);
      }`,fragmentShader:`
      varying float alpha; varying vec3 sand;
      void main(){
        float d=length(gl_PointCoord-.5);
        gl_FragColor=vec4(sand,alpha*(1.-smoothstep(.06,.5,d)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`});
    this.mesh=new Points(g,m);this.mesh.frustumCulled=false;this.mesh.visible=false;
  }
  clear(){this.ttl.array.fill(0);this.mesh.visible=false;}
  update(dt:number,p:Vector3,heading:number,speed:number,contact:boolean,ground:HeightField){
    const s=Math.sin(heading),c=Math.cos(heading),v=Math.abs(speed);
    if(contact&&v>2){
      this.carry+=dt*Math.min(66,v*3.5);
      while(this.carry>=1){
        this.carry--;
        const i=this.next++%this.count,w=i%2?-.85:.85;
        const x=p.x+c*w-1.7*s,z=p.z+s*w+1.7*c;
        this.xyz.setXYZ(i,x,ground.heightAt(x,z)+.2,z);
        this.ttl.setX(i,.57+noise(i,14)*.43);
        this.mesh.visible=true;
      }
    }
    if(!this.mesh.visible)return;
    let alive=false;
    for(let i=0;i<this.count;i++){
      const t=this.ttl.getX(i);if(t<=0)continue;
      alive=true;this.ttl.setX(i,Math.max(0,t-dt*.99));
      this.xyz.setXYZ(i,this.xyz.getX(i)+dt*(.4+noise(i,41)-s*t*3),this.xyz.getY(i)+t*dt*1.18,this.xyz.getZ(i)+dt*(c*t*3+noise(i,47)-.5));
    }
    this.mesh.visible=alive;this.xyz.needsUpdate=this.ttl.needsUpdate=true;
  }
  dispose(){this.mesh.geometry.dispose();this.mesh.material.dispose();}
}
