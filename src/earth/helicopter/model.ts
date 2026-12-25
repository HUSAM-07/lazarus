import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Euler, Group,
  Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, Quaternion, ShaderMaterial,
  SRGBColorSpace, Vector3, type Material, type QuaternionLike,
} from "three";
import { withHangarLight } from "../airport/indoor";
import { EARTH_CURVE_GLSL, earthUniforms, withEarthLight } from "../light";
import { HANGAR } from "../layout";
import { HELICOPTER_DIMENSIONS as D, HELICOPTER_SITE as site } from "./site";

type Pt = [number, number, number];
/** One opaque batch per moving assembly. Geometry generators run once, in local metres. */
class Skin {
  private p: number[] = [];
  private n: number[] = [];
  private c: number[] = [];
  private tint = new Color();
  vertex(p: Pt, n: Pt, color: number) {
    this.tint.setHex(color);
    this.p.push(...p); this.n.push(...n); this.c.push(this.tint.r, this.tint.g, this.tint.b);
  }
  quad(a: Pt, b: Pt, c: Pt, d: Pt, color: number) {
    const normal = new Vector3(...b).sub(new Vector3(...a)).cross(new Vector3(...d).sub(new Vector3(...a))).normalize().toArray() as Pt;
    for (const v of [a,b,d,b,c,d]) this.vertex(v,normal,color);
  }
  add(g: BufferGeometry, color: number, matrix: Matrix4) {
    g.applyMatrix4(matrix);
    const pos = g.getAttribute("position"), norm = g.getAttribute("normal"), ix = g.index;
    for (let i = 0; i < (ix?.count ?? pos.count); i++) {
      const j = ix ? ix.getX(i) : i;
      this.vertex([pos.getX(j),pos.getY(j),pos.getZ(j)], [norm.getX(j),norm.getY(j),norm.getZ(j)], color);
    }
    g.dispose();
  }
  box(p: Pt, size: Pt, color: number, pitch = 0) {
    this.add(new BoxGeometry(...size),color,new Matrix4().makeRotationX(pitch).setPosition(...p));
  }
  rod(a: Pt, b: Pt, radius: number, color: number, tip = radius, sides = 10) {
    const start = new Vector3(...a), end = new Vector3(...b), dir = end.clone().sub(start);
    const g = new CylinderGeometry(tip,radius,dir.length(),sides);
    const rot = new Quaternion().setFromUnitVectors(new Vector3(0,1,0),dir.normalize());
    this.add(g,color,new Matrix4().makeRotationFromQuaternion(rot).setPosition(start.lerp(end,.5)));
  }
  mesh(material: Material, name: string) {
    const g = new BufferGeometry();
    g.setAttribute("position",new BufferAttribute(new Float32Array(this.p),3));
    g.setAttribute("normal",new BufferAttribute(new Float32Array(this.n),3));
    g.setAttribute("color",new BufferAttribute(new Float32Array(this.c),3));
    g.computeBoundingSphere();
    const mesh = new Mesh(g,material);
    mesh.name = name;
    return mesh;
  }
}

const WHITE=0xe9e4d6, TEAL=0x16736e, INK=0x172d39, GOLD=0xf4a63c, FRAME=0x353e42, STEEL=0x8c9899, RUBBER=0x242729;
type Station = [z: number, width: number, floor: number, crown: number];
type Surface = (z: number, height: number, lateral: number) => [Skin,number];

/** Longitudinal fairing sections with a rounded rectangular cross section and smoothly interpolated normals. */
function shell(stations: Station[], surface: Surface, slices = 36) {
  const power = (v: number, n: number) => Math.sign(v) * Math.pow(Math.abs(v),n);
  const point = (i: number, a: number): Pt => {
    const [z,w,lo,hi] = stations[i];
    return [w*power(Math.cos(a),.79), (lo+hi+(hi-lo)*power(Math.sin(a),.79))*.5, z];
  };
  const normal = (i: number,a: number): Pt => {
    const arc = new Vector3(...point(i,a+.002)).sub(new Vector3(...point(i,a-.002)));
    const spine = new Vector3(...point(Math.min(stations.length-1,i+1),a)).sub(new Vector3(...point(Math.max(0,i-1),a)));
    return arc.cross(spine).normalize().toArray() as Pt;
  };
  for (let i=0;i<stations.length-1;i++) for (let k=0;k<slices;k++) {
    const a=k*2*Math.PI/slices, b=(k+1)*2*Math.PI/slices;
    const z=(stations[i][0]+stations[i+1][0])*.5, angle=(a+b)*.5;
    const [batch,color]=surface(z,Math.sin(angle),Math.abs(Math.cos(angle)));
    for (const [ring,t] of [[i,a],[i,b],[i+1,a],[i,b],[i+1,b],[i+1,a]]) batch.vertex(point(ring,t),normal(ring,t),color);
  }
}

/** Pilot-side windscreen and cabin windows are real openings in the opaque shell. */
function cabin(body: Skin, glass: Skin, detail: Skin) {
  const stations: Station[] = [
    [-D.nose,.04,1.08,1.14],[-3.25,.36,.90,1.37],[-3.06,.61,.78,1.57],[-2.94,.69,.72,1.66],
    [-2.56,.90,.61,1.94],[-2.15,1.04,.56,2.23],[-1.68,1.12,.53,2.48],[-1.60,1.13,.53,2.50],
    [-1.46,1.15,.53,2.53],[-.48,D.halfWidth,.53,2.55],[-.38,D.halfWidth,.53,2.55],
    [-.20,D.halfWidth,.53,2.55],[.76,1.16,.55,2.52],[.86,1.15,.56,2.51],[1.59,1.03,.63,2.43],
    [1.68,1.01,.65,2.42],[1.97,.91,.75,2.35],[2.38,.66,1.02,2.25],[2.78,.35,1.34,2.15],[3.02,.13,1.58,2.05],
  ];
  shell(stations,(z,h) => {
    const windshield = z < -1.63 && z > -3 && h > .02;
    const cabinGlass = z >= -1.63 && z < 1.60 && (z < -.48 || z > -.38 && z < .76 || z > .86) && h > -.06 && h < .88;
    if (windshield || cabinGlass) return [glass,0xadc8cd];
    if (h < -.62) return [body,INK];
    if (h < -.48) return [body,GOLD];
    if (h < -.04) return [body,TEAL];
    return [body,WHITE];
  },48);
  // A folded aluminium mullion follows the windscreen crown, just 32 mm across.
  for(let i=3;i<7;i++) {
    const [z,, ,top]=stations[i], [next,, ,crown]=stations[i+1];
    detail.rod([0,top,z],[0,crown,next],.016,FRAME);
  }
  // Door frames, latches, recessed running boards, cross-tube and cabin seats.
  for (const side of [-1,1]) {
    for (const z of [-.42,1.18]) {
      detail.box([side*1.171,1.39,z],[.048,.06,.21],FRAME);
      detail.box([side*1.197,1.40,z],[.022,.027,.15],STEEL);
    }
    body.rod([side*1.20,.49,-1.74],[side*1.20,.49,1.47],.07,FRAME);
    for (const z of [-1.44,1.18]) body.rod([side*.89,.68,z],[side*1.20,.49,z],.042,STEEL);
    for (const z of [-1.03,.57]) {
      detail.box([side*.52,1.08,z],[.74,.16,.72],0x685447);
      detail.box([side*.52,1.48,z+.30],[.72,.78,.17],0x4c4743,-.10);
      detail.box([side*.52,1.98,z+.36],[.39,.24,.14],0x595049);
      detail.rod([side*.82,1.82,z+.20],[side*.28,1.15,z+.18],.025,0x222b2f);
    }
  }
  body.box([0,.89,-.32],[1.94,.13,3.28],FRAME);
  detail.box([0,1.49,-2.22],[1.58,.52,.33],FRAME,-.12);
  detail.box([0,1.77,-2.22],[1.62,.045,.40],0x232a2d,-.05);
  detail.box([0,1.05,-.99],[.27,.38,.94],FRAME);
  for (const side of [-1,1]) {
    detail.rod([side*.52,1.05,-1.55],[side*.52,1.38,-1.37],.027,FRAME);
    detail.rod([side*.52,1.38,-1.37],[side*.52,1.44,-1.42],.044,RUBBER);
    detail.rod([side*.20,1.02,-1.19],[side*.19,1.23,-.87],.028,RUBBER);
    for (const x of [.37,.67]) detail.box([side*x,1.05,-1.80],[.14,.055,.09],STEEL,-.24);
  }
  for (let i=0;i<7;i++) detail.rod([-.66+i*.22,1.29,-2.024],[-.66+i*.22,1.29,-1.998],.022,0x80878b);
}

/** Swept structural foils: skins and edge faces, roots and tips have independent profiles. */
function foil(s: Skin, root: Pt[], tip: Pt[], color: number, edge=color) {
  s.quad(root[3],root[2],root[1],root[0],color);
  s.quad(tip[0],tip[1],tip[2],tip[3],color);
  for (let i=0;i<4;i++) s.quad(root[i],root[(i+1)%4],tip[(i+1)%4],tip[i], i===0?edge:color);
}
function tailAndEngines(body: Skin, detail: Skin) {
  shell([[2.20,.62,1.17,2.32],[2.85,.49,1.42,2.36],[3.48,.37,1.62,2.39],[4.65,.25,1.94,2.49],[5.84,.17,2.23,2.61],[6.77,.115,2.49,2.73],[7.03,.08,2.62,2.76]],
    (_z,h)=>[body,h<-.35?TEAL:WHITE],24);
  const fin=(y:number,z:number,length:number,w:number):Pt[]=>[[-w,y,z],[w,y,z],[w*.25,y,z+length],[-w*.25,y,z+length]];
  foil(body,fin(2.34,5.77,1.04,.16),fin(3.73,6.86,.48,.066),TEAL,WHITE);
  foil(body,fin(3.73,6.86,.48,.066),fin(3.95,6.95,.40,.052),GOLD);
  foil(body,fin(2.48,6.54,.48,.09),fin(1.64,6.78,.30,.048),INK);
  for (const side of [-1,1]) {
    const wing=(x:number,y:number,z:number,chord:number,h:number):Pt[]=>[[x,y,z],[x,y+h,z+.15*chord],[x,y,z+chord],[x,y-h*.48,z+.30*chord]];
    foil(body,wing(side*.12,2.30,4.88,.83,.075),wing(side*1.68,2.41,5.42,.31,.034),WHITE,INK);
    // Twin overhead turbine housings with a recessed intake and metal jetpipe.
    const x=side*.53;
    const housing = new Skin();
    shell([[-.67,.03,2.49,2.56],[-.48,.25,2.41,2.77],[-.22,.31,2.40,2.93],[.86,.32,2.37,2.96],[1.36,.26,2.38,2.83],[1.65,.16,2.40,2.71]],()=>[housing,INK],20);
    const fairing = housing.mesh(new MeshBasicMaterial(),"engine mould");
    body.add(fairing.geometry,INK,new Matrix4().makeTranslation(x,0,0)); fairing.material.dispose();
    detail.rod([x,2.69,1.27],[x,2.69,1.85],.19,STEEL,.21,20);
    detail.rod([x,2.69,1.849],[x,2.69,1.86],.17,0x151b1c,.17,20);
    for (let z=-.30;z<.31;z+=.085) detail.rod([x+side*.24,2.68,z],[x+side*.17,2.84,z+.045],.022,STEEL);
  }
  body.rod([0,2.40,.05],[0,3.02,.05],.29,FRAME,.25,18);
  body.rod([0,3.0,.05],[0,3.57,.05],.088,STEEL);
  detail.rod([0,3.12,.05],[0,3.21,.05],.23,STEEL,.23,18);
  for (let i=0;i<4;i++) {
    const a=i*Math.PI/2;
    detail.rod([.19*Math.cos(a),3.16,.05+.19*Math.sin(a)],[.27*Math.cos(a+.22),3.54,.05+.27*Math.sin(a+.22)],.025,STEEL);
  }
  body.rod([0,2.48,-.82],[0,2.97,-1.14],.022,FRAME,.006);
  body.rod([0,2.40,1.42],[0,2.87,1.79],.025,FRAME,.008);
  body.rod([-.10,3.05,6.35],[.38,3.05,6.35],.105,STEEL);
}

function mainBlades() {
  const s=new Skin();
  for(let i=0;i<4;i++) {
    const a=i*Math.PI/2, c=Math.cos(a), k=Math.sin(a);
    const at=(r:number,y:number,t:number):Pt=>[r*c-t*k,y,r*k+t*c];
    const section=(r:number,y:number,w:number,sweep:number):Pt[]=>[
      at(r,y+.013,sweep-w*.38),at(r,y+.045,sweep-w*.11),at(r,y-.01,sweep+w*.62),at(r,y-.026,sweep)];
    s.rod(at(.05,0,0),at(.65,0,0),.075,STEEL,.046);
    const root=section(.49,0,.15,0), cuff=section(.96,.015,.31,0), blade=section(5.84,.11,.26,.03), tip=section(D.radius,.12,.22,.12);
    foil(s,root,cuff,STEEL); foil(s,cuff,blade,0x323a3d,0x737973); foil(s,blade,tip,GOLD);
  }
  s.rod([0,-.09,0],[0,.07,0],.19,STEEL,.135);
  return s;
}
function tailBlades() {
  const s=new Skin();
  for(let i=0;i<4;i++) {
    const a=i*Math.PI/2, c=Math.cos(a), k=Math.sin(a);
    const p=(r:number,t:number):Pt=>[0,r*c-t*k,r*k+t*c];
    s.quad(p(.08,-.045),p(.85,-.075),p(.84,.07),p(.08,.045),INK);
    s.quad(p(.85,-.075),p(1.0,-.06),p(.99,.068),p(.84,.07),WHITE);
  }
  s.rod([-.06,0,0],[.12,0,0],.10,STEEL,.066);
  return s;
}

function wheels(body: Skin, material: Material) {
  const wheels: Mesh[] = [];
  for (const [x,z,r] of [[0,-2.22,.24],[-D.wheelTrack,.87,.31],[D.wheelTrack,.87,.31]]) {
    const axle: Pt=[x,r,z];
    body.rod([x*.68,.99,z+.17],axle,.065,STEEL);
    body.rod([x*.85,.80,z-.41],axle,.043,FRAME);
    const hub=new Skin(), half=x===0?.085:.12;
    hub.rod([-half,0,0],[half,0,0],r,RUBBER,r,24);
    for(const side of [-1,1]) {
      hub.rod([side*half,0,0],[side*(half+.018),0,0],r*.63,STEEL,r*.60,20);
      hub.rod([side*(half+.018),0,0],[side*(half+.035),0,0],r*.31,FRAME,r*.28,14);
      for(let i=0;i<5;i++) {
        const a=i*2*Math.PI/5, y=r*.42*Math.cos(a), zz=r*.42*Math.sin(a);
        hub.rod([side*(half+.016),y,zz],[side*(half+.025),y,zz],.019,FRAME);
      }
    }
    const wheel=hub.mesh(material,"H4 taxi wheel");
    wheel.position.set(...axle); wheels.push(wheel);
  }
  return wheels;
}

function dashboard() {
  const canvas=document.createElement("canvas");
  canvas.width=512; canvas.height=128;
  const g=canvas.getContext("2d")!, texture=new CanvasTexture(canvas);
  texture.colorSpace=SRGBColorSpace;
  const panel=new Mesh(new PlaneGeometry(1.42,.36),new MeshBasicMaterial({map:texture,toneMapped:false}));
  panel.name="H4 flight instruments"; panel.position.set(0,1.53,-2.031); panel.rotation.x=-.12;
  const euler=new Euler(0,0,0,"YXZ"), q=new Quaternion();
  function draw(pose: HelicopterVisualPose) {
    euler.setFromQuaternion(q.copy(pose.quaternion),"YXZ");
    g.fillStyle="#172124";g.fillRect(0,0,512,128);
    g.fillStyle="#0b171a";g.fillRect(5,5,246,118);g.fillRect(258,5,249,118);
    // The primary flight display is directly ahead of the right-hand pilot.
    g.save();g.translate(254,0);
    g.save();g.beginPath();g.rect(56,12,137,87);g.clip();
    g.translate(124,58+euler.x*130);g.rotate(-euler.z);
    g.fillStyle="#34788a";g.fillRect(-210,-210,420,210);
    g.fillStyle="#674f36";g.fillRect(-210,0,420,210);
    g.strokeStyle="#e9e8ce";g.lineWidth=2;g.beginPath();g.moveTo(-190,0);g.lineTo(190,0);g.stroke();
    for(let h=-3;h<=3;h++) if(h) g.fillRect(-12, h*13,24,1);
    g.restore();
    g.fillStyle="#ffd552";g.fillRect(98,58,18,3);g.fillRect(132,58,18,3);g.fillRect(122,59,5,3);
    g.font="bold 13px monospace"; g.fillStyle="#c9e0df";
    g.fillText("KTS",12,32);g.fillText("FT",210,32);
    g.fillText(String(Math.round(Math.abs(pose.groundSpeed)*1.94384)),12,60);
    g.fillText(String(Math.round(pose.y*3.28084)),199,60);
    const hdg=(360+Math.round(-euler.y*180/Math.PI))%360;
    g.fillText("HDG "+String(hdg).padStart(3,"0")+"°",80,118);
    g.restore();
    g.save();g.translate(-253,0);
    g.fillStyle="#6cd4ba";g.font="bold 11px monospace";g.fillText("SABLE  /  H4",270,20);
    g.fillStyle="#d3dfdd";g.fillText("MAIN ROTOR",270,48);
    g.fillText("NR  "+Math.round(pose.rpm*100)+"%",270,78);
    g.fillStyle="#344842";g.fillRect(341,66,149,13);
    g.fillStyle=pose.rpm>.88?"#6cd4ba":"#d9a648";g.fillRect(341,66,Math.round(149*pose.rpm),13);
    g.fillStyle="#99adac";g.fillText("H4   /   N41SB",270,111);
    g.restore();
    texture.needsUpdate=true;
  }
  return {panel,texture,draw};
}

function registration() {
  const canvas=document.createElement("canvas");canvas.width=512;canvas.height=128;
  const g=canvas.getContext("2d")!;
  g.fillStyle="#20353b";g.font="bold 75px Arial,sans-serif";g.textAlign="center";g.fillText("N41SB",256,80);
  g.font="bold 22px Arial,sans-serif";g.fillText("SABLE    /    H4",256,110);
  const texture=new CanvasTexture(canvas);texture.colorSpace=SRGBColorSpace;
  const mat=withHangarLight(withEarthLight(new MeshStandardMaterial({map:texture,transparent:true,alphaTest:.08,depthWrite:false,roughness:.6})));
  const geom=new PlaneGeometry(.96,.24), marks=new Group();
  for(const side of [-1,1]) {
    const plane=new Mesh(geom,mat);
    plane.position.set(.30*side,2.25,4.0);
    plane.rotation.set(0,side*(Math.PI*.5-.095),side*.14,"YXZ");
    marks.add(plane);
  }
  return {marks,texture};
}

export interface HelicopterVisualPose {
  x: number; y: number; z: number;
  quaternion: QuaternionLike;
  rpm: number;
  /** Forward ground speed, metres per second. Negative rolls the wheels in reverse. */
  groundSpeed: number;
  /** Pass metres if known; distant cabin and instrument parts can then sleep. */
  cameraDistance?: number;
  grounded?: boolean;
  agl?: number;
}

/** Contact at each tyre and a soft airframe umbra on the apron. A single translucent quad fades as the ship climbs. */
function groundShadow() {
  const uniforms={...earthUniforms,baseY:{value:0},agl:{value:0},sunMix:{value:1}};
  const mat=new ShaderMaterial({transparent:true,depthWrite:false,uniforms,vertexShader:/* glsl */`
    ${EARTH_CURVE_GLSL}
    uniform float baseY, agl, sunMix;
    uniform vec3 eSunDir;
    varying vec2 local;
    void main() {
      local = vec2(position.x,-position.y+1.8);
      vec3 wp=(modelMatrix*vec4(position,1.0)).xyz;
      wp.xz-=eSunDir.xz*(agl+.48)*sunMix/max(.3,eSunDir.y);
      wp.y=baseY+.027;
      gl_Position=projectionMatrix*viewMatrix*vec4(eBend(wp),1.0);
    }`, fragmentShader:/* glsl */`
    varying vec2 local;
    uniform float agl;
    void main() {
      float soft=.22+agl*.045;
      float d=length((local-vec2(0.,-.22))/vec2(1.29,2.95));
      float body=1.-smoothstep(.53,1.+soft,d);
      float boom=1.-smoothstep(.52,1.+soft,length((local-vec2(0.,3.05))/vec2(.31,3.42)));
      float tail=1.-smoothstep(.55,1.+soft,length((local-vec2(0.,5.57))/vec2(1.56,.33)));
      vec2 wheel=vec2(abs(local.x)-1.32, local.y-.87);
      float feet=1.-smoothstep(.07,.32,min(length(wheel),length(local-vec2(0.,-2.22))));
      float shade=.24*max(body,max(boom,tail))+.28*feet*exp(-agl*2.);
      gl_FragColor=vec4(.008,.017,.019,shade*(1.-smoothstep(3.,17.,agl)));
    }`});
  const mesh=new Mesh(new PlaneGeometry(5.4,13.5),mat);
  mesh.name="H4 contact shadow";mesh.rotation.x=-Math.PI/2;mesh.position.z=1.8;
  mesh.renderOrder=1.8;mesh.frustumCulled=false;
  function update(p:HelicopterVisualPose) {
    const height=Math.max(0,p.agl??(p.grounded===false?18:0));
    mesh.visible=height<17 && (p.cameraDistance??0)<490;
    uniforms.agl.value=height;uniforms.baseY.value=p.y-height;
    const dx=Math.abs(p.x-HANGAR.x)-HANGAR.hx, dz=Math.abs(p.z-HANGAR.z)-HANGAR.hz;
    uniforms.sunMix.value=Math.min(1,Math.max(0,Math.max(dx,dz)/4));
  }
  return {mesh,update};
}

/** A civilian twin with four-blade main and tail rotors, a two-row cabin and electric taxi hubs. */
export function createHelicopterModel() {
  const object=new Group(), body=new Skin(), glass=new Skin(), detail=new Skin();
  object.name="Sable H4";
  const paint=withHangarLight(withEarthLight(new MeshStandardMaterial({vertexColors:true,roughness:.46,metalness:.13,side:DoubleSide})));
  const pane=withHangarLight(withEarthLight(new MeshStandardMaterial({vertexColors:true,color:0xa2b7bc,roughness:.13,metalness:.29,transparent:true,opacity:.28,depthWrite:false,side:DoubleSide,forceSinglePass:true})));
  const spinning=withHangarLight(withEarthLight(new MeshStandardMaterial({vertexColors:true,roughness:.53,metalness:.18,side:DoubleSide,transparent:true,forceSinglePass:true})));
  cabin(body,glass,detail);tailAndEngines(body,detail);
  const bulbs=new Skin(), flasher=new Skin();
  for(const side of [-1,1]) {
    body.rod([side*1.59,2.42,5.51],[side*1.68,2.42,5.51],.049,FRAME);
    bulbs.rod([side*1.68,2.42,5.51],[side*1.70,2.42,5.51],.039,side>0?0x7affb7:0xff554b);
    body.rod([side*.23,1.04,-3.21],[side*.23,1.04,-3.25],.08,FRAME);
    bulbs.rod([side*.23,1.04,-3.25],[side*.23,1.04,-3.26],.060,0xfff1c5);
  }
  body.rod([0,3.94,7.12],[0,3.98,7.12],.05,FRAME);
  flasher.rod([0,3.98,7.12],[0,4.03,7.12],.042,0xff594c,.032);
  const bulbMat=withEarthLight(new MeshBasicMaterial({vertexColors:true,toneMapped:false}),{unlit:true});
  const nav=bulbs.mesh(bulbMat,"position and landing lights"), beacon=flasher.mesh(bulbMat,"anti-collision light");
  const rolling=wheels(body,paint);
  const airframe=body.mesh(paint,"H4 airframe"), windows=glass.mesh(pane,"H4 laminated glazing"), cabinParts=detail.mesh(paint,"H4 cabin and fittings");
  const main=mainBlades().mesh(spinning,"main rotor"), tail=tailBlades().mesh(spinning,"tail rotor");
  main.position.set(0,D.hubHeight,.05);tail.position.set(.38,3.05,6.35);
  const instruments=dashboard(), tailNumber=registration(), shadow=groundShadow();
  const anchors={seat:new Object3D(),door:new Object3D(),eye:new Object3D(),chase:new Object3D()};
  anchors.seat.position.set(.52,1.16,-1.05);anchors.door.position.set(1.48,0,-1.05);
  anchors.eye.position.set(.52,1.96,-.98);anchors.chase.position.set(0,4.2,11);
  for(const [name,anchor] of Object.entries(anchors)) anchor.name="H4 "+name;
  // At governed RPM the shutter records a translucent sweep parallel to each physical blade.
  const smear=new Skin();
  for(let b=0;b<4;b++) for(let i=0;i<9;i++){
    const a=b*Math.PI/2+i*.058, n=a+.058, s=(a:number,r:number):Pt=>[Math.cos(a)*r,.065,Math.sin(a)*r];
    smear.quad(s(a,.92),s(a,D.radius),s(n,D.radius),s(n,.92),0x526063);
  }
  const blurMat=withEarthLight(new MeshBasicMaterial({color:0x738080,transparent:true,opacity:0,depthWrite:false,side:DoubleSide,forceSinglePass:true}),{unlit:true});
  const blur=smear.mesh(blurMat,"rotor exposure");main.add(blur);
  windows.renderOrder=2; blur.renderOrder=3;
  object.add(airframe,windows,cabinParts,...rolling,main,tail,nav,beacon,shadow.mesh,instruments.panel,tailNumber.marks,...Object.values(anchors));
  let panelTime=1, flashTime=0;
  function update(dt:number, p:HelicopterVisualPose) {
    object.position.set(p.x,p.y,p.z);object.quaternion.copy(p.quaternion);
    shadow.update(p);
    const rpm=Math.max(0,Math.min(1.15,p.rpm)), distance=p.cameraDistance??0;
    // Four blades at 365 rpm. Separate tail gear ratio keeps the mechanical links in phase while spooling.
    const rotation=dt*rpm*365*(2*Math.PI/60);
    main.rotation.y=(main.rotation.y+rotation)%(2*Math.PI);
    tail.rotation.x=(tail.rotation.x-rotation*4.47)%(2*Math.PI);
    if(p.grounded!==false) for(const w of rolling) w.rotation.x=(w.rotation.x-dt*p.groundSpeed/w.position.y)%(2*Math.PI);
    const exposure=Math.max(0,Math.min(1,(rpm-.32)/.56));
    spinning.opacity=1-.60*exposure; blurMat.opacity=.18*exposure;blur.visible=exposure>.01 && distance<950;
    flashTime=(flashTime+dt)%1.18;
    nav.visible=rpm>.04 && distance<900;beacon.visible=nav.visible && (flashTime<.08 || flashTime>.18 && flashTime<.23);
    cabinParts.visible=distance<145;tailNumber.marks.visible=distance<250;
    instruments.panel.visible=distance<42;panelTime+=dt;
    if(instruments.panel.visible && panelTime>=.16){instruments.draw(p);panelTime=0;}
    object.updateMatrixWorld();
  }
  update(0,{...site,quaternion:new Quaternion().setFromAxisAngle(new Vector3(0,1,0),-site.heading),rpm:0,groundSpeed:0});
  function dispose() {
    const gs=new Set<BufferGeometry>(), mats=new Set<Material>();
    object.traverse(node=>{
      if(node instanceof Mesh) {
        gs.add(node.geometry);
        for(const m of Array.isArray(node.material)?node.material:[node.material]) mats.add(m);
      }
    });
    for(const g of gs)g.dispose();for(const m of mats)m.dispose();
    instruments.texture.dispose();tailNumber.texture.dispose();
  }
  return {object,anchors,update,dispose};
}
