import {END,QUAY,START,quayX} from "../earth/dubai/marinaLayout";
import {burst,clamp01,filter,gain,noiseBuffer,thump} from "./synth";

export interface MarinaListener {
  position: {x:number;y:number;z:number};
  matrixWorld: {elements:ArrayLike<number>};
}
type Mix = [water:number, waterPan:number, breeze:number, breezePan:number, voices:number, voicesPan:number];
const silent:Mix=[0,0,0,0,0,0];
const terraces=[6782,6824,6852,6894,7031,7051,7236,7270,7362,7535] as const;
const TAU=Math.PI*2;
function seeded(seed:number){
  return ()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
}
const fade=(a:number,b:number,x:number)=>{
  const t=clamp01((x-a)/(b-a));return 1-t*t*(3-2*t);
};

/** Hearing distance includes the height over the basin. Pan follows the camera, including free look. */
export function marinaMix(listener:MarinaListener,exposure=1,minute=900):Mix{
  const {x,y,z}=listener.position;
  if(z<START-88||z>END+88||y>85||x< -840||x> -405||exposure<=0)return silent;
  const mid=Math.max(START,Math.min(END,z)),edge=quayX(mid);
  const local=fade(15,82,Math.abs(z-mid))*fade(14,61,y)*clamp01(exposure);
  if(local<=0)return silent;
  const bank=x<edge-82?edge-152:edge;
  const wx=bank+(bank===edge?-2.4:3.3),wz=mid+3.5*Math.sin(mid*.089);
  const px=edge+7.3,pz=mid+7.1*Math.sin(mid*.121+1.1);
  const scale=(sx:number,sy:number,sz:number,near:number,far:number)=>
    fade(near,far,Math.hypot(x-sx,(y-sy)*1.5,z-sz))*local;
  const [rx,rz]=[listener.matrixWorld.elements[0],listener.matrixWorld.elements[2]];
  const pan=(sx:number,sz:number)=>{
    const dx=sx-x,dz=sz-z;
    return .84*(dx*rx+dz*rz)/Math.max(4.4,Math.hypot(dx,dz));
  };
  const water=scale(wx,.35,wz,5.2,81),breeze=scale(px,6.7,pz,7,44);
  let first=0,second=0,left=0,right=0;
  for(const z0 of terraces){
    if(Math.abs(z-z0)>34)continue;
    const x0=quayX(z0)+15.2,a=scale(x0,QUAY+1.2,z0,3.3,30);
    if(a>first){second=first;right=left;first=a;left=pan(x0,z0);}
    else if(a>second){second=a;right=pan(x0,z0);}
  }
  const day=((minute%1440)+1440)%1440,hum=.13+.87*(1-fade(349,488,day))*fade(1290,1420,day);
  const blend=Math.max(1e-5,first+second*.61);
  return [water,pan(wx,wz),breeze,pan(px,pz),clamp01(blend)*hum,(left*first+right*second*.61)/blend];
}

const murmurs=new WeakMap<BaseAudioContext,AudioBuffer>();
const vowels=[[620,1280,2550],[395,2120,2900],[535,1830,2570],[470,1020,2350],[315,760,2260]] as const;

/** A bank of unfocused voices. Their breaths and vowel formants have no words or recorded samples. */
export function terraceMurmur(ctx:BaseAudioContext){
  const cached=murmurs.get(ctx);
  if(cached)return cached;
  const rate=16000,len=rate*9,tableLen=128;
  const buf=ctx.createBuffer(1,len,rate),samples=buf.getChannelData(0),random=seeded(11823);
  for(const [base,shift,level] of [[112,1,.81],[151,.90,.77],[192,1.12,.62],[128,1.06,.58]]){
    const table=vowels.map(([f1,f2,f3])=>{
      const wave=new Float32Array(tableLen),h=Math.floor(5600/base),parts:number[]=[];
      for(let i=1;i<=h;i++){
        const peak=(f:number,w:number)=>Math.exp(-1*((base*i-f*shift)/w)**2);
        parts[i]=(.12+1.17*peak(f1,99)+.63*peak(f2,154)+.25*peak(f3,183))/Math.sqrt(i);
      }
      for(let i=0;i<tableLen;i++){
        let s=0;
        for(let j=1;j<=h;j++)s+=Math.sin(i/tableLen*TAU*j+j*.32)*parts[j];
        wave[i]=s*.062;
      }
      return wave;
    });
    let at=Math.floor(random()*.47*rate),phase=random()*tableLen;
    while(at<len){
      const count=2+Math.floor(random()*6),drift=.87+random()*.27;
      for(let j=0;j<count&&at<len;j++){
        const dur=Math.floor((.087+random()*.112)*rate),wave=table[Math.floor(random()*table.length)],
          accent=(.42+random()*.58)*level,rise=.18+random()*.15,arch=.09+random()*.17;
        let breath=0;
        for(let i=0;i<dur&&at<len;i++,at++){
          const u=i/dur,s=Math.min(1,u/rise,(1-u)*3.5),amp=s*s*(3-2*s);
          const voiced=Math.sin(Math.PI*Math.min(1,u*.96+.045))**.55;
          phase=(phase+base*drift*(.94+arch*voiced+.038*u)*tableLen/rate)%tableLen;
          const n=Math.floor(phase),w=wave[n]+(wave[(n+1)%tableLen]-wave[n])*(phase-n);
          breath+=(random()*2-1-breath)*.245;
          samples[at]+=(w*amp*.72+breath*.021*(1-amp)*s)*accent;
        }
        at+=Math.floor((.018+random()*.065)*rate);
      }
      at+=Math.floor((.28+random()*.87)*rate);
    }
  }
  // A quiet overlapping loop edge. Soft saturation limits summation of close voice peaks.
  const edge=Math.floor(rate*.08);
  for(let i=0;i<len;i++){
    const env=Math.min(1,i/edge,(len-1-i)/edge);
    samples[i]=Math.tanh(samples[i]*.92)*env;
  }
  murmurs.set(ctx,buf);
  return buf;
}

type Voice = ReturnType<typeof beds>;
function beds(ctx:AudioContext,out:AudioNode){
  const master=gain(ctx,0),nodes:AudioNode[]=[master],sources:AudioBufferSourceNode[]=[];
  master.connect(out);
  const start=ctx.currentTime;
  const loop=(buffer:AudioBuffer,type:BiquadFilterType,frequency:number,q:number,phase:number)=>{
    const source=ctx.createBufferSource(),tone=filter(ctx,type,frequency,q),volume=gain(ctx,0),pan=ctx.createStereoPanner();
    source.buffer=buffer;source.loop=true;
    source.connect(tone).connect(volume).connect(pan).connect(master);
    source.start(start,phase);
    nodes.push(source,tone,volume,pan);sources.push(source);
    return {volume:volume.gain,pan:pan.pan,tone:tone.frequency,out:pan};
  };
  const water=loop(noiseBuffer(ctx,"pink"),"bandpass",640,.72,1.17);
  const wind=loop(noiseBuffer(ctx,"white"),"bandpass",2940,.99,.38);
  const voices=loop(terraceMurmur(ctx),"lowpass",2300,.67,2.43);
  master.gain.setTargetAtTime(.89,start,.18);
  const random=seeded(78218),at=(p:AudioParam,value:number,t:number,k:number)=>p.setTargetAtTime(value,t,k);
  let lap=start+.95,dock=start+6.3,cafe=start+3.7,stopped=false;
  return {update(m:Mix,t:number){
    const [waterGain,waterPan,windGain,windPan,voicesGain,voicesPan]=m;
    const wave=.64+.19*Math.sin(t*1.94+.32)+.11*Math.sin(t*3.37)+.057*Math.sin(t*7.16);
    const gust=.60+.24*Math.sin(t*.93+.25*Math.sin(t*.31))+.115*Math.sin(t*2.58+.37);
    at(water.volume,waterGain*(.34+.42*wave),t,.13);
    at(water.tone,387+626*wave,t,.15);
    at(water.pan,waterPan,t,.13);
    at(wind.volume,windGain*.26*gust,t,.20);
    at(wind.tone,2370+1710*gust,t,.17);
    at(wind.pan,windPan*.66,t,.21);
    at(voices.volume,voicesGain*.63,t,.21);
    at(voices.tone,665+2360*voicesGain,t,.23);
    at(voices.pan,voicesPan,t,.17);
    if(t>=lap){
      lap=t+.82+random()*2.03;
      if(waterGain>.14){
        burst(ctx,water.out,t,{color:"pink",freq:540+random()*490,freqEnd:355+random()*300,
          peak:waterGain*(.07+random()*.14),attack:.07+random()*.17,decay:.24+random()*.47});
        if(random()>.54)burst(ctx,water.out,t+.14,{color:"white",freq:1900,freqEnd:810,
          peak:waterGain*.052,attack:.032,decay:.27});
      }
    }
    if(t>=dock){
      dock=t+6.9+random()*10.4;
      if(waterGain>.28){
        thump(ctx,water.out,t,181+random()*126,69,.15,waterGain*.026);
        burst(ctx,water.out,t+.016,{color:"pink",freq:1860+random()*1370,freqEnd:655,
          q:1.82,peak:waterGain*.044,attack:.010,decay:.16});
      }
    }
    if(t>=cafe){
      cafe=t+3.1+random()*7.1;
      if(voicesGain>.26){
        const f=1790+random()*1820;
        burst(ctx,voices.out,t,{color:"white",freq:f,freqEnd:f*.72,q:2.35,peak:voicesGain*.061,decay:.10});
        if(random()>.47)thump(ctx,voices.out,t+.11,3200,1460,.095,voicesGain*.021);
      }
    }
  },stop(){
    if(stopped)return;
    stopped=true;
    const t=ctx.currentTime;
    const disconnect=()=>{for(const n of nodes)n.disconnect();};
    if(ctx.state!=="running"){
      if(ctx.state!=="closed")for(const source of sources)source.stop(t);
      disconnect();return;
    }
    master.gain.cancelScheduledValues(t);
    master.gain.setTargetAtTime(0,t,.029);
    sources[0].onended=disconnect;
    for(const source of sources)source.stop(t+.17);
  }};
}

/** At most three continuous sources. All are silent and released away from the waterfront. */
export class MarinaAmbience{
  private voice?:Voice;
  private sampleAt=0;

  constructor(private readonly ctx:AudioContext,private readonly out:AudioNode){}

  update(listener:MarinaListener|null,live:boolean,exposure=1,minute=900){
    if(!listener||!live||this.ctx.state!=="running"){this.stop();return;}
    const time=this.ctx.currentTime;
    if(time<this.sampleAt)return;
    const mix=marinaMix(listener,exposure,minute);
    if(Math.max(mix[0],mix[2],mix[4])<(this.voice ? .012 : .032)){
      this.stop();this.sampleAt=time+.131;return;
    }
    this.voice??=beds(this.ctx,this.out);
    this.voice.update(mix,time);
    this.sampleAt=time+.071;
  }

  stop(){
    this.voice?.stop();
    this.voice=undefined;
    this.sampleAt=0;
  }
}
