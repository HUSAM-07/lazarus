import {CanvasTexture,DoubleSide,ShaderMaterial,SRGBColorSpace} from "three";
import {EARTH_LIGHT_GLSL,earthUniforms} from "../light";
import {noise} from "./layout";

/** Shop-window contents, painted into a shared atlas once. Window mullions and the canopy are real geometry. */
export function displayWindows(){
  const c=document.createElement("canvas");c.width=1024;c.height=2048;
  const g=c.getContext("2d")!;
  function ellipse(x:number,y:number,rx:number,ry:number,col:string){g.fillStyle=col;g.beginPath();g.ellipse(x,y,rx,ry,0,0,Math.PI*2);g.fill();}
  const pottery=["#75939a","#b57c56","#c0ada0","#8c5e50","#9c965c"],spices=["#a84025","#bd7428","#d3a147","#a49552","#96773c"];
  for(let row=0;row<8;row++){
    g.save();g.translate(0,256*row);g.beginPath();g.rect(0,0,1024,256);g.clip();
    const back=g.createLinearGradient(0,0,0,256);back.addColorStop(0,"#242021");back.addColorStop(.48,row===5?"#3c3b42":"#766044");back.addColorStop(1,"#403328");g.fillStyle=back;g.fillRect(0,0,1024,256);
    for(let n=0;n<9;n++){const x=42+n*123;g.fillStyle="#382e26";g.fillRect(x,0,5,256);g.fillStyle="#b29a73";g.fillRect(x+5,0,2,256);}
    for(let n=0;n<4;n++){
      const x=78+n*272;const light=g.createRadialGradient(x,34,2,x,79,96);
      light.addColorStop(0,"rgba(251,206,135,0.48)");light.addColorStop(1,"rgba(251,206,135,0)");
      g.fillStyle=light;g.fillRect(x-100,18,200,170);g.strokeStyle="#292622";g.lineWidth=2;g.beginPath();g.moveTo(x,0);g.lineTo(x,22+n%2*6);g.stroke();
      ellipse(x,27+n%2*6,13,5,"#c3aa70");ellipse(x,30+n%2*6,9,2,"#f5dfa2");
    }
    for(let rack=0;rack<2;rack++){
      const y=rack?213:139;g.fillStyle="#4b3627";g.fillRect(0,y,1024,8);g.fillStyle="#d0ad79";g.fillRect(0,y,1024,2);
      for(let i=0;i<22;i++){
        const x=10+i*47+12*noise(i,rack,row),h=10+21*noise(i,rack,row+7),col=pottery[(i+row+rack)%5];g.fillStyle=col;
        if(row===3||row===2){
          ellipse(x,y-4,17,5,"#b6a27e");
          if(row===3){g.beginPath();g.moveTo(x-15,y-6);g.quadraticCurveTo(x-4,y-h*1.32,x+15,y-6);g.fillStyle=spices[(i+2*rack)%5];g.fill();}
          else{ellipse(x,y-9,15,5+h*.16,"#c99b60");g.strokeStyle="#8e6638";g.lineWidth=2;for(let n=-1;n<2;n++){g.beginPath();g.moveTo(x+n*7-2,y-12);g.lineTo(x+n*7+2,y-7);g.stroke();}}
        }else if(row===0||row===1){
          g.beginPath();g.moveTo(x-9,y-2);g.bezierCurveTo(x-20,y-h*.55,x-12,y-h*.75,x-7,y-h);g.lineTo(x+7,y-h);
          g.bezierCurveTo(x+9,y-h*.7,x+23,y-h*.45,x+8,y-2);g.fill();ellipse(x,y-h,8.3,2.1,"#c9b59a");ellipse(x,y-h,5.5,1.2,"#4d443a");
          g.fillStyle="rgba(235,202,149,.54)";g.fillRect(x-10,y-h*.52,19,2);
        }else if(row===4||row===7){
          for(let n=0;n<4;n++){const top=y-h-7*noise(i,n+rack,row);g.fillStyle=pottery[(i+n)%5];g.fillRect(x+n*5-12,top,4.5,y-top);g.fillStyle="#debe8b";g.fillRect(x+n*5-12,top+4,4.2,1.3);}
        }else if(row===5){
          ellipse(x,y-5,16,5,"#302e34");g.strokeStyle="#cab99c";g.lineWidth=2;g.beginPath();g.ellipse(x,y-14,11,10,0,0,Math.PI);g.stroke();
          ellipse(x,y-7,1.6,2,"#f5e9cb");
        }else{
          g.fillStyle="#352e29";g.fillRect(x-12,y-h,27,h);g.fillStyle="#c5b89d";g.fillRect(x-10,y-h+2,23,h-4);
          g.fillStyle=col;g.fillRect(x-6,y-h+5,14,Math.max(2,h-10));ellipse(x+1,y-h*.5,3,3,"#3b5663");
        }
      }
    }
    g.fillStyle="#302822";g.fillRect(0,222,1024,34);g.fillStyle="#8c6d4b";g.fillRect(0,224,1024,3);g.restore();
  }
  const tex=new CanvasTexture(c);tex.colorSpace=SRGBColorSpace;tex.anisotropy=4;
  const mat=new ShaderMaterial({side:DoubleSide,uniforms:{...earthUniforms,display:{value:tex}},vertexShader:`
    ${EARTH_LIGHT_GLSL}
    varying vec2 faceUV;varying vec3 wp,toward,along;flat varying float store;
    void main(){faceUV=uv;wp=(instanceMatrix*vec4(position,1.)).xyz;along=normalize(instanceMatrix[0].xyz);toward=normalize(instanceMatrix[2].xyz);
      store=floor(instanceColor.r*8.);gl_Position=projectionMatrix*viewMatrix*vec4(eBend(wp),1.);}`,
    fragmentShader:`
    ${EARTH_LIGHT_GLSL}
    uniform sampler2D display;varying vec2 faceUV;varying vec3 wp,toward,along;flat varying float store;
    void main(){vec3 eye=normalize(cameraPosition-wp);float facing=clamp(dot(eye,toward),0.,1.);
      vec2 inside=clamp(faceUV-vec2(dot(eye,along)*.050,eye.y*.060),.002,.998);
      vec3 goods=texture2D(display,vec2(inside.x,(inside.y+7.-store)/8.)).rgb*.87;
      vec3 r=reflect(-eye,toward);vec3 reflected=mix(vec3(.24,.22,.184),vec3(.27,.43,.50),smoothstep(-.1,.36,r.y));
      float skyline=sin(r.x*37.+r.z*23.)*.11+sin(r.z*13.)*.045;
      reflected*=mix(.52,1.,smoothstep(skyline-.02,skyline+.03,r.y));
      vec3 col=mix(goods,reflected,.17+.48*pow(1.-facing,3.));gl_FragColor=vec4(eAerial(col,wp),1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`});
  return {tex,mat};
}
