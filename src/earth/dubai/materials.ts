import {DoubleSide, ShaderMaterial} from "three";
import {EARTH_CURVE_GLSL, EARTH_LIGHT_GLSL, earthUniforms} from "../light";
const vertex=`
  ${EARTH_LIGHT_GLSL}
  attribute vec3 dStyle;
  varying vec3 vP,vN,vAir,vThin; varying vec2 vUv; flat varying vec3 style;
  void main(){
    vP=(modelMatrix*vec4(position,1.)).xyz;vN=mat3(modelMatrix)*normal;vUv=uv;style=dStyle;
    vAir=eAerial(vec3(0.),vP);vThin=eAerialAdd(vec3(1.),vP);
    gl_Position=projectionMatrix*viewMatrix*vec4(eBend(vP),1.);
  }`;
const tools=`
  float hash(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
  float grid(float x,float w){float a=max(.003,fwidth(x));return (1.-smoothstep(w-a,w+a,min(fract(x),1.-fract(x))))*(1.-smoothstep(.24,.72,a));}
  vec3 glass(float t){return mix(vec3(.13,.30,.34),vec3(.28,.37,.47),t);}
  vec3 stone(float t){return mix(vec3(.43,.306,.198),vec3(.77,.695,.536),t);}
`;
export function cityMaterial(){
  return new ShaderMaterial({uniforms:{...earthUniforms},vertexShader:vertex,fragmentShader:`
    ${EARTH_LIGHT_GLSL}
    ${tools}
    varying vec3 vP,vN,vAir,vThin;varying vec2 vUv;flat varying vec3 style;
    void main(){
      vec3 n=normalize(vN),eye=normalize(cameraPosition-vP),refl=reflect(-eye,n);
      float k=style.x,t=style.y,seed=style.z,d=length(cameraPosition-vP);
      float floorH=mix(3.15,3.9,seed), floorNo=floor((vP.y-6.)/floorH);
      vec2 cell=vec2(vUv.x/mix(1.22,2.3,t),(vP.y-6.)/floorH);
      float floorLine=grid(cell.y,.043),mullion=grid(cell.x,.047);
      float detail=1.-smoothstep(450.,3200.,d);
      float room=hash(floor(cell)+vec2(floorNo,seed*45.));
      float sun=max(0.,dot(n,eSunDir));vec3 sky=(eAmbient(n)*.27+eSunAt(vP.y)*sun*.31);
      vec3 col;
      if(k<2.5){
        // Heat-reflective curtain walls: vertical sky gradients, spandrels and fins measured in metres.
        float horizon=smoothstep(-.29,.47,refl.y);
        vec3 reflected=mix(vec3(.095,.14,.16),mix(vec3(.38,.51,.615),vec3(.19,.34,.53),max(refl.y,0.)),horizon);
        float neighbor=sin((refl.x+refl.z*.42)*47.+seed*57.)*.07+sin(refl.x*17.)*.12;
        reflected*=mix(.63,1.,smoothstep(neighbor-.03,neighbor+.065,refl.y));
        vec3 tint=seed<.19?vec3(.38,.292,.20):seed>.73?vec3(.074,.262,.25):glass(t);
        if(seed<.19)reflected*=vec3(1.13,.91,.70);else if(seed>.73)reflected*=vec3(.81,1.08,.99);
        col=mix(tint*sky,reflected,.49+.26*pow(1.-abs(dot(n,eye)),3.));
        col*=1.+(room-.44)*.27*detail;
        float blind=step(.76,room)*(1.-smoothstep(.04,.33,fract(cell.y)))*detail;
        col=mix(col,vec3(.45,.44,.39)*sky,blind*.57);
        col=mix(col,col*.47,floorLine);
        col=mix(col,mix(vec3(.39,.44,.45),stone(t),k*.21)*sky,mullion*(k>.5?.87:.45));
        if(k>1.5)col=mix(col,vec3(.52,.52,.45)*sky,grid(cell.x*.25,.075)*.88);
        col+=vec3(1.,.88,.63)*pow(max(dot(refl,eSunDir),0.),105.)*.9;
      }else if(k<5.5){
        vec2 bay=vec2(vUv.x/mix(2.05,3.9,t),(vP.y-6.)/floorH);
        vec2 local=abs(fract(bay)-.5);
        float edge=max(local.x-.30,local.y-(k<3.5?.32:.275));
        if(k>3.5&&k<4.5&&fract(bay.y)>.55)edge=max(edge,length(vec2((fract(bay.x)-.5),max(0.,fract(bay.y)-.55)))-.32);
        float aa=max(fwidth(bay.x),fwidth(bay.y));
        float opening=(1.-smoothstep(-aa,aa,edge))*(1.-smoothstep(.36,.85,aa));
        col=stone(t)*sky;
        vec3 pane=glass(t)*(.46+.41*room)+vec3(.1,.14,.16)*max(refl.y,0.);
        col=mix(col,pane,opening*.9);col*=1.-.22*grid(bay.y-.17,.034);
        if(k<3.5)col=mix(col,stone(t+.07)*sky*.64,grid(bay.y-.30,.095)*.86);
      }else if(k<6.5){
        col=mix(stone(t)*.85,vec3(.46,.47,.44),seed*.6)*sky;
        col*=1.-.13*max(grid(vUv.x/3.,.016),grid(vUv.y/3.,.016));
      }else if(k<7.5){
        float lane=grid(vUv.x/3.40+.5,.021),dash=step(.42,fract(vUv.y/9.));
        float tire=.07*cos(vUv.x/3.4*6.283)*detail;
        col=vec3(.093+tire*.25,.10+tire*.25,.111+tire*.25)*sky;
        col=mix(col,vec3(.67,.68,.64)*sky,lane*dash);
      }else if(k<8.5){
        vec2 p=vP.xz/1.07;float lines=max(grid(p.x+.5*mod(floor(p.y),2.),.019),grid(p.y,.019));
        col=stone(t)*sky*(.90-.17*lines);
      }else if(k<9.5){col=mix(vec3(.078,.146,.06),vec3(.16,.225,.074),t)*sky;}
      else if(k<10.5){col=vec3(.65,.58,.41)*sky;}
      else if(k<11.5){col=vec3(.095,.135,.144)*sky;}
      else{col=stone(t)*sky;}
      gl_FragColor=vec4(col*vThin+vAir,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`});
}
export function desertMaterial(){
  return new ShaderMaterial({side:DoubleSide,uniforms:{...earthUniforms},vertexShader:`
    ${EARTH_CURVE_GLSL}
    attribute vec2 dLand;varying vec3 vP,vN;varying vec2 vLand;
    void main(){vP=position;vN=normal;vLand=dLand;gl_Position=projectionMatrix*viewMatrix*vec4(eBend(position),1.);}`,
    fragmentShader:`
    ${EARTH_LIGHT_GLSL}
    varying vec3 vP,vN;varying vec2 vLand;
    void main(){
      if(vP.y<0.&&cameraPosition.y>150.)discard; // SEABED: see gulf.ts
      float shore=vLand.x,dune=vLand.y;
      float wind=sin(vP.x*.084+vP.z*.031+1.8*sin(vP.z*.011))*.04+sin(vP.z*.010-vP.x*.025)*.04;
      vec3 bright=mix(vec3(.63,.50,.347),vec3(.77,.64,.415),smoothstep(12.,85.,shore));
      bright=mix(bright,vec3(.70,.425,.219),dune*.80);
      bright+=wind*(.10+.30*dune);
      bright=mix(bright,vec3(.34,.33,.247),1.-smoothstep(-4.,9.,shore));
      vec3 col=bright*eDiffuse(normalize(vN),vP,.99);
      gl_FragColor=vec4(eAerial(col,vP),1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`});
}
