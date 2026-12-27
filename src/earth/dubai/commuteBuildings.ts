import {DoubleSide,Group,MeshStandardMaterial,type Mesh,type Vector3} from "three";
import type {EarthCtx,SolidBox} from "../types";
import {withEarthLight} from "../light";
import type {CitySolids} from "./city";
import {Batch,bright,landmarkMaterial,rectangle,silver,skin} from "./landmarkKit";
import {VenuePlot,venueSigns,cream,chalk,brass,grout} from "./venueKit";
import {buildOffice} from "./commuteOffice";
import {buildHome} from "./commuteHome";
import {DISTRICTS,LOT_FLOOR as y,type Site,type Point} from "./commuteSites";

function forecourt(p:VenuePlot,a:Site){
  const l=a.distance;
  p.floorTile(0,2.2,21,4.4,cream,5.9);
  p.floorTile(0,(l+4.4)/2,7,l-4.4,chalk,5.9);
  p.tiles(0,2.2,21,4.4,1.1);
  p.tiles(0,(l+4.4)/2,7,l-4.4,1.15);
  for(const k of [-1,1]){
    p.detail.top(rectangle(k*1.94,l*.5,.14,l),y+.009,brass);
    p.detail.top(rectangle(k*2.09,l*.5,.08,l),y+.009,grout);
    p.planter(k*8.2,2.35,3.5,1.74,a.station+k);
    p.bench(k*4.78,3.38,Math.PI);
    for(const z of [7,12,17]){
      p.planter(k*3.1,z,.8,3.2,z+k,z!==12);
      p.detail.box(k*2.674,z,.045,2.94,y+.22,y+.26,bright);
    }
  }
  p.signs.push({x:2.75,z:9,w:2.5,h:.55,y:y+2.53,en:"Dubai Metro   ↑",ar:"مترو دبي",bg:"#18334b",angle:Math.PI});
  p.detail.box(3.05,9,.09,.09,y,y+3.13,silver);
  p.detail.box(2.75,9.07,2.56,.1,y+2.5,y+3.11,skin(0x24384f));
}

function building(grid:CitySolids,site:Site,home:boolean,variant:number,solid:MeshStandardMaterial,glass:MeshStandardMaterial){
  const group=new Group();group.name=site.name;
  group.position.set(site.x,0,site.z);group.rotation.y=site.angle;
  const add=(b:SolidBox)=>grid.add({...b,...site.world(b.x,b.z),angle:b.angle+site.angle});
  const plot=new VenuePlot({add});
  (home?buildHome:buildOffice)(plot,site.name,site.arabic,variant);
  forecourt(plot,site);
  const shell=plot.shell.mesh(site.name,solid);
  const close=new Group(),signs=venueSigns(plot.signs,site.name+" directory");
  const windows=plot.glazing.mesh(site.name+" · glass",glass);windows.renderOrder=3;
  close.add(plot.detail.mesh(site.name+" · furnishings",solid),windows);
  if(signs)close.add(signs.mesh);
  group.add(shell,close);
  const moving:{mesh:Mesh;x:number;z:number;slide:number;door:number}[]=[];
  function panel(b:Batch,mat:MeshStandardMaterial,x:number,z:number,slide:number,door:number){
    const mesh=b.mesh("Sliding door",mat);mesh.position.set(x,0,z);
    if(mat===glass)mesh.renderOrder=4;
    close.add(mesh);moving.push({mesh,x,z,slide,door});
  }
  for(const k of [-1,1]){
    const g=new Batch(),b=new Batch();
    g.box(0,0,1.66,.025,y+.09,y+3.11,skin(0x9ecbd1));
    for(const u of [-.82,.82])b.box(u,0,.041,.066,y,y+3.18,silver);
    for(const h of [0,1.06,3.06])b.box(0,0,1.68,.064,y+h,y+h+.09,h===1.06?brass:silver);
    panel(g,glass,k*.85,.044,k*1.7,0);
    panel(b,solid,k*.85,.044,k*1.7,0);
  }
  if(home)for(let i=0;i<4;i++){
    const x=i*4-6,b=new Batch();
    b.box(0,0,1.318,.054,y+.014,y+2.284,skin(0x695046));
    for(let j=-5;j<=5;j++)b.box(j*.114,.029,.009,.005,y+.12,y+2.17,skin(0x563e31));
    b.box(-.49,.041,.075,.038,y+.91,y+1.17,brass);
    b.box(-.43,.098,.202,.035,y+1.02,y+1.054,brass);
    panel(b,solid,x,-9,1.34,i+1);
  }
  function update(camera:Vector3,workers:readonly (Point&{visible:boolean})[],player:Vector3){
    const d=(camera.x-site.x)**2+(camera.z-site.z)**2;
    group.visible=d<4200**2;close.visible=d<125**2;
    if(!close.visible)return;
    const local=site.local(player);
    for(const leaf of moving){
      const near=(p:Point)=>Math.abs(p.x-(leaf.door?leaf.x:0))<(leaf.door?1:1.98)?Math.abs(p.z-leaf.z):Infinity;
      let distance=Math.abs(player.y-y)<2?near(local)-(leaf.door?1:0):Infinity;
      for(const w of workers)if(w.visible&&Math.abs(w.x-site.x)<20&&Math.abs(w.z-site.z)<20)distance=Math.min(distance,near(site.local(w)));
      const t=Math.min(1,Math.max(0,(2.45-distance)/1.16));
      leaf.mesh.position.x=leaf.x+leaf.slide*t*t*(3-2*t);
    }
  }
  return {group,update,shell,dispose(){signs?.dispose();}};
}
export async function buildCommuteSites(ctx:EarthCtx,grid:CitySolids){
  const group=new Group(),material=landmarkMaterial(),lots:ReturnType<typeof building>[]=[];
  const glass=withEarthLight(new MeshStandardMaterial({
    transparent:true,depthWrite:false,opacity:.16,roughness:.16,metalness:.19,vertexColors:true,side:DoubleSide,
  }));
  for(const [i,d] of DISTRICTS.entries()){
    lots.push(building(grid,d.home,true,i,material,glass));await ctx.breathe();
    lots.push(building(grid,d.office,false,i,material,glass));await ctx.breathe();
  }
  group.add(...lots.map(l=>l.group));group.updateMatrixWorld(true);
  return {group,lots,casters:lots.map(l=>l.shell),dispose(){for(const l of lots)l.dispose();}};
}
