import { ShaderMaterial, SRGBColorSpace, TextureLoader } from "three";
import { CITY_FRAGMENT, CITY_VERTEX } from "../city/glsl";
import { earthUniforms } from "../light";
import { AIR_FRAGMENT, AIR_VERTEX, PAINT_GLSL } from "../street/mesh";
import { dubaiPortraits } from "./face";
import { DUBAI_FRAGMENT_GLSL, DUBAI_VERTEX_GLSL } from "./faceShader";

const varyings = /* glsl */ `
varying vec3 vWp, vN, vP;
flat varying vec3 vBase;
flat varying vec3 vPart;
varying vec2 vHairUV;
#ifdef DUBAI_VISITOR
flat varying float vWear;
#endif
`;

const vertexShader = /* glsl */ `
${CITY_VERTEX}
${AIR_VERTEX}
${PAINT_GLSL}
${DUBAI_VERTEX_GLSL}
${varyings}
attribute vec4 aPos, aSet, aLeft, aRight, aArmL, aArmR, aSpine, aBalance;

mat2 rot(float a) {
  float c=cos(a),s=sin(a);
  return mat2(c,s,-s,c);
}
void bend(inout vec3 p,inout vec3 n,vec2 joint,float angle){
  mat2 m=rot(angle);
  p.xy=joint+m*(p.xy-joint);
  n.xy=m*n.xy;
}

void main(){
  vec3 p=position,n=normal.xyz;
  int id=int(aExpression.x);
  float bone=aPaint.a, slot=aPaint.r, side=sign(position.z);
  bool head=bone==5. || bone==6. || bone==10. || bone==11.;
  bool leg=bone==1. || bone==2., arm=bone==3. || bone==4.;
  #ifdef DUBAI_VISITOR
  bool apron=false;
  vWear=aSet.z;
  #else
  bool apron=id==0 || id==6;
  #endif
  bool hide=(bone==7. && !apron) || (bone==10. && id!=0 && id!=5);
  vExpression=vec4(aExpression.yzw,aLook.w);
  vGaze=clamp(aLook.x*2.6,-1.,1.);
  vPart=vec3(float(id),bone,slot);
  vBase=slot==4. ? uDubaiHair[id].rgb : uDubaiSkin[id].rgb;
  vP=position;
  vHairUV=aUv;

  float wide=id==0?.92:id==1?1.045:id==2?1.09:id==3?.87:id==4?1.12:id==5?.958:id==6?.89:1.024;
  float waist=id==2?1.12:id==4?1.18:id==7?.93:id==5?1.02:.98;
  float breath=aBalance.x, motion=aBalance.y;
  if(leg){
    vec4 angles=bone==1.?aLeft:aRight;
    float taper=smoothstep(.742,.88,p.y);
    float fit=wide*mix(1.,waist,smoothstep(.62,.85,p.y)*.35);
    p.z=(side*.093+(p.z-side*.093)*fit)*(1.-.24*taper);
    p.x*=1.-.24*taper;
    float hipBlend=1.-smoothstep(.74,.87,position.y);
    // Skin the joints across several rings, leaving the shoes rigid.
    bend(p,n,vec2(0.,.076),angles.z*(1.-smoothstep(.13,.24,position.y)));
    bend(p,n,vec2(0.,.493),angles.y*(1.-smoothstep(.42,.55,position.y)));
    bend(p,n,vec2(0.,.91),angles.x*hipBlend);
    p.z+=aSpine.z*smoothstep(.1,.89,position.y);
  }else{
    if(head){
      poseResidentHead(p,bone,id);
      if(bone==11.){
        if(slot==13.)p.y-=.0058*pow(clamp(aExpression.y,0.,1.),1.35);
        p.z*=1.-.12*aExpression.z;
      }
      // The neck flares towards the trapezius, under the shirt collar.
      float neck=1.-smoothstep(1.456,1.526,position.y);
      p.z*=1.+neck*(.195+.69*(wide-1.));
      p.x+=.007*neck;
      // Let the gathered hair and tips trail the change of direction.
      if(bone==6.||bone==10.){
        float freeTip=bone==10.?1.:(aUv.y>=2.?1.:smoothstep(.5,1.,aUv.y));
        p.y+=freeTip*motion*.0025*sin(aSet.x*2.-.95);
        p.z+=freeTip*(aSpine.y*.018+aBalance.z*.25);
      }
      float attention=aLook.z;
      float glance=(.15-.14*attention)*sin(eTime*.72+aSet.z*37.)+aLook.x;
      mat2 yaw=rot(glance-aSpine.y*.8);
      p.xz=yaw*p.xz;
      n.xz=yaw*n.xz;
      float down=aSet.w==1.?-.23:aSet.w==4.?-.115:0.;
      bend(p,n,vec2(-.02,1.5),aLook.y+down*(1.-attention)-aSpine.w*.69);
    }else if(arm){
      vec4 angles=bone==3.?aArmL:aArmR;
      // Rotate the palms out during speech. Each finger uncurls around its root.
      float fingers=1.-smoothstep(.754,.782,p.y);
      // Flex the two outer fingers first. The thumb opposes the grip.
      float outer=1.-smoothstep(-.01,.057,p.x);
      if(p.y<.85){
        float curl=(1.-angles.w)*(.85+.33*outer)-.38+aBalance.w*.53;
        mat2 grip=rot(side*curl*fingers);
        vec2 knuckle=vec2(.776,side*.237);
        p.yz=knuckle+grip*(p.yz-knuckle);
        n.yz=grip*n.yz;
      }
      float wrist=1.-smoothstep(.843,.988,position.y);
      mat2 roll=rot(-side*(angles.w-.17)*1.51*wrist);
      vec2 axis=vec2(.014,side*.237);
      p.xz=axis+roll*(p.xz-axis);
      n.xz=roll*n.xz;
      bend(p,n,vec2(-.005,1.13),angles.y*(1.-smoothstep(1.055,1.209,position.y)));
      bend(p,n,vec2(-.005,1.38),angles.x*(1.-smoothstep(1.301,1.415,position.y)));
      float inward=min(angles.z,atan(.141,max(.036,p.x-.014)));
      mat2 adduct=rot(-side*inward*(1.-smoothstep(1.12,1.38,position.y)));
      p.xz=axis+adduct*(p.xz-axis);
      n.xz=adduct*n.xz;
      // Let the elbows rest against the ribs. Keep clearance for the moving hands.
      float elbow=smoothstep(.83,1.06,position.y)*(1.-smoothstep(1.26,1.4,position.y));
      p.z+=side*((wide-1.)*.189-.011-.009*elbow+.008*motion);
      p.z-=side*.014*smoothstep(1.31,1.411,position.y);
      p.y+=.004*breath-.009*smoothstep(1.15,1.4,position.y);
      float seam=smoothstep(1.287,1.42,position.y);
      n=normalize(mix(n,normalize(vec3(p.x+.013,.065,side*.05)),.66*seam));
      p.y-=.014*seam*smoothstep(.162,.229,abs(p.z));
    }else{
      float ribs=smoothstep(1.04,1.28,p.y)*(1.-smoothstep(1.34,1.48,p.y));
      float lower=1.-smoothstep(1.04,1.35,p.y);
      float fit=mix(wide,1.,smoothstep(1.39,1.47,p.y));
      p.z*=fit*mix(1.,waist,lower*.45);
      p.x*=mix(1.,waist,lower)+.024*breath*ribs;
      p.y+=.004*breath*ribs-.010*smoothstep(1.15,1.4,position.y);
      p.y-=(slot==5.?.039:.021)*smoothstep(1.418,1.465,position.y)*smoothstep(-.04,.046,p.x);
      // Leave enough ease over both thighs as the leading knee lifts.
      float hemEase=1.-smoothstep(.79,1.04,p.y);
      p.z*=1.+.052*hemEase;
      p.x*=1.+.096*hemEase;
      if(bone==0. && position.y<.94){
        float leading=max(aLeft.x,aRight.x);
        p.x+=smoothstep(-.08,.09,p.x)*max(0.,leading)*.083*(1.-smoothstep(.81,.94,position.y));
      }
      if(bone==7.) {
        float hem=1.-smoothstep(.67,.94,p.y);
        float legAngle=mix(aLeft.x,aRight.x,smoothstep(-.11,.11,p.z));
        p.x+=hem*(.25*max(0.,legAngle)+.012*sin(aSet.x+position.z*12.)*motion)*smoothstep(-.11,.05,p.x);
        p.x-=hem*.175*max(0.,-legAngle)*(1.-smoothstep(-.12,.03,p.x));
      }
    }
    float upper=arm?1.:smoothstep(.91,1.32,p.y);
    mat2 twist=rot(aSpine.y*upper);
    p.xz=twist*p.xz;
    n.xz=twist*n.xz;
    bend(p,n,vec2(0.,.91),aSpine.w);
    p.z+=aSpine.z+upper*aBalance.z;
  }
  p.y-=aSpine.x;
  p*=uDubaiSkin[id].w;
  mat2 world=rot(-aPos.w);
  vN=n;
  vN.xz=world*n.xz;
  p.xz=world*p.xz;
  vWp=aPos.xyz+(hide?vec3(0.):p);
  air(vWp);
  gl_Position=cityClip(vWp);
}
`;

const fragmentShader = /* glsl */ `
${CITY_FRAGMENT}
${AIR_FRAGMENT}
${DUBAI_FRAGMENT_GLSL}
${varyings}
uniform sampler2D uWardrobe;
uniform float uWardrobeReady;

vec3 garment(int id,vec2 uv) {
  vec2 tile=vec2(float(id%4),float(id/4));
  vec2 sheet=(tile+uv/vec2(384.,512.))*vec2(.25,.5);
  return texture2D(uWardrobe,vec2(sheet.x,1.-sheet.y)).rgb;
}

// UVs in the undeformed garment frame. Keep plackets on the front, and
// mirror an uninterrupted panel of cloth around the back of the torso.
vec3 fabric(vec3 p,int id,float bone,float slot) {
  if(uWardrobeReady<.5)return vec3(.086,.109,.13);
  float side=abs(p.z);
  float u,v;
  #ifdef DUBAI_VISITOR
  // The background crowd uses civilian garments. Colour and cut are
  // independent of face, so people do not repeat as complete outfits.
  int style=int(vWear*6.);
  id=style+1+(style>=5?1:0);
  bool apron=false;
  #else
  bool apron=id==0||id==6;
  #endif
  if(bone==3.||bone==4.){
    float center=mix(.237,.165,smoothstep(1.2,1.438,p.y));
    float around=atan(side-center,p.x+.005);
    u=42.+clamp((side-center)*296.,-19.,19.);
    // More of the shoulder than the narrow long sleeve is visible at the top.
    u+=(id==7?1.:14.)*smoothstep(1.29,1.4,p.y);
    if(bone==3.)u=384.-u;
    v=clamp(474.-(p.y-.865)*739.+2.*sin(around*2.+p.y*16.),id==7?86.:57.,474.);
  }else if(slot==5.){
    u=(id==7?40.:64.)+side*145.;
    v=96.+abs(1.48-p.y)*670.;
  }else{
    float top=id==2||id==4?30.:id==7?11.:17.;
    float t=clamp((1.458-p.y)/(apron?.79:.642),0.,1.);
    v=mix(top,480.,t);
    float width=mix(.166,.191,smoothstep(1.05,1.32,p.y));
    float lateral=clamp(p.z/width,-1.,1.);
    u=194.-lateral*111.;
    if(p.x<.0){
      // Fold an unbroken panel over the back. Keep shoulder straps on
      // the camera side and fasten the aprons at the waist.
      u=128.+abs(lateral)*40.;
      if(id==3)u=234.+abs(lateral)*43.;
      if(id==4)u=85.+abs(lateral)*76.;
      if(apron)u=43.+sin(lateral*6.28)*16.;
      v=max(v,140.)*.79+85.;
      if(id==3)v=245.+t*198.;
    }
  }
  vec3 base=garment(id,vec2(u,v));
  // Replicate the sleeve at the side seam, without the opening in the centre.
  if(bone==0.||bone==7.){
    float join=1.-smoothstep(.0,.065,abs(p.x));
    vec3 panel=garment(id,vec2(41.,max(89.,v)));
    base=mix(base,panel,join);
  }
  if(apron && bone==0. && p.x<0. && abs(p.y-.976)<.019)base=garment(id,vec2(124.,286.));
  #ifdef DUBAI_VISITOR
  float colour=fract(vWear*17.7);
  vec3 dye=mix(vec3(.69,.86,1.13),vec3(1.10,.86,.66),colour);
  if(colour>.73)base=mix(vec3(dot(base,vec3(.30,.58,.12))),base,.24);
  return base*dye*(.82+.52*colour);
  #else
  return base*1.18;
  #endif
}
void main(){
  vec3 p=vP,n=normalize(vN),v=normalize(vWp-cameraPosition);
  if(dot(n,v)>0.) n=-n;
  int id=int(vPart.x);
  float bone=vPart.y,slot=vPart.z, pixel=length(fwidth(p));
  float detail=1.-smoothstep(.004,.015,pixel);
  float sheen=.065,roughness=.54;
  float ao=mix(.62,1.,smoothstep(.03,1.2,p.y));
  vec3 a=vBase;
  bool skin=slot==2.||slot==7.;
  if(bone==7. && p.x<-.005)discard;
  if(bone==11.){
    a=slot==11.?vec3(.037,.0088,.010):slot==12.?vec3(.43,.384,.32):vec3(.134,.035,.041);
    // Light crosses the thin enamel edge. Keep the creases between incisors
    // soft at conversation distance instead of winking in and out at one pixel.
    if(slot==12.)n=normalize(n-.23*v);
    ao=slot==12.?.60:.32;
    sheen=slot==12.?.055:.080;roughness=slot==12.?.39:.43;
  }else if(slot==0. || slot==5. || slot==6. || slot==1.){
    if(slot==1.){
      a=(id==1||id==4)?vec3(.30,.215,.145):id==3||id==6?vec3(.036,.063,.098):vec3(.029,.034,.041);
      #ifdef DUBAI_VISITOR
      float fabricChoice=fract(vWear*23.61);
      a=mix(vec3(.033,.063,.084),vec3(.29,.233,.157),fabricChoice*fabricChoice);
      #endif
      float seam=abs(abs(p.z)-.093)-.069;
      a*=.84+.16*smoothstep(0.,.006,abs(seam));
    }else a=fabric(p,id,bone,slot);
    // Compression wrinkles at elbows, belt and knees, woven grain only
    // when it covers enough pixels to avoid shimmer.
    float fold=sin(131.*p.y+27.*p.z+18.*p.x+2.*sin(36.*p.y+41.*p.x));
    float stress=1.-smoothstep(.00,.109,abs(p.y-(slot==1.?.476:bone==0.?1.012:1.127)));
    float wrinkle=detail*(.28+.72*stress)*fold;
    float thread=fnoise(vec2((p.x+p.z)*344.,p.y*498.),pixel*290.)-.5;
    a*=1.+.115*wrinkle+.28*thread;
    n=normalize(n+vec3(.01,.107,.021)*wrinkle);
    if(bone==0.)ao*=1.-.34*smoothstep(.115,.165,abs(p.z))*(1.-smoothstep(1.28,1.4,p.y));
    if(bone==3.||bone==4.)ao*=.84+.16*smoothstep(.16,.224,abs(p.z));
    if(slot==5. && bone==0.)ao*=.75;
    if(p.y>1.39)ao*=1.-.43*(1.-smoothstep(.04,.13,length(p.xz)));
  }else if(skin){
    if(bone==5.){
      a=dubaiFace(p,a,id,1.-smoothstep(.009,.022,pixel));
      // Occlusion beneath the chin and reflected light above the collar.
      float throat=1.-smoothstep(1.498,1.544,p.y);
      float shadow=throat*smoothstep(-.019,.026,p.x);
      a*=mix(vec3(1.),vec3(.84,.92,1.),throat);
      a*=1.-shadow*(.23+.25*smoothstep(1.455,1.508,p.y));
      ao*=.78+.22*smoothstep(1.47,1.56,p.y);
    }else{
      float knuckle=1.-smoothstep(.0,.019,abs(p.y-.773));
      float tip=1.-smoothstep(.69,.76,p.y);
      float outer=step(.225,abs(p.z));
      float grain=fnoise(p.xy*461.,pixel*461.);
      float crease=sin(369.*(p.y+.046*p.x)+.63*sin(247.*p.x));
      float fold=detail*knuckle*outer;
      a*=vec3(1.,.95,.91)*(1.-.14*knuckle+.087*fold*crease+.13*(grain-.5));
      a*=mix(vec3(1.),vec3(1.11,.86,.8),tip);
      n=normalize(n+vec3(.034*fold*crease,.042*detail*(grain-.5),0.));
      if(slot==7.)a=mix(a,vec3(.61,.36,.282),.42);
    }
    sheen=bone==5.?.092:.119;
  }else if(slot==4.){
    // Feather the first few millimetres of the hair line into the skin.
    // Use the actual strand coordinate so the irregular edge follows the head.
    float clumps=sin(vHairUV.x*6.2831853*67.)*.5+.5;
    if(vHairUV.y<.024*clumps*detail)discard;
    a=dubaiHair(p,a,id,detail,pixel,vHairUV);
    roughness=.63;
    sheen=.22;
  }else if(slot==3.||slot==8.){
    a=id==7||id==3?vec3(.51,.47,.38):id==2||id==4?vec3(.105,.049,.028):vec3(.029,.031,.034);
    if(p.y<.027||slot==8.)a=id==2||id==4?vec3(.025):vec3(.59,.555,.49);
    sheen=.21;
  }else{
    a=slot==9.?vec3(.036,.031,.023):vec3(.012,.025,.04);
    if(slot==10.){
      vec2 watch=p.xy-vec2(.015,.854);
      float needle=abs(watch.y+.6*watch.x);
      if(length(watch)<.013 && (needle<.0008 || (watch.x<.001 && abs(watch.x+watch.y)<.001)))a=vec3(.78);
    }
    roughness=.18;sheen=.78;
  }
  float sun=sunAt(vWp),nl=dot(n,eSunDir);
  vec3 col=a*(lit(n,vWp,ao,sun)+eAmbient(vec3(0.,1.,0.))*.084*ao);
  if(bone==11.&&slot==12.)col=mix(col,a*(eAmbient(vec3(0.,1.,0.))*.50+.28),.68);
  if(skin)col+=a*vec3(1.,.62,.43)*eSunAt(vWp.y)*sun*.031*smoothstep(-.41,.05,nl)*(1.-smoothstep(.03,.51,nl));
  col+=sheen*(pow(1.-clamp(-dot(n,v),0.,1.),4.)*eAmbient(n)*.17+sunSpec(n,v,roughness,.04,sun));
  gl_FragColor=vec4(hazed(max(col,0.),vWp),1.);
}
`;

function loadWardrobe(){
  const ready={value:0};
  const cloth=new TextureLoader().load(import.meta.env.BASE_URL+"earth/dubai-wardrobe.jpg",()=>{ready.value=1;});
  cloth.colorSpace=SRGBColorSpace;
  cloth.anisotropy=4;
  return {uWardrobe:{value:cloth},uWardrobeReady:ready};
}

let wardrobe: ReturnType<typeof loadWardrobe> | undefined;
export function figureMaterial(low:boolean, visitor=false){
  return new ShaderMaterial({
    uniforms:{...earthUniforms,...dubaiPortraits(visitor),...(wardrobe??=loadWardrobe())},
    defines:{DUBAI_RESIDENT:"",...(low?{LOW:""}:{}),...(visitor?{DUBAI_VISITOR:""}:{})},
    vertexShader,fragmentShader,
  });
}
