import { residentScale } from "./face";
type Gait = { id: number; walk: number; phase: number; stride: number };

// Solve once per visible resident rather than repeating inverse kinematics on
// every vertex. Rest lengths from figure.ts: hip .91, knee .493, ankle .076.
const TAU = Math.PI*2;
const saturate = (x:number) => Math.min(1,Math.max(0,x));
const smooth = (x:number) => { const t=saturate(x); return t*t*(3-2*t); };
export const motionLayout = { aLeft:4, aRight:4, aArmL:4, aArmR:4, aSpine:4, aBalance:4 };

function foot(d:Float32Array,k:number,cycle:number,side:number,walk:number,run:number,stride:number,drop:number){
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
  const reach=.834-drop-height;
  const bend=Math.acos(Math.min(1,Math.hypot(x,reach)/.834));
  const hip=Math.atan2(x,reach)+bend;
  d[k]=hip;
  d[k+1]=-2*bend;
  d[k+2]=angle-hip+2*bend;
  d[k+3]=x;
}

export function bodyMotion(scales: readonly number[] = residentScale, count = scales.length) {
  // Persist the arms between work, idle and conversation, including interrupted lines.
  const arms=new Float32Array(count*8);
  return (d:Float32Array,o:number,a:Gait,pose:number,time:number,dt:number,slot=a.id)=>{
    const id=a.id,seed=slot*1.73, t=time+seed, scale=scales[id];
    const walk=saturate(a.walk), run=saturate(a.walk-1), ph=a.phase%TAU;
    const cycle=ph/TAU, stride=a.stride/scale;
    const wave=Math.sin(ph), breath=Math.sin(time*(1.4+id*.052)+seed);
    const drop=.008+walk*(.011+.05*Math.cos(ph)**2+.018*run);
    foot(d,o,cycle,-1,walk,run,stride,drop);
    foot(d,o+4,(cycle+.5)%1,1,walk,run,stride,drop);

    const voice=d[o-7], speaking=pose===5;
    const beat=(.5+.5*Math.sin(2.18*t+.6*Math.sin(t*1.5)))**2;
    const emphasis=beat*(.55+.45*voice);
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
      const fade=1-Math.exp(-dt*(walk>.5?19:8));
      arms[k]+=(lift-arms[k])*fade;
      arms[k+1]+=(elbow-arms[k+1])*fade;
      arms[k+2]+=(across-arms[k+2])*fade;
      arms[k+3]+=(palm-arms[k+3])*fade;
      // Opposite arm and leg swing together. The elbow leads the wrist on the return.
      d[dest]=arms[k]*(1-walk)+walk*(side*Math.cos(ph-.15)*(.32+.22*run)-.083-.16*run);
      d[dest+1]=arms[k+1]*(1-walk)+walk*(.44+.16*side*wave+.82*run);
      d[dest+2]=arms[k+2]*(1-walk)+walk*(.06+.12*run);
      d[dest+3]=arms[k+3]*(1-walk)+walk*(.31-.17*run);
    }
    d[o+16]=drop;
    d[o+17]=walk*.11*Math.cos(ph)+(1-walk)*.043*Math.sin(.87*t);
    d[o+18]=walk*(-.031*wave)+(1-walk)*.018*Math.sin(.81*t);
    d[o+19]=-.048*walk-.144*run+.009*breath;
    d[o+20]=breath;
    d[o+21]=walk;
    d[o+22]=Math.sin(t*.85)*.009;
    d[o+23]=run;
  };
}
