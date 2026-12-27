import { residentScale } from "./face";
type Gait = { id: number; walk: number; phase: number; stride: number };

// Solve once per visible resident rather than repeating inverse kinematics on
// every vertex. Rest lengths from figure.ts: hip .91, knee .493, ankle .076.
const TAU = Math.PI*2;
const LEG=.834;
const REACH=LEG-.001;
const saturate = (x:number) => Math.min(1,Math.max(0,x));
const smooth = (x:number) => { const t=saturate(x); return t*t*(3-2*t); };
export const motionLayout = { aLeft:4, aRight:4, aArmL:4, aArmR:4, aSpine:4, aBalance:4 };

function footTarget(d:Float32Array,k:number,cycle:number,side:number,walk:number,run:number,stride:number){
  const support=.5-.11*run;
  const swing=saturate((cycle-support)/(1-support));
  const step=Math.sin(Math.PI*swing);
  // During stance the shoe goes backwards at exactly the speed of the walker.
  // Blend into a swing arc with continuous position and velocity at toe-off.
  const forward=(support*.5-cycle+smooth(swing))*stride;
  const x=side*.045*(1-walk)+walk*forward;
  const angle=walk*(.12*Math.cos(TAU*cycle)*Math.max(0,1-cycle*6)
    -.36*smooth((cycle-support+.12)/.12)*(1-smooth(swing*1.42))
    +.12*smooth((swing-.6)/.4)-run*.37*step);
  const clearance=Math.max(0,Math.sin(angle)*(angle<0?-.184:.082))-.076*(1-Math.cos(angle));
  const height=clearance+walk*step*step*(.076+.106*run);
  d[k]=angle;
  d[k+1]=height;
  d[k+3]=x;
  return LEG-height-Math.sqrt(Math.max(0,REACH*REACH-x*x));
}

function solveFoot(d:Float32Array,k:number,drop:number){
  const angle=d[k],x=d[k+3],reach=LEG-drop-d[k+1];
  const bend=Math.acos(Math.min(1,Math.hypot(x,reach)/LEG));
  const hip=Math.atan2(x,reach)+bend;
  d[k]=hip;
  d[k+1]=-2*bend;
  d[k+2]=angle-hip+2*bend;
}

export function bodyMotion(scales: readonly number[] = residentScale, count = scales.length) {
  // Persist the arms between work, idle and conversation, including interrupted lines.
  const arms=new Float32Array(count*8);
  return (d:Float32Array,o:number,a:Gait,pose:number,time:number,dt:number,slot=a.id)=>{
    const id=a.id,seed=slot*1.73, t=time+seed, scale=scales[id];
    const walk=saturate(a.walk),run=saturate(a.walk-1),ph=(a.phase%TAU+TAU)%TAU;
    const cycle=ph/TAU, stride=a.stride/scale;
    const wave=Math.sin(ph), breath=Math.sin(time*(1.4+id*.052)+seed);
    const leftDrop=footTarget(d,o,cycle,-1,walk,run,stride);
    const rightDrop=footTarget(d,o+4,(cycle+.5)%1,1,walk,run,stride);
    // Let the pelvis lower at a long heel strike. Clamping the leg angle
    // alone lifted the planted shoe whenever its target was out of reach.
    const stepDrop=.012+walk*(.014+.052*Math.cos(ph)**2+.020*run);
    const drop=Math.max(stepDrop,leftDrop,rightDrop);
    solveFoot(d,o,drop);
    solveFoot(d,o+4,drop);

    const voice=d[o-7], speaking=pose===5;
    const beat=(.5+.5*Math.sin(1.76*t+.68*Math.sin(t*1.39)))**2;
    const emphasis=beat*(.28+.72*voice);
    const fade=1-Math.exp(-dt*(walk>.5?19:8));
    const swingBias=.86+.18*Math.sin(id*2.4+1.3);
    for(let hand=0;hand<2;hand++){
      const right=hand===1, side=right?1:-1;
      const dominant=right!==(id===3||id===5);
      let lift=-.086+side*.041*Math.sin(t*1.4)+.045*Math.sin(seed+side);
      let elbow=.26+side*.065*Math.cos(t*.95)+.06*Math.sin(seed);
      let across=.046, palm=.19+.085*Math.cos(seed+side);
      if(speaking){
        if(dominant){
          lift=.02+.5*emphasis;
          elbow=.44+emphasis*1.14;
          across=.04+.39*emphasis;
          palm=.3+.61*emphasis;
        }else{
          elbow=.28+.55*(1-beat)*voice;
          lift+=.2*voice;
        }
      }else if(pose===4||pose===3){
        const reach=.5+.5*Math.sin(t*(1.33+.08*id)+side);
        lift=dominant ? .29+.42*reach : .27;
        elbow=dominant?1.18-.48*reach:1.21;
        across=.39; palm=.34;
      }else if(pose===1){
        lift=dominant ? .61 : .18; elbow=dominant?1.76:1.15; across=.48; palm=.56;
      }else if(pose===2){
        lift=-.2; elbow=.55; across=.08; palm=.22;
      }
      const k=slot*8+hand*4, dest=o+8+4*hand;
      arms[k]+=(lift-arms[k])*fade;
      arms[k+1]+=(elbow-arms[k+1])*fade;
      arms[k+2]+=(across-arms[k+2])*fade;
      arms[k+3]+=(palm-arms[k+3])*fade;
      // Opposite arm and leg swing together. The elbow leads the wrist on the return.
      d[dest]=arms[k]*(1-walk)+walk*(side*Math.cos(ph-.13)*(.32+.22*run)*swingBias-.083-.16*run);
      d[dest+1]=arms[k+1]*(1-walk)+walk*(.39+.082*swingBias+.18*side*Math.sin(ph-.32)+.79*run);
      d[dest+2]=arms[k+2]*(1-walk)+walk*(.06+.12*run);
      d[dest+3]=arms[k+3]*(1-walk)+walk*(.31-.17*run);
    }
    d[o+16]=drop;
    d[o+17]=walk*(.104*Math.cos(ph-.11)+.013*Math.sin(2*ph))+(1-walk)*.043*Math.sin(.83*t);
    d[o+18]=walk*(-.024*wave-.004*Math.sin(2.0*ph))+(1-walk)*.016*Math.sin(.78*t);
    d[o+19]=-.045*walk-.137*run+.010*breath+.014*walk*Math.sin(2*ph-.85);
    d[o+20]=breath;
    d[o+21]=walk;
    d[o+22]=Math.sin(t*.85)*.009;
    d[o+23]=run;
  };
}
