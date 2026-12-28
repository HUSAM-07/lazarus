import {CustomBlending,DoubleSide,InstancedMesh,LinearFilter,LinearMipmapLinearFilter,Mesh,NoBlending,PlaneGeometry,Scene,ShaderMaterial,SrcColorFactor,Vector4,WebGLRenderTarget,ZeroFactor,Camera,type BufferGeometry,type WebGLRenderer} from "three";
import {EARTH} from "../layout";
import {EARTH_LIGHT_GLSL,earthUniforms} from "../light";
import {offscreen} from "../light/gpu";

/**
 * Shadows of things too small or too lively for the baked maps, laid on the pavement as sheets that multiply what is
 * under them by "shade ÷ sunlight". Where a building already hides the sun they fade out: nothing is darkened twice.
 */
const flat=Math.hypot(EARTH.sun.x,EARTH.sun.z),ax=-EARTH.sun.x/flat,az=-EARTH.sun.z/flat;
/** Metres of shadow to a metre of height. */
const REACH=flat/EARTH.sun.y;
const LIFT=6.158;
const HEAD=`
  ${EARTH_LIGHT_GLSL}
  const vec2 AWAY=vec2(${ax.toFixed(6)},${az.toFixed(6)}),ASIDE=vec2(${(-az).toFixed(6)},${ax.toFixed(6)});
  vec3 shaded(vec3 wp,float cover){
    vec3 sky=eAmbient(vec3(0.,1.,0.)),sun=eSunAt(6.)*eSunDir.y;
    return mix(vec3(1.),sky/(sky+sun),cover);
  }`;
const blend={transparent:true,depthWrite:false,blending:CustomBlending,blendSrc:ZeroFactor,blendDst:SrcColorFactor,side:DoubleSide} as const;

/** The shadow of every instance of a mesh (palms, lamps): its outline seen from the sun, drawn once and stretched out behind each. */
export function outlines(renderer:WebGLRenderer,of:InstancedMesh,name:string,floor=LIFT){
  const pos=(of.geometry as BufferGeometry).getAttribute("position");
  let near=0,far=0,wide=0;
  for(let i=0;i<pos.count;i++){
    const h=pos.getY(i)*REACH,a=pos.getX(i)*ax+pos.getZ(i)*az+h,b=Math.abs(-pos.getX(i)*az+pos.getZ(i)*ax);
    near=Math.min(near,a);far=Math.max(far,a);wide=Math.max(wide,b);
  }
  const frame=new Vector4(near-.3,far+.3,wide+.3,0);
  const rt=new WebGLRenderTarget(1024,256,{generateMipmaps:true,minFilter:LinearMipmapLinearFilter,magFilter:LinearFilter,depthBuffer:false,samples:4});
  rt.texture.anisotropy=8;
  const ink=new ShaderMaterial({side:DoubleSide,blending:NoBlending,depthTest:false,uniforms:{frame:{value:frame}},vertexShader:`
    uniform vec4 frame;void main(){vec2 p=vec2(dot(position.xz,vec2(${ax.toFixed(6)},${az.toFixed(6)}))+position.y*${REACH.toFixed(6)},dot(position.xz,vec2(${(-az).toFixed(6)},${ax.toFixed(6)})));
    gl_Position=vec4((p.x-frame.x)/(frame.y-frame.x)*2.-1.,p.y/frame.z,0.,1.);}`,fragmentShader:"void main(){gl_FragColor=vec4(1.);}"});
  const one=new Mesh(of.geometry,ink),scene=new Scene();one.frustumCulled=false;scene.add(one);
  offscreen(renderer,()=>{
    const alpha=renderer.getClearAlpha();
    renderer.setRenderTarget(rt);renderer.setClearAlpha(0);renderer.clear(true,false,false);renderer.render(scene,new Camera());renderer.setClearAlpha(alpha);
  });
  // Keep a reference to the one shared shader while the district is
  // alive. Releasing its last material here forces a synchronous relink
  // each time the next batch of palms or street lamps arrives.
  scene.clear();
  const mat=new ShaderMaterial({...blend,uniforms:{...earthUniforms,frame:{value:frame},outline:{value:rt.texture}},vertexShader:`
    ${HEAD}
    uniform vec4 frame;varying vec2 at;varying vec3 wp;
    void main(){
      float size=length(instanceMatrix[0].xyz);vec3 c=instanceMatrix[3].xyz;at=uv;
      vec2 p=c.xz+size*(AWAY*mix(frame.x,frame.y,uv.x)+ASIDE*mix(-frame.z,frame.z,uv.y));
      wp=vec3(p.x,${floor.toFixed(3)},p.y);gl_Position=projectionMatrix*viewMatrix*vec4(eBend(wp),1.);
    }`,fragmentShader:`
    ${HEAD}
    uniform sampler2D outline;varying vec2 at;varying vec3 wp;
    void main(){
      // The sun is half a degree wide: the higher the thing, the softer its shadow.
      float cover=texture2D(outline,at,at.x*2.2).a;
      if(cover<.004)discard;
      gl_FragColor=vec4(shaded(wp,cover*eSun(wp)),1.);
    }`});
  const mesh=new InstancedMesh(new PlaneGeometry(1,1),mat,of.instanceMatrix.count);
  mesh.instanceMatrix=of.instanceMatrix;mesh.count=0;mesh.frustumCulled=false;mesh.renderOrder=1;mesh.name=name;
  return {mesh,follow(){mesh.count=of.count;mesh.visible=of.count>0;},dispose(){ink.dispose();rt.dispose();mat.dispose();mesh.geometry.dispose();}};
}

/**
 * What cars and people put on the ground: the dark right under them, and the shadow of a car's body and cabin, or of
 * a standing person, worked out for each pixel. Instances are flat unit squares scaled to the footprint (x: length).
 */
export function footprints(onDeck=false){
  return new ShaderMaterial({...blend,uniforms:{...earthUniforms},vertexShader:`
    ${HEAD}
    varying vec3 wp;varying vec2 q;flat varying vec4 body;
    void main(){
      vec3 c=instanceMatrix[3].xyz;vec2 along=instanceMatrix[0].xz,side=instanceMatrix[2].xz;
      float l=length(along),d=length(side),car=step(2.,l),tall=car>.5?1.45:step(.5,l)*step(.45,d)*1.74;
      float r=.5*length(vec2(l,d))+.1,far=tall*${REACH.toFixed(5)};
      vec2 p=AWAY*mix(-r,r+far,uv.x)+ASIDE*mix(-r,r,uv.y);
      q=vec2(dot(p,along/l),dot(p,side/d));body=vec4(l,d,atan(along.y,along.x),tall);
      wp=vec3(c.x+p.x,${onDeck?"c.y + q.x * instanceMatrix[0].y / l + q.y * instanceMatrix[2].y / d":LIFT.toFixed(3)}+.004,c.z+p.y);gl_Position=projectionMatrix*viewMatrix*vec4(eBend(wp),1.);
    }`,fragmentShader:`
    ${HEAD}
    varying vec3 wp;varying vec2 q;flat varying vec4 body;
    // How much of the ray to the sun lies in a block standing between two heights.
    float block(vec2 at,vec2 to,vec2 half_,float low,float high){
      vec2 a=(-half_-at)/to,b=(half_-at)/to,lo=min(a,b),hi=max(a,b);
      return smoothstep(0.,.16,min(min(hi.x,hi.y),high)-max(max(lo.x,lo.y),low));
    }
    void main(){
      vec2 card=q/body.xy*2.;float under=(1.-smoothstep(.38,1.,dot(card,card)))*.42,cover=0.;
      if(body.w>0.){
        float c=cos(body.z),s=sin(body.z);
        vec2 sun=-AWAY*${REACH.toFixed(5)},to=vec2(sun.x*c+sun.y*s,-sun.x*s+sun.y*c);
        to+=vec2(equal(to,vec2(0.)))*1e-4;
        if(body.w<1.6){
          cover=max(block(q,to,vec2(2.12,.86),.2,.94),block(q-vec2(.1,0.),to,vec2(.86,.68),.8,1.46));
        }else{
          // Nearest approach of the ray to a person's upright axis, by height.
          float h=clamp(dot(-q,to)/dot(to,to),0.,1.6),gap=length(q+to*h)-(h<1.42?.2:.115)*(h<.8?.8:1.);
          cover=1.-smoothstep(-.03,.03+h*.03,gap);
        }
        cover*=eSun(wp);
      }
      if(max(under,cover)<.004)discard;
      gl_FragColor=vec4(shaded(wp,cover)*(1.-under*(1.-.5*cover)),1.);
    }`});
}
