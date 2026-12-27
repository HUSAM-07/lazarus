import { DoubleSide, Matrix4, ShaderMaterial, Vector2, Vector3, Vector4, type Texture } from "three";
import { CITY_FRAGMENT, CITY_VERTEX } from "../earth/city/glsl";
import { earthUniforms } from "../earth/light";
import { AIR_FRAGMENT, AIR_VERTEX } from "../earth/street/mesh";

// Source coordinates are in the eyeline frame, in 275 units per 246 mm.
// Keep them in bind space so expressions move with the head through skinning.
const common = /* glsl */ `
uniform vec4 eyes, expression;
uniform vec3 mouth;
uniform vec2 gaze;
varying vec2 surface;
varying vec3 nWorld, wp, neutral, capture;
varying vec3 part;
uniform float actor;

float bell(vec2 p){return exp(-dot(p,p));}
vec2 portrait(vec3 q){return vec2(137.5)+vec2(q.x,-q.y)*(275./.246);}
`;
const vertexShader = /* glsl */ `
${CITY_VERTEX}
${AIR_VERTEX}
${common}
uniform mat4 palette[15];
uniform vec3 centre;
uniform vec2 breath;
attribute vec4 joints, influence;
attribute vec3 captureColour;

void main(){
  mat4 m=palette[int(joints.x)]*influence.x+palette[int(joints.y)]*influence.y+
         palette[int(joints.z)]*influence.z+palette[int(joints.w)]*influence.w;
  vec3 p=position*2.;
  surface=uv;
  capture=captureColour;
  float arm=dot(influence,step(vec4(2.5),joints)*step(joints,vec4(8.5)));
  part=vec3(p.y,arm,1.-step(.5/65535.,uv.x));
  neutral=vec3(-p.x,p.y,-p.z)-centre;
  if(neutral.z>.02 && abs(neutral.x)<.092 && abs(neutral.y)<.17){
    vec2 f=portrait(neutral);
    vec2 lip=(f-mouth.xy)/vec2(mouth.z,22.);
    float jaw=smoothstep(-9.,18.,f.y-mouth.y)*(1.-smoothstep(27.,70.,f.y-mouth.y));
    float front=smoothstep(.02,.053,neutral.z);
    float seal=bell(lip);
    float smile=expression.z*bell((abs(lip)-vec2(.93,.05))*vec2(2.,1.25));
    p.y+=front*(.0038*smile-.010*expression.x*jaw*(1.-smoothstep(.021,.065,abs(neutral.x))));
    p.x+=front*seal*lip.x*(.004*expression.y-.003*expression.z);
    p.z+=front*(.003*jaw*expression.x-.0035*seal*expression.y);
    vec2 eye=f-(f.x<137.5?eyes.xy:eyes.zw);
    p.y+=front*(.0024*expression.x*bell((eye+vec2(0.,18.))/vec2(22.,8.))
                 -.002*expression.w*bell((eye+vec2(0.,4.))/vec2(14.,7.)));
  }
  float ribs=smoothstep(1.02,1.28,p.y)*(1.-smoothstep(1.33,1.48,p.y))*(1.-smoothstep(.11,.21,abs(p.x)));
  p.z-=.0037*ribs*breath.x;
  p.y+=.0017*ribs*breath.x;
  p.x+=.003*breath.y*smoothstep(.035,.10,-neutral.z)*smoothstep(1.18,1.53,p.y);
  vec3 offset=mat3(modelMatrix)*(m*vec4(p,1.)).xyz;
  vec3 root=modelMatrix[3].xyz;
  wp=root+offset;
  nWorld=mat3(modelMatrix)*mat3(m)*normal;
  air(wp);
  vec3 delta=root-cameraPosition+offset;
  delta.y-=dot(delta.xz,delta.xz)*eCurve;
  gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*delta,1.);
}
`;

const fragmentShader=/* glsl */ `
${CITY_FRAGMENT}
${AIR_FRAGMENT}
${common}
uniform sampler2D cloth, face;
uniform bool preview;
uniform vec3 adjustment;
uniform mat4 modelMatrix;
void main(){
  vec3 n=normalize(nWorld);
  vec3 base=texture2D(cloth,surface).rgb;
  // Some areas in contact during capture carry the other surface's
  // colour. Prefer the vertex sample on occluded fabric and grade out
  // bright hand markers and the studio floor around the soles.
  vec3 scan=pow(max(capture,vec3(0.)),vec3(2.2));
  base=preview?scan:mix(base,scan,smoothstep(0.,.025,part.z));
  if(actor==5. && neutral.z<-.045 && part.x>.87 && part.x<1.19 && part.y<.35)
    base=mix(base,scan,.97);
  if(actor==2. && part.x<.91 && part.y<.4 && part.x>.15)
    base=min(base,scan*1.37+.007);
  if(part.y>.55 && part.x<1.11){
    if(part.x<.94 && base.g>base.b*1.85 && base.g>base.r*.83)
      base=vec3(.085,.049,.023);
    if((actor==0.||actor==7.) && base.b>base.r*1.42 && base.g>base.r*1.14)
      base=part.x<.85?vec3(.39,.206,.145):actor==0.?vec3(.086,.114,.073):vec3(.16,.149,.17);
  }
  if(part.x<.032)base=mix(base,vec3(.04,.036,.034),1.-smoothstep(.009,.032,part.x));
  vec2 f=portrait(neutral);
  float px=max(length(dFdx(f)),length(dFdy(f)));
  float front=smoothstep(.027,.057,neutral.z)*(1.-smoothstep(83.,118.,abs(f.x-137.5)));
  front*=smoothstep(0.,23.,f.y)*(1.-smoothstep(257.,274.,f.y));
  float spec=.035, rough=.68, glint=0.;
  float skin=front*(1.-smoothstep(62.,85.,abs(f.x-137.5)))*smoothstep(eyes.y-69.,eyes.y-34.,f.y);
  if(front>.001){
    vec2 q=f;
    vec2 eye=(f.x<137.5?eyes.xy:eyes.zw);
    vec2 r=f-eye;
    float socket=bell(r/vec2(17.,7.));
    float blink=expression.w;
    float lid=1.-smoothstep(.77,1.16,length(r/vec2(17.,6.5)));
    // Pull the upper lid down across the iris. Sample the same person's lid
    // just above the lash line and leave a dark lash at closure.
    float cover=lid*smoothstep(-6.,-.5,blink*18.-10.-r.y);
    vec2 look=gaze*vec2(6.5,-5.)+adjustment.xy;
    q-=socket*look;
    q.y-=cover*9.;
    vec2 local=f-mouth.xy;
    float lipWidth=mouth.z*(1.+.10*expression.z-.14*expression.y);
    float width=local.x/lipWidth;
    float open=expression.x;
    float aperture=clamp((open-.028)*1.18,0.,1.);
    float radius=(1.-smoothstep(.1,1.,abs(width)))*aperture;
    float line=local.y+adjustment.z*width*width;
    float h=5.4*radius;
    float inside=(1.-smoothstep(h-.7,h+.45,abs(line)))*smoothstep(0.,1.05,h);
    float lip=bell(local/vec2(lipWidth*1.12,17.));
    q.y-=sign(line)*min(h,abs(line))*lip;
    vec3 col=preview?scan:texture2D(face,clamp(q/275.,.002,.998)).rgb;
    col*=1.-.55*cover*exp(-pow(abs(r.y-1.3),2.));
    vec2 point=r-look-vec2(-2.3,-1.85);
    glint=exp(-dot(point,point)/(.53+.4*px))*(1.-blink)*front*(1.-smoothstep(1.5,5.,px));
    if(inside>0.){
      float edge=-h+2.5*aperture+.22*cos(23.*width);
      float teeth=(1.-smoothstep(edge-.65,edge+.42,line))*(1.-smoothstep(.34,.84,abs(width)));
      float tongue=smoothstep(.2,h+.5,line);
      vec3 cavity=mix(vec3(.016,.003,.004),vec3(.125,.027,.027),.66*tongue);
      col=mix(col,mix(cavity,vec3(.57,.51,.45),.9*teeth),inside);
    }
    base=mix(base,col,front);
    float grain=h12(floor(f*2.2))-.5;
    float detail=1.-smoothstep(.45,1.9,px);
    base*=1.+grain*detail*.054*skin;
    spec+=skin*(.11+.16*lip+.48*socket*(1.-blink));
    rough-=skin*(.21+.09*lip+.19*socket*(1.-blink)+.04*grain*detail);
  }
  vec3 v=normalize(wp-cameraPosition);
  float sun=sunAt(wp),nl=dot(n,eSunDir);
  float ao=.76+.24*smoothstep(.025,.34,wp.y-modelMatrix[3].y);
  vec3 fill=eAmbient(vec3(0.,1.,0.));
  // The captured albedo retains soft ambient occlusion. Keep shadow detail
  // and the red edge of transmitted light as the face turns from the sun.
  vec3 color=base*(lit(n,wp,ao,sun)+fill*(.051+.032*skin));
  float wrap=smoothstep(-.5,.03,nl)*(1.-smoothstep(.06,.53,nl));
  color+=skin*base*vec3(1.,.49,.31)*eSunAt(wp.y)*sun*.053*wrap;
  color+=spec*(sunSpec(n,v,rough,.046,sun)+.15*pow(1.-abs(clamp(dot(n,v),-1.,1.)),4.)*eAmbient(n));
  color+=glint*fill*.39;
  gl_FragColor=vec4(hazed(max(color,vec3(0.)),wp),1.);
}
`;

// Offset and curvature of the captured gaze and lip seal for each take.
const tuning=[[1,0,-2],[0,0,0],[-3,0,4],[0,0,1],[-4,0,-3],[0,0,0],[1,0,5],[0,1,-1],[2,0,-2]];
export function scanMaterial(id:number, meta:Float32Array, cloth:Texture|null, face:Texture|null) {
  const palette=Array.from({length:15},()=>new Matrix4());
  const expression=new Vector4(0,0,0,0), gaze=new Vector2(), breath=new Vector2();
  const material=new ShaderMaterial({
    vertexShader,fragmentShader,side:DoubleSide,
    uniforms:{...earthUniforms,actor:{value:id},preview:{value:!cloth},cloth:{value:cloth},face:{value:face},
      palette:{value:palette},expression:{value:expression},gaze:{value:gaze},breath:{value:breath},
      centre:{value:new Vector3().fromArray(meta)},eyes:{value:new Vector4().fromArray(meta,5)},
      mouth:{value:new Vector3().fromArray(meta,9)},adjustment:{value:new Vector3().fromArray(tuning[id])}},
  });
  return {material,palette,expression,gaze,breath};
}
