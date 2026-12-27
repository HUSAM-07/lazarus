import {DataTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat, RepeatWrapping, SRGBColorSpace, TextureLoader, type MeshStandardMaterial} from "three";
import type {SolidBox} from "../types";
import {quayX,QUAY,START,END} from "./marinaLayout";

// Bake nearby ambient occlusion into the local metre frame of the promenade.
// R8, no framebuffer, no scene capture, no per-frame updates or per-object draws.
function contactMap(objects:SolidBox[],low:boolean){
  const width=low?192:384,height=low?2048:4096;
  const sx=width/64,sz=height/(END-START);
  const data=new Uint8Array(width*height).fill(255);
  for(const b of objects){
    if(b.y0>QUAY+.08||b.y1<QUAY+.16)continue;
    const c=Math.cos(b.angle),s=Math.sin(b.angle);
    const rx=Math.abs(c)*b.hx+Math.abs(s)*b.hz+1.7;
    const rz=Math.abs(s)*b.hx+Math.abs(c)*b.hz+1.7;
    const depth=b.y1-QUAY;
    const weight=depth<1?.41:depth<4?.5:.68;
    for(let j=Math.max(0,Math.floor((b.z-START-rz)*sz));j<Math.min(height,(b.z-START+rz)*sz);j++){
      const z=START+(j+.5)/sz,dz=z-b.z,center=b.x-quayX(z);
      const end=Math.min(width,(center+rx)*sx);
      for(let i=Math.max(0,Math.floor((center-rx)*sx));i<end;i++){
        const dx=(i+.5)/sx-center;
        const u=Math.max(0,Math.abs(dx*c-dz*s)-b.hx),v=Math.max(0,Math.abs(dx*s+dz*c)-b.hz);
        const d2=u*u+v*v;
        const ao=weight*(.57/(1+29*d2)+.43/(1+3.7*d2));
        const k=j*width+i;
        data[k]=Math.min(data[k],Math.round(255*(1-ao)));
      }
    }
  }
  const tex=new DataTexture(data,width,height,RedFormat);
  tex.magFilter=LinearFilter;tex.minFilter=LinearMipmapLinearFilter;tex.generateMipmaps=true;
  tex.needsUpdate=true;return tex;
}

// ambientCG Tiles143. The two tangent-normal channels and roughness share one
// sampler. Use the existing analytic material if decoding the asset fails.
export function dressQuay(mat:MeshStandardMaterial,objects:SolidBox[],low:boolean){
  if(typeof document==="undefined")return;
  const loader=new TextureLoader();
  const contact=contactMap(objects,low),before=mat.onBeforeCompile;
  const stone={value:null as import("three").Texture|null},bump={value:null as import("three").Texture|null};
  const ready={value:0};
  let disposed=false,loading=false,retryAfter=0;
  // Compile a single shader with procedural paving. Swap both maps together
  // when the promenade comes into view, without a material recompile.
  function approach(){
    if(loading||disposed||performance.now()<retryAfter)return;
    loading=true;
    void Promise.all(["stone","relief"].map(id=>
      loader.loadAsync(import.meta.env.BASE_URL+"earth/marina-"+id+".jpg").catch(()=>null)
    )).then(([albedo,detail])=>{
      if(disposed||!albedo||!detail){
        albedo?.dispose();detail?.dispose();
        loading=false;
        retryAfter=performance.now()+15000;
        return;
      }
      albedo.colorSpace=SRGBColorSpace;
      for(const map of [albedo,detail]){
        map.wrapS=map.wrapT=RepeatWrapping;
        map.anisotropy=low?2:4;
      }
      stone.value=albedo;bump.value=detail;ready.value=1;
    });
  }
  mat.onBeforeCompile=(s,r)=>{
    before.call(mat,s,r);
    Object.assign(s.uniforms,{qStone:stone,qDetail:bump,qReady:ready,qShadow:{value:contact}});
    s.fragmentShader="uniform float qReady; uniform sampler2D qStone,qDetail,qShadow;\n"+s.fragmentShader
      .replace("#include <color_fragment>",`#include <color_fragment>
        vec3 micro=vec3(.5,.5,1.);
        float qSlope=vEarthWp.z<7210.?83./470.:-45./370.;
        float qU=vEarthWp.x+528.-(vEarthWp.z-7210.)*qSlope;
        vec2 path=vec2(qU,-vEarthWp.z)*.417;
        bool paved=dSurface>9.5 && dSurface<10.5;`)
      .replace("diffuseColor.rgb*=.72+.28*smoothstep(.11,.81,u);",`
        if(qReady>.5){
        vec3 stone=texture2D(qStone,path).rgb;
        micro=texture2D(qDetail,path).rgb;
        // Match the measured stone colour to the darker red bands of the walk.
        vec3 band=mix(vec3(.98,1.065,1.19),vec3(.40,.307,.286),max(stripe,inlay));
        diffuseColor.rgb=mix(stone*band,diffuseColor.rgb,.105)*(.98+.05*wear);
        diffuseColor.rgb*=.70+.30*smoothstep(.11,.78,u);
        }else diffuseColor.rgb*=.72+.28*smoothstep(.11,.81,u);`)
      .replace("#include <roughnessmap_fragment>",`#include <roughnessmap_fragment>
        if(paved&&qReady>.5)roughnessFactor=clamp(.21+micro.b*.67,.35,.94);`)
      .replace("#include <normal_fragment_maps>",`#include <normal_fragment_maps>
        if(paved&&qReady>.5){
          vec2 grad=(micro.rg-.5)*1.67;
          vec3 relief=vec3(grad.x,0.,-grad.y-qSlope*grad.x);
          normal=normalize(normal+mat3(viewMatrix)*relief);
        }`)
      .replace("#include <opaque_fragment>",`
        if(vEarthWp.y<3.57 && qU>0.){
          vec2 uv=vec2(qU/64.,(vEarthWp.z-6750.)/820.);
          float contact=texture2D(qShadow,uv).r;
          outgoingLight*=mix(vec3(.97,.99,1.)*contact,vec3(1.),smoothstep(2.60,3.57,vEarthWp.y));
        }
        if(dSurface>6.5&&dSurface<7.5){
          // Backlit leaflets transmit more yellow-green than their shaded face.
          float wrap=pow(max(0.,dot(normalize(vEarthWp-cameraPosition),eSunDir)),4.);
          outgoingLight+=diffuseColor.rgb*vec3(1.,.84,.31)*eLit*wrap*1.4;
        }
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey=()=>"dubai-quay-stone-1";
  return {approach,dispose(){disposed=true;contact.dispose();bump.value?.dispose();stone.value?.dispose();}};
}
