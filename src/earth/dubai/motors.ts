import {clamp01,filter,gain,noise,perc,thump} from "../../audio/synth";
import type {Excursion} from "./excursion";

type AudioBus={ctx:AudioContext;out:AudioNode};
type Motion={power:number;speed:number;agl:number;vehicle:Excursion};
type Voice={update(t:number,motion:Motion):void;stop():void};

function voice({ctx,out}:AudioBus,jet:boolean,road?:string):Voice {
  const sources:AudioScheduledSourceNode[]=[];
  const master=gain(ctx);
  master.connect(out);

  const target=(param:AudioParam,value:number,t:number,time=.14)=>param.setTargetAtTime(value,t,time);
  const oscillator=(shape:OscillatorType,frequency:number,level:number,pan:number,series?:PeriodicWave)=>{
    const source=ctx.createOscillator(),volume=gain(ctx,level),panner=ctx.createStereoPanner();
    source.type=shape;source.frequency.value=frequency;panner.pan.value=pan;
    if(series)source.setPeriodicWave(series);
    source.connect(volume).connect(panner).connect(master);source.start();
    sources.push(source);
    return {frequency:source.frequency,volume:volume.gain};
  };
  const wash=(color:"pink"|"brown"|"white",lo:number,hi:number,pan=0)=>{
    const source=noise(ctx,color),hp=filter(ctx,"highpass",lo),lp=filter(ctx,"lowpass",hi);
    const volume=gain(ctx),panner=ctx.createStereoPanner();panner.pan.value=pan;
    source.connect(hp).connect(lp).connect(volume).connect(panner).connect(master);sources.push(source);
    return {lo:hp.frequency,hi:lp.frequency,volume:volume.gain};
  };

  let update:Voice["update"];
  if(road==="metro"){
    const rail=wash("pink",64,560),air=wash("white",560,1680,.32);
    const inverter=oscillator("sine",115,0,-.26),motor=oscillator("triangle",48,0,.18);
    const slider=wash("pink",400,2450,-.52);
    let moving=false,warning=false;
    update=(t,{speed,vehicle})=>{
      if("warning" in vehicle&&"doorPosition" in vehicle){
        const f=Number(vehicle.doorPosition);
        target(slider.volume,.24*f*(1-f),t,.066);
        if(!warning&&vehicle.warning){
          for(const delay of [0,.24,.48]){
            const beep=ctx.createOscillator(),level=gain(ctx,0);
            beep.frequency.value=905;
            beep.connect(level).connect(master);
            perc(level.gain,t+delay,.032,.008,.088);
            beep.start(t+delay);beep.stop(t+delay+.12);
          }
        }
        warning=!!vehicle.warning;
      }
      const v=clamp01(speed/22.2);
      target(rail.hi,390+v*980,t);target(rail.volume,.042+v*.28,t);
      target(air.volume,.018+v*v*.06,t);
      target(inverter.frequency,180+v*556,t,.055);target(inverter.volume,.009*v**.4,t);
      target(motor.frequency,44+v*88,t);target(motor.volume,.005+.024*v,t);
      if(moving&&speed<.06)thump(ctx,master,t,83,44,.19,.036);
      moving=speed>=.06;
    };
  }else if(road){
    const buggy=road==="buggy",drive=oscillator("triangle",58,0,0),pulse=oscillator("sine",114,0,-.15);
    const tyre=wash("pink",100,1300),intake=wash("brown",68,380);
    update=(t,{power,speed,agl})=>{
      const gear=buggy?1:1+Math.floor(speed/10);
      const revs=(buggy?41:34)+speed*(buggy?4.8:6.8)/gear+power*31;
      target(drive.frequency,revs,t,.085);target(pulse.frequency,revs*2.01,t,.06);
      target(drive.volume,.031+.049*power,t);target(pulse.volume,.009+.024*power,t);
      target(tyre.hi,550+speed*53,t);target(tyre.volume,agl>.1?0:Math.min(.25,speed*.009),t);
      target(intake.hi,200+power*610,t);target(intake.volume,.12+.27*power,t);
    };
  }else if(jet){
    const bypass=wash("pink",46,490),core=wash("pink",310,2800,.04);
    const leftWind=wash("pink",180,1550,-.64),rightWind=wash("pink",180,1550,.64);
    const tyres=wash("brown",33,268);
    const fans=[oscillator("triangle",112,0,-.45),oscillator("triangle",115,0,.45)];
    const turbine=oscillator("sine",428,0,0);
    let airborne=false,landing=0;
    update=(t,{power,speed,agl})=>{
      const spool=.26+.74*power,sweep=clamp01(speed/140);
      target(bypass.hi,230+spool*650,t,.29);
      target(bypass.volume,.195+.66*spool**1.35,t,.29);
      target(core.lo,230+spool*304,t,.22);
      target(core.hi,1200+spool*2700,t,.28);
      target(core.volume,.06+.175*power,t,.38);
      const fan=53+235*spool**1.45;
      for(const [i,f] of fans.entries()){
        target(f.frequency,fan*(i===0?.987:1.014),t,.25);
        target(f.volume,.009+.012*power,t,.45);
      }
      target(turbine.frequency,370+457*spool,t,.24);
      target(turbine.volume,.003+.009*power,t,.45);
      for(const wind of [leftWind,rightWind]){
        target(wind.lo,120+sweep*200,t,.2);
        target(wind.hi,940+sweep*1930,t,.26);
        target(wind.volume,.34*sweep**1.8,t,.22);
      }
      const onGround=1-clamp01(agl/2.2);
      target(tyres.volume,onGround*.47*clamp01(speed/79)**1.38,t,.16);
      if(agl>3)airborne=true;
      if(airborne&&agl<.15){
        airborne=false;
        if(speed>20&&t>landing+.6){
          thump(ctx,master,t,88,29,.28,.044);
          landing=t;
        }
      }
    };
  }else{
    const firing=ctx.createPeriodicWave(new Float32Array(7),new Float32Array([0,1,.64,.27,.19,.12,.07]));
    const diesels=[oscillator("sine",29,0,-.39,firing),oscillator("sine",30,0,.39,firing)];
    const exhaust=wash("brown",27,260);
    const spray=[wash("pink",230,1600,-.55),wash("pink",237,1680,.55)];
    const chop=wash("pink",94,470);
    update=(t,{power,speed})=>{
      const run=clamp01(speed/29.5),load=clamp01(.28*run+.82*power),rpm=30+96*load**.79;
      const surge=1+.013*Math.sin(t*7.4)+.01*Math.sin(t*13.6+.63);
      for(const [i,d] of diesels.entries()){
        target(d.frequency,rpm*surge*(i===0?.983:1.017),t,.11);
        target(d.volume,.012+.040*load,t,.17);
      }
      target(exhaust.hi,154+317*load,t,.17);
      target(exhaust.volume,.27+.36*load,t,.23);
      target(chop.volume,(.048+.26*run)*(.69+.18*Math.sin(t*3.8)+.11*Math.sin(t*5.9)),t,.12);
      for(const [i,w] of spray.entries()){
        const wave=.86+.10*Math.sin(t*5.9+i*1.2)+.08*Math.sin(t*4.24+i*.6);
        target(w.hi,1380+2800*run,t,.24);
        target(w.volume,(.046+.46*run**1.4)*wave,t,.16);
      }
    };
  }
  target(master.gain,jet?.86:.76,ctx.currentTime,.16);

  return {
    update,
    stop(){
      const t=ctx.currentTime;
      if(ctx.state==="closed"){master.disconnect();return;}
      master.gain.cancelScheduledValues(t);
      target(master.gain,0,t,.036);
      if(sources.length)sources[0].onended=()=>master.disconnect();
      for(const source of sources)source.stop(t+.24);
    },
  };
}

/** Local vehicle sound joins the game's effects bus only while the player is aboard. */
export class Motors {
  private current?:Voice;
  private audio?:AudioBus;
  private vehicle?:Excursion;
  private jet=false;
  private sampleAt=0;
  private lastSpeed=0;
  private throttle=0;

  update(audio:AudioBus|null,vehicle:Excursion|undefined,jet:boolean){
    if(!audio||!vehicle||audio.ctx.state==="closed"){this.stop();return;}
    if(this.vehicle!==vehicle||this.jet!==jet||this.audio?.ctx!==audio.ctx||this.audio.out!==audio.out){
      this.stop();
      this.audio=audio;this.vehicle=vehicle;this.jet=jet;
      this.current=voice(audio,jet,"kind" in vehicle?String(vehicle.kind):undefined);
      this.sampleAt=audio.ctx.currentTime-.05;
      this.lastSpeed=this.longitudinal(vehicle);
      this.throttle=0;
    }
    const t=audio.ctx.currentTime,dt=t-this.sampleAt;
    if(dt<.037)return;
    const signed=this.longitudinal(vehicle),speed=Math.abs(signed);
    const explicit=vehicle.throttle;
    // Launch thrust changes before the wake catches up. Infer it from the speed response.
    const desired="kind" in vehicle?(explicit??0):jet?(explicit??clamp01(speed/190)):clamp01((speed+(speed-Math.abs(this.lastSpeed))/dt*3.65)/29.5);
    this.throttle+=(desired-this.throttle)*(1-Math.exp(-dt*(jet?2.1:3.9)));
    this.current?.update(t,{power:this.throttle,speed,agl:vehicle.agl,vehicle});
    this.lastSpeed=signed;this.sampleAt=t;
  }

  stop(){
    this.current?.stop();
    this.current=this.audio=this.vehicle=undefined;
  }

  private longitudinal(vehicle:Excursion){
    return vehicle.velocity.x*Math.sin(vehicle.heading)-vehicle.velocity.z*Math.cos(vehicle.heading);
  }
}
