import { BoxGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, RingGeometry, SRGBColorSpace, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { BufferGeometry, Material } from "three";
import { withEarthLight } from "../light";
import type { EarthCtx, SolidBox } from "../types";

// Roof centre of the existing Seventh Avenue glass tower immediately west of the café.
const ANGLE=1.0328800388152066, C=Math.cos(ANGLE), S=Math.sin(ANGLE);
export const HELIPAD={x:97.9012983097913,z:-233.1492826161207,radius:9,heading:-ANGLE} as const;
const LIFT_X=6.6, LIFT_Z=20.65, HALF=1.52;
const WALK_IN={key:"WASD",text:"Enter the roof lift"};
const TO_STREET={key:"F",text:"Ride to Seventh Avenue"};
const TO_ROOF={key:"F",text:"Ride to the helipad"};
const CALL={key:"F",text:"Call lift"};
const WAIT={key:"…",text:"Lift arriving"};
const RIDING={key:"…",text:"Lift in motion"};
const CREW={key:"…",text:"Wait for the passengers"};
type Stop="roof"|"street";
const world=(x:number,z:number,y=0)=>new Vector3(HELIPAD.x+x*C+z*S,y,HELIPAD.z-x*S+z*C);
function localX(p:{x:number;z:number}) { return (p.x-HELIPAD.x)*C-(p.z-HELIPAD.z)*S; }
function localZ(p:{x:number;z:number}) { return (p.x-HELIPAD.x)*S+(p.z-HELIPAD.z)*C; }
const finite=(n:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,n));

/** Combine each fixed assembly into a single opaque, vertex-coloured draw. Geometry lives in tabletop metres. */
class Metalwork {
  private parts:BufferGeometry[]=[];
  private tint=new Color();
  add(g:BufferGeometry,color:number) {
    const a=g.index?g.toNonIndexed():g;
    if(a!==g)g.dispose();
    this.tint.setHex(color);
    const colours=new Float32Array(a.getAttribute("position").count*3);
    for(let i=0;i<colours.length;i+=3){colours[i]=this.tint.r;colours[i+1]=this.tint.g;colours[i+2]=this.tint.b;}
    a.setAttribute("color",new Float32BufferAttribute(colours,3));
    this.parts.push(a);
  }
  box(x:number,y:number,z:number,w:number,h:number,d:number,color:number) {
    this.add(new BoxGeometry(w,h,d).translate(x,y,z),color);
  }
  ring(x:number,y:number,z:number,r:number,width:number,color:number) {
    this.add(new RingGeometry(r-width,r,64).rotateX(-Math.PI/2).translate(x,y,z),color);
  }
  finish(material:Material,parent:Group) {
    const g=mergeGeometries(this.parts);
    if(!g)throw new Error("Roof assembly has mismatched vertex attributes");
    for(const b of this.parts)b.dispose();
    this.parts=[];const m=new Mesh(g,material);parent.add(m);return m;
  }
}
const steel=0x394c55, rail=0x809095, amber=0xebae48, white=0xd9d9c4, asphalt=0x434b4b;
function board() {
  const canvas=document.createElement("canvas");canvas.width=512;canvas.height=256;
  const g=canvas.getContext("2d")!;
  g.fillStyle="#173538";g.fillRect(0,0,512,256);g.strokeStyle="#bda570";g.lineWidth=7;g.strokeRect(10,10,492,236);
  g.fillStyle="#e9cf87";g.font="bold 45px sans-serif";g.fillText("MERIDIAN",27,68);
  g.fillStyle="#e4e4d8";g.font="bold 51px sans-serif";g.fillText("ROOF LIFT",27,133);
  g.fillStyle="#ccb98e";g.font="25px sans-serif";g.fillText("HELIPAD  /  SEVENTH AVENUE",27,205);
  const t=new CanvasTexture(canvas);t.colorSpace=SRGBColorSpace;t.anisotropy=2;
  return new MeshBasicMaterial({map:t,side:DoubleSide,toneMapped:false});
}

export class Rooftop {
  readonly object=new Group();
  readonly center=world(0,0);
  readonly cabin=world(LIFT_X,LIFT_Z);
  readonly roofApproach=world(LIFT_X,8);
  readonly roofDoor=world(LIFT_X,LIFT_Z-HALF-1.0);
  readonly streetDoor=world(LIFT_X,LIFT_Z+HALF+1.05);
  readonly radius=HELIPAD.radius;
  private host?:SolidBox;
  private height=0;
  private material?:MeshStandardMaterial;
  private glass?:MeshStandardMaterial;
  private sign?:MeshBasicMaterial;
  private car=new Group();
  private shaft=new Group();
  private panels:{mesh:Mesh;ox:number;side:number;moving:boolean;stop:Stop;box:SolidBox}[]=[];
  private fixed:SolidBox[]=[];
  private ridingWalls:SolidBox[]=[];
  private rides:{box:SolidBox;bottom:number;top:number}[]=[];
  private collisionBoxes:SolidBox[]=[];
  private doorOpen=1;
  private stop:Stop="roof";
  private target:Stop="roof";
  private speed=0;
  private phase:"idle"|"closing"|"moving"|"opening"="idle";
  private crewStop:Stop|null=null;
  private doorwayOccupied=false;
  private requested:Stop|null=null;

  get available() { return !!this.host && Math.abs(this.host.y1-this.height)<.18; }
  gateOpen(stop:Stop) {return this.available && this.stop===stop && this.phase==="idle" && this.doorOpen===1;}
  holdForCrew(stop:Stop|null,doorwayOccupied=false){this.crewStop=stop;this.doorwayOccupied=doorwayOccupied;}
  /** The two walking lanes leave a clear place down the middle of the car for the player. */
  passengerPoint(id:number,where:"bridge"|"queue"|"car"|"exit") {
    const side=id%2?1:-1, row=Math.floor(id/2);
    const z=where==="bridge"?8.1:where==="queue"?17.85-row*1.1:where==="car"?LIFT_Z+.76-.76*row:LIFT_Z+2.65+.25*row;
    return world(LIFT_X+side*.78,z,where==="exit"?this.streetDoor.y:where==="car"?this.cabin.y:this.center.y);
  }
  roofFooting(x:number,z:number) {
    const p={x,z},u=localX(p),v=localZ(p);
    return Math.abs(u)<=12.94 && Math.abs(v)<=10.46 || Math.abs(u-LIFT_X)<1.37 && v>9.6 && v<LIFT_Z+1.30;
  }
  /** The original roof collider follows city building damage; upper equipment goes out of service together. */
  init(ctx:EarthCtx) {
    const near:SolidBox[]=[];
    let best:SolidBox|undefined;
    for(let i=0,n=ctx.solids.query(this.center.x,this.center.z,1,near);i<n;i++) {
      const b=near[i], c=Math.cos(b.angle),s=Math.sin(b.angle), dx=this.center.x-b.x,dz=this.center.z-b.z;
      if(b.building!==undefined && Math.abs(dx*c-dz*s)<b.hx && Math.abs(dx*s+dz*c)<b.hz && (!best||b.y1>best.y1))best=b;
    }
    if(!best || best.hx<9 || best.hz<9)return;
    this.host=best;this.height=best.y1;
    this.center.y=this.roofApproach.y=this.roofDoor.y=this.height+.14;
    this.streetDoor.y=ctx.height.heightAt(this.streetDoor.x,this.streetDoor.z)+.19;
    this.object.name="Meridian rooftop helipad";this.object.position.set(HELIPAD.x,0,HELIPAD.z);this.object.rotation.y=ANGLE;
    this.object.add(this.shaft,this.car);
    this.material=withEarthLight(new MeshStandardMaterial({vertexColors:true,roughness:.68,metalness:.23}));
    this.glass=withEarthLight(new MeshStandardMaterial({color:0x7bacae,roughness:.26,metalness:.22,transparent:true,opacity:.25,depthWrite:false}));
    this.sign=board();this.build();this.reset();
  }

  private boxAt(list:SolidBox[],x:number,z:number,w:number,d:number,y:number,h:number) {
    const p=world(x,z);
    const b={x:p.x,z:p.z,hx:w/2,hz:d/2,angle:ANGLE,y0:y,y1:y+h};list.push(b);return b;
  }
  private build() {
    const top=this.center.y, ground=this.streetDoor.y,travel=top-ground;
    const k=new Metalwork(), m=this.material!;
    // Reinforced dark membrane, white touchdown circle, flush perimeter lights and wind direction arrow.
    k.box(0,top-.09,0,26.3,.18,21.3,asphalt);
    k.ring(0,top+.014,0,8.8,.22,white);k.ring(0,top+.018,0,5.8,.08,amber);
    for(const x of [-1.55,1.55])k.box(x,top+.021,0,.70,.02,5.3,white);
    k.box(0,top+.021,0,3.1,.02,.72,white);
    for(const side of [-1,1]){
      k.box(0,top+.012,side*10.3,25.4,.022,.13,amber);
      k.box(side*12.75,top+.012,0,.13,.022,20.65,amber);
      for(let i=-3;i<=3;i++){
        k.box(i*3.85,top+.053,side*10.37,.32,.09,.16,0x8cdeaa);
      }
    }
    // Wind cone on the far corner, outside the landing circle. Hoops and fabric share the roof batch.
    const poleX=-12.1,poleZ=-9.45;
    k.box(poleX,top+1.28,poleZ,.08,2.56,.08,rail);
    this.boxAt(this.fixed,poleX,poleZ,.1,.1,top,2.56);
    for(let i=0;i<5;i++){
      const y=top+2.52-i*.046;
      k.add(new CylinderGeometry(.27-i*.038,.232-i*.038,.34,10,1,true)
        .rotateZ(1.71).translate(poleX+(i+.45)*.325,y,poleZ),i%2?white:0xe77443);
    }
    // Corner arrows lead boots to the caged bridge without crossing the touchdown circle.
    for(let z=7.1;z<11;z+=1.2)k.box(LIFT_X,top+.032,z,.15,.025,.48,amber);
    const z0=9.85,z1=LIFT_Z-HALF, mid=(z0+z1)/2;
    k.box(LIFT_X,top-.12,mid,3.36,.24,z1-z0+.11,0x566565);
    this.boxAt(this.fixed,0,0,26.3,21.3,top-.18,.18);
    this.boxAt(this.fixed,LIFT_X,mid,3.36,z1-z0+.11,top-.24,.24);
    for(const side of [-1,1]) {
      const x=LIFT_X+side*1.63;
      k.box(x,top+1.03,mid,.075,.075,z1-z0,amber);
      k.box(x,top+.47,mid,.055,.055,z1-z0,rail);
      for(let z=z0;z<=z1;z+=1.6)k.box(x,top+.51,z,.07,1.04,.07,steel);
      this.boxAt(this.fixed,x,mid,.10,z1-z0,top,1.08);
    }
    k.finish(m,this.object);
    // A glazed external shaft, with floor brackets at each storey and wheel guides running the whole height.
    for(const sx of [-1,1]) for(const sz of [-1,1]){
      const x=LIFT_X+sx*1.72,z=LIFT_Z+sz*1.70;
      k.box(x,(top+ground)/2+1.66,z,.15,travel+3.32,.15,steel);
      this.boxAt(this.fixed,x,z,.15,.15,ground,travel+3.32);
    }
    for(let y=ground+.6;y<top;y+=4.2) {
      for(const sx of [-1,1]){
        const x=LIFT_X+sx*1.72;
        k.box(x,y,LIFT_Z,.14,.13,3.52,rail);
        // Tie the frame back to the masonry. The upper storeys are set back.
        const wall=y<ground+38?18.45:11.35;
        k.box(x,y,(wall+LIFT_Z-1.65)/2,.16,.17,LIFT_Z-1.65-wall,steel);
      }
    }
    k.box(LIFT_X,top+3.26,LIFT_Z,3.64,.22,3.65,steel);
    k.box(LIFT_X,ground-.1,LIFT_Z+1.56,3.36,.2,4.15,0x70726b);
    this.boxAt(this.fixed,LIFT_X,LIFT_Z+2.9,3.35,1.85,ground-.20,.20);
    // The shaft stays fenced when the car is on another floor. The bottom gate faces the street.
    for(const y of [ground,top])for(const side of [-1,1]){
      const x=LIFT_X+side*1.73;
      k.box(x,y+1.86,LIFT_Z,.08,.09,3.44,steel);
      for(let dz=-1.4;dz<=1.41;dz+=.28)k.box(x,y+.93,LIFT_Z+dz,.045,1.86,.04,rail);
      this.boxAt(this.fixed,x,LIFT_Z,.10,3.44,y,1.95);
    }
    k.box(LIFT_X,ground+1.04,LIFT_Z-1.72,3.43,2.08,.12,steel);
    this.boxAt(this.fixed,LIFT_X,LIFT_Z-1.72,3.43,.12,ground,2.08);
    for(const stop of ["roof","street"] as const){
      const y=stop==="roof"?top:ground, sign=stop==="roof"?-1:1,z=LIFT_Z+sign*(HALF+.12);
      for(const sx of [-1,1])k.box(LIFT_X+sx*1.52,y+1.26,z,.12,2.52,.14,steel);
      k.box(LIFT_X,y+2.51,z,3.16,.16,.16,steel);
      const plate=new Mesh(new PlaneGeometry(1.63,.82),this.sign);
      plate.position.set(LIFT_X,y+2.92,z+sign*.08);plate.rotation.y=sign<0?Math.PI:0;this.shaft.add(plate);
      k.box(LIFT_X+.98,y+1.14,z+sign*.09,.18,.34,.10,amber);
      this.gate(stop,false,y,z);
    }
    k.finish(m,this.shaft);
    const cab=this.car;
    k.box(0,-.1,0,3.08,.20,3.12,0x686761);
    k.box(0,2.51,0,3.10,.13,3.14,0x597174);
    for(const side of [-1,1]){
      k.box(side*1.49,.36,0,.085,.72,3.02,steel);
      k.box(side*1.425,.99,0,.055,.07,2.96,amber);
      k.box(side*1.49,1.46,0,.06,.08,3.02,rail);
      const pane=new Mesh(new BoxGeometry(.045,1.63,2.96),this.glass);pane.position.set(side*1.49,1.59,0);cab.add(pane);
      this.boxAt(this.ridingWalls,LIFT_X+side*1.49,LIFT_Z,.1,3.02,0,2.47);
    }
    k.box(.5,2.424,0,.12,.025,2.5,0xffe8ac);k.box(-.5,2.424,0,.12,.025,2.5,0xffe8ac);
    k.box(1.39,1.16,-.36,.09,.43,.22,amber);
    for(const stop of ["roof","street"] as const)this.gate(stop,true,0,(stop==="roof"?-1:1)*(HALF-.07));
    k.finish(m,cab);
    this.boxAt(this.ridingWalls,LIFT_X,LIFT_Z,3.08,3.12,-.2,.2);
    this.boxAt(this.ridingWalls,LIFT_X,LIFT_Z,3.1,3.14,2.445,.13);
    this.rides=this.ridingWalls.map(box=>({box,bottom:box.y0,top:box.y1}));
    this.collisionBoxes=[...this.fixed,...this.ridingWalls,...this.panels.map(p=>p.box)];
    cab.position.set(LIFT_X,top,LIFT_Z);
  }

  private gate(stop:Stop,moving:boolean,y:number,z:number) {
    for(const side of [-1,1]) {
      const ox=(moving?0:LIFT_X)+side*.72;
      // Concertina leaves stack at the jambs. The car is visible through the metalwork.
      const bars=new Metalwork();
      for(const x of [-.67,.67])bars.box(x,.97,0,.048,1.94,.055,steel);
      for(let x=-.54;x<.65;x+=.22)bars.box(x,.92,0,.027,1.8,.045,rail);
      bars.box(0,.98,0,1.39,.07,.065,amber);bars.box(0,1.92,0,1.39,.05,.06,rail);
      const mesh=bars.finish(this.material!,moving?this.car:this.shaft);mesh.position.set(ox,y,z);
      const box=this.boxAt([],moving?ox+LIFT_X:ox,moving?z+LIFT_Z:z,1.4,.075,y,1.98);
      this.panels.push({mesh,ox,side,moving,stop,box});
    }
  }

  reset() {
    this.stop=this.target="roof";this.phase="idle";this.speed=0;this.doorOpen=1;this.crewStop=null;this.doorwayOccupied=false;this.requested=null;
    this.cabin.y=this.center.y;
    this.sync();
  }
  private sync(){
    this.car.position.y=this.cabin.y;
    for(const r of this.rides){r.box.y0=this.cabin.y+r.bottom;r.box.y1=this.cabin.y+r.top;}
    for(const panel of this.panels){
      const open=this.stop===panel.stop?this.doorOpen:0;
      const x=panel.ox+panel.side*.65*open;panel.mesh.position.x=x;
      panel.mesh.scale.x=1-.88*open;panel.box.hx=.70*panel.mesh.scale.x;
      const local=panel.moving?LIFT_X+x:x, z=panel.moving?LIFT_Z+panel.mesh.position.z:panel.mesh.position.z;
      panel.box.x=HELIPAD.x+local*C+z*S;panel.box.z=HELIPAD.z-local*S+z*C;
      panel.box.y0=panel.moving?this.cabin.y:panel.mesh.position.y;panel.box.y1=panel.box.y0+1.98;
    }
  }
  private inside(p:{x:number;y:number;z:number}) {
    return Math.abs(p.y-this.cabin.y)<.55 && Math.abs(localX(p)-LIFT_X)<1.16 && Math.abs(localZ(p)-LIFT_Z)<1.03;
  }
  private landing(p:{x:number;y:number;z:number}):Stop|null {
    if(Math.abs(localX(p)-LIFT_X)>2.05)return null;
    const z=localZ(p)-LIFT_Z;
    if(Math.abs(p.y-this.center.y)<1.15 && z<-.84 && z>-4.25)return "roof";
    if(Math.abs(p.y-this.streetDoor.y)<1.15 && z>.84 && z<4.45)return "street";
    return null;
  }
  prompt(p:{x:number;y:number;z:number}){
    if(!this.available || (p.x-this.cabin.x)**2+(p.z-this.cabin.z)**2>28)return null;
    if(this.inside(p))return this.phase==="idle"?(this.crewStop===this.stop?CREW:this.stop==="roof"?TO_STREET:TO_ROOF):RIDING;
    const at=this.landing(p);
    if(!at)return null;
    if(this.phase!=="idle")return WAIT;
    return at===this.stop?WALK_IN:this.requested===at?WAIT:CALL;
  }
  operate(p:{x:number;y:number;z:number}) {
    const a=this.prompt(p);
    if(a!==CALL && a!==TO_STREET && a!==TO_ROOF)return false;
    const dest=this.stop==="roof"?"street":"roof";
    if(a===CALL&&this.doorwayOccupied){this.requested=dest;return true;}
    this.requested=null;this.target=dest;this.phase="closing";return true;
  }
  /** The walk controller applies the same displacement to the rider before its ordinary gravity/footing pass. */
  advance(dt:number,p?:{x:number;y:number;z:number}) {
    if(!this.available||!(dt>0))return 0;
    if(this.phase==="idle"){
      if(!this.requested||this.doorwayOccupied)return 0;
      this.target=this.requested;this.requested=null;this.phase="closing";
    }
    const rider=!!p && Math.abs(p.y-this.cabin.y)<.66 && Math.abs(localX(p)-LIFT_X)<HALF && Math.abs(localZ(p)-LIFT_Z)<HALF, previous=this.cabin.y;
    const h=Math.min(.12,dt);
    if(this.phase==="closing"){
      // Reopen if a person is standing in the doorway instead of sweeping them through a closed gate.
      const dz=p?Math.abs(localZ(p)-LIFT_Z):0;
      if(p && Math.abs(p.y-this.cabin.y)<.7 && Math.abs(localX(p)-LIFT_X)<1.2 && dz>=1.11 && dz<1.94){
        this.phase="opening";this.target=this.stop;
      } else {
        this.doorOpen=Math.max(0,this.doorOpen-1.15*h);
        if(!this.doorOpen)this.phase="moving";
      }
    } else if(this.phase==="moving"){
      const target=this.target==="roof"?this.center.y:this.streetDoor.y, distance=target-this.cabin.y;
      const cruising=Math.min(6.2,Math.sqrt(2*1.65*Math.abs(distance)));
      this.speed+=finite(cruising-this.speed,-1.65*h,1.65*h);
      const delta=Math.min(Math.abs(distance),this.speed*h);
      this.cabin.y+=Math.sign(distance)*delta;
      if(delta>=Math.abs(distance)){this.cabin.y=target;this.speed=0;this.stop=this.target;this.phase="opening";}
    } else {
      this.doorOpen=Math.min(1,this.doorOpen+1.15*h);if(this.doorOpen===1)this.phase="idle";
    }
    this.sync();return rider?this.cabin.y-previous:0;
  }
  query(x:number,z:number,r:number,out:SolidBox[]){
    if(!this.available || (x-this.center.x)**2+(z-this.center.z)**2>(r+30)**2)return 0;
    let n=0;
    for(const b of this.collisionBoxes){
      const reach=r+b.hx+b.hz;
      if(Math.abs(x-b.x)<=reach && Math.abs(z-b.z)<=reach)out[n++]=b;
    }
    return n;
  }
  update(p:Vector3) {
    const d=this.center.distanceToSquared(p);this.object.visible=this.available&&d<1800**2;
    this.shaft.visible=this.car.visible=d<560**2;
  }
  dispose(){
    this.object.traverse(o=>{if(o instanceof Mesh)o.geometry.dispose();});
    this.material?.dispose();this.glass?.dispose();this.sign?.map?.dispose();this.sign?.dispose();
  }
}
