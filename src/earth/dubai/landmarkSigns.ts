import {BufferGeometry,CanvasTexture,Float32BufferAttribute,Mesh,MeshBasicMaterial,SRGBColorSpace} from "three";
import {withEarthLight} from "../light";
import {AIRLINER_BOARDING} from "./airportRunways";

/** Terminal, gate and runway boards share one locally painted bilingual atlas. */
export function airportSigns(){
  if(typeof document==="undefined")return;
  const canvas=document.createElement("canvas");canvas.width=1024;canvas.height=2048;
  const c=canvas.getContext("2d");if(!c)return;
  function panel(y:number,accent:string,en:string,ar:string,sub:string){
    c!.fillStyle="#193c43";c!.fillRect(0,y,1024,252);
    c!.fillStyle=accent;c!.fillRect(0,y,14,252);
    c!.fillStyle="#f4eee0";c!.textAlign="left";c!.direction="ltr";
    c!.font="600 63px Arial, sans-serif";c!.fillText(en,36,y+151,940);
    c!.textAlign="right";c!.direction="rtl";c!.font="500 54px Arial, sans-serif";c!.fillText(ar,986,y+70,846);
    c!.direction="ltr";c!.textAlign="left";c!.fillStyle="#d1dbc7";c!.font="500 32px Arial, sans-serif";c!.fillText(sub,39,y+219,940);
  }
  panel(0,"#d0ac6d","Dubai International","مطار دبي الدولي","DXB     /     Departures    ↑      Arrivals    →");
  panel(256,"#c5b265","City centre   ↑","وسط المدينة","DUBAI      /      Downtown  ·  Marina");
  panel(512,"#d3b572","Courtesy car   ←","سيارة الاستقبال","P1     /     Follow amber arrows to the city");
  panel(768,"#d0ac6d","Terminal 3","المبنى ٣","EMIRATES      /      Departures");
  panel(1024,"#d7a844","A380 flight deck","منصة قيادة الطائرة","DXB      /      Hold for boarding at RWY 12L");
  panel(1280,"#d0ac6d","Concourses A & B","البوابات أ و ب","DXB      /      Emirates");
  panel(1536,"#c5b265","Terminal 1","المبنى ١","DXB      /      Arrivals and departures");
  panel(1792,"#c5b265","Terminal 2","المبنى ٢","DXB      /      North apron");
  const tex=new CanvasTexture(canvas);tex.colorSpace=SRGBColorSpace;tex.anisotropy=4;
  const mat=withEarthLight(new MeshBasicMaterial({map:tex}),{unlit:true});
  const p:number[]=[],uv:number[]=[],ix:number[]=[];
  function board(x:number,y:number,z:number,w:number,h:number,angle:number,row:number){
    const start=p.length/3,dx=Math.cos(angle)*w/2,dz=Math.sin(angle)*w/2;
    p.push(x-dx,y,z-dz,x+dx,y,z+dz,x+dx,y+h,z+dz,x-dx,y+h,z-dz);
    const hi=1-row/8-.001,lo=hi-.122;uv.push(0,lo,1,lo,1,hi,0,hi);
    ix.push(start,start+1,start+2,start,start+2,start+3);
  }
  board(1620,9.1,-4504.3,42,9,0,6);
  board(1024,11.8,-5811.4,28,4.2,0,7);
  board(2700,9.1,-4633.4,42,9,0,0);
  board(3121,9.1,-4633.4,42,9,0,3);
  board(2828,12,-4730.54,50,9.6,Math.PI,5);
  board(AIRLINER_BOARDING.x,7.02,AIRLINER_BOARDING.z+7.86,12.84,1.41,Math.PI,4);
  board(2370,7.2,-4415,5.6,1.37,Math.PI,1);
  board(2383.9,8.22,-4563,8.52,2.16,Math.PI/2,2);
  const g=new BufferGeometry();g.setAttribute("position",new Float32BufferAttribute(p,3));g.setAttribute("uv",new Float32BufferAttribute(uv,2));g.setIndex(ix);g.computeVertexNormals();g.computeBoundingSphere();
  const mesh=new Mesh(g,mat);mesh.name="DXB terminal wayfinding";mesh.matrixAutoUpdate=false;
  return {mesh,dispose(){tex.dispose();mat.dispose();g.dispose();}};
}
