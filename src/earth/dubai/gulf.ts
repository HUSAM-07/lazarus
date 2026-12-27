import {AmbientLight,DirectionalLight,BufferAttribute,BufferGeometry,Color,DoubleSide, Group,InstancedMesh, LinearFilter, Matrix4, Mesh, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, Vector3,WebGLRenderTarget,type Material,type Object3D} from "three";
import type {EarthCtx,EarthFrame} from "../types";
import {EARTH_LIGHT_GLSL,earthUniforms} from "../light";
import {EARTH} from "../layout";
import {shoreDistance} from "./layout";
import {DUNE_EAST,DUNE_NORTH,DUNE_SOUTH,DUNE_WEST} from "./desertHeight";
import {coastGrid} from "./coastGrid";
import {loadGrid} from "./stream";
import {desertScenery} from "./desertScenery";

export async function groundMesh(ctx:EarthCtx,mat:Material){
  const {xs,zs,pos,land,normals}=await loadGrid()??await coastGrid(ctx.breathe);
  const nx=xs.length,nz=zs.length,tileSize=20;
  const index=new Uint32Array((nx-1)*(nz-1)*6),buf=new BufferAttribute(index,1);
  const g=new BufferGeometry();
  g.setAttribute("position",new BufferAttribute(pos,3));g.setAttribute("dLand",new BufferAttribute(land,2));
  g.setAttribute("normal",new BufferAttribute(normals,3));g.setIndex(buf);g.computeBoundingSphere();
  const mesh=new Mesh(g,mat);mesh.name="Gulf shoreline, creek, Marina and desert dunes";
  const scenery=await desertScenery(ctx);
  mesh.add(scenery.group);
  // The grid's entire height field is resident. Draw its full density near the player, with shared boundary
  // samples at every tile seam so changes in density cannot open cracks in the dunes or shore.
  const last=new Vector3(Infinity,0,0),lastView=new Vector3(),view=new Vector3();
  let lastAperture=0;
  const curve=1/(2*EARTH.curveRadius);
  function update(p:Vector3){
    scenery.update(p);
    const camera=ctx.camera;
    camera.getWorldDirection(view);
    const aperture=Math.atan(Math.tan(camera.getEffectiveFOV()*Math.PI/360)*Math.hypot(camera.aspect,1));
    if(last.distanceToSquared(p)<225**2&&lastView.dot(view)>.977&&Math.abs(aperture-lastAperture)<.036)return;
    last.copy(p);lastView.copy(view);lastAperture=aperture;
    const margin=aperture+.28,cos=Math.cos(margin),sin=Math.sin(margin);
    let count=0;
    for(let j=0;j<nz-1;j+=tileSize)for(let i=0;i<nx-1;i+=tileSize){
      const endX=Math.min(nx-1,i+tileSize),endZ=Math.min(nz-1,j+tileSize);
      const dx=Math.max(0,xs[i]-p.x,p.x-xs[endX]),dz=Math.max(0,zs[j]-p.z,p.z-zs[endZ]);
      const d=dx*dx+dz*dz+(p.y*.52)**2;
      if(d>850**2&&margin<Math.PI*.5){
        // Leave room for buffered movement and turning between updates.
        const cx=(xs[i]+xs[endX])*.5-p.x,cz=(zs[j]+zs[endZ])*.5-p.z;
        const horizontal=cx*cx+cz*cz,cy=39-p.y-horizontal*curve;
        const r=Math.hypot((xs[endX]-xs[i])*.5,(zs[endZ]-zs[j])*.5,135)+226;
        const along=cx*view.x+cy*view.y+cz*view.z;
        const aside=Math.sqrt(Math.max(0,horizontal+cy*cy-along*along));
        if(aside*cos-along*sin>r+(2*Math.sqrt(horizontal)*r+r*r)*curve)continue;
      }
      const shore=(xs[i]<-1300&&xs[endX]>-1860)||(zs[j]<1350&&zs[endZ]>-8200&&xs[i]<5200)
        ||(zs[j]<8500&&zs[endZ]>5600&&xs[i]<-335);
      const lake=zs[j]<7550&&zs[endZ]>6300&&xs[i]<250&&xs[endX]>-60;
      const desert=xs[endX]>DUNE_WEST&&xs[i]<DUNE_EAST&&zs[j]<DUNE_SOUTH&&zs[endZ]>DUNE_NORTH;
      const close=desert?2050:ctx.quality==="low"?850:1250;
      const step=lake||shore&&d<6700**2||d<close**2?1:d<4200**2?2:d<8700**2?4:d<17200**2?10:20;
      for(let z=j;z<endZ;z+=step)for(let x=i;x<endX;x+=step){
        const x1=Math.min(x+step,endX),z1=Math.min(z+step,endZ);
        const a=z*nx+x,b=z1*nx+x,c=z1*nx+x1,e=z*nx+x1;
        if(step===1||x1-x<2||z1-z<2){
          index[count++]=a;index[count++]=b;index[count++]=e;index[count++]=e;index[count++]=b;index[count++]=c;
          continue;
        }
        const mid=((z+z1)>>1)*nx+((x+x1)>>1);let prev=a;
        const edge=(k:number)=>{index[count++]=mid;index[count++]=prev;index[count++]=k;prev=k;};
        if(x===i)for(let q=z+1;q<z1;q++)edge(q*nx+x);edge(b);
        if(z1===endZ)for(let q=x+1;q<x1;q++)edge(z1*nx+q);edge(c);
        if(x1===endX)for(let q=z1-1;q>z;q--)edge(q*nx+x1);edge(e);
        if(z===j)for(let q=x1-1;q>x;q--)edge(z*nx+q);edge(a);
      }
    }
    buf.clearUpdateRanges();buf.addUpdateRange(0,count);buf.needsUpdate=true;g.setDrawRange(0,count);
  }
  update(ctx.camera.position);return {mesh,update};
}

export function gulf(ctx:EarthCtx,districtReflections:Group){
  const renderer=ctx.renderer,low=ctx.quality==="low",target=new WebGLRenderTarget(low?288:480,low?166:280,{minFilter:LinearFilter,magFilter:LinearFilter,depthBuffer:true});
  const projected={value:new Matrix4()},enabled={value:0};
  const mat=new ShaderMaterial({side:DoubleSide,uniforms:{...earthUniforms,mirrorVP:projected,mirrored:{value:target.texture},hasMirror:enabled},vertexShader:`
    ${EARTH_LIGHT_GLSL}
    varying vec3 wp; varying vec4 mirrorUV;uniform mat4 mirrorVP;
    void main(){wp=(modelMatrix*vec4(position,1.)).xyz;vec3 p=eBend(wp);mirrorUV=mirrorVP*vec4(p,1.);gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      // From the air the depth buffer can't tell the Gulf from a shore 6 m above it, and far tiles of land sag below its
      // curve. The surface is given the depth of one up to 6% farther off; the land then leaves its own bed out (SEABED).
      gl_Position.z+=projectionMatrix[3][2]*(1./(1.+.06*smoothstep(150.,1200.,cameraPosition.y))-1.);}`,
    fragmentShader:`
    ${EARTH_LIGHT_GLSL}
    varying vec3 wp;varying vec4 mirrorUV;uniform sampler2D mirrored;uniform float hasMirror;
    void main(){
      vec3 v=normalize(cameraPosition-wp);float dist=length(cameraPosition-wp);
      float phase=wp.x*.091+wp.z*.14+1.7*sin(wp.z*.033)-eTime*.85;
      float fine=sin(wp.x*.62-wp.z*.34+eTime*1.28)*cos(wp.z*.29+eTime*.57);
      float detail=(1.-smoothstep(90.,1150.,dist))*(1.-smoothstep(.42,1.9,fwidth(wp.x*.62-wp.z*.34)));
      float swell=(1.-smoothstep(160.,5700.,dist))*(1.-smoothstep(.35,1.75,fwidth(phase)));
      vec3 n=normalize(vec3(.033*cos(phase)*swell+.026*fine*detail,.99,.038*sin(wp.z*.11+wp.x*.035+eTime*.56)*swell+.029*fine*detail));
      vec3 r=reflect(-v,n);r.y=max(.012,r.y);
      float coast=-1540.+91.*sin((wp.z-4300.)/1350.)+51.*sin((wp.z-4400.)/560.)+16.*sin(wp.z/242.);
      float depth=smoothstep(10.,1400.,coast-wp.x);
      vec3 sea=mix(vec3(.071,.38,.34),vec3(.018,.185,.228),depth);
      float marina=(1.-smoothstep(930.,1470.,abs(wp.z-7040.)))*(1.-smoothstep(538.,845.,abs(wp.x+807.)));
      float wave=sin(wp.x*3.18+wp.z*.66+eTime*1.4+1.23*fine)*cos(wp.z*1.27-eTime*1.64);
      float ripple=wave*detail*(1.-smoothstep(.18,1.46,fwidth(wp.z*1.33+wp.x*3.18)));
      sea=mix(sea,mix(vec3(.016,.134,.115),vec3(.021,.243,.207),.51+.21*fine+.20*ripple),marina);
      vec3 sky=eSky(r);vec2 uv=mirrorUV.xy/max(.005,mirrorUV.w)*.5+.5;
      uv+=n.xz*mix(.025,.011,detail)*max(.25,1.-v.y);
      uv+=marina*vec2((fine+ripple)*.0017,(.8*fine+ripple)*.0047);
      vec4 towers=texture2D(mirrored,clamp(uv,.001,.999));
      float valid=step(0.,uv.x)*step(0.,uv.y)*step(uv.x,1.)*step(uv.y,1.)*step(.01,mirrorUV.w)*hasMirror;
      sky=mix(sky,towers.rgb*.80+sea*.11,clamp(towers.a*valid,0.,1.));
      float fresnel=.15+.79*pow(1.-abs(dot(n,v)),3.);
      fresnel=mix(fresnel,.33+.62*pow(1.-abs(dot(n,v)),2.),marina);
      vec3 c=mix(sea*(.79+.11*fine*detail),sky,fresnel);
      c+=vec3(1.6,1.28,.84)*pow(max(0.,dot(r,eSunDir)),260.)*(.27+.54*detail);
      float foam=(1.-smoothstep(0.,18.,abs(coast-wp.x+2.5*sin(wp.z*.13+eTime))))*(.3+.7*smoothstep(.1,1.,sin(phase*.7+eTime)));
      gl_FragColor=vec4(eAerial(mix(c,vec3(.69,.81,.72),foam*.67),wp),1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`});
  const sea=new Mesh(new PlaneGeometry(252000,252000,90,90).rotateX(-Math.PI/2),mat);sea.name="Arabian Gulf and inland water";
  const mirror=new Scene();mirror.add(districtReflections);
  const sun=new DirectionalLight(0xfff1ce,.95);sun.position.copy(earthUniforms.eSunDir.value as Vector3);mirror.add(sun,new AmbientLight(0xb7d0da,.50));mirror.environment=ctx.scene.environment;
  const cam=new PerspectiveCamera(),forward=new Vector3(),up=new Vector3(),prevPos=new Vector3(Infinity,0,0),prevDir=new Vector3(),clear=new Color();
  // The reflection has a separate sun and no vehicle lights. Compile
  // that exact combination during the shadow bake, before the first wave.
  function prepare(source:Object3D){
    mirror.environment=ctx.scene.environment;
    for(const child of source.children){
      if(!["Burj Khalifa","Burj Al Arab","Dubai Frame","Crescent resort","Atlantis The Royal","Jumeirah Lakes Towers","Marina yacht berths","Marina skyline","Marina service tenders"].includes(child.name))continue;
      const clone=child.clone(false);
      if(clone instanceof InstancedMesh&&child instanceof InstancedMesh)clone.instanceMatrix=child.instanceMatrix;
      clone.visible=true;
      mirror.add(clone);
    }
    const previous=renderer.getRenderTarget();
    try{
      renderer.setRenderTarget(target);
      return renderer.compileAsync(mirror,cam);
    }finally{renderer.setRenderTarget(previous);}
  }
  let last=-Infinity;
  function update(f:EarthFrame){
    const p=f.camera.position;
    if(p.y<.15||p.y>1850||shoreDistance(p.x,p.z)>1150||Math.abs(p.z)>14500){enabled.value=0;return;}
    const t=f.time,inside=p.z>6060&&p.z<8210&&p.x< -285&&p.x> -1760&&p.y<60;
    if(enabled.value&&prevPos.distanceToSquared(p)<16&&t>=last&&t-last<(inside?(low?.105:.055):(low?.24:.13)))return;
    f.camera.getWorldDirection(forward);
    if(enabled.value&&prevPos.distanceToSquared(p)<.032&&prevDir.dot(forward)>.99997)return;
    last=t;prevPos.copy(p);prevDir.copy(forward);
    cam.position.set(p.x,-p.y,p.z);forward.y*=-1;up.set(0,1,0).applyQuaternion(f.camera.quaternion);up.y*=-1;
    cam.up.copy(up);cam.lookAt(forward.add(cam.position));cam.projectionMatrix.copy(f.camera.projectionMatrix);cam.updateMatrixWorld();
    projected.value.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse);
    const rt=renderer.getRenderTarget(),alpha=renderer.getClearAlpha(),auto=renderer.autoClear;
    renderer.getClearColor(clear);renderer.setClearColor(0x000000,0);renderer.setRenderTarget(target);renderer.autoClear=true;
    try{renderer.render(mirror,cam);enabled.value=1;}
    finally{renderer.setRenderTarget(rt);renderer.setClearColor(clear,alpha);renderer.autoClear=auto;}
  }
  return {sea,prepare,update,dispose(){target.dispose();}};
}
