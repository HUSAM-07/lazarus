import { CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, type Vector3 } from "three";
import type { CitySolids } from "./city";
import { Batch, bright, ellipse, glass, grass, gold, landmarkMaterial, rectangle, skin } from "./landmarkKit";
import { COURTS, STORES } from "./sites";

const cream=skin(0xefdbb9), brass=skin(0xb38345), walnut=skin(0x72412c), oak=skin(0xba8454);
const ink=skin(0x262623), shade=skin(0x57463b), planter=skin(0xb68a68);
const palette=[0xc54d26,0xffbd43,0x407268,0xe8c994,0x244466,0xbe743e,0x703c49].map(c=>skin(c));
const floor=6.125;
function sign(i:number) {
  const shop=STORES[i], c=document.createElement("canvas");
  c.width=1536;c.height=192;
  const g=c.getContext("2d")!;
  g.fillStyle="#"+shop.colour.toString(16).padStart(6,"0");g.fillRect(0,0,c.width,c.height);
  g.strokeStyle="#e7bf79";g.lineWidth=3;g.strokeRect(10,10,1516,172);
  g.fillStyle="#fff3d6";g.textAlign="center";g.font="bold 71px Georgia";
  g.fillText(shop.name,386,100,665);
  g.font="500 27px Arial";g.fillStyle="#efce94";
  g.fillText(shop.trade.split("").join(" "),386,147,640);
  g.fillStyle="#fff3d6";
  g.font="600 63px Arial";g.fillText(shop.arabic,1186,115,570);
  g.translate(788,94);g.rotate(Math.PI/4);g.strokeRect(-23,-23,46,46);
  g.rotate(Math.PI/4);g.strokeRect(-23,-23,46,46);
  const map=new CanvasTexture(c);map.colorSpace=SRGBColorSpace;map.anisotropy=4;
  const board=new Mesh(new PlaneGeometry(10.9,1.36),new MeshBasicMaterial({map,toneMapped:false}));
  board.position.set(shop.x,10.48,shop.z+.25);
  return board;
}

/** Store shells and fixtures share a material. A local cell holds the detailed stock and lighting. */
export function arcades(group:Group,solids:CitySolids,low:boolean) {
  const material=landmarkMaterial();
  const courts=COURTS.map((site,area)=>{
    const near=new Group(), main=new Batch(), trim=new Batch();
    const {x,z}=site;
    function solid(x:number,z:number,w:number,d:number,y0:number,y1:number) {
      solids.add({x,z,hx:w*.5,hz:d*.5,y0,y1,angle:0});
    }
    if (area) {
      // Complete the Marina block between the waterfront boulevard and the
      // next avenue. Keep the pedestrian cut-through open behind the stores.
      main.top(rectangle(-398,6964,139,138),6.066,skin(0xbba88c));
      for(const [cx,cz,w,d,h] of [[-437,6941,43,51,69],[-368,6942,62,49,49],[-365,7000,52,39,87]]){
        main.box(cx,cz,w,d,5.98,14,cream);
        main.box(cx,cz,w+.6,d+.6,6.4,11,glass);
        main.box(cx,cz,w+1,d+1,11,11.6,walnut);
        solid(cx,cz,w,d,6,14);
        main.box(cx,cz,w-10,d-11,14,h,glass);
        solid(cx,cz,w-10,d-11,14,h);
        main.box(cx,cz,w-17,d-18,h,h+4,cream);
        for(let y=14;y<h;y+=4)main.box(cx,cz,w-7,d-8,y,y+.44,cream);
        // Asphalt runs through both driveways and meets the rendered carriageway.
    main.top(rectangle(x,z+25,29,6),6.119,skin(0x555454,4));
    for (let j=-6;j<=6;j++)main.top(rectangle(x+j*1.7,z+23,.84,1.95),6.144,cream);
    for(const side of [-1,1]){
          main.box(cx+side*(w*.5-5),cz,1,d-8,14,h+1,cream);
          for(let j=-3;j<=3;j++)main.box(cx+w*j/8,cz+side*(d/2+.32),.46,.72,6.08,11,cream);
        }
      }
      for (const [px,pz] of [[-444,6983],[-395,6983],[-360,6983],[-358,7025]]) {
        main.box(px,pz,32,6,6.06,6.36,cream);
        main.top(rectangle(px,pz,31,5.4),6.38,grass);
        for(const dx of [-12,-4,4,12]) {
          main.palm(px+dx,pz,6.38,7.7+Math.sin(dx),dx+px);
          solid(px+dx,pz,.68,.68,6.3,14);
        }
      }
    }
    main.box(x,z+3,48,31,5.96,floor,skin(area?0xb5a899:0xd1b690));
    solid(x,z+3,48,31,5.96,floor);
    main.box(x,z+19.3,35,10,5.98,6.13,skin(0x54504c,4));
    solid(x,z+19.3,35,10,5.98,6.13);
    for(const side of [-1,1]){
      for(const s of [-1,1])main.top(rectangle(x+side*8+s*1.93,z+18,.1,6),6.143,cream);
      main.top(rectangle(x+side*8,z+15.1,3.95,.12),6.145,cream);
      for(const dx of [0,6,12,18]) {
        const px=x+side*(2+dx),pz=z+12;
        main.box(px,pz,2.45,1.7,floor,6.74,planter);
        main.box(px,pz,2.25,1.5,6.72,6.78,shade);
        main.palm(px,pz,6.77,6.9+dx*.08,side+dx);
        solid(px,pz,2.45,1.7,floor,6.76);
        for(let k=0;k<10;k++)trim.cylinder(px+Math.sin(k)*.86,pz+Math.cos(k)*.52,.26,.16,6.76,7.11+.08*(k%3),skin(k%2?0x436d40:0x628641),6);
      }
      for(const offset of [5,11]){
        const px=x+side*offset;
        for(let k=0;k<6;k++)trim.box(px,z+12-.3+k*.11,2.65,.095,6.52,6.61,walnut);
        for(const k of [-1,1])trim.box(px+k,z+12,.13,.64,floor,6.53,ink);
        solid(px,z+12,2.65,.66,floor,6.61);
      }
    }
    for(let i=-16;i<=16;i++) trim.top(rectangle(x+i*1.42,z+6,.018,16),floor+.004,skin(0x998879));
    for(let i=0;i<11;i++) trim.top(rectangle(x,z+.1+i*1.36,47,.018),floor+.006,skin(0x998879));
    // Shaded colonnade and outdoor tables.
    for(const dx of [-14,0,14]){
      main.box(x+dx,z+2.5,.48,.48,floor,9.7,cream);
      solid(x+dx,z+2.5,.48,.48,floor,9.7);
      main.box(x+dx,z+2.5,.64,.64,floor,6.64,walnut);
    }
    for(const dx of [-17,17])for(const dz of [1,7]){
      const px=x+dx,pz=z+dz;
      main.cylinder(px,pz,.07,.07,floor,8.96,walnut);
      main.cylinder(px,pz,2.04,.06,8.48,9.12,skin(area?0x368683:0xc25d35),12);
      trim.cylinder(px,pz,.86,.86,6.85,6.94,oak,16);
      solid(px,pz,1.68,1.68,floor,6.94);
      for(const k of [-1,1]){
        trim.cylinder(px+k*1.25,pz,.29,.33,floor,6.6,walnut);
        trim.cylinder(px+k*1.25,pz,.33,.33,6.6,6.68,cream);
        solid(px+k*1.25,pz,.6,.6,floor,6.68);
      }
    }

    for (let i=area*2;i<area*2+2;i++) {
      const shop=STORES[i], a=shop.x, accent=skin(shop.colour);
      const fixture=(dx:number,dz:number,w:number,d:number,h:number,colour=cream)=>{
        main.box(a+dx,z+dz,w,d,floor,floor+h,colour);
        solid(a+dx,z+dz,w,d,floor,floor+h);
      };
      fixture(0,-10,13.9,.32,5.36,accent);
      for(const s of [-1,1]){
        fixture(s*6.86,-5,.24,10,5.36);
        fixture(s*6.37,0,1.02,.35,4);
        fixture(s*3.73,0,4.52,.24,.66,accent);
        // Real open front with a broad door, low sills and brass lattice screens.
        solid(a+s*3.73,z,4.52,.15,floor,9.6);
        for(let k=0;k<7;k++)trim.box(a+s*(1.48+.74*k),z,.045,.18,6.77,9.58,brass);
        for(const y of [7.82,9.04])trim.box(a+s*3.73,z,4.54,.18,y,y+.04,brass);
        for(let k=0;k<10;k++)trim.box(a+s*(1.52+.45*k),z, .23,.28,6.78,7.1+(k%3)*.07,palette[(k+i)%7]);
        fixture(s*6.24,-5,1,7.6,2.65,walnut);
        for(let k=0;k<5;k++){
          const y=6.54+k*.47;
          trim.box(a+s*6,z-5,.97,7.6,y,y+.055,oak);
          trim.box(a+s*5.53,z-5,.035,7.6,y,y+.025,bright);
          for(let j=0;j<(low?9:15);j++){
            const px=a+s*5.69,pz=z-8.35+j*(low?.82:.48),c=palette[(j+2*k+i)%7];
            if(i===1)trim.box(px,pz,.26,.36,y+.06,y+.32+.06*(j%3),c);
            else trim.cylinder(px,pz,.144,i===0?.102:.17,y+.06,y+.26+(j%3)*.057,i===2?cream:c,7);
          }
        }
      }
      main.box(a,z-4.9,14,10.7,11.15,11.63,cream);
      main.top(rectangle(a,z-4.9,14,10.7),11.14,walnut);
      solid(a,z-4.9,14,10.7,11.15,11.63);
      main.box(a,z,13.96,.42,9.56,11.24,accent);
      near.add(sign(i));
      main.box(a,z+1.4,14,2.86,9.51,9.64,brass);
      solid(a,z+1.4,14,2.86,9.35,9.69);
      solid(a,z,14,.42,9.56,11.24);
      for(let j=-15;j<=15;j++){
        const px=a+j*.45,col=j%2?accent:cream;
        trim.box(px,z+1.4,.45,2.81,9.62,9.69,col);
        trim.box(px,z+2.79,.45,.075,9.29,9.67,col);
      }
      main.top(rectangle(a,z-4.93,13.6,9.86),floor+.012,skin(0x866049));
      trim.top(rectangle(a,z-2.55,5,4.38),floor+.024,accent);
      for(let k=0;k<4;k++)trim.ring(a,z-2.5,1.2+k*.17,1.2+k*.17,.022,floor+.035,brass,24);
      fixture(0,-5.36,7,.85,1,walnut);
      main.box(a,z-5.36,7.22,1.01,7.1,7.19,cream);
      for(let j=-23;j<=23;j++)trim.box(a+.145*j,z-4.91,.082,.09,6.18,7.1,oak);
      // Counter stock changes from coffee pots to books, model sailboats and fruit.
      for(const side of [-1,1]){
        const px=a+side*2.36;
        for(let j=0;j<6;j++){
          const c=palette[(j+i*2)%7];
          if(i===0){
            const xx=px+(j%3-1)*.36,zz=z-5.56+Math.floor(j/3)*.39;
            trim.cylinder(xx,zz,.136,.1,7.19,7.56,brass);
            trim.cylinder(xx,zz,.14,.03,7.56,7.7,gold);
          }else if(i===1)trim.box(px,z-5.36,.8,.49,7.19+j*.08,7.26+j*.08,c,.13*j);
          else if(i===3){
            for(let k=0;k<3;k++)trim.cylinder(px-.63+j*.247,z-5.66+.27*k,.113,.085,7.19,7.4,palette[(k+j)%3]);
          }
        }
        if(i===2){
          trim.cylinder(px,z-5.36,.28,.48,7.19,7.34,accent);
          trim.beam([px,7.31,z-5.36],[px,8.18,z-5.36],.018,brass);
          trim.face([[px,7.41,z-5.36],[px+.45*side,7.41,z-5.36],[px,8.1,z-5.36]],cream,[0,0,1]);
        }
      }
      // Suspended opal lamps and a backlit wall rosette.
      for(const dx of [-4,0,4])for(const dz of [-2,-6]){
        trim.cylinder(a+dx,z+dz,.02,.02,9.35,11.17,brass,6);
        trim.cylinder(a+dx,z+dz,.25,.08,9.08,9.38,brass,12);
        trim.cylinder(a+dx,z+dz,.17,.22,8.94,9.08,bright,12);
      }
      for(let k=0;k<16;k++){
        const t=k*Math.PI/8,u=t+Math.PI*.625;
        trim.beam([a+Math.cos(t)*1.26,9.04+Math.sin(t)*1.26,z-9.8],[a+Math.cos(u)*1.26,9.04+Math.sin(u)*1.26,z-9.8],.027,bright);
      }
      main.top(ellipse(a,z+1.3,6.7,1.3),floor+.01,skin(0x9a8066));
    }
    const shell=main.mesh(site.name,material);
    near.add(trim.mesh(site.name+" fittings",material));
    group.add(shell,near);
    return {site,shell,near};
  });
  return {
    casters:courts.map(c=>c.shell),
    update(p:Vector3) {
      for(const {site,shell,near} of courts){
        const d=(p.x-site.x)**2+(p.z-site.z)**2+(p.y-7)**2;
        shell.visible=d<1600**2;
        near.visible=d<(low?90:170)**2;
      }
    },
    dispose(){for(const {near} of courts)for(const o of near.children)if(o instanceof Mesh)o.material.map?.dispose();}
  };
}
