import {
  BufferGeometry, CatmullRomCurve3, DoubleSide, Float32BufferAttribute, Group, Mesh,
  ShaderMaterial, Vector3, type MeshStandardMaterial,
} from "three";
import {EARTH_LIGHT_GLSL,earthUniforms} from "../light";
import {easternHeight} from "./desertHeight";
import {Batch,bright,ellipse,rectangle,skin} from "./landmarkKit";
import {venueSigns} from "./venueKit";

import {DESERT_CAMP,DESERT_TRAIL} from "./desertPlan";
export {DESERT_CAMP,DESERT_TRAIL} from "./desertPlan";

const bark=skin(0x78573a),sand=skin(0xb49b82),rag=skin(0x462f25),white=skin(0xcfb292);
const red=skin(0x984e36),coals=skin(0x423733),nickel=skin(0x8e7147,3);
const yAt=(x:number,z:number)=>easternHeight(x,z);
const P=(x:number,y:number,z:number):[number,number,number]=>[x,y,z];

function camp(b:Batch) {
  const {x,z}=DESERT_CAMP, span=9.6,depth=4.5, centre=yAt(x,z);
  // Woven goat-hair canopies, open side towards the clearing.
  for(const offset of [-7.8,7.8]){
    const zz=z+offset;
    const tension=(u:number,v:number)=>centre+2.38+.66*(1-(u/span)**2)-.32*Math.abs(v/depth);
    const point=(u:number,v:number):[number,number,number]=>P(x+u,tension(u,v),zz+v);
    for(const u of [-span,0,span]){
      for(const v of [-depth,depth]){
        const [px,py,pz]=point(u,v);
        b.beam(P(px,yAt(px,pz)-.12,pz),P(px,py+.12,pz),.077,bark,7);
        const sx=px+Math.sign(u)*1.96,sz=pz+Math.sign(v)*1.62;
        b.beam(P(px,py,pz),P(sx,yAt(sx,sz)+.12,sz),.019,white,4);
        b.beam(P(sx,yAt(sx,sz)-.19,sz),P(sx,yAt(sx,sz)+.20,sz),.034,bark,5);
      }
    }
    for(let i=0;i<12;i++){
      const a=-span+i*span/6,next=a+span/6;
      for(let j=0;j<12;j++){
        const v=-depth+j*depth/6,q=v+depth/6;
        const cloth=j===2||j===9?red:j===4||j===7?white:rag;
        b.face([point(a,v),point(next,v),point(next,q),point(a,q)],cloth,[0,1,0]);
      }
      b.face([point(a,-depth),point(next,-depth),P(x+next,yAt(x+next,zz-depth)+.06,zz-depth),
        P(x+a,yAt(x+a,zz-depth)+.06,zz-depth)],i%4===0?red:rag,[0,0,1]);
    }
    // Low cushions and woven rugs remain level with the sand across the full opening.
    for(let i=0;i<15;i++){
      const px=x-7.4+i*1.02, pz=zz-2.45, y=yAt(px,pz);
      b.box(px,pz,.91,.68,y+.015,y+.32,i%3?red:white);
      b.box(px,pz-.24,.84,.24,y+.32,y+.66,i%3?rag:red);
      b.box(px,pz+1.63,.94,2.63,yAt(px,pz+1.63)+.039,yAt(px,pz+1.63)+.061,i%3?red:rag);
      for(const strip of [.71,1.02,2.43,2.57])b.top(rectangle(px,pz+strip,.91,.077),yAt(px,pz+1.63)+.070,white);
    }
    const tableY=yAt(x,zz);
    b.cylinder(x,zz,.52,.62,tableY,tableY+.41,bark,13);
    b.cylinder(x,zz,.82,.83,tableY+.41,tableY+.49,white,20);
    b.cylinder(x,zz,.13,.176,tableY+.49,tableY+.77,nickel,11);
    b.cylinder(x,zz,.176,.047,tableY+.77,tableY+1.06,nickel,11);
    b.beam(P(x+.1,tableY+.79,zz),P(x+.41,tableY+1.02,zz),.049,nickel,5);
    for(const side of [-1,1])b.cylinder(x+side*.32,zz+.3,.051,.067,tableY+.49,tableY+.59,white,7);
  }
  const fireX=x+7.3,fireZ=z-.5,fy=yAt(fireX,fireZ);
  b.top(ellipse(fireX,fireZ,1.15,1.13,14),fy+.09,coals);
  for(let i=0;i<15;i++){
    const a=i*Math.PI*2/15,px=fireX+1.16*Math.cos(a),pz=fireZ+1.16*Math.sin(a),y=yAt(px,pz);
    b.cylinder(px,pz,.23,.18,y+.01,y+.22+.1*Math.sin(i*2.3),i%2?sand:coals,7);
  }
  for (const a of [-1,.1,1.7])b.box(fireX,fireZ,1.2,.12,fy+.10,fy+.23,bark,a);
}

const trackMaterial=()=>new ShaderMaterial({
  uniforms:{...earthUniforms},transparent:true,side:DoubleSide,depthWrite:false,
  vertexShader:`
    ${EARTH_LIGHT_GLSL}
    varying vec3 wp;varying vec2 coord;
    void main(){
      wp=position;coord=uv;gl_Position=projectionMatrix*viewMatrix*vec4(eBend(wp),1.);
    }`,
  fragmentShader:`
    ${EARTH_LIGHT_GLSL}
    varying vec3 wp;varying vec2 coord;
    void main(){
      float faint=.28+.21*sin(coord.y*.36)+.12*sin(coord.y*.875);
      float tread=.50+.50*sin(coord.y*20.+2.2*abs(coord.x-.5));
      tread=mix(tread,.5,smoothstep(.4,1.75,abs(fwidth(coord.y*20.))));
      float rut=1.-smoothstep(.21,.50,abs(coord.x-.5));
      float d=distance(wp,cameraPosition);
      vec3 n=normalize(cross(dFdx(wp),dFdy(wp)));n*=n.y<0.?-1.:1.;
      vec3 c=eAerial(vec3(.49,.302,.16)*eDiffuse(n,wp,.89),wp);
      gl_FragColor=vec4(c,rut*(.66+.34*tread)*faint*(1.-smoothstep(280.,830.,d)));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

const flagMaterial=()=>new ShaderMaterial({
  uniforms:{...earthUniforms},side:DoubleSide,
  vertexShader:`
    ${EARTH_LIGHT_GLSL}
    attribute vec3 drape;
    varying vec3 wp; varying vec2 fabric;
    void main(){
      wp=position;fabric=uv;
      float fold=.24*sin(eTime*5.3-uv.x*9.+drape.z)+.10*sin(eTime*9.8-uv.x*16.+drape.z);
      wp.xz+=drape.xy*fold*uv.x;
      wp.y+=.048*uv.x*sin(eTime*7.2-drape.z+uv.y*2.);
      gl_Position=projectionMatrix*viewMatrix*vec4(eBend(wp),1.);
    }`,
  fragmentShader:`
    ${EARTH_LIGHT_GLSL}
    varying vec3 wp;varying vec2 fabric;
    void main(){
      vec3 n=normalize(cross(dFdx(wp),dFdy(wp)));
      float light=abs(dot(n,eSunDir));
      float stripe=smoothstep(.23,.29,fabric.y)*(1.-smoothstep(.43,.49,fabric.y));
      vec3 c=mix(vec3(.94,.135,.035),vec3(.90,.78,.53),stripe);
      c*=eAmbient(n)*.52+eSunAt(wp.y)*(.22+.33*light);
      gl_FragColor=vec4(eAerial(c,wp),1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

export function desertTrail(material: MeshStandardMaterial) {
  const group=new Group(),b=new Batch();
  group.name="Marked off-road trail and desert camp";
  const curve=new CatmullRomCurve3(DESERT_TRAIL.map(([x,z])=>new Vector3(x,0,z)),false,"centripetal");
  const length=curve.getLength(), n=Math.ceil(length/1.92);
  const positions:number[]=[],u:number[]=[],idx:number[]=[];
  for(const tire of [-1,1]){
    const start=positions.length/3;
    for(let i=0;i<=n;i++){
      const p=curve.getPointAt(i/n),v=curve.getTangentAt(i/n);
      for(const s of [-1,1]){
        const side=tire*.946+s*.226, x=p.x+v.z*side,z=p.z-v.x*side;
        positions.push(x,yAt(x,z)+.045,z);
        u.push((s+1)*.5,i/n*length);
      }
      const k=start+i*2;
      if(i)idx.push(k-2,k-1,k,k,k-1,k+1);
    }
  }
  const tracks=new BufferGeometry();
  tracks.setAttribute("position",new Float32BufferAttribute(positions,3));tracks.setAttribute("uv",new Float32BufferAttribute(u,2));
  tracks.setIndex(idx);tracks.computeBoundingSphere();
  const road=new Mesh(tracks,trackMaterial());road.name="Compacted wheel ruts";road.renderOrder=2;
  group.add(road);

  const pos:number[]=[],uv:number[]=[],drape:number[]=[],faces:number[]=[];
  const count=Math.ceil(length/71);
  for(let i=0;i<=count;i++){
    const p=curve.getPointAt(i/count), tangent=curve.getTangentAt(i/count), s=i%2===0?1:-1;
    const x=p.x+s*tangent.z*3.6,z=p.z-s*tangent.x*3.6,y=yAt(x,z),height=1.63+(i%4)*.09;
    b.beam(P(x,y-.09,z),P(x,y+height+.06,z),.048,bark,6);
    b.cylinder(x,z,.074,.062,y+height+.04,y+height+.13,bright,7);
    const start=pos.length/3,phase=i*2.39996;
    for(let row=0;row<=4;row++)for(let j=0;j<=8;j++){
      const u=j/8,v=row/4;
      pos.push(x+.74*u,y+height-.53*v-.12*v*u,z-.29*u);
      uv.push(u,v);drape.push(.364,.932,phase);
      if(row&&j){
        const k=start+row*9+j;
        faces.push(k-10,k-9,k,k-10,k,k-1);
      }
    }
  }
  const f=new BufferGeometry();
  f.setAttribute("position",new Float32BufferAttribute(pos,3));f.setAttribute("uv",new Float32BufferAttribute(uv,2));
  f.setAttribute("drape",new Float32BufferAttribute(drape,3));f.setIndex(faces);f.computeBoundingSphere();
  const flags=new Mesh(f,flagMaterial());flags.name="Windblown desert trail markers";group.add(flags);

  const signList=[
    {x:12677,z:1609,en:"Sand camp   ↑",ar:"مخيم الرمال",angle:-1.74},
    {x:12717,z:1634,en:"Desert Trail   →",ar:"المسار الصحراوي",angle:-Math.PI/2},
    {x:13016,z:1860,en:"Dune loop  ↗",ar:"مسار الكثبان",angle:-.7},
    {x:13275,z:2786,en:"Sand Camp  →",ar:"مخيم الرمال",angle:-.95},
  ];
  for(const s of signList){
    const y=yAt(s.x,s.z),dx=Math.cos(s.angle),dz=-Math.sin(s.angle);
    for(const m of [-1,1]){
      const px=s.x+m*1.46*dx,pz=s.z+m*1.46*dz;
      b.beam(P(px,yAt(px,pz)-.07,pz),P(px,y+2.52,pz),.088,bark,6);
    }
    b.box(s.x,s.z,3.55,.105,y+.93,y+2.39,bark,s.angle);
  }
  const signs=venueSigns(signList.map(s=>({...s,x:s.x+.057*Math.sin(s.angle),z:s.z+.057*Math.cos(s.angle),
    y:yAt(s.x,s.z)+1.01,w:3.31,h:1.26,bg:"#634c39"})),"Dune route wayfinding");
  if(signs){
    const mat=signs.mesh.material;
    mat.addEventListener("dispose",()=>mat.map?.dispose());
    group.add(signs.mesh);
  }
  camp(b);
  group.add(b.mesh("Goat-hair tents, cushions and trail fixtures",material));
  return group;
}
