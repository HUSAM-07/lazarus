import { BufferAttribute, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial } from "three";
import { earthUniforms } from "../light";
import { createLamps, type Lamp } from "./lamps";
import { SPECS } from "./jets";
import type { AirlineJet } from "./operations";
import { Y } from "./plan";
import { CLIP_GLSL } from "./shade.glsl";

/** All navigation lights are one points draw; three small moving contact shadows share a second draw. */
export function aircraftEffects(jets: readonly AirlineJet[], uPx: {value: number}) {
  const object = new Group();
  const lamps: Lamp[] = [], points: {x:number; y:number; z:number}[] = [];
  for (const [i,j] of jets.entries()) {
    const s = SPECS[j.kind], tip = s.span * .5;
    for (const side of [-1,1,0]) {
      lamps.push({x:0,y:0,z:0, c: side === 0 ? [9,.5,.25] : side > 0 ? [.3,6,1.6] : [7,.4,.2], size: side ? 1 : 1.6, type: side ? 0 : 1, phase: i*.34});
      points.push(side ? {x:-s.wing.x-tip*s.wing.sweep,y:s.axis+s.wing.y+tip*s.wing.rise+.5,z:tip*side} :
        {x:-s.length*.44,y:s.axis+s.r+.2,z:0});
    }
  }
  const lights = createLamps(lamps, uPx), positions = lights.geometry.getAttribute("position") as BufferAttribute;
  positions.setUsage(DynamicDrawUsage); lights.frustumCulled = false;
  const g = new InstancedBufferGeometry();
  g.setAttribute("position",new BufferAttribute(new Float32Array([-1,0,-1, 1,0,-1, 1,0,1, -1,0,1]),3));
  g.setIndex([0,2,1,0,3,2]);
  const at = new InstancedBufferAttribute(new Float32Array(jets.length*4),4).setUsage(DynamicDrawUsage);
  const sizes = new InstancedBufferAttribute(new Float32Array(jets.length*3),3).setUsage(DynamicDrawUsage);
  g.setAttribute("aAt",at); g.setAttribute("aSize",sizes); g.instanceCount = jets.length;
  const material = new ShaderMaterial({uniforms:earthUniforms,transparent:true,depthWrite:false, vertexShader: /* glsl */`
    ${CLIP_GLSL}
    attribute vec4 aAt;
    attribute vec3 aSize;
    uniform vec3 eSunDir;
    varying vec2 vUv;
    varying float vFade;
    void main(){
      vUv = position.xz;
      vFade = 1.0 - smoothstep(2.0, 85.0, aSize.z);
      vec2 local = vUv * aSize.xy * .57;
      vec2 ground = aAt.xy + mat2(aAt.z,-aAt.w,aAt.w,aAt.z)*local - eSunDir.xz * (aSize.z+3.0)/max(.15,eSunDir.y);
      gl_Position = fieldClip(vec3(ground.x,${Y+.06},ground.y),.00012);
    }`,fragmentShader: /* glsl */`
    varying vec2 vUv;
    varying float vFade;
    void main(){
      float hull = length(vUv * vec2(1.05,5.4));
      float wing = length(vec2((vUv.x+.36*abs(vUv.y))*5.6,vUv.y*1.1));
      float tail = length((vUv-vec2(-.69,0.0))*vec2(11.0,3.4));
      float shade = 1.0-smoothstep(.55,1.05,min(hull,min(wing,tail)));
      gl_FragColor=vec4(.025,.03,.035,.33*shade*vFade);
    }`});
  const shadows = new Mesh(g,material);
  shadows.name = "airliner ground shadows"; shadows.frustumCulled = false; shadows.renderOrder = 1.9;
  object.add(shadows,lights);
  const v = {x:0,y:0,z:0};
  function update(cam: {x:number;y:number;z:number}) {
    let lit = false, shade = false;
    for (let i=0; i<jets.length; i++) {
      const j=jets[i], s=SPECS[j.kind], distance=(j.x-cam.x)**2+(j.y-cam.y)**2+(j.z-cam.z)**2;
      lit ||= distance < 15000**2;
      shade ||= j.y-Y<85 && distance < 2300**2;
      for(let k=0;k<3;k++) {
        const n=i*3+k, p=points[n];
        j.point(p.x,p.y,p.z,v);
        positions.setXYZ(n,v.x,v.y,v.z);
      }
      j.point(-s.length*.5,0,0,v);
      at.setXYZW(i,v.x,v.z,Math.cos(j.angle),Math.sin(j.angle));
      sizes.setXYZ(i,s.length,s.span,Math.max(0,v.y-Y));
    }
    lights.visible = lit; shadows.visible = shade;
    if(lit) positions.needsUpdate=true;
    if(shade) at.needsUpdate=sizes.needsUpdate=true;
  }
  function dispose() { lights.geometry.dispose(); (lights.material as ShaderMaterial).dispose(); g.dispose(); material.dispose(); }
  return {object,update,dispose};
}
