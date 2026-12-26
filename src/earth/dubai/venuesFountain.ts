import {
  AdditiveBlending, BufferGeometry, DoubleSide, Float32BufferAttribute, Group,
  InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Points, ShaderMaterial,
} from "three";
import { EARTH_LIGHT_GLSL, earthUniforms } from "../light";
import { ellipse, skin } from "./landmarkKit";
import { cream, type VenuePlot } from "./venueKit";

const lake = { x:170, z:17, rx:79, rz:101, y:6.25 };
const rings = [[166,-48,9],[178,-16,11],[169,16,13],[180,49,11],[168,78,8]];
const nickel = skin(0x8aabaf,2);
const showLength = 48;

interface Jet {
  x: number;
  z: number;
  heading: number;
  spread: number;
  height: number;
  arc: boolean;
  band: number;
}
function jets(low:boolean) {
  const nozzles: Jet[]=[];
  for(const [i,[x,z,r]] of rings.entries()) {
    const count=low?10:16;
    for(let j=0;j<count;j++){
      const a=j*2*Math.PI/count;
      nozzles.push({x:x+r*Math.cos(a),z:z+r*Math.sin(a),heading:a+Math.PI,spread:r*(1.2+(j%3)*.13),
        height:7.6+(j%4)*1.55,arc:true,band:i});
    }
  }
  const n=low?25:40;
  for(let j=0;j<n;j++) {
    const u=j/(n-1),z=-67+153*u,x=183+10*Math.sin(u*Math.PI*2-.55);
    nozzles.push({x,z,heading:j%2?0:Math.PI,spread:9+j%5,height:7.2+(j%5)*1.29,arc:true,band:5});
  }
  for (let j=0;j<7;j++) {
    const z=-56+j*22.1,x=182+8*Math.sin((j-1)*.83);
    nozzles.push({x,z,heading:.21*j,spread:2.2,height:37+8*Math.sin(j*.65),arc:false,band:6});
  }
  return nozzles;
}

const choreo=/* glsl */`
uniform float showTime;
float rise(float t,float a,float b,float c,float d) {
  return smoothstep(a,b,t)*(1.-smoothstep(c,d,t));
}
vec2 jetPower(vec4 source, vec4 nozzle){
  float t=showTime, phase=nozzle.w, group=nozzle.z;
  float line=(source.y+67.)/153.;
  float ring=sin(phase*6.283+group*.91);
  float intro=rise(t,0.,2.2,10.5,12.4);
  float circles=rise(t,9.4,12.,23.,25.5);
  float fans=rise(t,22.5,25.,35.8,37.4);
  float finale=rise(t,34.7,36.9,44.1,47.8);
  float beat=.54+.46*sin(t*2.8-11.*line+phase*.3);
  float roundPulse=.48+.52*sin(t*2.35-group*.79+ring*.77);
  float crossPulse=.52+.48*sin(t*3.5+line*18.+phase*5.);
  float highPulse=.60+.40*sin(t*2.7-line*10.);
  float amount=.045+intro*(.22+.63*pow(beat,1.62))+
    circles*(.22+.69*pow(roundPulse,1.35))+
    fans*(.14+.75*pow(crossPulse,1.72))+
    finale*(.49+.45*highPulse);
  if(group>5.5)amount=.002+circles*pow(beat,3.)*.22+fans*.37*pow(crossPulse,3.)+finale*(.68+.31*highPulse);
  float spill=.70+.3*sin(t*2.12+6.*phase+line*3.5);
  return vec2(clamp(amount,0.,1.),spill);
}
vec3 streamPoint(vec4 source,vec4 nozzle,vec2 power,float u){
  float arc=nozzle.y,angle=source.z+.18*sin(showTime*1.1+nozzle.w*6.28);
  vec2 heading=vec2(cos(angle),sin(angle)),joint=source.xy+heading*source.w*power.x*power.y*u;
  float y=6.28+nozzle.x*power.x*mix(u,4.04*u*(1.-u),arc);
  joint+=vec2(.18,.44)*u*u*power.x*sin(3.1*u+nozzle.w*6.28+showTime*.43);
  return vec3(joint.x,y,joint.y);
}
`;

function waterSurface() {
  const position:number[]=[lake.x,lake.y,lake.z],index:number[]=[];
  const edge=80,tiles=6;
  for(let row=1;row<=tiles;row++){
    for(const [x,z] of ellipse(lake.x,lake.z,lake.rx*row/tiles,lake.rz*row/tiles,edge))position.push(x,lake.y,z);
    for(let i=0;i<edge;i++){
      const a=1+(row-1)*edge+i,b=1+(row-1)*edge+(i+1)%edge;
      if(row===1)index.push(0,b,a);
      else index.push(a-edge,b,a,b-edge,b,a-edge);
    }
  }
  const g=new BufferGeometry();
  g.setAttribute("position",new Float32BufferAttribute(position,3));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

export function buildFountain(plot:VenuePlot,low:boolean) {
  const {x,z,rx,rz,y}=lake;
  const group=new Group(), b=plot.shell,d=plot.detail;
  group.name="Burj Lake water show";
  b.top(ellipse(x,z,rx+10,rz+10,80),plot.floor,cream);
  for(let n=0;n<3;n++) d.ring(x,z,rx+9.2-n*1.4,rz+9.2-n*1.4,.044,plot.floor+.004+n*.001,skin(0xb39978),80);
  const rim=ellipse(x,z,rx+.34,rz+.34,80);
  for(let i=0;i<rim.length;i++) {
    const a=rim[i],c=rim[(i+1)%rim.length];
    b.strip(a,c,.37,y+.055,cream);
    plot.rail(a,c,y+.056);
  }
  for (const [px,pz,r] of rings) d.ring(px,pz,r+.25,r+.25,.168,y+.022,nickel,32);
  for(const [px,pz,angle] of [[162,-87,0],[251,9,Math.PI/2],[220,97,.3],[110,89,-.6]])plot.bench(px,pz,angle);

  const showTime={value:0},pixelScale={value:850};
  const uniforms={...earthUniforms,showTime,pixelScale};
  const water=new Mesh(waterSurface(),new ShaderMaterial({
    uniforms,
    side:DoubleSide,
    vertexShader:`
      ${EARTH_LIGHT_GLSL}
      varying vec3 wp;
      void main(){
        wp=position;
        gl_Position=projectionMatrix*viewMatrix*vec4(eBend(wp),1.);
      }
    `,
    fragmentShader:`
      ${EARTH_LIGHT_GLSL}
      ${choreo}
      varying vec3 wp;
      float splash(vec2 centre,float radius){
        float d=abs(distance(centre,wp.xz)-radius);
        float p=sin(d*6.54-eTime*5.32)*sin(wp.x*1.4+eTime*.67);
        return (.59+.41*p)*exp(-d*.71);
      }
      void main(){
        vec3 v=normalize(cameraPosition-wp);
        float f=(1.-smoothstep(.47,2.5,fwidth(wp.x+wp.z)));
        float ripple=sin(wp.x*1.19+wp.z*.74-eTime*2.91)+sin(wp.x*.43-wp.z*1.23+eTime*2.33);
        float sw=sin(wp.x*.27+wp.z*.42+eTime*1.42), su=sin(wp.x*.52-wp.z*.31-eTime*1.8);
        vec3 n=normalize(vec3(.026*sw+.021*ripple*f,1.,.031*su+.013*ripple*f));
        vec3 r=reflect(-v,n);
        float edge=length((wp.xz-vec2(170.,17.))/vec2(79.,101.));
        vec3 bottom=mix(vec3(.017,.29,.31),vec3(.090,.41,.41),smoothstep(.80,1.,edge));
        bottom*=.86+.14*sw+.036*ripple*f;
        vec3 sky=eSky(normalize(vec3(r.x,max(.01,r.y),r.z)));
        vec3 c=mix(bottom,sky,.10+.76*pow(1.-abs(dot(n,v)),3.7));
        c+=vec3(1.5,1.25,.86)*pow(max(0.,dot(r,eSunDir)),226.)*.47;
        float foam=${rings.map(([a,b,r])=>`splash(vec2(${a}.,${b}.),${r}.)`).join("+")};
        c+=vec3(.31,.41,.42)*foam*(.29+.32*sin(showTime*.73))*f;
        for(int i=0;i<7;i++) {
          float n=float(i), z=-56.+22.1*n, x=182.+8.*sin((n-1.)*.83);
          vec2 toJet=vec2(x,z)-wp.xz;
          float lengthAlong=dot(toJet,r.xz)/max(.006,dot(r.xz,r.xz));
          float off=length(toJet-r.xz*lengthAlong);
          vec2 p=jetPower(vec4(x,z,0.,1.),vec4(38.,0.,6.,n*.13));
          float h=r.y*lengthAlong;
          float tower=exp(-off*off*1.02)*smoothstep(0.,2.,h)*(1.-smoothstep(21.*p.x,38.*p.x+.1,h));
          c+=vec3(.22,.54,.55)*tower*(.61+.39*sw);
        }
        gl_FragColor=vec4(eAerial(c,wp),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }));
  water.name="Burj Lake animated water";
  group.add(water);

  const all=jets(low),source:number[]=[],pulse:number[]=[];
  for(const [i,n] of all.entries()){
    source.push(n.x,n.z,n.heading,n.spread);
    pulse.push(n.height,Number(n.arc),n.band,(i*.61803399)%1);
    d.cylinder(n.x,n.z,.14,.155,y+.015,y+.068,nickel,7);
  }
  const geometry=new InstancedBufferGeometry(), position:number[]=[], index:number[]=[];
  const sides=low?4:6,steps=low?14:24;
  for(let k=0;k<=steps;k++)for(let j=0;j<sides;j++) {
    const a=j*2*Math.PI/sides;
    position.push(Math.cos(a),k/steps,Math.sin(a));
    if(k) {
      const i=k*sides+j,j1=k*sides+(j+1)%sides;
      index.push(i-sides,j1-sides,i,i,j1-sides,j1);
    }
  }
  geometry.setAttribute("position",new Float32BufferAttribute(position,3));
  geometry.setAttribute("source",new InstancedBufferAttribute(new Float32Array(source),4));
  geometry.setAttribute("nozzle",new InstancedBufferAttribute(new Float32Array(pulse),4));
  geometry.setIndex(index);
  geometry.instanceCount=all.length;
  const streams=new Mesh(geometry,new ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,side:DoubleSide,
    vertexShader:`
      ${EARTH_LIGHT_GLSL}
      ${choreo}
      attribute vec4 source;
      attribute vec4 nozzle;
      varying vec3 wp;
      varying vec3 norm;
      varying vec3 flow;
      void main(){
        vec2 power=jetPower(source,nozzle);
        float u=position.y, arc=nozzle.y;
        vec3 p=streamPoint(source,nozzle,power,u);
        vec3 tangent=normalize(streamPoint(source,nozzle,power,u+.006)-streamPoint(source,nozzle,power,u-.006));
        vec3 a=normalize(cross(tangent,vec3(.35,0.,1.)));
        vec3 b=cross(a,tangent);
        norm=a*position.x+b*position.z;
        float width=mix(.12,.27,1.-arc)*mix(.53,1.,power.x);
        width*=.72+.42*sin(u*21.-showTime*14.+nozzle.w*9.);
        width*=.77+.47*u;
        wp=p+norm*width;
        flow=vec3(u,power.x,arc);
        gl_Position=projectionMatrix*viewMatrix*vec4(eBend(wp),1.);
      }
    `,
    fragmentShader:`
      ${EARTH_LIGHT_GLSL}
      varying vec3 wp;
      varying vec3 norm;
      varying vec3 flow;
      void main(){
        vec3 n=normalize(norm),V=normalize(cameraPosition-wp);
        float shade=.59+.41*abs(dot(n,eSunDir)), fringe=pow(1.-abs(dot(n,V)),1.6);
        float spark=sin(wp.y*14.+wp.x*3.4+wp.z*5.-eTime*17.);
        float end=mix(1.-smoothstep(.72,1.,flow.x),1.-.42*smoothstep(.91,1.,flow.x),flow.z);
        float opacity=(.55+.37*fringe)*end*smoothstep(.008,.12,flow.y);
        vec3 c=mix(vec3(.29,.78,.85),vec3(.91,1.03,1.06),.36+.47*shade+.08*spark);
        gl_FragColor=vec4(eAerial(c,wp),opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }));
  streams.name="Choreographed fountain jets";
  streams.frustumCulled=false;
  streams.renderOrder=5;
  group.add(streams);

  const mistPos:number[]=[],mistSource:number[]=[],mistPulse:number[]=[];
  const amount=low?11:23;
  for(let i=0;i<all.length;i++)for(let j=0;j<amount;j++) {
    mistPos.push((j*.618)%1,(i*1.731+j*.071)%1,((i+j)*.427)%1);
    for(let k=0;k<4;k++){
      mistSource.push(source[i*4+k]);
      mistPulse.push(pulse[i*4+k]);
    }
  }
  const points=new BufferGeometry();
  points.setAttribute("position",new Float32BufferAttribute(mistPos,3));
  points.setAttribute("source",new Float32BufferAttribute(mistSource,4));
  points.setAttribute("nozzle",new Float32BufferAttribute(mistPulse,4));
  const mist=new Points(points,new ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,blending:AdditiveBlending,
    vertexShader:`
      ${EARTH_LIGHT_GLSL}
      ${choreo}
      uniform float pixelScale;
      attribute vec4 source;
      attribute vec4 nozzle;
      varying float alpha;
      varying vec3 wp;
      void main(){
        vec2 p=jetPower(source,nozzle);
        float age=fract(position.x+showTime*(.55+.42*position.y));
        float a=6.283*position.z, r=age*age*(.12+.56*position.y);
        float u=mix(min(age*1.85,1.),age,nozzle.y);
        wp=streamPoint(source,nozzle,p,u);
        wp.xz+=vec2(cos(a),sin(a))*r*(.75+p.x);
        wp.y+=mix(-pow(max(age-.54,0.),2.)*nozzle.x*p.x*2.2,.28*sin(position.y*18.+age*3.),nozzle.y);
        alpha=(1.-age)*smoothstep(.14,.35,p.x)*smoothstep(6.28,7.,wp.y)*(.27+.23*position.y);
        gl_Position=projectionMatrix*viewMatrix*vec4(eBend(wp),1.);
        gl_PointSize=clamp((.10+.38*r)*pixelScale/max(1.,gl_Position.w),1.,12.);
      }
    `,
    fragmentShader:`
      ${EARTH_LIGHT_GLSL}
      varying float alpha;
      varying vec3 wp;
      void main(){
        float d=length(gl_PointCoord-.5);
        float a=(1.-smoothstep(.10,.50,d))*alpha;
        gl_FragColor=vec4(eAerialAdd(vec3(.72,.91,1.),wp),a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }));
  mist.name="Fountain mist and spray";
  mist.frustumCulled=false;
  mist.renderOrder=6;
  group.add(mist);

  let start:number|undefined,last=0;
  for (const a of [{x:171,z:-86},{x:254,z:11},{x:161,z:122}]) plot.actions.push({
    ...a, reach:4, label:"Start the fountain show",
    use(){start=last;showTime.value=0;return "The Burj Lake fountain show is starting.";},
  });
  plot.routes.push(
    [{x:143,z:-90},{x:150,z:-86},{x:167,z:-86,wait:8,face:-Math.PI/2,pose:1}],
    [{x:177,z:-87,wait:14,face:-Math.PI/2,pose:5}],
    [{x:248,z:-36},{x:255,z:-11},{x:255,z:13,wait:5,face:Math.PI,pose:3},{x:254,z:35}],
    [{x:180,z:123,wait:9,face:Math.PI/2,pose:1}],
  );
  return {
    group,
    update(time:number,height:number,fov:number,near:boolean){
      last=time;
      showTime.value=((time-(start??0))%showLength+showLength)%showLength;
      pixelScale.value=height/(2*Math.tan(fov*Math.PI/360));
      streams.visible=near;
      mist.visible=near;
    },
    dispose(){
      water.geometry.dispose();water.material.dispose();
      streams.geometry.dispose();streams.material.dispose();
      mist.geometry.dispose();mist.material.dispose();
    },
  };
}
