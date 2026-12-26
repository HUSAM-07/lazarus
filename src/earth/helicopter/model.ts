import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Euler, Group,
  Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, Quaternion, ShaderMaterial,
  SRGBColorSpace, Vector3, type Material, type QuaternionLike,
} from "three";
import { withHangarLight } from "../airport/indoor";
import { EARTH_CURVE_GLSL, earthUniforms, withEarthLight } from "../light";
import { HANGAR } from "../layout";
import { HELICOPTER_DIMENSIONS as D, HELICOPTER_SITE as site, MAIN_BLADE_COUNT, NOMINAL_OMEGA } from "./site";
import { createPulseCrew } from "./operators";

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

const OLIVE=0x505747, DECK=0x626857, BELLY=0x373d34, SEAM=0x373c35, FRAME=0x343a37, STEEL=0x92978b, RUBBER=0x242725;
const CABIN_FLOOR=.77, PILOT_Z=-1.94;
const passengerSeats: Pt[] = [1.88,.72].flatMap(z=>[-.82,0,.82].map(x=>[x,1.19,z] as Pt));
const tailHub: Pt=[D.tailHubX,D.tailHubY,D.tailHubZ];
type Station = [z: number, width: number, floor: number, crown: number];
type Surface = (z: number, height: number, lateral: number) => [Skin,number] | null;

/** Longitudinal fairing sections with a rounded rectangular cross section and smoothly interpolated normals. */
function shell(stations: Station[], surface: Surface, slices = 36, profile=.79) {
  const power = (v: number, n: number) => Math.sign(v) * Math.pow(Math.abs(v),n);
  const point = (i: number, a: number): Pt => {
    const [z,w,lo,hi] = stations[i];
    return [w*power(Math.cos(a),profile), (lo+hi+(hi-lo)*power(Math.sin(a),profile))*.5, z];
  };
  const normal = (i: number,a: number): Pt => {
    const arc = new Vector3(...point(i,a+.002)).sub(new Vector3(...point(i,a-.002)));
    const spine = new Vector3(...point(Math.min(stations.length-1,i+1),a)).sub(new Vector3(...point(Math.max(0,i-1),a)));
    return arc.cross(spine).normalize().toArray() as Pt;
  };
  for (let i=0;i<stations.length-1;i++) for (let k=0;k<slices;k++) {
    const a=k*2*Math.PI/slices, b=(k+1)*2*Math.PI/slices;
    const z=(stations[i][0]+stations[i+1][0])*.5, angle=(a+b)*.5;
    const part=surface(z,Math.sin(angle),Math.abs(Math.cos(angle)));
    if(!part) continue;
    const [batch,color]=part;
    for (const [ring,t] of [[i,a],[i,b],[i+1,a],[i,b],[i+1,b],[i+1,a]]) batch.vertex(point(ring,t),normal(ring,t),color);
  }
}

/** Cabin, flight deck and the open side-door apertures share longitudinal loft stations. */
function cabin(body:Skin, glass:Skin, detail:Skin, crewPanes:Skin) {
  const stations:Station[]=[
    [-D.nose,.04,1.31,1.38],[-3.96,.41,1.08,1.52],[-3.77,.68,.89,1.63],[-3.54,.83,.76,1.76],
    [-3.23,1.01,.66,2.02],[-2.93,1.10,.59,2.35],[-2.57,1.18,.54,2.72],[-2.46,1.20,.53,2.76],
    [-2.32,1.23,.54,2.79],[-1.52,1.31,.55,2.81],[-1.44,1.32,.56,2.82],[-.49,D.halfWidth,.57,2.84],
    [-.40,D.halfWidth,.57,2.84],[1.70,D.halfWidth,.58,2.84],[1.81,D.halfWidth,.59,2.83],
    [2.58,1.28,.66,2.78],[2.70,1.23,.71,2.77],[3.15,1.06,.88,2.74],[3.69,.79,1.29,2.70],[4.12,.53,1.59,2.67],
  ];
  shell(stations,(z,h)=>{
    const opening=z>-.40&&z<1.70 && h>-.72 && h<.71;
    if(opening) return null;
    const windscreen=z>-3.54&&z<-2.55&&h>.11;
    const chin=z>-3.53&&z<-2.58&&h<-.1&&h>-.66;
    const cockpit=z>=-2.46&&z<-1.52&&h>-.04&&h<.80;
    const quarterlight=z>=-1.44&&z<-.49&&h>-.18&&h<.75;
    if(quarterlight)return [crewPanes,0x93a4aa];
    if(windscreen||cockpit||chin) return [glass,0x93a4aa];
    return [body,h<-.55?BELLY:h>.76?DECK:OLIVE];
  },48,.46);
  // Nose brow, thin centre mullion, wipers and the rubber gaskets around each fixed windscreen.
  for(let i=3;i<7;i++){
    const [z,,,top]=stations[i],[next,,,crown]=stations[i+1];
    detail.rod([0,top,z],[0,crown,next],.020,FRAME);
  }
  for(const side of [-1,1]) {
    detail.rod([side*.16,1.75,-3.53],[side*.51,1.79,-3.49],.010,RUBBER);
    detail.rod([side*.35,1.79,-3.50],[side*.76,1.73,-3.45],.014,RUBBER);
    detail.rod([side*1.29,1.49,-1.45],[side*1.30,1.62,-1.44],.026,SEAM);
    detail.box([side*1.31,1.51,-1.53],[.031,.05,.21],STEEL);
    body.rod([side*1.43,.51,-.40],[side*1.43,.51,1.70],.047,FRAME);
    for(const z of [-.31,1.62]) body.rod([side*1.15,.78,z],[side*1.43,.51,z],.038,STEEL);
    for(const y of [.80,2.70]) {
      detail.rod([side*1.34,y,-.43],[side*1.29,y,3.08],.035,FRAME);
      detail.rod([side*1.34,y+.025,-.44],[side*1.29,y+.025,3.08],.013,STEEL);
    }
    for(const z of [-.40,1.70])detail.rod([side*1.31,.79,z],[side*1.31,2.62,z],.039,SEAM);
    for(const y of [.765,2.67])body.box([side*1.236,y,.65],[.27,.075,2.10],FRAME);
    // Frame the fixed crew panes independently of the movable rear doors.
    detail.rod([side*1.19,1.63,-2.48],[side*1.05,2.57,-2.48],.029,OLIVE);
    detail.rod([side*1.29,1.62,-1.48],[side*1.15,2.61,-1.48],.030,SEAM);
    for(const z of [-1.40,-.53])detail.box([side*1.31,1.38,z],[.049,.092,.108],BELLY);
    detail.rod([side*1.25,2.68,-1.7],[side*1.29,2.72,-.40],.026,DECK);
    // Thin wear strips and fasteners run along the sill; add only to the close-detail batch.
    for(let z=-2.1;z<2.72;z+=.22)detail.box([side*1.30,.77,z],[.018,.022,.026],STEEL);
    for(let z=1.94;z<2.60;z+=.13)detail.rod([side*1.31,2.11,z],[side*1.29,2.32,z+.10],.025,SEAM);
  }
  body.box([0,CABIN_FLOOR-.07,.29],[2.44,.14,6.20],FRAME);
  detail.box([0,2.65,.94],[2.32,.052,4.34],0x565b52);
  for(const side of [-1,1])detail.rod([side*.96,2.54,-.27],[side*.96,2.54,2.39],.029,STEEL);
  for(let z=-.23;z<2.68;z+=.31)detail.box([0,.785,z],[2.42,.014,.012],0x65695c);
  function seat(x:number,y:number,z:number,pilot:boolean) {
    const w=pilot?.71:.61;
    detail.box([x,y-.08,z],[w,.16,.62],pilot?0x555a4d:0x657059);
    detail.box([x,y+.33,z+.25],[w,.71,.12],pilot?0x43493f:0x6a705b,-.07);
    if(pilot)detail.box([x,y+.76,z+.28],[.32,.20,.12],0x43493e);
    for(const side of [-1,1]){
      detail.rod([x+side*w*.46,y-.05,z-.20],[x+side*w*.42,CABIN_FLOOR,z+.19],.018,STEEL);
      detail.rod([x+side*w*.39,y+.59,z+.17],[x+side*.11,y+.04,z+.14],.017,0x383d37);
    }
    detail.box([x,y+.04,z+.12],[.11,.056,.033],STEEL);
  }
  for(const side of [-1,1])seat(side*.57,1.19,PILOT_Z,true);
  for(const [x,y,z] of passengerSeats)seat(x,y,z,false);
  const at=PILOT_Z+1.05;
  detail.box([0,1.52,at-2.22],[1.69,.52,.33],FRAME,-.12);
  detail.box([0,1.80,at-2.22],[1.73,.045,.40],0x2e3431,-.05);
  detail.box([0,1.03,at-.99],[.35,.39,1.18],SEAM);
  for(const side of [-1,1]){
    detail.rod([side*.57,1.05,at-1.55],[side*.57,1.38,at-1.37],.029,FRAME);
    detail.rod([side*.57,1.38,at-1.37],[side*.57,1.44,at-1.42],.046,RUBBER);
    detail.rod([side*.23,1.02,at-1.19],[side*.22,1.23,at-.87],.029,RUBBER);
    for(const x of [.42,.72])detail.box([side*x,1.05,at-1.80],[.14,.055,.09],STEEL,-.24);
  }
  for(let i=0;i<7;i++)detail.rod([-.69+i*.23,1.32,at-2.024],[-.69+i*.23,1.32,at-1.998],.022,STEEL);
}

function slidingDoor(side:number,paint:Material,pane:Material) {
  const panel=new Skin(), glass=new Skin(), x=side*1.38;
  panel.box([x,1.12,.65],[.050,.77,2.10],OLIVE);
  panel.box([x,2.58,.65],[.050,.27,2.10],DECK);
  for(const z of [-.345,.66,1.645])panel.box([x,1.982,z],[.052,.925,.11],OLIVE);
  for(const z of [.16,1.16]) {
    const w=.45;
    glass.quad([x,1.50,z-w],[x,2.456,z-w],[x,2.456,z+w],[x,1.50,z+w],0xa1aeb0);
  }
  panel.box([x+side*.047,1.36,-.21],[.042,.048,.21],FRAME);
  panel.box([x+side*.064,1.366,-.21],[.020,.022,.145],STEEL);
  const group=new Group();group.name=side<0?"port sliding door":"starboard sliding door";
  group.add(panel.mesh(paint,"sliding door skin"),glass.mesh(pane,"door glazing"));
  return group;
}

/** Swept structural foils: skins and edge faces, roots and tips have independent profiles. */
function foil(s: Skin, root: Pt[], tip: Pt[], color: number, edge=color) {
  s.quad(root[3],root[2],root[1],root[0],color);
  s.quad(tip[0],tip[1],tip[2],tip[3],color);
  for (let i=0;i<4;i++) s.quad(root[i],root[(i+1)%4],tip[(i+1)%4],tip[i], i===0?edge:color);
}
function tailAndEngines(body:Skin,detail:Skin) {
  const boom:Station[]=[[3.42,.82,1.15,2.71],[4.17,.59,1.53,2.70],[5.03,.46,1.72,2.68],[6.27,.36,1.87,2.67],
    [7.42,.28,2.03,2.69],[8.24,.18,2.19,2.76],[8.84,.12,2.36,2.83]];
  shell(boom,(_z,h)=>[body,h<-.48?BELLY:OLIVE],28,.58);
  for(let i=0;i+1<boom.length;i++){
    const [z,,,y]=boom[i],[next,,,height]=boom[i+1];
    body.rod([0,y-.05,z],[0,height-.05,next],.115,DECK,.10,10);
  }
  for(let i=1;i<boom.length-1;i++) {
    const [z,w,lo,hi]=boom[i];
    for(const side of [-1,1])detail.rod([side*w*.95,lo+(hi-lo)*.25,z],[side*w*.98,lo+(hi-lo)*.74,z],.012,SEAM);
  }
  const fin=(y:number,z:number,length:number,w:number):Pt[]=>[[-w,y,z],[w,y,z],[w*.32,y,z+length],[-w*.32,y,z+length]];
  foil(body,fin(2.14,7.47,1.35,.19),fin(4.32,8.67,.75,.098),OLIVE,DECK);
  foil(body,fin(4.32,8.67,.75,.098),fin(4.68,8.89,.57,.075),DECK);
  // The stabilator sits low on the aft boom, well behind the cabin.
  for(const side of [-1,1]) {
    const wing=(x:number,y:number,z:number,chord:number,h:number):Pt[]=>[[x,y,z],[x,y+h,z+.18*chord],[x,y,z+chord],[x,y-h*.4,z+.38*chord]];
    foil(body,wing(side*.14,2.50,7.52,1.24,.075),wing(side*2.04,2.48,8.16,.61,.043),OLIVE,DECK);
    // Shoulder fairings fair into the roof, the dark circular intakes and recessed exhausts give the twin engines depth.
    const x=side*.73, housing=new Skin();
    shell([[-1.75,.14,2.51,2.88],[-1.53,.39,2.48,3.21],[-1.18,.48,2.48,3.35],[.56,.51,2.54,3.45],
      [1.37,.46,2.62,3.40],[2.09,.44,2.58,3.31],[2.46,.34,2.62,3.19],[2.63,.17,2.72,3.13]],()=>[housing,OLIVE],24,.55);
    const shellMesh=housing.mesh(new MeshBasicMaterial(),"engine mould");
    body.add(shellMesh.geometry,OLIVE,new Matrix4().makeTranslation(x,0,0));shellMesh.material.dispose();
    body.rod([x,2.96,-1.31],[x,2.98,-1.66],.31,DECK,.30,24);
    body.rod([x,2.981,-1.662],[x,2.984,-1.67],.245,0x1b211e,.245,24);
    for(let i=-2;i<=2;i++)detail.rod([x+i*.075,2.78,-1.673],[x+i*.075,3.18,-1.673],.014,FRAME);
    const jetA:Pt=[x,2.98,1.67],jetB:Pt=[x+side*.25,3.10,2.72];
    body.rod(jetA,jetB,.29,0x777a6a,.32,22);
    body.rod(jetB,[jetB[0]+side*.009,jetB[1]+.003,jetB[2]+.013],.263,0x1c201c,.250,22);
    for(let z=.72;z<1.49;z+=.083) detail.rod([x+side*.453,2.95,z],[x+side*.39,3.22,z+.09],.020,FRAME);
    for(let z=-1.8;z<.20;z+=.18)detail.box([side*1.22,2.72,z],[.028,.035,.07],SEAM);
  }
  body.rod([0,2.70,-.36],[0,3.45,-.36],.41,OLIVE,.32,18);
  body.rod([0,3.37,-.36],[0,D.hubHeight-.04,-.36],.11,STEEL);
  detail.rod([0,3.52,-.36],[0,3.61,-.36],.31,FRAME,.29,20);
  for(let i=0;i<4;i++){
    const a=i*Math.PI/2;
    detail.rod([.26*Math.cos(a),3.55,-.36+.26*Math.sin(a)],[.36*Math.cos(a+.21),3.88,-.36+.36*Math.sin(a+.21)],.033,STEEL);
  }
  for(const side of [-1,1]){
    detail.rod([side*.29,3.57,-.36],[side*.45,3.83,-.36],.047,FRAME);
    detail.rod([side*.90,2.62,-2.00],[side*1.12,2.64,-1.65],.025,STEEL);
  }
  body.rod([0,2.79,-1.85],[0,3.18,-2.03],.019,FRAME,.006);
  body.rod([-.06,4.26,8.83],tailHub,.125,DECK,.092);
  // Pitot and grab rails give the nose a readable silhouette at pilot height.
  for(const side of [-1,1]){
    detail.rod([side*.72,1.54,-3.78],[side*.76,1.55,-3.99],.016,STEEL,.009);
    detail.rod([side*1.21,1.25,-2.43],[side*1.30,1.25,-2.43],.024,STEEL);
    detail.rod([side*1.30,1.25,-2.43],[side*1.31,1.25,-2.00],.023,STEEL);
  }
}

function mainBlades() {
  const s=new Skin();
  for(let i=0;i<MAIN_BLADE_COUNT;i++) {
    const a=i*2*Math.PI/MAIN_BLADE_COUNT, c=Math.cos(a), k=Math.sin(a);
    const at=(r:number,y:number,t:number):Pt=>[r*c-t*k,y,r*k+t*c];
    const section=(r:number,y:number,w:number,sweep:number):Pt[]=>[
      at(r,y+.013,sweep-w*.38),at(r,y+.045,sweep-w*.11),at(r,y-.01,sweep+w*.62),at(r,y-.026,sweep)];
    s.rod(at(.05,0,0),at(.65,0,0),.075,STEEL,.046);
    const root=section(.49,0,.15,0), cuff=section(1.23,.02,.41,0), blade=section(D.radius-.67,.13,.40,.02), tip=section(D.radius,.15,.32,.30);
    foil(s,root,cuff,STEEL); foil(s,cuff,blade,0x323a3d,0x737973); foil(s,blade,tip,0x454a42);
  }
  s.rod([0,-.09,0],[0,.07,0],.19,STEEL,.135);
  return s;
}
function tailBlades() {
  const s=new Skin();
  for(let i=0;i<4;i++) {
    const a=i*Math.PI/2, c=Math.cos(a), k=Math.sin(a);
    const p=(r:number,t:number):Pt=>[0,r*c-t*k,r*k+t*c];
    s.quad(p(.08,-.045),p(1.22,-.105),p(1.20,.115),p(.08,.045),FRAME);
    s.quad(p(1.22,-.105),p(D.tailRotorRadius,-.071),p(D.tailRotorRadius-.01,.13),p(1.20,.115),0x95998a);
  }
  s.rod([-.06,0,0],[.12,0,0],.10,STEEL,.066);
  return s;
}

function wheels(body: Skin, material: Material) {
  const wheels: Mesh[] = [];
  for (const [x,z,r] of [[0,D.tailWheelZ,.30],[-D.wheelTrack,D.mainWheelZ,.43],[D.wheelTrack,D.mainWheelZ,.43]]) {
    const axle: Pt=[x,r,z];
    if(x===0){
      body.rod([0,2.13,z-.42],axle,.080,OLIVE,.06);
      body.rod([0,2.07,z+.32],axle,.049,STEEL,.044);
    } else {
      body.rod([x*.66,1.56,z-.16],axle,.093,OLIVE,.066);
      body.rod([x*.67,.76,z+.61],axle,.065,FRAME);
      body.rod([x*.69,.80,z-.60],axle,.051,STEEL);
    }
    const hub=new Skin(), half=x===0?.11:.155;
    const shoulder=half*.57;
    hub.rod([-half,0,0],[-shoulder,0,0],r*.88,RUBBER,r,24);
    hub.rod([-shoulder,0,0],[shoulder,0,0],r,RUBBER,r,24);
    hub.rod([shoulder,0,0],[half,0,0],r,RUBBER,r*.88,24);
    for(const side of [-1,1]) {
      hub.rod([side*half,0,0],[side*(half+.018),0,0],r*.63,STEEL,r*.60,20);
      hub.rod([side*(half+.018),0,0],[side*(half+.035),0,0],r*.31,FRAME,r*.28,14);
      for(let i=0;i<5;i++) {
        const a=i*2*Math.PI/5, y=r*.42*Math.cos(a), zz=r*.42*Math.sin(a);
        hub.rod([side*(half+.016),y,zz],[side*(half+.025),y,zz],.019,FRAME);
      }
    }
    const wheel=hub.mesh(material,"transport wheel");
    wheel.position.set(...axle); wheels.push(wheel);
  }
  return wheels;
}

function dashboard() {
  const canvas=document.createElement("canvas");
  canvas.width=512; canvas.height=128;
  const g=canvas.getContext("2d")!, texture=new CanvasTexture(canvas);
  texture.colorSpace=SRGBColorSpace;
  const panel=new Mesh(new PlaneGeometry(1.54,.38),new MeshBasicMaterial({map:texture,toneMapped:false}));
  panel.name="Black Hawk flight instruments"; panel.position.set(0,1.56,PILOT_Z+1.05-2.031); panel.rotation.x=-.12;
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
    g.fillStyle="#6cd4ba";g.font="bold 11px monospace";g.fillText("BLACK HAWK",270,20);
    g.fillStyle="#d3dfdd";g.fillText("MAIN ROTOR",270,48);
    g.fillText("NR  "+Math.round(pose.rpm*100)+"%",270,78);
    g.fillStyle="#344842";g.fillRect(341,66,149,13);
    g.fillStyle=pose.rpm>.88?"#6cd4ba":"#d9a648";g.fillRect(341,66,Math.round(149*pose.rpm),13);
    g.fillStyle="#99adac";g.fillText("NY AIR  /  UTILITY 15",270,111);
    g.restore();
    texture.needsUpdate=true;
  }
  return {panel,texture,draw};
}

function registration() {
  const canvas=document.createElement("canvas");canvas.width=512;canvas.height=128;
  const g=canvas.getContext("2d")!;
  g.fillStyle="#a1a18c";g.font="bold 75px Arial,sans-serif";g.textAlign="center";g.fillText("UTILITY 15",256,80);
  g.font="bold 22px Arial,sans-serif";g.fillText("NEW YORK   /   AIR OPERATIONS",256,110);
  const texture=new CanvasTexture(canvas);texture.colorSpace=SRGBColorSpace;
  const mat=withHangarLight(withEarthLight(new MeshStandardMaterial({map:texture,transparent:true,alphaTest:.08,depthWrite:false,roughness:.6})));
  const marks=new Group();
  // Follow the taper of the stamped tail panels so letters stay on the paint when seen end-on.
  for(const side of [-1,1]) {
    const p:number[]=[],n:number[]=[],uv:number[]=[],ix:number[]=[];
    for(let i=0;i<=8;i++){
      const u=i/8,z=5.04+(side>0?1-u:u)*1.20,t=(z-5.03)/1.24;
      const width=.46-.10*t, lo=1.72+.15*t, hi=2.68-.01*t, mid=.5*(lo+hi);
      for(const v of [0,1]){
        const y=mid+(v-.5)*.29;
        const h=Math.abs(2*(y-mid)/(hi-lo));
        const x=width*Math.pow(1-Math.pow(h,2/.58),.58*.5)+.007;
        p.push(side*x,y,z);n.push(side*.997,0,.08);uv.push(u,v);
      }
      if(i<8){const a=i*2;ix.push(a,a+2,a+1,a+2,a+3,a+1);}
    }
    const geom=new BufferGeometry();
    geom.setAttribute("position",new BufferAttribute(new Float32Array(p),3));
    geom.setAttribute("normal",new BufferAttribute(new Float32Array(n),3));
    geom.setAttribute("uv",new BufferAttribute(new Float32Array(uv),2));geom.setIndex(ix);
    marks.add(new Mesh(geom,mat));
  }
  return {marks,texture};
}

export interface HelicopterVisualPose {
  x: number; y: number; z: number;
  quaternion: QuaternionLike;
  rpm: number;
  /** Integrated shaft phase from flight substeps when drawing the active vehicle. */
  rotorAngle?: number;
  /** Forward ground speed, metres per second. Negative rolls the wheels in reverse. */
  groundSpeed: number;
  /** Pass metres if known; distant cabin and instrument parts can then sleep. */
  cameraDistance?: number;
  grounded?: boolean;
  agl?: number;
  /** Sliding side doors: 0 latched, 1 fully aft. */
  doorOpen?: number;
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
      local = vec2(position.x,-position.y+2.45);
      vec3 wp=(modelMatrix*vec4(position,1.0)).xyz;
      wp.xz-=eSunDir.xz*(agl+.48)*sunMix/max(.3,eSunDir.y);
      wp.y=baseY+.027;
      gl_Position=projectionMatrix*viewMatrix*vec4(eBend(wp),1.0);
    }`, fragmentShader:/* glsl */`
    varying vec2 local;
    uniform float agl;
    void main() {
      float soft=.22+agl*.045;
      float d=length((local-vec2(0.,-.22))/vec2(1.48,3.67));
      float body=1.-smoothstep(.53,1.+soft,d);
      float boom=1.-smoothstep(.52,1.+soft,length((local-vec2(0.,5.23))/vec2(.44,4.25)));
      float tail=1.-smoothstep(.55,1.+soft,length((local-vec2(0.,8.20))/vec2(2.05,.46)));
      vec2 wheel=vec2(abs(local.x)-1.71, local.y+1.18);
      float feet=1.-smoothstep(.07,.32,min(length(wheel),length(local-vec2(0.,6.65))));
      float shade=.24*max(body,max(boom,tail))+.28*feet*exp(-agl*2.);
      gl_FragColor=vec4(.008,.017,.019,shade*(1.-smoothstep(3.,17.,agl)));
    }`});
  const mesh=new Mesh(new PlaneGeometry(6.3,17.8),mat);
  mesh.name="transport contact shadow";mesh.rotation.x=-Math.PI/2;mesh.position.z=2.45;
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

/** Subtle variations in matte paint and a fine grain that vanishes below a pixel.
 * Local-space colour sticks to the airframe through every attitude. No extra texture or draw. */
function airframePaint() {
  const mat=withHangarLight(withEarthLight(new MeshStandardMaterial({vertexColors:true,roughness:.65,metalness:.09,side:DoubleSide})));
  const before=mat.onBeforeCompile, key=mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile=(shader,renderer)=>{
    before.call(mat,shader,renderer);
    shader.vertexShader=shader.vertexShader.replace("#include <common>","#include <common>\nvarying vec3 vPanel;")
      .replace("#include <begin_vertex>","#include <begin_vertex>\nvPanel=position;");
    shader.fragmentShader=shader.fragmentShader.replace("#include <common>",`#include <common>
      varying vec3 vPanel;
      float panelGrain(vec3 v){
        vec3 f=fract(v*.1031);
        f+=dot(f,f.yzx+33.33);
        return fract((f.x+f.y)*f.z);
      }`).replace("#include <color_fragment>",`#include <color_fragment>
      float mottling=sin(vPanel.z*3.9+sin(vPanel.x*3.2))*sin(vPanel.y*2.17+vPanel.z*.31);
      float grain=(panelGrain(floor(vPanel*85.))-.5)*(1.-smoothstep(.002,.013,length(fwidth(vPanel))));
      diffuseColor.rgb*=1.+.038*mottling+.093*grain;`);
  };
  mat.customProgramCacheKey=()=>key()+"|utility coating";
  return mat;
}

/** Original unarmed utility transport mesh; its silhouette is based on public Army Black Hawk photographs. */
export function createHelicopterModel(low=false) {
  const object=new Group(), body=new Skin(), glass=new Skin(), detail=new Skin(), crewPanes=new Skin();
  object.name="Black Hawk";
  const paint=airframePaint();
  const pane=withHangarLight(withEarthLight(new MeshStandardMaterial({vertexColors:true,color:0xa2b7bc,roughness:.13,metalness:.29,transparent:true,opacity:.28,depthWrite:false,side:DoubleSide,forceSinglePass:true})));
  const spinning=withHangarLight(withEarthLight(new MeshStandardMaterial({vertexColors:true,roughness:.53,metalness:.18,side:DoubleSide,transparent:true,forceSinglePass:true})));
  cabin(body,glass,detail,crewPanes);tailAndEngines(body,detail);
  const bulbs=new Skin(), flasher=new Skin();
  for(const side of [-1,1]) {
    body.rod([side*1.94,2.49,8.39],[side*2.04,2.49,8.39],.049,FRAME);
    bulbs.rod([side*2.04,2.49,8.39],[side*2.06,2.49,8.39],.039,side>0?0x7affb7:0xff554b);
    body.rod([side*.27,1.22,-3.86],[side*.27,1.22,-3.91],.08,FRAME);
    bulbs.rod([side*.27,1.22,-3.91],[side*.27,1.22,-3.92],.060,0xfff1c5);
  }
  body.rod([0,4.68,9.08],[0,4.72,9.08],.05,FRAME);
  flasher.rod([0,4.72,9.08],[0,4.77,9.08],.042,0xff594c,.032);
  const bulbMat=withEarthLight(new MeshBasicMaterial({vertexColors:true,toneMapped:false}),{unlit:true});
  const nav=bulbs.mesh(bulbMat,"position and landing lights"), beacon=flasher.mesh(bulbMat,"anti-collision light");
  const rolling=wheels(body,paint);
  const pulseCrew=createPulseCrew(paint,low), smallWindows=crewPanes.mesh(pane,"Retracting operator windows");
  const airframe=body.mesh(paint,"Black Hawk airframe"), windows=glass.mesh(pane,"crew glazing"), cabinParts=detail.mesh(paint,"transport cabin and fittings");
  airframe.userData.rigidShadow=true;
  const main=mainBlades().mesh(spinning,"main rotor"), tail=tailBlades().mesh(spinning,"tail rotor");
  main.position.set(0,D.hubHeight,D.mainHubZ);
  const tailGear=new Group();tailGear.position.set(...tailHub);tailGear.rotation.z=D.tailRotorTilt;tailGear.add(tail);
  const instruments=dashboard(), tailNumber=registration(), shadow=groundShadow();
  const anchors={seat:new Object3D(),door:new Object3D(),eye:new Object3D(),chase:new Object3D(),
    cabinDoors:[new Object3D(),new Object3D()],passengers:passengerSeats.map(()=>new Object3D())};
  anchors.seat.position.set(.57,1.19,PILOT_Z);anchors.door.position.set(1.68,0,PILOT_Z);
  anchors.eye.position.set(.57,1.99,PILOT_Z+.07);anchors.chase.position.set(2.1,5.15,14.9);
  for(const [i,anchor] of anchors.passengers.entries()) {
    anchor.position.set(...passengerSeats[i]);anchor.name="passenger seat "+(i+1);
  }
  for(const [i,anchor] of anchors.cabinDoors.entries()) {
    anchor.position.set(i===0?-1.63:1.63,0,.65);anchor.name=i===0?"port entry":"starboard entry";
  }
  anchors.seat.name="pilot seat";anchors.eye.name="pilot eye";anchors.door.name="pilot entry";anchors.chase.name="chase camera";
  const doors=[slidingDoor(-1,paint,pane),slidingDoor(1,paint,pane)];
  function setDoors(open:number) {
    const u=Math.max(0,Math.min(1,open)),travel=u*u*(3-2*u);
    for(let i=0;i<doors.length;i++){
      doors[i].position.z=travel*2.12;
      doors[i].position.x=(i===0?-1:1)*.09*Math.min(1,travel*12);
    }
  }
  // At governed RPM the shutter records a translucent sweep parallel to each physical blade.
  const smear=new Skin();
  for(let b=0;b<MAIN_BLADE_COUNT;b++) for(let i=0;i<9;i++){
    const a=b*2*Math.PI/MAIN_BLADE_COUNT+i*.058, n=a+.058, s=(a:number,r:number):Pt=>[Math.cos(a)*r,.065,Math.sin(a)*r];
    smear.quad(s(a,.92),s(a,D.radius),s(n,D.radius),s(n,.92),0x526063);
  }
  const blurMat=withEarthLight(new MeshBasicMaterial({color:0x738080,transparent:true,opacity:0,depthWrite:false,side:DoubleSide,forceSinglePass:true}),{unlit:true});
  const blur=smear.mesh(blurMat,"rotor exposure");main.add(blur);
  windows.renderOrder=2; blur.renderOrder=3;
  object.add(airframe,windows,smallWindows,pulseCrew.object,cabinParts,...rolling,main,tailGear,nav,beacon,shadow.mesh,instruments.panel,tailNumber.marks,...doors,anchors.seat,anchors.eye,anchors.door,anchors.chase,...anchors.passengers,...anchors.cabinDoors);
  let panelTime=1, flashTime=0, windowOpen=0;
  function update(dt:number, p:HelicopterVisualPose) {
    object.position.set(p.x,p.y,p.z);object.quaternion.copy(p.quaternion);
    shadow.update(p);
    if(p.doorOpen!==undefined)setDoors(p.doorOpen);
    const rpm=Math.max(0,Math.min(1.15,p.rpm)), distance=p.cameraDistance??0;
    const open=rpm>.65||p.grounded===false?1:0;
    windowOpen+=Math.sign(open-windowOpen)*Math.min(Math.abs(open-windowOpen),dt*1.7);
    smallWindows.scale.y=1-windowOpen*.96;smallWindows.position.y=1.24*(1-smallWindows.scale.y);
    smallWindows.visible=distance<145&&windowOpen<.999;
    pulseCrew.update(dt,distance);
    // The main rotor follows the integrated flight shaft; the geared tail uses the same angular speed.
    const rotation=dt*rpm*NOMINAL_OMEGA;
    main.rotation.y=p.rotorAngle ?? (main.rotation.y+rotation)%(2*Math.PI);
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
  return {object,anchors,doors,setDoors,pulseCrew,shadowCaster:airframe,update,dispose};
}
