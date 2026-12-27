import {cityProbe,localGlass} from "./reflections";
import {DoubleSide, ShaderMaterial} from "three";
import {EARTH_CURVE_GLSL, EARTH_LIGHT_GLSL, earthUniforms} from "../light";
import {DESERT_SAND_GLSL} from "./desertShade";
const vertex=`
  ${EARTH_LIGHT_GLSL}
  attribute vec3 dStyle;
  varying vec3 vP,vN,vAir,vThin; varying vec2 vUv; flat varying vec3 style; flat varying vec2 facade;
  void main(){
    facade=vec2(0.);
    #ifdef USE_INSTANCING
      vP=(instanceMatrix*vec4(position,1.)).xyz;
      vN=normalize(mat3(instanceMatrix)*normal);
      vec3 dims=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
      style=instanceColor;
      if(style.x==7.)vUv=uv*dims.xz;
      else if(normal.y>.5){style.x=6.;vUv=uv*dims.xz;}
      else {facade=vec2(abs(normal.x)>.5?dims.z:dims.x,dims.y);vUv=uv*facade;}
    #else
      vP=(modelMatrix*vec4(position,1.)).xyz;vN=mat3(modelMatrix)*normal;vUv=uv;style=dStyle;
    #endif
    vAir=eAerial(vec3(0.),vP);vThin=eAerialAdd(vec3(1.),vP);
    gl_Position=projectionMatrix*viewMatrix*vec4(eBend(vP),1.);
    // The ground lies in layers centimetres apart, which the depth buffer can't tell from the air: each gives way a little to the next.
    if(abs(style.x-7.)<.5)gl_Position.z+=projectionMatrix[3][2]*(1./1.0008-1.);
    if(abs(style.x-9.)<.5)gl_Position.z+=projectionMatrix[3][2]*(1./1.0004-1.);
    if(style.x>12.5)gl_Position.z+=projectionMatrix[3][2]*(1./1.0016-1.);
  }`;
const tools=`
  float hash(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
  float grid(float x,float w){float a=max(.003,fwidth(x));return (1.-smoothstep(w-a,w+a,min(fract(x),1.-fract(x))))*(1.-smoothstep(.24,.72,a));}
  float cell(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
    vec2 q=mod(i,289.);
    #define H(o) fract(sin(dot(q+o,vec2(127.1,311.7)))*43758.5453)
    return mix(mix(H(vec2(0.,0.)),H(vec2(1.,0.)),f.x),mix(H(vec2(0.,1.)),H(vec2(1.,1.)),f.x),f.y);}
  /** Noise that settles to its mean where its grain is finer than a pixel. */
  float grain(vec2 p){float w=max(fwidth(p.x),fwidth(p.y));return w>1.?.5:mix(cell(p),.5,smoothstep(.35,1.,w));}
  /** The share of a pixel a painted band from a to b covers. */
  float band(float x,float a,float b){float w=max(fwidth(x),1e-4);return clamp((min(x+.5*w,b)-max(x-.5*w,a))/w,0.,1.);}
  vec3 glass(float t){return mix(vec3(.13,.30,.34),vec3(.28,.37,.47),t);}
  vec3 stone(float t){return mix(vec3(.43,.306,.198),vec3(.77,.695,.536),t);}
`;
export function cityMaterial(){
  return new ShaderMaterial({uniforms:{...earthUniforms,...cityProbe},vertexShader:vertex,fragmentShader:`
    ${EARTH_LIGHT_GLSL}
    ${tools}
    ${localGlass}
    varying vec3 vP,vN,vAir,vThin;varying vec2 vUv;flat varying vec3 style;flat varying vec2 facade;
    void main(){
      vec3 n=normalize(vN),eye=normalize(cameraPosition-vP),refl=reflect(-eye,n);
      float k=style.x,t=style.y,seed=style.z,d=length(cameraPosition-vP);
      float floorH=mix(3.15,3.9,seed), floorNo=floor((vP.y-6.)/floorH);
      // Fit complete bays into each mapped wall, including narrow end walls.
      float span=k<2.5?mix(1.22,2.3,t):mix(2.05,3.9,t);
      vec2 cell=vec2(vUv.x/span,(vP.y-6.)/floorH);
      if(facade.x>0.){
        vec2 count=max(vec2(1.),floor(facade/vec2(span,floorH)+.5));
        cell=vUv/facade*count;
      }
      float floorLine=grid(cell.y,.043),mullion=grid(cell.x,.047);
      float detail=1.-smoothstep(450.,3200.,d);
      float room=hash(floor(cell)+vec2(floorNo,seed*45.));
      float sun=max(0.,dot(n,eSunDir)),lit=0.;
      if(sun>0.){lit=abs(n.y)>.5?eSun(vP):eSunWall(vP);sun*=lit;}
      // Down between the towers part of the sky is hidden; sunlit walls across the street show there instead.
      float open=mix(.70,1.,smoothstep(4.,90.,vP.y));if(k>2.5&&k<5.5)open*=mix(.72,1.,smoothstep(6.,9.5,vP.y));
      vec3 sky=(eAmbient(n)*open+eSunAt(vP.y)*(sun+.16*(1.-open)))*.31;
      vec3 col;
      if(k<2.5){
        // Heat-reflective curtain walls: vertical sky gradients, spandrels and fins measured in metres.
        float horizon=smoothstep(-.29,.47,refl.y);
        vec3 reflected=mix(vec3(.095,.14,.16),mix(vec3(.38,.51,.615),vec3(.19,.34,.53),max(refl.y,0.)),horizon);
        // Adjacent panes have slightly different tilt and glazing depth.
        vec2 bevel=fract(cell)-.5;
        vec3 tangent=vec3(n.z,0.,-n.x);
        vec3 optical=normalize(n+(tangent*bevel.x+vec3(0.,bevel.y,0.))*.018*detail);
        vec3 ray=reflect(-eye,optical);
        reflected=cityReflection(vP,ray,reflected);
        float facadeAO=mix(.64,1.,smoothstep(5.8,23.,vP.y));
        reflected*=facadeAO;
        // The far plane of a recessed room shifts behind its frame at an angle.
        vec2 roomUV=fract(cell)-vec2(dot(eye,tangent),eye.y)*.19/max(.24,dot(n,eye));
        float wall=step(1.,max(abs(roomUV.x-.5),abs(roomUV.y-.5))*2.);
        float ceiling=step(.87,roomUV.y)*step(roomUV.y,.98);
        vec3 interior=mix(vec3(.024,.036,.041),vec3(.185,.145,.096),wall*.65+ceiling*.25);
        interior+=vec3(.39,.245,.112)*ceiling*step(.59,room)*step(.18,roomUV.x)*step(roomUV.x,.82);
        reflected=mix(reflected,interior,(1.-smoothstep(50.,155.,d))*(.11+.21*room)*max(dot(n,eye),0.));
        vec3 tint=seed<.19?vec3(.38,.292,.20):seed>.73?vec3(.074,.262,.25):glass(t);
        if(seed<.19)reflected*=vec3(1.13,.91,.70);else if(seed>.73)reflected*=vec3(.81,1.08,.99);
        col=mix(tint*sky,reflected,.56+.28*pow(1.-min(1.,abs(dot(n,eye))),3.));
        col*=1.+(room-.44)*.27*detail;
        float blind=step(.76,room)*(1.-smoothstep(.04,.33,fract(cell.y)))*detail;
        col=mix(col,vec3(.45,.44,.39)*sky,blind*.57);
        col=mix(col,col*.47,floorLine);
        col=mix(col,mix(vec3(.39,.44,.45),stone(t),k*.21)*sky,mullion*(k>.5?.87:.45));
        if(k>1.5)col=mix(col,vec3(.52,.52,.45)*sky,grid(cell.x*.25,.075)*.88);
        col+=vec3(1.,.88,.63)*pow(max(dot(refl,eSunDir),0.),105.)*.9*lit;
      }else if(k<5.5){
        vec2 bay=cell;
        vec2 local=abs(fract(bay)-.5);
        float edge=max(local.x-.30,local.y-(k<3.5?.32:.275));
        if(k>3.5&&k<4.5&&fract(bay.y)>.55)edge=max(edge,length(vec2((fract(bay.x)-.5),max(0.,fract(bay.y)-.55)))-.32);
        float aa=max(fwidth(bay.x),fwidth(bay.y));
        float opening=(1.-smoothstep(-aa,aa,edge))*(1.-smoothstep(.36,.85,aa));
        col=stone(t)*sky;
        vec3 pane=glass(t)*(.46+.41*room)+vec3(.1,.14,.16)*max(refl.y,0.);
        if(d<330.){
          // Metal perimeter, recessed reveals and half-drawn fabric blinds.
          float near=1.-smoothstep(65.,320.,d);
          float frame=1.-smoothstep(.013,.029+aa,abs(edge));
          float blind=step(.62,room)*smoothstep(.59,.62,fract(bay.y)+.42*(room-.6));
          float reveal=smoothstep(-.075,-.02,edge)*opening;
          vec3 tint=mix(vec3(.024,.053,.068),vec3(.44,.389,.29)*sky,blind);
          float frost=grid(bay.x-.5,.009)*step(.29,seed);
          float slat=grid(bay.y*27.,.109);
          tint*=1.-blind*.18*slat;
          float fres=.42+.39*pow(1.-clamp(dot(n,eye),0.,1.),3.);
          vec3 environment=cityReflection(vP,refl,mix(vec3(.105,.112,.105),vec3(.36,.51,.61),smoothstep(-.3,.39,refl.y)));
          vec3 window=mix(tint,environment,fres)*(1.-reveal*.59);
          window=mix(window,vec3(.115,.099,.083)*sky,.87*frost);
          pane=mix(pane,window,near);
          vec2 metres=vec2(vUv.x,vP.y);
          float stucco=grain(metres*27.);
          vec2 slab=metres/vec2(1.32,.54);
          float seam=max(grid(slab.x,.006),grid(slab.y,.013));
          col*=1.+near*((stucco-.5)*.13-.16*seam+.062*(hash(floor(slab))-.5));
          float sill=(1.-smoothstep(.30,.33+aa,local.x))*band(fract(bay.y),.185,.218);
          col*=1.-near*.34*sill;
          col=mix(col,vec3(.134,.125,.119)*sky,near*frame);
          col*=1.-near*(.19*grid(bay.y-.045,.005)+.07*grid(bay.x*2.,.006));
          col*=mix(.68,1.,smoothstep(5.98,7.,vP.y));
        }
        col=mix(col,pane,opening*.9);col*=1.-.22*grid(bay.y-.17,.034);
        if(k<3.5)col=mix(col,stone(t+.07)*sky*.64,grid(bay.y-.30,.095)*.86);
      }else if(k<6.5){
        col=mix(stone(t)*.85,vec3(.46,.47,.44),seed*.6)*sky;
        col*=1.-.13*max(grid(vUv.x/3.,.016),grid(vUv.y/3.,.016));
      }else if(k<7.5){
        // Asphalt. t: half the road's width; seed: its length in decimetres, +10000 and +20000 where a crossing joins its start and end.
        float x=vUv.x-t,len=mod(seed,10000.)*.1,ends=floor(seed*.0001);
        float ax=abs(x),wide=step(8.,t),fast=step(12.,t);
        float a=vUv.y,b=len-vUv.y,joined=mod(ends,2.)>.5?a:1e3;if(ends>1.5)joined=min(joined,b);
        bool plain=seed<1.;
        vec2 w=vP.xz;
        float worn=grain(w*.045)*.6+grain(w*.21+7.)*.4,grit=grain(w*7.)*.5+grain(w*23.)*.5;
        float tone=.083+.04*worn+.032*(grit-.5);
        float inner=fast>.5?1.55:wide>.5?1.15:0.,lane=fast>.5?3.45:wide>.5?3.5:4.7;
        float across=(ax-inner)/lane,inLane=fract(across)-.5;
        if(!plain){
          // Wheels polish two tracks, engines drip between them, most where cars wait.
          float track=exp(-pow((abs(inLane)*lane-.82)*2.6,2.)),drip=exp(-pow(inLane*lane*2.4,2.));
          tone+=.012*track-.026*drip*(.35+.65*smoothstep(26.,4.,joined))*grain(vec2(x*2.,a*.16));
        }
        // Trenches dug and filled again, darker and with a tarred seam.
        vec2 dig=w/vec2(9.3,23.);vec2 at=fract(dig)-.5,id=floor(dig);float pick=hash(id+3.);
        if(pick<.2){vec2 e=abs(at)*vec2(9.3,23.)-vec2(.9+2.*hash(id+9.),2.+7.*hash(id+17.));float m=max(e.x,e.y),fw=max(fwidth(w.x)+fwidth(w.y),.01);
          tone*=1.-.2*(1.-smoothstep(-fw,fw,m));tone*=1.-.35*(1.-smoothstep(.03,.03+fw,abs(m)))*(1.-smoothstep(.1,.5,fw));}
        vec3 road=vec3(1.02,1.,.965)*tone;
        // Sand gathers along the kerb.
        float dust=smoothstep(1.7,.0,t-ax)*(plain?0.:1.)*(.25+.75*grain(w*.6));
        road=mix(road,vec3(.36,.29,.20),dust*.42+.06*worn);
        vec2 lid=vec2(x-(inner+lane*.5)*sign(x),mod(a,47.)-19.);float iron=length(lid);
        if(!plain&&iron<.42)road=vec3(.10,.098,.094)*(.75+.5*step(.5,fract(lid.x*8.))*step(.5,fract(lid.y*8.)))*step(.04,abs(iron-.37));
        float paint=0.,yellow=0.;
        if(!plain){
          float dash=band(mod(a,9.),3.,6.6),body=step(8.,joined);
          float lines=0.;
          if(wide>.5){
            for(int i=1;i<(fast>.5?4:2);i++)lines=max(lines,band(ax,inner+lane*float(i)-.07,inner+lane*float(i)+.07)*dash);
            yellow=max(yellow,band(ax,inner-.07+.12,inner+.19)*body);
            lines*=body;
            yellow=max(yellow,band(ax,inner+lane*(fast>.5?4.:2.)-.02,inner+lane*(fast>.5?4.:2.)+.12)*body*fast);
          }else lines=band(ax,0.,.07)*dash*body;
          paint=lines;
          // Give way to people: a zebra and a stop line where a street meets another.
          if(fast<.5&&ax<t-.45)paint=max(paint,band(joined,1.2,4.4)*band(fract(x/1.1+.25),.25,.75));
          float toward=(a<b?x:-x); // negative on the side that drives up to this end: the right
          if(ax>inner)paint=max(paint,band(joined,fast>.5?1.4:5.6,fast>.5?1.9:6.)*step(ax,t-.5)*step(0.,-toward));
          // Lane arrows.
          if(wide>.5&&toward<0.&&joined<24.&&joined>10.){float u=inLane*lane,v=joined-13.;
            paint=max(paint,max(band(u,-.09,.09)*band(v,.6,4.4),step(-1.3,v)*step(v,.7)*(1.-smoothstep(-.02,.02,abs(u)-.42*(v+1.3)/2.))));}
        }
        float scuff=.66+.34*smoothstep(.25,.62,grain(w*1.6)*.6+grain(w*9.)*.4);
        road=mix(road,vec3(.60,.59,.55),paint*scuff*.93);road=mix(road,vec3(.62,.42,.08),yellow*scuff*.9);
        float sheen=.04+.5*pow(1.-max(dot(n,eye),0.),5.);
        col=road*sky+eSky(vec3(refl.x,max(refl.y,.05),refl.z))*sheen*.16*mix(.45,1.,lit);
      }else if(k<8.5){
        vec2 p=vP.xz/1.07;float lines=max(grid(p.x+.5*mod(floor(p.y),2.),.012),grid(p.y,.012));
        col=stone(t)*sky*(.84-.22*lines+.12*(hash(floor(vec2(p.x+.5*mod(floor(p.y),2.),p.y)))-.5)*detail+.16*grain(vP.xz*.35));
      }else if(k<9.5){
        float blades=grain(vP.xz*14.)*.5+grain(vP.xz*41.)*.5,patchy=grain(vP.xz*.35);
        col=mix(vec3(.070,.128,.040),vec3(.155,.205,.066),t*.6+.4*patchy)*(.62+.76*blades)*sky;
      }
      else if(k<10.5){col=vec3(.65,.58,.41)*sky;}
      else if(k<11.5){col=vec3(.095,.135,.144)*sky;}
      else if(k<12.5){
        // Kerbstones a metre long, painted black and yellow where stopping is forbidden.
        col=mix(vec3(.50,.47,.42),vec3(.60,.57,.51),grain(vP.xz*3.))*(1.-.4*grid(vUv.y,.012));
        if(hash(floor(vP.xz/83.)+.5)<.22&&detail>.6)col=mix(col,mod(floor(vUv.y),2.)>.5?vec3(.55,.38,.05):vec3(.045),.86*smoothstep(.1,.45,grain(vP.xz*2.3)+.12));
        col*=sky;
      }else if(k>13.5){
        // The park round the Burj: rings of pale stone, lawns between radial paths, open ground before the shops.
        vec2 p=vP.xz;float r=length(p),turn=atan(p.y,p.x);
        float ray=turn/6.28318*24.,off=(fract(ray)-.5)*6.28318/24.*r,gap=abs(abs(off)-6.28318/48.*r);
        float lake=length((p-vec2(170.,17.))/vec2(96.,118.)),shops=max(abs(p.x)-52.,212.-p.y);
        float lawn=min(min(gap-2.6,min(r-158.,286.-r)),min(abs(r-222.)-3.2,min((lake-1.)*90.,shops)));
        vec2 q=vec2(r/1.5,turn*floor(r/7.5+1.)*6.);float joint=max(grid(q.x,.01),grid(q.y,.01));
        vec3 pave=mix(vec3(.50,.44,.36),vec3(.66,.60,.505),.3+.4*(hash(floor(q)+40.)-.5)*detail+.4*grain(p*.3));
        pave=mix(pave,vec3(.36,.29,.225),grid(r/15.,.018));pave*=1.-.28*joint;
        float aa=max(fwidth(lawn),.01),blades=grain(p*14.)*.5+grain(p*41.)*.5;
        vec3 turf=mix(vec3(.070,.128,.040),vec3(.155,.205,.066),.25+.6*grain(p*.35))*(.62+.76*blades)*(.93+.14*step(.5,fract(r/7.)));
        vec3 base=mix(pave,vec3(.62,.58,.51),smoothstep(-.3-aa,-.3,lawn));base=mix(base,turf,smoothstep(-aa,aa,lawn));
        col=base*sky;
      }else{
        // A paved block, in metres from its middle. t and seed hold the half-widths of the four roads round it.
        vec4 road=vec4(floor(t*.001),mod(t,1000.),floor(seed*.001),mod(seed,1000.))*.1;
        vec4 e=vec4(vUv.x+87.-road.x,87.-road.y-vUv.x,vUv.y+79.-road.z,79.-road.w-vUv.y);
        e+=step(road,vec4(.05))*1e3; // no road on that side
        float in_=min(min(e.x,e.y),min(e.z,e.w));bool byAvenue=min(e.x,e.y)<min(e.z,e.w);
        vec2 plot=floor((vP.xz-vUv)/20.),quarter=step(vec2(0.),vUv);float pick=hash(plot+quarter*31.+5.),side=byAvenue?vUv.y:vUv.x;
        vec3 base;
        if(in_<4.15){
          // The pavement: long slabs across the way, a darker course, a ribbed line to follow for the blind.
          vec2 p=byAvenue?vec2(in_,vUv.y):vec2(in_,vUv.x);
          vec2 q=vec2(p.x/.6,p.y/.3+.5*mod(floor(p.x/.6),2.));
          float joint=max(grid(q.x,.012),grid(q.y,.02)),tile=hash(floor(q));
          base=mix(vec3(.47,.415,.345),vec3(.60,.54,.455),.35+.4*(tile-.5)*detail+.35*grain(vP.xz*.5));
          base=mix(base,vec3(.30,.255,.21),band(in_,.55,.85)+band(in_,2.95,3.15));
          float ribs=band(in_,1.0,1.28);base=mix(base,vec3(.60,.46,.17)*(.8+.35*grid(in_*14.,.25)),ribs*.85);
          base*=1.-.35*joint;
          // A square of earth and gravel round every palm.
          float n4=byAvenue&&max(road.x,road.y)>16.&&min(e.x,e.y)==(road.x>16.?e.x:e.y)?6.:4.,span=byAvenue?158.:174.;
          float along=(fract((side+span*.5)/span*n4)-.5)*span/n4;vec2 pit=abs(vec2(in_-2.1,along));float hole=max(pit.x,pit.y);
          float cellNo=floor((side+span*.5)/span*n4);
          if(mod(cellNo,3.)>.5){
            base=mix(base,vec3(.42,.39,.35),1.-smoothstep(.70,.72+fwidth(hole),hole));
            base=mix(base,mix(vec3(.13,.095,.06),vec3(.30,.24,.17),grain(vP.xz*17.)),1.-smoothstep(.58,.60+fwidth(hole),hole));
          }
          base=mix(base,base*.72,(1.-smoothstep(.25,.6,grain(vP.xz*1.1)))*.28);
        }else if(pick<.36){
          // Parking round the buildings, bay by bay.
          float worn=grain(vUv*.2);base=vec3(1.,.98,.95)*(.115+.05*worn+.03*(grain(vUv*8.)-.5));
          float row=mod(vUv.y+300.,16.),bays=band(fract(vUv.x/2.6),.0,.045)*(band(row,0.,5.)+band(row,11.,16.));
          base=mix(base,vec3(.60,.59,.55),bays*.8*(.6+.4*grain(vUv*3.)));
          base=mix(base,vec3(.50,.47,.42),1.-smoothstep(4.35,4.37+fwidth(in_),in_));
        }else{
          vec2 p=pick<.7?vUv/1.2:vec2(vUv.x+vUv.y,vUv.x-vUv.y)/1.7;
          float joint=max(grid(p.x,.009),grid(p.y,.009)),tile=hash(floor(p)+plot);
          base=mix(vec3(.50,.43,.34),vec3(.66,.60,.50),.3+.35*hash(plot+2.)+.3*(tile-.5)*detail+.25*grain(vUv*.3));
          float inlay=max(grid(vUv.x/9.6,.016),grid(vUv.y/9.6,.016));base=mix(base,vec3(.33,.27,.21),inlay*.75);
          base*=1.-.28*joint;
        }
        base=mix(base,vec3(.55,.44,.30),.16*smoothstep(.45,.85,grain(vP.xz*.13)));
        col=base*sky+eSky(vec3(refl.x,max(refl.y,.05),refl.z))*(.02+.25*pow(1.-max(dot(n,eye),0.),5.))*.12*mix(.45,1.,lit);
      }
      gl_FragColor=vec4(col*vThin+vAir,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`});
}
export function desertMaterial(plan:import("three").Texture){
  return new ShaderMaterial({side:DoubleSide,uniforms:{...earthUniforms,dubaiPlan:{value:plan}},vertexShader:`
    ${EARTH_CURVE_GLSL}
    attribute vec2 dLand;varying vec3 vP,vN;varying vec2 vLand;
    void main(){vP=position;vN=normal;vLand=dLand;gl_Position=projectionMatrix*viewMatrix*vec4(eBend(position),1.);
      // Bare ground gives way to everything laid on it (see cityMaterial).
      gl_Position.z+=projectionMatrix[3][2]*(1./1.004-1.);}`,
    fragmentShader:`
    ${EARTH_LIGHT_GLSL}
    ${DESERT_SAND_GLSL}
    ${tools}
    uniform sampler2D dubaiPlan;
    varying vec3 vP,vN;varying vec2 vLand;
    void main(){
      if(vP.y<0.&&cameraPosition.y>150.)discard; // SEABED: see gulf.ts
      float shore=vLand.x,dune=vLand.y;
      float wind=sin(vP.x*.084+vP.z*.031+1.8*sin(vP.z*.011))*.04+sin(vP.z*.010-vP.x*.025)*.04;
      vec3 bright=mix(vec3(.63,.50,.347),vec3(.77,.64,.415),smoothstep(12.,85.,shore));
      bright=mix(bright,vec3(.70,.425,.219),dune*.80);
      bright+=wind*(.10+.30*dune);
      bright=mix(bright,vec3(.34,.33,.247),1.-smoothstep(-4.,9.,shore));
      vec3 n=normalize(vN);
      if(vP.x>10600.){
        float ease=smoothstep(10600.,12200.,vP.x);
        vec3 rippleNormal=n;
        vec3 sand=sandAlbedo(vP.xz,n,vP.y,length(cameraPosition-vP),rippleNormal);
        n=normalize(mix(n,rippleNormal,ease));
        bright=mix(bright,sand,ease);
      }
      // Baked street coverage stays visible beyond the geometry budget, including on descent.
      vec2 uv=vec2((vP.x+3000.)/16000.,(vP.z+14300.)/30000.);
      if(all(greaterThan(uv,vec2(0.)))&&all(lessThan(uv,vec2(1.)))){
        vec4 plan=texture2D(dubaiPlan,uv);
        float city=smoothstep(50.,75.,shore)*plan.a;
        bright=mix(bright,plan.rgb,city);
        // Staggered paving and sand scattered over the joints of urban yards.
        float nearLot=(1.-smoothstep(26.,106.,length(cameraPosition-vP)))*city;
        if(nearLot>.001&&vP.x<10450.){
          vec2 tile=vP.xz/vec2(.62,.31);
          tile.x+=.5*mod(floor(tile.y),2.);
          float seam=max(grid(tile.x,.006),grid(tile.y,.011));
          float variation=.105*(hash(floor(tile))-.5)+.18*(grain(vP.xz*33.)-.5);
          bright*=1.+nearLot*(variation-.25*seam);
        }
      }
      vec3 col=bright*eDiffuse(n,vP,.99);
      gl_FragColor=vec4(eAerial(col,vP),1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`});
}
