import {
  Color, CubeCamera, DoubleSide, InstancedMesh, LinearFilter, Mesh, Scene,
  ShaderMaterial, Sphere, Vector3, WebGLCubeRenderTarget, type CubeTexture, type Object3D, type PerspectiveCamera,
} from "three";
import {compiled,screenTriangle} from "../light/gpu";
import type {EarthCtx,EarthFrame} from "../types";

// One probe shared by all windows. The camera reads only the last complete
// cube. Never sample the face currently attached to the framebuffer.
export const cityProbe={
  dMirror:{value:null as CubeTexture|null},
  dOrigin:{value:new Vector3()},
  dWeight:{value:0},
};

export const localGlass= `
  uniform samplerCube dMirror;
  uniform vec3 dOrigin;
  uniform float dWeight;
  vec3 cityReflection(vec3 p,vec3 ray,vec3 fallback){
    vec3 offset=p-dOrigin;
    float influence=(1.-smoothstep(75.,455.,length(offset)))*dWeight;
    if(influence<.01)return fallback;
    vec4 hit=textureCube(dMirror,ray);
    // Alpha carries reciprocal range. Offset the reflected ray toward the
    // actual wall instead of fixing silhouettes to the viewer's rotation.
    float range=max(9.,48./max(.045,hit.a)-48.);
    vec3 parallax=ray+offset/max(range,1.85*length(offset));
    vec4 local=textureCube(dMirror,parallax);
    float solid=smoothstep(.022,.060,local.a);
    vec3 colour=mix(fallback,local.rgb,solid*.89);
    return mix(fallback,colour,influence);
  }
`;

// Cheap second view of the real city meshes. No shadows, textures, atmospheric
// lookups, pedestrians or recursive reflections are rendered into the probe.
function captureMaterial(mode:"survey"|"district"|"landmark"|"trees"){
  return new ShaderMaterial({
    defines:{[mode.toUpperCase()]:1},side:DoubleSide,
    vertexShader:`
      #ifdef TREES
        attribute vec4 aPaint;
      #endif
      #ifdef DISTRICT
        attribute vec3 dStyle;
      #endif
      #ifdef LANDMARK
        attribute float aFinish;
        attribute vec3 color;
      #endif
      varying vec3 xyz,albedo,face;
      void main(){
        vec4 p=vec4(position,1.);
        face=normal;
        #ifdef SURVEY
          p=instanceMatrix*p;
          face=normalize(mat3(instanceMatrix)*face);
          vec3 kind=instanceColor;
        #endif
        #ifdef DISTRICT
          vec3 kind=dStyle;
        #endif
        #ifdef LANDMARK
          #ifdef USE_INSTANCING
            p=instanceMatrix*p;
            face=normalize(mat3(instanceMatrix)*face);
          #endif
          albedo=color*(aFinish==1.?.7:1.);
        #elif defined(TREES)
          p=instanceMatrix*p;
          face=normalize(mat3(instanceMatrix)*face);
          albedo=pow(aPaint.rgb/255.,vec3(2.));
        #else
          vec3 stone=mix(vec3(.43,.31,.22),vec3(.79,.69,.53),kind.y);
          albedo=kind.x<2.5?mix(vec3(.075,.21,.24),vec3(.24,.37,.47),kind.y):stone;
          if(kind.x>6.5)albedo=vec3(.25,.22,.17);
        #endif
        face=normalize(mat3(modelMatrix)*face);
        xyz=(modelMatrix*p).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(xyz,1.);
      }`,
    fragmentShader:`
      varying vec3 xyz,albedo,face;
      void main(){
        float distanceToWall=length(xyz-cameraPosition);
        float sun=clamp(dot(normalize(face),vec3(-.906,.34,.243)),0.,1.);
        float line=smoothstep(.08,.22,abs(fract((xyz.y-6.)/3.52)-.5));
        vec3 c=albedo*(vec3(.43,.49,.57)+vec3(.81,.68,.49)*sun);
        c*=mix(.61,1.,line)*mix(.68,1.,smoothstep(3.,46.,xyz.y));
        c=mix(c,vec3(.39,.49,.55),smoothstep(85.,1150.,distanceToWall)*.69);
        gl_FragColor=vec4(c,48./(48.+distanceToWall));
      }`,
  });
}
export function createCityProbe(ctx:EarthCtx,buildings:readonly Mesh[],extras:Object3D[]){
  const low=ctx.quality==="low",r=ctx.renderer,size=low?64:128;
  const make=()=>new WebGLCubeRenderTarget(size,{minFilter:LinearFilter,magFilter:LinearFilter,generateMipmaps:false});
  let write=make(),read=make();
  const cube=new CubeCamera(.6,low?650:1100,write);
  cube.coordinateSystem=r.coordinateSystem;cube.updateCoordinateSystem();
  const mirror=new Scene(),bounds=new Sphere(),clear=new Color();
  const proxies=new Map<Mesh,Mesh>();
  const survey=captureMaterial("survey"),district=captureMaterial("district"),landmark=captureMaterial("landmark"),trees=captureMaterial("trees");
  // Each capture program first appears from a different direction.
  // Include the canopy and coloured building instances before their first
  // cube face, even when the matching park is still downloading.
  async function prepare(){
    const g=screenTriangle.clone();
    g.computeVertexNormals();
    const canopy=new InstancedMesh(g,trees,1),towers=new InstancedMesh(g,survey,1);
    towers.setColorAt(0,new Color());
    try {
      await compiled(r,ctx.breathe,[district,landmark,trees,survey],m=>
        [m===trees?canopy:m===survey?towers:new Mesh(g,m)]);
    } finally {
      towers.dispose();canopy.dispose();g.dispose();
    }
  }
  let next=6,started=-Infinity,lastFrame=-1,landmarks:Object3D|undefined;
  function include(source:Object3D){
    if(!(source instanceof Mesh)||!source.visible)return;
    const g=source.geometry;
    const mapped=source instanceof InstancedMesh&&source.name==="OSM tower and villa footprints";
    const mat=source.name==="Park canopy silhouette"?trees:mapped?survey:g.hasAttribute("dStyle")?district:g.hasAttribute("aFinish")&&g.hasAttribute("color")?landmark:null;
    if(!mat)return;
    const local=source instanceof InstancedMesh?source.boundingSphere:g.boundingSphere;
    source.updateWorldMatrix(true,false);
    if(local&&bounds.copy(local).applyMatrix4(source.matrixWorld).distanceToPoint(cube.position)>(mat===landmark?510:980))return;
    let proxy=proxies.get(source);
    if(!proxy){
      if(source instanceof InstancedMesh){
        const m=new InstancedMesh(g,mat,0);
        m.instanceMatrix=source.instanceMatrix;
        if(mapped)m.instanceColor=source.instanceColor;
        proxy=m;
      }else proxy=new Mesh(g,mat);
      proxy.matrixAutoUpdate=false;
      proxies.set(source,proxy);mirror.add(proxy);
    }
    if(proxy instanceof InstancedMesh&&source instanceof InstancedMesh){
      // Survey tile buffers can be resized between cube captures.
      proxy.instanceMatrix=source.instanceMatrix;
      if(mapped)proxy.instanceColor=source.instanceColor;
      proxy.count=source.count;
      proxy.boundingSphere=source.boundingSphere;
      proxy.frustumCulled=source.frustumCulled;
    }
    proxy.matrix.copy(source.matrixWorld);proxy.matrixWorldNeedsUpdate=true;
    proxy.visible=true;
  }
  function update(f:EarthFrame){
    const p=f.camera.position;
    if(p.y>390||p.y<1){cityProbe.dWeight.value=0;next=6;return;}
    // Throttle while stationary. Travel rebuilds one face at a time.
    if(lastFrame===f.time)return;
    lastFrame=f.time;
    if(next===6||cube.position.distanceToSquared(p)>140**2){
      const moved=cube.position.distanceToSquared(p);
      if(cityProbe.dWeight.value&&moved<(low?15:6)**2&&f.time-started<(low?9:5))return;
      if(moved>140**2)cityProbe.dWeight.value=0;
      cube.position.copy(p);cube.updateMatrixWorld(true);next=0;started=f.time;
      for(const mesh of proxies.values())mesh.visible=false;
      for(const mesh of buildings)include(mesh);
      landmarks??=ctx.scene.getObjectByName("Dubai landmarks");
      if(landmarks)for(const m of landmarks.children)if(!m.name.includes(" details"))include(m);
      for(const group of extras)group.traverseVisible(include);
    }
    const target=r.getRenderTarget(),face=r.getActiveCubeFace(),level=r.getActiveMipmapLevel();
    const alpha=r.getClearAlpha(),auto=r.autoClear;
    r.getClearColor(clear);
    try{
      r.setClearColor(0,0);r.autoClear=true;
      r.setRenderTarget(write,next);
      r.render(mirror,cube.children[next] as PerspectiveCamera);
      next++;
      if(next===6){
        const swap=read;read=write;write=swap;
        cityProbe.dMirror.value=read.texture;
        cityProbe.dOrigin.value.copy(cube.position);
        cityProbe.dWeight.value=1;
      }
    }finally{
      r.setRenderTarget(target,face,level);r.setClearColor(clear,alpha);r.autoClear=auto;
    }
  }
  function retire(old:readonly Mesh[]){
    for(const mesh of old){
      const proxy=proxies.get(mesh);
      if(proxy instanceof InstancedMesh)proxy.dispose();
      proxy?.removeFromParent();
      proxies.delete(mesh);
    }
    next=6;started=-Infinity;
  }
  return {prepare,update,retire,dispose(){
    cityProbe.dMirror.value=null;cityProbe.dWeight.value=0;
    for(const m of proxies.values())if(m instanceof InstancedMesh)m.dispose();
    proxies.clear();mirror.clear();
    write.dispose();read.dispose();survey.dispose();district.dispose();landmark.dispose();trees.dispose();
  }};
}
