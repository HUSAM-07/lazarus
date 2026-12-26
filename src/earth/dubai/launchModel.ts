import {Group,MeshStandardMaterial} from "three";
import {withEarthLight} from "../light";
import type {Point} from "./landmarkIslands";
import {Batch,bright,landmarkMaterial,silver,skin,type P2} from "./landmarkKit";

const midnight=skin(0x173746,2),ceramic=skin(0xe8ebdf),edge=skin(0xa9b4aa,2),boot=skin(0x3c766f,2),
  teal=skin(0x246f72,2),rubber=skin(0x273031),teak=skin(0xb99b73),plank=skin(0x705c46),
  canvas=skin(0x344855),cushion=skin(0xe7dccc),seam=skin(0xbca992),dash=skin(0x364346),
  display=skin(0x4ba6a6,6),lemon=skin(0xefc977,6),green=skin(0x78ef9c,6),red=skin(0xff695e,6);

// [longitudinal station, upper half-beam, deck edge height]. The first station is the stem.
const sections=[
  [-6.35,.035,1.79],[-5.87,.48,1.64],[-5.03,1.10,1.55],[-3.73,1.58,1.51],
  [-2.08,1.86,1.49],[-.18,1.97,1.44],[1.8,1.96,1.36],[3.86,1.77,1.28],[4.55,1.55,1.15],
] as const;
const helmX=.72;
export const HELM_EYE:Point=[helmX,2.38,-.57];
export const HELM_SEAT:Point=[helmX,1.68,-.55];
export const HELM_WHEEL={x:helmX,y:2.08,z:-1.17,rake:.55,radius:.185};

function hatch(batch:Batch,x:number,z:number,w:number,d:number,y:number) {
  batch.box(x,z,w,d,y,y+.039,edge);
  batch.box(x,z,w-.088,d-.088,y+.038,y+.053,ceramic);
  batch.box(x,z,.19,.05,y+.052,y+.067,rubber);
}

export function createLaunchModel() {
  const group=new Group(),body=new Batch(),detail=new Batch(),screen=new Batch(),wheelParts=new Batch();
  group.name="Mina 07 motor launch";
  for(let i=1;i<sections.length;i++){
    const [za,wa,ha]=sections[i-1],[zb,wb,hb]=sections[i];
    for(const side of [-1,1]){
      const station=(w:number,h:number,z:number):Point[]=>[
        [side*w*.11,-.69+.50*Math.max(0,(-z-4.7)/1.8),z+.20*Math.max(0,(-z-4.2)/2.1)],
        [side*w*.67,-.31,z],[side*w*.91,.14,z],[side*w*.94,.24,z],
        [side*w*.99,h-.22,z],[side*w,h-.14,z],[side*w,h,z],
      ];
      const a=station(wa,ha,za),b=station(wb,hb,zb),colors=[midnight,midnight,boot,ceramic,teal,ceramic];
      for(let j=1;j<a.length;j++)body.face([a[j-1],b[j-1],b[j],a[j]],colors[j-1],[side,0,0]);
      const stepA=i<5?ha:1.12,stepB=i<4?hb:1.12;
      body.face([[side*wa,ha,za],[side*wb,hb,zb],[side*wb*.83,hb,zb],[side*wa*.83,ha,za]],ceramic,[0,1,0]);
      body.face([[side*wa*.83,ha,za],[side*wb*.83,hb,zb],[side*wb*.83,stepB,zb],[side*wa*.83,stepA,za]],ceramic,[-side,0,0]);
      detail.beam([side*wa,ha-.024,za],[side*wb,hb-.024,zb],.032,edge,6);
    }
    const a=i<5?ha:1.12,b=i<4?hb:1.12;
    body.face([[-wa*.84,a,za],[wa*.84,a,za],[wb*.84,b,zb],[-wb*.84,b,zb]],i<4?ceramic:teak,[0,1,0]);
  }
  body.face([[-1.10,-.36,4.55],[1.10,-.36,4.55],[1.55,1.15,4.55],[-1.55,1.15,4.55]],midnight,[0,0,1]);
  body.box(0,4.71,3.08,.93,.55,1.04,ceramic);
  body.box(0,4.78,2.89,.75,1.041,1.06,teak);
  body.box(0,3.86,2.83,.4,1.1,1.92,ceramic);
  body.box(0,3.62,2.78,.36,1.72,1.96,cushion);
  body.box(0,3.15,2.83,1,1.12,1.62,ceramic);
  detail.box(0,3.14,2.76,.9,1.60,1.735,cushion);
  for(const x of [-.49,.49])detail.box(x,3.13,.018,.86,1.733,1.746,seam);
  for(const side of [-1,1]) {
    body.box(side*1.43,1.76,.40,1.95,1.11,1.59,ceramic);
    detail.box(side*1.45,1.76,.35,1.87,1.57,1.68,cushion);
    detail.box(side*.72,-.61,.42,.45,1.12,1.52,midnight);
    detail.box(side*.72,-.69,.76,.8,1.48,1.62,cushion);
    detail.box(side*.72,-.30,.75,.19,1.61,2.13,cushion);
    detail.box(side*.72,-.206,.63,.04,1.71,2.05,seam);
    const nav=side===1?green:red;
    detail.box(side*1.82,-2.29,.20,.23,1.49,1.55,midnight);
    detail.box(side*1.86,-2.33,.105,.16,1.55,1.61,nav);
    for(const z of [-2.72,3.78]){
      const x=side*(z<0?1.38:1.56);
      detail.box(x,z,.11,.33,1.49,1.55,silver);
      detail.box(x,z,.065,.30,1.55,1.62,edge);
    }
  }

  const rail:Point[]=[[.093,1.91,-6.14],[.58,1.95,-5.62],[1.12,1.94,-4.93],[1.62,1.91,-3.55],[1.81,1.64,-2.57]];
  for(const side of [-1,1]){
    for(let i=1;i<rail.length;i++){
      const [x,y,z]=rail[i], [a,b,c]=rail[i-1];
      detail.beam([side*a,b,c],[side*x,y,z],.026,silver,6);
      if(i<rail.length-1)detail.beam([side*x,1.54,z],[side*x,y,z],.020,silver,5);
    }
  }
  hatch(detail,0,-3.57,.85,.92,1.524);
  detail.beam([0,1.76,-6.2],[0,1.59,-6.58],.038,silver,8);
  detail.beam([-.12,1.68,-6.39],[.12,1.68,-6.39],.03,silver,6);

  // The companionway and helm sit behind a broken-back windscreen.
  body.box(0,-1.87,3.04,1.13,1.11,1.92,ceramic);
  body.box(0,-1.51,2.88,.44,1.79,2.12,dash);
  detail.box(-.6,-1.275,.55,.045,1.29,1.83,edge);
  detail.box(-.60,-1.25,.47,.038,1.32,1.80,rubber);
  detail.box(helmX,-1.61,.78,.33,2.10,2.155,rubber);
  detail.box(helmX-.13,-1.62,.42,.26,2.153,2.169,display);
  detail.box(helmX+.23,-1.61,.20,.22,2.16,2.173,teal);
  detail.box(helmX,-1.18,.48,.33,1.13,1.39,rubber);
  for(let i=0;i<4;i++)detail.cylinder(helmX+.155+i*.105,-1.436,.028,.025,2.105,2.132,bright,8);
  body.box(1.38,-.94,.30,.66,1.14,1.72,dash);
  detail.beam([1.374,1.73,-.91],[1.39,1.94,-1.05],.019,silver,6);
  detail.beam([1.355,1.94,-1.05],[1.44,1.94,-1.05],.040,rubber,7);
  const aft:Point[]=[[-1.58,1.57,-.82],[-1.47,1.95,-2.19],[1.47,1.95,-2.19],[1.58,1.57,-.82]];
  const upper:Point[]=[[-1.52,1.72,-.82],[-1.33,2.55,-1.83],[1.33,2.55,-1.83],[1.52,1.72,-.82]];
  for(let i=1;i<aft.length;i++){
    screen.face([aft[i-1],aft[i],upper[i],upper[i-1]],ceramic,[0,0,1]);
    detail.beam(aft[i-1],aft[i],.032,rubber,6);
    detail.beam(upper[i-1],upper[i],.033,edge,6);
    detail.beam(aft[i-1],upper[i-1],.027,edge,6);
  }
  detail.beam(aft[3],upper[3],.027,edge,6);
  detail.beam([0,1.95,-2.19],[0,2.55,-1.83],.029,edge,6);

  const roof:P2[]=[[-1.53,-1.93],[-1.29,-2.19],[1.29,-2.19],[1.53,-1.93],
    [1.64,1.76],[1.36,2.17],[-1.36,2.17],[-1.64,1.76]];
  body.loft(roof,roof,3.21,3.37,canvas,ceramic);
  body.face(roof.map(([x,z]):Point=>[x,3.21,z]),canvas,[0,-1,0]);
  for(const side of [-1,1]){
    body.beam([side*1.49,1.61,1.92],[side*1.45,3.28,1.39],.060,silver,9);
    body.beam([side*1.48,2.17,-1.33],[side*1.39,3.25,-1.39],.045,silver,8);
  }
  body.cylinder(0,-.21,.13,.13,3.35,3.64,edge,8);
  body.box(0,-.21,1.01,.15,3.63,3.75,ceramic);
  detail.beam([.81,1.06,5.15],[.81,.26,5.15],.021,silver,7);
  detail.beam([1.14,1.06,5.15],[1.14,.26,5.15],.021,silver,7);
  for(let i=0;i<4;i++)detail.beam([.81,.32+i*.20,5.15],[1.14,.32+i*.20,5.15],.019,silver,7);
  detail.beam([.96,3.34,.32],[1.07,4.06,.52],.015,rubber,5);
  detail.cylinder(0,1.25,.035,.035,3.36,3.73,edge,7);
  detail.cylinder(0,1.25,.056,.054,3.72,3.82,lemon,8);
  for(let i=-8;i<=8;i++){
    const x=i*.163;
    detail.box(x,1.22,.014,3.04,1.123,1.131,plank);
    detail.box(x,4.78,.013,.70,1.061,1.069,plank);
  }
  for(let i=0;i<18;i++){
    const a=i*Math.PI/9,b=(i+1)*Math.PI/9;
    wheelParts.beam([Math.cos(a)*.185,Math.sin(a)*.185,0],[Math.cos(b)*.185,Math.sin(b)*.185,0],.021,rubber,7);
    if(i%6===0)wheelParts.beam([0,0,0],[Math.cos(a)*.177,Math.sin(a)*.177,0],.016,silver,5);
  }
  wheelParts.beam([0,0,-.055],[0,0,.035],.054,midnight,12);

  const material=landmarkMaterial(),glass=withEarthLight(new MeshStandardMaterial({
    color:0x658e94,roughness:.20,metalness:.32,transparent:true,opacity:.26,depthWrite:false,side:2,
  }));
  const surface=body.mesh("Launch hull and deck",material),fittings=detail.mesh("Launch deck fittings",material),
    glazing=screen.mesh("Clear windscreen",glass),wheel=wheelParts.mesh("Helm wheel",material);
  const wheelMount=new Group();
  wheelMount.position.set(HELM_WHEEL.x,HELM_WHEEL.y,HELM_WHEEL.z);
  wheelMount.rotation.x=-HELM_WHEEL.rake;
  wheelMount.add(wheel);
  glazing.renderOrder=5;
  group.add(surface,fittings,glazing,wheelMount);
  return {group,surface,wheel,dispose(){
    for(const mesh of [surface,fittings,glazing,wheel])mesh.geometry.dispose();
    material.dispose();glass.dispose();group.removeFromParent();
  }};
}
