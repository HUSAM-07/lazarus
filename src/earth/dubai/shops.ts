import {CanvasTexture,Color,DoubleSide,DynamicDrawUsage,Group,InstancedMesh,MeshBasicMaterial,Object3D,PlaneGeometry,ShaderMaterial,SRGBColorSpace,type Vector3} from "three";
import {EARTH_LIGHT_GLSL,earthUniforms} from "../light";
import {displayWindows} from "./windows";
import {Shape} from "../street/mesh";
export interface Address {x:number;z:number;angle:number;store:number;width:number;}
const signs=[
  ["مقهى الزعفران","SAFFRON COFFEE","#194c49","#e9c688"],
  ["بيت الخزف","HOUSE OF CERAMICS","#a6603f","#fff0cc"],
  ["مخبز النخلة","PALM BAKERY","#394c54","#f5d69c"],
  ["سوق التوابل","SPICE MARKET","#705042","#f3d09b"],
  ["دار الورق","PAPER HOUSE","#425d55","#e4deab"],
  ["لؤلؤة الخليج","GULF PEARL","#7b524c","#f9d8ab"],
  ["صالة النخيل","PALM GALLERY","#293e49","#dae8dd"],
  ["منسوجات الواحة","OASIS TEXTILES","#6a5941","#fff0ce"],
];
function shopTexture(){
  const canvas=document.createElement("canvas");canvas.width=1024;canvas.height=1024;
  const g=canvas.getContext("2d")!;
  for(let i=0;i<signs.length;i++){
    const [ar,en,bg,fg]=signs[i],y=i*128;
    g.fillStyle=bg;g.fillRect(0,y,1024,128);g.strokeStyle=fg;g.lineWidth=2;g.strokeRect(5,y+6,1014,116);
    g.textAlign="center";g.fillStyle=fg;g.font="600 50px sans-serif";g.fillText(ar,512,y+58,960);
    g.font="500 31px sans-serif";g.fillText(en.split("").join(" "),512,y+100,960);
  }
  const tex=new CanvasTexture(canvas);tex.colorSpace=SRGBColorSpace;tex.anisotropy=4;return tex;
}
/** One daylight, bilingual storefront for each selected ground-floor tenancy. */
export function retail(addresses:Address[],low:boolean){
  const group=new Group(),shape=new Shape();group.name="Dubai retail arcades";
  shape.as(0,[.44,.35,.23]).box(-4.27,0,-.03,4.27,3.80,.13,"");
  shape.as(0,[.078,.148,.155]).box(-3.99,.16,.14,3.99,2.85,.18,"");
  for(let i=0;i<6;i++){const x=-3.83+i*1.51;shape.as(0,[.39,.37,.30]).box(x,.15,.18,x+.071,2.84,.26,"");}
  for(const x of [-2.28,-1.83])shape.as(0,[.60,.48,.26]).bar([x,.91,.26],[x,1.34,.26],.018,.018,5);
  shape.as(0,[.132,.173,.144]).box(-4.24,2.72,.07,4.24,2.86,1.04,"");
  shape.as(0,[.60,.46,.27]).box(-4.24,2.63,.96,4.24,2.76,1.06,"");
  for(const x of [-3.88,3.88]){shape.as(0,[.19,.19,.16]).bar([x,0,.86],[x,2.7,.86],.047,.047,6);}
  for(const x of [-3.0,.4,1.9]){shape.as(0,[.60,.47,.27]).box(x,.47,.21,x+.6,.51,.27,"");shape.as(0,[.26,.194,.117]).box(x+.06,.51,.21,x+.23,.85,.26,"");}
  const mat=new ShaderMaterial({side:DoubleSide,uniforms:{...earthUniforms},vertexShader:`
    ${EARTH_LIGHT_GLSL} attribute vec4 aPaint;varying vec3 col;
    void main(){vec3 wp=(instanceMatrix*vec4(position,1.)).xyz;vec3 n=normalize(mat3(instanceMatrix)*normal);
      col=eAerial(pow(aPaint.rgb/255.,vec3(2.))*eDiffuse(n,wp,.98),wp);gl_Position=projectionMatrix*viewMatrix*vec4(eBend(wp),1.);}`,
    fragmentShader:`varying vec3 col;void main(){gl_FragColor=vec4(col,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    }`});
  const tex=shopTexture();
  const signsMat=new MeshBasicMaterial({map:tex,side:DoubleSide,color:0xffffff});
  signsMat.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,earthUniforms);
    shader.vertexShader=shader.vertexShader.replace("#include <common>","#include <common>\n"+EARTH_LIGHT_GLSL)
      .replace("#include <uv_vertex>","#include <uv_vertex>\n vMapUv.y=(vMapUv.y+7.-floor(instanceColor.r*8.))/8.;")
      .replace("#include <project_vertex>","vec3 wp=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;vec4 mvPosition=viewMatrix*vec4(eBend(wp),1.);gl_Position=projectionMatrix*mvPosition;");
    shader.fragmentShader=shader.fragmentShader.replace("#include <color_fragment>",""); // instance colour is the atlas row.
  };
  const cap=low?48:90,front=new InstancedMesh(shape.geometry(),mat,cap),labels=new InstancedMesh(new PlaneGeometry(8.20,.78),signsMat,cap);
  const display=displayWindows(),windows=new InstancedMesh(new PlaneGeometry(7.93,2.57),display.mat,cap);
  windows.setColorAt(0,new Color(1,1,1));windows.frustumCulled=false;windows.count=0;
  labels.setColorAt(0,new Color(1,1,1));group.add(front,labels,windows);front.frustumCulled=labels.frustumCulled=false;front.count=labels.count=0;
  front.instanceMatrix.setUsage(DynamicDrawUsage);labels.instanceMatrix.setUsage(DynamicDrawUsage);
  const dummy=new Object3D(),col=new Color(),previous={x:Infinity,y:0,z:0};
  function update(p:Vector3){
    if((p.x-previous.x)**2+(p.z-previous.z)**2+(p.y-previous.y)**2<22**2)return;
    previous.x=p.x;previous.y=p.y;previous.z=p.z;front.count=labels.count=windows.count=0;
    if(p.y<180)for(const a of addresses){
      if(Math.abs(a.x-p.x)>250||Math.abs(a.z-p.z)>250||front.count>=cap)continue;
      const w=Math.min(1.32,a.width/9);
      dummy.rotation.set(0,a.angle,0);dummy.position.set(a.x,6.14,a.z);dummy.scale.set(w,1,1);dummy.updateMatrix();front.setMatrixAt(front.count++,dummy.matrix);
      dummy.position.set(a.x+Math.sin(a.angle)*.24,9.47,a.z+Math.cos(a.angle)*.24);dummy.updateMatrix();labels.setMatrixAt(labels.count,dummy.matrix);
      labels.setColorAt(labels.count++,col.setRGB((a.store+.5)/8,1,1));
      dummy.position.set(a.x+Math.sin(a.angle)*.195,7.65,a.z+Math.cos(a.angle)*.195);dummy.updateMatrix();windows.setMatrixAt(windows.count,dummy.matrix);windows.setColorAt(windows.count++,col);
    }
    windows.instanceMatrix.needsUpdate=labels.instanceMatrix.needsUpdate=front.instanceMatrix.needsUpdate=true;
    if(windows.instanceColor)windows.instanceColor.needsUpdate=true;
    if(labels.instanceColor)labels.instanceColor.needsUpdate=true;
    group.visible=front.count>0;
  }
  return {group,update,invalidate(){previous.x=Infinity;},dispose:()=>{tex.dispose();display.tex.dispose();}};
}
