import { ShaderMaterial, SRGBColorSpace, TextureLoader } from "three";
import { scanSurface, SCAN_VERTEX, SCAN_FRAGMENT } from "../../person/scan";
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
varying vec3 vSurface;
#ifdef DUBAI_VISITOR
flat varying float vWear;
#endif
`;

const vertexShader = /* glsl */ `
${CITY_VERTEX}
${AIR_VERTEX}
${PAINT_GLSL}
${DUBAI_VERTEX_GLSL}
${SCAN_VERTEX}
${varyings}
attribute vec4 aPos, aSet, aLeft, aRight, aArmL, aArmR, aSpine, aBalance, aFocus;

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
  #ifdef DUBAI_VISITOR
  bool loose=id==3 || id==5;
  #else
  bool loose=id==3;
  #endif
  bool hide=(bone==7. && !apron) || (bone==10. && id!=0 && id!=5 && !loose);
  vExpression=vec4(aExpression.yzw,aLook.w);
  vGaze=aFocus.xy;
  vView=vec2(0.);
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
      if(bone==10. && aPaint.g>0. && !loose)hide=true;
      if(bone==5. && position.y>1.52 && aUv.y>.94){
        vHairUV.y-=1.+shapeDubaiHair(p,id,true);
      }else if(bone==5.)vHairUV.y=-1.;
      if(bone==5. && p.x>.027){
        // Each registration has its own breadth, nasal projection and
        // depth. Use neutral coordinates so expressions ride on top.
        float width=id==4?.94:id==2?.966:id==7?.981:id==1?.96:id==3?1.08:1.04;
        float height=id==0?1.04:id==3?1.025:id==5?.975:id==4?.99:1.;
        vec2 anchor=vec2(-p.z*width,(p.y-1.638)*height)*1000.;
        float bias=id==2?2.1:id==4?1.8:id==1?1.:id==7?-.9:id==5?-2.:id==6?-1.:-3.;
        float weight=id==4||id==1?.82:id==7||id==2?.73:.60;
        float depth=p.x*1000.;
        float fit=scanFit(anchor,depth,bias,weight);
        p.x+=.001*fit;
        #ifndef LOW
        // Interpolate smooth scan gradients rather than deriving a different
        // flat normal on every triangle around the lips and the bridge.
        if(abs(fit)>.002 && n.x>.25 && distance(aPos.xyz,cameraPosition)<11.){
          vec2 dx=vec2(2.4*width,0.),dy=vec2(0.,2.4*height);
          float u=2.4*n.z/n.x, v=-2.4*n.y/n.x;
          float du=scanFit(anchor+dx,depth+u,bias,weight)-scanFit(anchor-dx,depth-u,bias,weight);
          float dv=scanFit(anchor+dy,depth+v,bias,weight)-scanFit(anchor-dy,depth-v,bias,weight);
          n=normalize(n+vec3(0.,-dv,du)*(.125*n.x));
        }
        #endif
      }
      poseResidentHead(p,bone,id);
      if(bone==6. && aPaint.g>0.){
        float t=aPaint.g/255., seed=aPaint.b/255.;
        float coil=id==6?.0038:id==2||id==3?.0026:.0007;
        float bend=t*t*(.37+.88*seed);
        p+=n*(t*coil*sin(8.7*t+seed*50.) + .0012*bend);
        p.z+=bend*(.0033*sin(13.*seed+2.*aSet.x)*motion
               +.0018*sin(1.9*eTime+seed*6.+aSet.z*37.));
        vBase*=.74+.7*seed;
      }
      // Re-use the bun rings for shoulder-length styles. Top anchored under
      // the crown, free ends swinging behind the head a fraction of a beat.
      if(bone==10. && loose){
        float f=aUv.y-4., a=aUv.x*6.2831853;
        float wave=sin(7.*a+13.*f)*sin(9.*f+3.*a);
        // A crescent section cups the nape. The top ring tucks under the
        // scalp, and short inner layers curl in under the outer length.
        float s=sin(a),c=cos(a), tip=1.-smoothstep(0.,.22,f);
        float fall=1.-f, flare=sin(fall*2.2);
        float taper=(.96+.062*flare-.58*smoothstep(.62,1.,f))*(1.+.032*wave);
        float lengthHair=id==5?.237:.264;
        float width=id==5?.093:.092;
        p.x=-.087+.069*s*s*taper+.043*c*taper-.005*fall+.005*wave;
        p.x+=.046*smoothstep(.55,1.,f);
        p.z=-width*s*taper*(1.-tip*.12)+.004*wave;
        p.y=1.733-fall*(lengthHair+.012*wave+.008*sin(a*3.+2.))+.014*tip;
        // Sweep hair clear of the ear, especially around the lobe.
        p.x-=.042*s*s*s*s*exp(-pow(abs((p.y-1.63)/.045),2.));
        // Let the front locks drape forward below the ear. Vary their
        // length and curl so daylight breaks through the ends.
        float ends=1.-smoothstep(1.465,1.56,p.y);
        p.x+=.045*s*s*ends;
        p.z*=1.+ends*.074;
        if(aPaint.g>0.){
          float seed=aPaint.b/255., sway=sin(15.*fall+seed*27.);
          float gap=.002+.009*seed*fall;
          p.x+=gap*(c+.47*sway);
          p.y-=ends*(.031*seed+.004*sway);
          p.z-=s*gap*(1.+.38*sway);
          vBase*=1.17+seed;
        }
        p.z+=.014*fall*motion*sin(aSet.x-.93);
        p.x+=.008*fall*motion*sin(2.*aSet.x+.12);
        n=normalize(vec3(c*.80,f*f-.19-tip*.36,-s*(1.-.79*c)));
        vP=p;
      }
      if(bone==11.){
        if(slot==13.)p.y-=.0058*pow(clamp(aExpression.y,0.,1.),1.35);
        p.z*=1.-.12*aExpression.z;
      }
      // The neck flares towards the trapezius, under the shirt collar.
      float neck=1.-smoothstep(1.456,1.526,position.y);
      p.z*=1.+neck*(.133+.68*(wide-1.));
      p.x+=.007*neck;
      // Let the gathered hair and tips trail the change of direction.
      if(bone==6.||bone==10.){
        float freeTip=bone==10.?1.:smoothstep(.18,.94,aUv.y>=2.?aUv.y-2.:aUv.y);
        p.y+=freeTip*motion*.0025*sin(aSet.x*2.-.95);
        p.z+=freeTip*(aSpine.y*.018+aBalance.z*.25);
      }
      float attention=aLook.z;
      float glance=(.116-.11*attention)*sin(eTime*.72+aSet.z*37.)+.78*aLook.x;
      float headTurn=smoothstep(1.437,1.538,position.y);
      mat2 tilt=rot(aFocus.z*headTurn);
      p.yz=vec2(1.54,0.)+tilt*(p.yz-vec2(1.54,0.));
      n.yz=tilt*n.yz;
      if(bone==5.){
        vec3 toEye=cameraPosition-aPos.xyz-vec3(0.,(1.638-aSpine.x)*uDubaiSkin[id].w,0.);
        toEye*=inversesqrt(max(.0001,dot(toEye,toEye)));
        vec2 viewDir=rot(aPos.w-glance-.14*aSpine.y)*toEye.xz;
        vView=vec2(-viewDir.y,toEye.y-.81*aLook.y);
      }
      mat2 yaw=rot((glance-aSpine.y*.86)*headTurn);
      p.xz=yaw*p.xz;
      n.xz=yaw*n.xz;
      float down=aSet.w==1.?-.23:aSet.w==4.?-.115:0.;
      bend(p,n,vec2(-.02,1.5),(.81*aLook.y+down*(1.-attention)-aSpine.w*.74+aFocus.w)*headTurn);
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
    // Bring the collar and shoulder caps up to the base of the neck.
    // Blend down the upper arm so the elbow hinge and hands stay put.
    if(!head)p.y+=.029*smoothstep(1.12,1.415,position.y);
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
  // Subtract the two large world coordinates before adding millimetre-scale
  // facial offsets. The normal city path quantises lips and lashes at the Marina.
  vec3 delta=(aPos.xyz-cameraPosition)+(hide?vec3(0.):p);
  delta.y-=dot(delta.xz,delta.xz)*eCurve;
  vSurface=delta;
  gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*delta,1.);
}
`;

const fragmentShader = /* glsl */ `
uniform vec4 uDubaiHair[8];
${CITY_FRAGMENT}
${AIR_FRAGMENT}
${DUBAI_FRAGMENT_GLSL}
${SCAN_FRAGMENT}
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
  float sheen=.065,roughness=.54,reflection=0.;
  float ao=mix(.62,1.,smoothstep(.03,1.2,p.y));
  vec3 a=vBase;
  bool skin=slot==2.||slot==7.;
  if(bone==7. && p.x<-.005)discard;
  if(bone==11.){
    a=slot==11.?vec3(.037,.0088,.010):slot==12.?vec3(.35,.292,.246):vec3(.134,.035,.041);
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
      a=dubaiFace(p,a,id,1.-smoothstep(.009,.022,pixel),reflection);
      if(vHairUV.y>-.026){
        float roots=vHairUV.y;
        vec2 coord=vec2(atan(p.z,p.x+.015)*153.+roots*118.,p.y*86.);
        float strand=fnoise(coord,pixel*801.);
        float tuft=fnoise(coord*.38,pixel*360.);
        float cover=smoothstep(-.007,.011,roots+.009*(strand-.5)+.009*(tuft-.5));
        vec3 rootShade=id==4?vec3(.121,.107,.097):uDubaiHair[id].rgb;
        rootShade*=.43+.62*strand+.35*tuft;
        a*=.74+.26*(1.-smoothstep(-.024,.004,roots));
        a=mix(a,rootShade,cover);
      }
      // Occlusion beneath the chin and reflected light above the collar.
      float throat=1.-smoothstep(1.498,1.544,p.y);
      float shadow=throat*smoothstep(-.019,.026,p.x);
      a*=mix(vec3(1.),vec3(.84,.92,1.),throat);
      a*=1.-shadow*(.24+.29*smoothstep(1.455,1.508,p.y));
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
    sheen=bone==5.?.135:.119;
    if(bone==5. && detail>0.){
      // Oily nose bridge, lips and brow, matte around beard and jaw.
      float central=1.-smoothstep(.007,.041,abs(p.z));
      float lip=central*(1.-smoothstep(.004,.012,abs(p.y-1.562)));
      float oil=central*smoothstep(1.576,1.620,p.y);
      float ear=smoothstep(.069,.078,abs(p.z))*(1.-smoothstep(.011,.031,abs(p.x+.008)));
      vec2 q=vec2(p.y,p.z+.53*p.x)*vec2(501.,437.);
      float grain=fnoise(q,pixel*476.)-.5;
      roughness=.59-.115*oil-.132*lip+.12*grain;
      sheen+=detail*(.24*oil+.31*lip+.055*ear);
      float pore=fnoise(q.yx*1.77,pixel*812.)-.5;
      vec2 relief=skinRelief(vec2(-p.z,p.y-1.638)*1000.,p.x*1000.,pixel*690.);
      roughness=clamp(roughness-.22*relief.y,.24,.78);
      // Apply the gradient in the deformed surface frame, including the
      // tilt of the head. Camera-relative coordinates retain pore detail.
      float h=relief.x*.001;
      vec3 dx=dFdx(vSurface.xyz),dy=dFdy(vSurface.xyz);
      vec3 a1=cross(dy,n),a2=cross(n,dx);
      float det=dot(a1,dx);
      vec3 slope=sign(det)*(dFdx(h)*a1+dFdy(h)*a2)/max(abs(det),1e-10);
      n=normalize(n-slope*inversesqrt(1.+dot(slope,slope)*3.)+vec3(grain,pore,grain-pore)*.095*detail);
      a*=1.+.15*relief.x;
    }
  }else if(slot==4.){
    // Feather the first visible millimetres of the hair line into the skin.
    // Use the actual strand coordinate so the irregular edge follows the head.
    if(vHairUV.y<.16 && detail>0. && p.x>.029){
      float angle=atan(p.z,p.x+.015);
      float tuft=vnoise(vec2(angle*85.+p.y*33.,p.y*75.));
      float strand=fnoise(vec2(angle*199.+tuft*4.,p.y*91.),pixel*622.);
      if(vHairUV.y < detail*(.011+.063*strand+.026*tuft))discard;
    }
    if(bone==10. && vHairUV.y<4.17 && p.y<1.57){
      float taper=vnoise(vec2(atan(p.z,p.x+.07)*63.,p.y*25.));
      if(vHairUV.y<4.+.111*taper)discard;
    }
    a=dubaiHair(p,a,id,detail,pixel,vHairUV);
    if(bone==6.&&vHairUV.y>=2.){
      float fibre=fract(vHairUV.x*123.);
      a*=1.24+.52*fibre;
      a+=.009*vec3(1.,.79,.66)*fibre;
    }
    if(bone==10. && p.y<1.67){
      float under=1.-smoothstep(-.077,-.019,p.x);
      a*=mix(.39+.61*under,1.,smoothstep(1.58,1.67,p.y));
    }
    roughness=.57;
    sheen=.085;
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
  if(bone==11.&&slot==12.)col=mix(col,a*(eAmbient(vec3(0.,1.,0.))*.39+.22),.68);
  if(skin){
    float ear=bone==5.?smoothstep(.07,.08,abs(p.z))*(1.-smoothstep(.010,.034,abs(p.x+.008))):0.;
    float soft=smoothstep(-.45,.08,nl)*(1.-smoothstep(.03,.56,nl));
    col+=a*vec3(1.,.54,.39)*eSunAt(vWp.y)*sun*(.038*soft+.027*ear*max(-nl,0.));
    col+=eAmbient(vec3(0.,1.,0.))*.34*reflection;
  }
  if(slot==4. && detail>0.){
    // Shift the highlight across a combed lock as the viewer passes.
    vec3 up=vec3(.023,1.,.04);
    vec3 fibre=normalize(up-n*dot(up,n)+n*.09);
    float flow=atan(p.z,p.x+.015)*103.+p.y*67.;
    float ripple=fnoise(vec2(flow,p.y*112.),pixel*471.);
    float x=dot(fibre,normalize(eSunDir-v))+.54*(ripple-.5);
    float lobe=exp(-x*x*37.);
    float rim=pow(1.-clamp(-dot(n,v),0.,1.),3.);
    col+=sun*detail*eSunColor*(.0026*lobe*max(nl,.0)+.0032*rim*max(.0,-nl))*(.48+ripple);
  }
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
    uniforms:{...earthUniforms,...scanSurface(),...dubaiPortraits(visitor),...(wardrobe??=loadWardrobe())},
    defines:{DUBAI_RESIDENT:"",...(low?{LOW:""}:{}),...(visitor?{DUBAI_VISITOR:""}:{})},
    vertexShader,fragmentShader,
  });
}
