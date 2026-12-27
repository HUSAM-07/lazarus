import { capture, TRACKS } from "../../person/capture";
import { residentScale } from "./face";
type Gait = { id: number; walk: number; phase: number; stride: number };

// Solve once per visible resident rather than repeating inverse kinematics on
// every vertex. Rest lengths from figure.ts: hip .91, knee .493, ankle .076.
const TAU = Math.PI*2;
const LEG=.834;
const REACH=LEG-.001;
const saturate = (x:number) => Math.min(1,Math.max(0,x));
const smooth = (x:number) => { const t=saturate(x); return t*t*(3-2*t); };
export const motionLayout = { aLeft:4, aRight:4, aArmL:4, aArmR:4, aSpine:4, aBalance:4, aFocus:4 };

function footTarget(d:Float32Array,k:number,cycle:number,side:number,walk:number,run:number,stride:number,take:Float32Array,offset:number){
  const support=.5-.11*run;
  const swing=saturate((cycle-support)/(1-support));
  const step=Math.sin(Math.PI*swing);
  // During stance the shoe goes backwards at exactly the speed of the walker.
  // Blend into a swing arc with continuous position and velocity at toe-off.
  const forward=(support*.5-cycle+smooth(swing))*stride;
  const x=side*.045*(1-walk)+walk*forward;
  const roll=walk*(.12*Math.cos(TAU*cycle)*Math.max(0,1-cycle*6)
    -.36*smooth((cycle-support+.12)/.12)*(1-smooth(swing*1.42))
    +.12*smooth((swing-.6)/.4)-run*.37*step);
  // Keep the heel-to-toe roll through stance. Fit the performed ankle
  // arc to this walker's stride, with zero extra lift at both contacts.
  const angle=roll+(walk*take[offset]-roll)*(.46*step*step);
  const clearance=Math.max(0,Math.sin(angle)*(angle<0?-.184:.082))-.076*(1-Math.cos(angle));
  const height=clearance+walk*step*step*(.037+.043*run+.49*take[offset+1]);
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
  const take=new Float32Array(TRACKS);
  // Smoothed head direction and fixation per walker, shared between LODs.
  const gaze=new Float32Array(count*4);
  return (d:Float32Array,o:number,a:Gait,pose:number,time:number,dt:number,slot=a.id)=>{
    const id=a.id,seed=slot*1.73, t=time+seed, scale=scales[id];
    const walk=saturate(a.walk),run=saturate(a.walk-1),ph=(a.phase%TAU+TAU)%TAU;
    const cycle=ph/TAU, stride=a.stride/scale;
    const wave=Math.sin(ph), breath=Math.sin(time*(1.4+id*.052)+seed);
    capture(take,cycle,.5+.46*Math.sin(id*3.76+seed*.51),run);
    const leftDrop=footTarget(d,o,cycle,-1,walk,run,stride,take,8);
    const rightDrop=footTarget(d,o+4,(cycle+.5)%1,1,walk,run,stride,take,12);
    // Let the pelvis lower at a long heel strike. Clamping the leg angle
    // alone lifted the planted shoe whenever its target was out of reach.
    const stepDrop=.012+walk*(.012+.033*Math.cos(ph-.08)**2+.018*run-.61*take[0]);
    const drop=Math.max(stepDrop,leftDrop,rightDrop);
    solveFoot(d,o,drop);
    solveFoot(d,o+4,drop);

    const voice=d[o-7], speaking=pose===5;
    const beat=(.5+.5*Math.sin(1.76*t+.68*Math.sin(t*1.39)))**2;
    const phrase = smooth((Math.sin(t*.91+id)*.54+.47));
    const emphasis=beat*(.13+.87*voice)*(.44+.56*phrase);
    const fade=1-Math.exp(-dt*(walk>.5?19:8));
    const swingBias=.90+.17*Math.sin(id*2.4+1.3)+.028*Math.cos(t*1.74);
    for(let hand=0;hand<2;hand++){
      const right=hand===1, side=right?1:-1;
      const dominant=right!==(id===3||id===5);
      let lift=-.086+side*.041*Math.sin(t*1.4)+.045*Math.sin(seed+side);
      let elbow=.26+side*.065*Math.cos(t*.95)+.06*Math.sin(seed);
      let across=.046, palm=.19+.085*Math.cos(seed+side);
      if(speaking){
        if(dominant){
          lift=.02+.52*emphasis+.07*voice;
          // A relaxed open palm for a longer answer, a smaller beat for a short one.
          elbow=.44+emphasis*1.14;
          across=.04+.39*emphasis+.09*phrase;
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
      // Retarget the actual shoulder and elbow. Limit the amplitudes to
      // clear the apron, jacket and hands on both sides of the body.
      const arm=6+4*hand;
      const shoulder=take[arm]*(1.11+.11*run)*swingBias-.091-.26*run;
      const flex=.122+.53*take[arm+1]+.36*run;
      d[dest]=arms[k]*(1-walk)+walk*shoulder;
      d[dest+1]=arms[k+1]*(1-walk)+walk*flex;
      d[dest+2]=arms[k+2]*(1-walk)+walk*(.06+.12*run);
      d[dest+3]=arms[k+3]*(1-walk)+walk*(.31-.17*run);
    }
    d[o+16]=drop;
    d[o+17]=walk*(.76*take[2]-.51*take[3])+(1-walk)*.043*Math.sin(.83*t);
    d[o+18]=walk*(-.017*wave-.8*take[1])+(1-walk)*.016*Math.sin(.78*t);
    d[o+19]=-.045*walk-.137*run+.010*breath-.76*walk*take[4];
    d[o+20]=breath;
    d[o+21]=walk;
    // Shift onto a resting leg for a few seconds, then transfer weight.
    const rest = Math.tanh(1.86*Math.sin(t*.51+.31*Math.sin(t*.87)));
    d[o+22]=(1-walk)*(.012*rest+.003*breath)+walk*.006*Math.sin(ph-.42);
    d[o+23]=run;

    // Change fixation at irregular intervals, then hold. Eyes lead a turn
    // and settle as the head catches up, including during a conversation.
    const k=slot*4, gazeTime=t*(1.41+.12*Math.cos(seed))+Math.sin(t*1.13)*.43;
    const fix=Math.floor(gazeTime), amt=smooth((gazeTime-fix)*11);
    const gazeX=(1-amt)*Math.sin(fix*4.56+seed)+amt*Math.sin((fix+1)*4.56+seed);
    const gazeY=(1-amt)*Math.cos(fix*2.47)+amt*Math.cos((fix+1)*2.47);
    const headX=d[o-4], headY=d[o-3], attention=saturate(d[o-2]);
    const follow=1-Math.exp(-dt*14);
    gaze[k]+=(headX-gaze[k])*follow;
    gaze[k+1]+=(headY-gaze[k+1])*follow;
    const glanceX=(headX-gaze[k])*.93+headX*.29+gazeX*(.117-.084*attention);
    const glanceY=(headY-gaze[k+1])*.74+headY*.24+gazeY*(.045-.024*attention);
    const settle=1-Math.exp(-dt*51);
    gaze[k+2]+=(Math.max(-.32,Math.min(.32,glanceX))-gaze[k+2])*settle;
    gaze[k+3]+=(Math.max(-.25,Math.min(.25,glanceY))-gaze[k+3])*settle;
    d[o+24]=gaze[k+2];
    d[o+25]=gaze[k+3];
    d[o+26]=(.008+.023*attention)*Math.sin(.92*t+.4*breath)+.017*walk*Math.sin(ph-.37);
    d[o+27]=walk*(.32*take[5]+.008*Math.sin(2*ph-.81))+(1-walk)*.008*breath;

  };
}
