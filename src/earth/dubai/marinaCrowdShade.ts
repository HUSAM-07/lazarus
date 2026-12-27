import {
  CustomBlending, DoubleSide, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh,
  Matrix4, PlaneGeometry, ShaderMaterial, SrcColorFactor, Vector3, ZeroFactor,
} from "three";
import {EARTH} from "../layout";
import {EARTH_LIGHT_GLSL,earthUniforms} from "../light";
import {END,START,TURN,quayX} from "./marinaLayout";

const tau=2*Math.PI;
const horizontal=Math.hypot(EARTH.sun.x,EARTH.sun.z);
const reach=horizontal/EARTH.sun.y;
const head=`
  ${EARTH_LIGHT_GLSL}
  const vec2 away=vec2(${(-EARTH.sun.x/horizontal).toFixed(7)},${(-EARTH.sun.z/horizontal).toFixed(7)});
  const vec2 aside=vec2(-away.y,away.x);
  const float reach=${reach.toFixed(7)};
  varying vec3 wp;
  varying vec2 q;
  flat varying vec4 feet;
  flat varying vec3 caster;
`;

/** Analytic floor-only shadows, drawn as one instanced strip for the active promenade crowd. */
export function marinaCrowdShade(capacity:number,low:boolean){
  const geometry=new PlaneGeometry(1,1);
  const contacts=new InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(DynamicDrawUsage);
  geometry.setAttribute("aFootCast",contacts);
  const material=new ShaderMaterial({
    side:DoubleSide,transparent:true,depthWrite:false,toneMapped:false,
    blending:CustomBlending,blendSrc:ZeroFactor,blendDst:SrcColorFactor,
    uniforms:{...earthUniforms},
    vertexShader:`
      ${head}
      attribute vec4 aFootCast;
      void main(){
        vec3 centre=instanceMatrix[3].xyz;
        vec2 forward=instanceMatrix[0].xz,right=instanceMatrix[2].xz;
        float size=length(forward);
        forward/=size;right/=size;
        vec2 at=(away*mix(-.68,.68+1.78*reach,uv.x)+aside*mix(-.70,.70,uv.y))*size;
        q=vec2(dot(at,forward),dot(at,right));
        vec2 sun=-away*reach;
        caster=vec3(dot(sun,forward),dot(sun,right),size);
        feet=aFootCast;
        wp=vec3(centre.x+at.x,centre.y,centre.z+at.y);
        gl_Position=projectionMatrix*viewMatrix*vec4(eBend(wp),1.);
      }`,
    fragmentShader:`
      ${head}
      float capsule(vec2 p,vec2 a,vec2 b,float radius,float softness){
        vec2 span=b-a;
        float t=clamp(dot(p-a,span)/max(.00001,dot(span,span)),0.,1.);
        float d=length(p-a-t*span);
        return 1.-smoothstep(radius-softness,radius+softness,d);
      }

      void main(){
        const float bendZ=${TURN.toFixed(3)},bendX=${quayX(TURN).toFixed(6)};
        float edge=bendX+(wp.z-bendZ)*(wp.z<bendZ?${(quayX(TURN)-quayX(TURN-1)).toFixed(7)}:${(quayX(TURN+1)-quayX(TURN)).toFixed(7)});
        if(wp.z<${START.toFixed(3)}||wp.z>${END.toFixed(3)}||wp.x<edge||wp.x>edge+29.)discard;
        float distance_=length(cameraPosition-wp);
        float visibility=1.-smoothstep(${low?"22.,39.":"30.,53."},distance_);
        if(visibility<.005)discard;
        vec2 p=q/caster.z;
        vec2 direction=caster.xy;
        vec2 leftFoot=vec2(feet.x,-.103),rightFoot=vec2(feet.y,.103);
        float left=(1.-smoothstep(.16,1.,length((p-leftFoot-vec2(.04,0.))/vec2(.174,.103))))*feet.z;
        float right=(1.-smoothstep(.16,1.,length((p-rightFoot-vec2(.04,0.))/vec2(.174,.103))))*feet.w;
        float under=max(left,right)*.50;

        float lean=smoothstep(.22,.63,abs(feet.x-feet.y))*.105;
        vec2 pelvis=-direction*.88;
        vec2 neck=vec2(lean,.0)-direction*1.416;
        vec2 head_=vec2(.01+lean,.0)-direction*1.625;
        float cover=capsule(p,pelvis,neck,.159,.052);
        cover=max(cover,capsule(p,head_,head_-direction*.058,.101,.056));
        for(int hand=0;hand<2;hand++){
          float s=hand==0?-1.:1.;
          vec2 leg=hand==0?leftFoot:rightFoot;
          float opposite=hand==0?feet.y:feet.x;
          // The nearer planted end is sharper than the shoulder and head.
          vec2 heel=leg-direction*.038;
          vec2 knee=vec2(leg.x*.35+.044,s*.098)-direction*.472;
          vec2 hip=pelvis+vec2(.0,s*.087);
          cover=max(cover,capsule(p,heel,knee,.058,.034));
          cover=max(cover,capsule(p,knee,hip,.074,.041));
          vec2 shoulder=neck+vec2(.003,s*.178);
          vec2 wrist=vec2(.62*opposite+lean*.43,s*.226)-direction*.856;
          cover=max(cover,capsule(p,shoulder,wrist,.049,.043));
        }
        if(max(under,cover)<.004)discard;
        cover*=eSun(wp)*visibility;
        vec3 sky=eAmbient(vec3(0.,1.,0.)),sun=eSunAt(wp.y)*eSunDir.y;
        vec3 shade=mix(vec3(1.),sky/(sky+sun),cover)*(1.-under*visibility*(1.-.58*cover));
        gl_FragColor=vec4(shade,1.);
      }`,
  });
  const mesh=new InstancedMesh(geometry,material,capacity),matrix=new Matrix4(),scale=new Vector3();
  mesh.name="Marina walkers' contact and sun shadows";
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.count=0;mesh.visible=false;
  mesh.frustumCulled=false;
  mesh.renderOrder=1;

  function contact(cycle:number,walk:number){
    const support=.5-.11*Math.max(0,walk-1);
    const swing=Math.max(0,Math.min(1,(cycle-support)/(1-support)));
    return 1.-Math.min(1,walk)*.86*Math.sin(Math.PI*swing)**2;
  }

  return {mesh,open(){mesh.count=0;},
    cast(x:number,y:number,z:number,yaw:number,size:number,phase:number,walk:number,left:number,right:number){
      const i=mesh.count;
      if(i>=capacity)return;
      matrix.makeRotationY(yaw).scale(scale.setScalar(size));
      matrix.setPosition(x,y+.014,z);
      mesh.setMatrixAt(i,matrix);
      const cycle=((phase/tau)%1+1)%1;
      contacts.setXYZW(i,left,right,contact(cycle,walk),contact((cycle+.5)%1,walk));
      mesh.count++;
    },
    flush(){
      mesh.visible=mesh.count>0;
      if(!mesh.visible)return;
      mesh.instanceMatrix.clearUpdateRanges();mesh.instanceMatrix.addUpdateRange(0,mesh.count*16);
      mesh.instanceMatrix.needsUpdate=true;
      contacts.clearUpdateRanges();contacts.addUpdateRange(0,mesh.count*4);
      contacts.needsUpdate=true;
    },
    dispose(){mesh.removeFromParent();mesh.dispose();geometry.dispose();material.dispose();},
  };
}
