/** OpenStreetMap contributors, ODbL 1.0. See /earth/dubai-atlas.txt.
 * Packed positions are half-metres; decode only while Dubai is being prepared.
 * The map and the rendered road strips share their clipped segment list. */
import {marinaSkylineReserve} from "./marinaSites";
import {InstancedBufferAttribute,BoxGeometry,Color,Group,InstancedMesh,Matrix4,PlaneGeometry,Vector3,type Material,type Mesh} from "three";
import type {EarthCtx} from "../types";
import type {CitySolids,Road} from "./city";
import {commuteClearance} from "./commuteSites";
import {railClearance} from "./metroLine";
import {highwayClearance} from "./corridors";
import {airportSite,protectedSite,shoreDistance} from "./layout";
import {mappedArchitecture} from "./mappedArchitecture";
import type {loadAtlas} from "./stream";
import type {Address} from "./shops";

const TILE=1250;
const key=(x:number,z:number,step:number)=>Math.floor(x/step)*4096+Math.floor(z/step);
const near=(x:number,z:number,cx:number,cz:number,a:number,b:number)=>Math.abs(x-cx)<a&&Math.abs(z-cz)<b;
// Preserve the hand-modelled pedestrian streets and approaches. Outside these
// pockets the repetitive blocks give way to the surveyed street network.
export function handcrafted(x:number,z:number){
  return near(x,z,0,0,730,631)||near(x,z,-525,7040,447,345)||
    near(x,z,-260,-7030,360,325)||near(x,z,2370,-4260,285,310);
}
export function connector(r:Road){
  if(!r.at||r.express)return true;
  const {i,j,row}=r.at;
  if(handcrafted((r.ax+r.bx)/2,(r.az+r.bz)/2))return true;
  // Keep the service network between DXB, the ring, the crossing and the two coastal causeways.
  return row ? [-44,-26,-15,-2,2,18,30,41,45,49].includes(j)
    : i===-7||i===-3||i===5||i===14;
}

type Data=NonNullable<Awaited<ReturnType<typeof loadAtlas>>>;
type Tile={x:number;z:number;roads:number[];lots:number[];houses?:InstancedMesh;mirror?:InstancedMesh;streets?:InstancedMesh;matrices?:Float32Array;colours?:Float32Array;medium:number;far:number};
const cellKey=(x:number,z:number)=>key(x,z,64);

export class Survey {
  readonly group=new Group();
  readonly casters:Mesh[]=[];
  readonly reflection=new Group();
  private waiting:{tile:Tile;d:number;visible:boolean}[]=[];
  private roadMesh!:(t:Tile)=>InstancedMesh;
  private box=new BoxGeometry(1,1,1);
  private slab=new PlaneGeometry(1,1).rotateX(-Math.PI/2);
  private tiles=new Map<number,Tile>();
  private byCell=new Map<number,number[]>();
  private architecture?:ReturnType<typeof mappedArchitecture>;
  private words:Int16Array;
  private bytes:Uint8Array;
  private labels:string[];
  private cells(x:number,z:number){
    const k=key(x,z,TILE);
    let v=this.tiles.get(k);
    if(!v){
      v={x:(Math.floor(x/TILE)+.5)*TILE,z:(Math.floor(z/TILE)+.5)*TILE,roads:[],lots:[],medium:0,far:0};
      this.tiles.set(k,v);
    }
    return v;
  }
  constructor(private data:Data){
    this.words=data.words;this.bytes=data.bytes;this.labels=data.labels;
    this.group.name="Dubai · surveyed streets and buildings";
  }

  // A compact proximity index also keeps kerbs and frontages out of through routes.
  private insert(i:number,x:number,z:number,xx:number,zz:number,margin:number){
    for(let a=Math.floor((Math.min(x,xx)-margin)/64);a<=Math.floor((Math.max(x,xx)+margin)/64);a++)
      for(let b=Math.floor((Math.min(z,zz)-margin)/64);b<=Math.floor((Math.max(z,zz)+margin)/64);b++){
        const k=a*4096+b;
        let batch=this.byCell.get(k);if(!batch)this.byCell.set(k,batch=[]);
        batch.push(i);
      }
  }
  onRoad(x:number,z:number,pad:number){
    const a=this.words;
    for(const i of this.byCell.get(cellKey(x,z))??[]){
      const dx=(a[i+2]-a[i])*.5,dz=(a[i+3]-a[i+1])*.5;
      const u=x-a[i]*.5,v=z-a[i+1]*.5;
      const t=Math.min(1,Math.max(0,(u*dx+v*dz)/(dx*dx+dz*dz)));
      if((u-t*dx)**2+(v-t*dz)**2<(pad+this.bytes[i*2+8]*.1)**2)return true;
    }
    return false;
  }
  streetName(x:number,z:number){
    let best=28,name="";
    const a=this.words;
    for(const i of this.byCell.get(cellKey(x,z))??[]){
      const label=a[i+5];if(!label)continue;
      const dx=(a[i+2]-a[i])*.5,dz=(a[i+3]-a[i+1])*.5;
      const u=x-a[i]*.5,v=z-a[i+1]*.5;
      const t=Math.min(1,Math.max(0,(u*dx+v*dz)/(dx*dx+dz*dz)));
      const d=Math.hypot(u-t*dx,v-t*dz);
      if(d<best){best=d;name=this.labels[label];}
    }
    return name;
  }
  /** Only touch the blocks under the player's local chart. */
  draw(g:CanvasRenderingContext2D,x=0,z=0,range=Infinity){
    for(const tile of this.tiles.values()){
      if(Math.abs(tile.x-x)>range+TILE||Math.abs(tile.z-z)>range+TILE)continue;
      this.paintRoads(g,tile,false);
    }
  }
  async drawAll(g:CanvasRenderingContext2D,terrain:boolean,breathe:EarthCtx["breathe"]){
    for(const tile of this.tiles.values()){
      this.paintRoads(g,tile,terrain);
      await breathe();
    }
  }
  private paintRoads(g:CanvasRenderingContext2D,tile:Tile,terrain:boolean){
    const a=this.words;
    for(let pass=0;pass<2;pass++){
      g.strokeStyle=terrain?(pass?"#404144":"#605b55"):pass?"#d9b87d":"#8f9083";g.lineWidth=pass?11:5;g.beginPath();
      for(const i of tile.roads){
        if(this.bytes[i*2+9]!==pass)continue;
        g.moveTo(a[i]*.5,a[i+1]*.5);g.lineTo(a[i+2]*.5,a[i+3]*.5);
      }
      g.stroke();
    }
  }
  // One mipmapped surface for the whole approach. Rasterise on the ground
  // plane once rather than keeping hundreds of thousands of strips visible.
  async paint(canvas:HTMLCanvasElement,ctx:EarthCtx){
    const g=canvas.getContext("2d")!,scale=canvas.width/16000,a=this.words;
    g.setTransform(scale,0,0,scale,3000*scale,14300*scale);
    const cover=this.data.cover;
    const tones=["","#586837","#6c784b","#af9f86","#928c81"];
    for(let i=0;i<cover.length;){
      const id=cover[i++],n=cover[i++];
      if(!tones[id]||n<3||i+n*2>cover.length)break;
      g.fillStyle=tones[id];g.beginPath();
      for(let j=0;j<n;j++)g.lineTo(cover[i++],cover[i++]);
      g.closePath();g.fill();
    }
    for(const tile of this.tiles.values()){
      await ctx.breathe();
      g.fillStyle="#96917e";
      for(const i of tile.lots) {
        const hx=a[i+2]/8+4,hz=a[i+3]/8+4;
        g.fillRect(a[i]*.5-hx,a[i+1]*.5-hz,2*hx,2*hz);
      }
      g.fillStyle="#bdb29d";
      for(const i of tile.lots){
        const w=a[i+2]/4,d=a[i+3]/4;
        g.fillRect((a[i]-w)*.5,(a[i+1]-d)*.5,w,d);
      }
    }
    await this.drawAll(g,true,ctx.breathe);
  }
  async build(ctx:EarthCtx,mat:Material,solids:CitySolids,service:Road[],addresses:Address[]){
    const {links,plots}=this.data,a=this.words,bytes=this.bytes;
    const tileRoads=new Map<number,Road[]>();
    for(const r of service){
      for(let i=Math.floor((Math.min(r.ax,r.bx)-98)/128);i<=Math.floor((Math.max(r.ax,r.bx)+98)/128);i++)
        for(let j=Math.floor((Math.min(r.az,r.bz)-98)/128);j<=Math.floor((Math.max(r.az,r.bz)+98)/128);j++){
          const k=i*4096+j,roads=tileRoads.get(k)??[];roads.push(r);tileRoads.set(k,roads);
        }
    }
    const obstructs=(x:number,z:number,hx:number,hz:number,c:number,s:number)=>{
      for(const r of tileRoads.get(key(x,z,128))??[]){
        const dx=r.bx-r.ax,dz=r.bz-r.az,l=Math.hypot(dx,dz);
        const side=Math.abs((x-r.ax)*dz-(z-r.az)*dx);
        const along=(x-r.ax)*dx+(z-r.az)*dz;
        const pad=(hx+hz+r.wide)*l;
        if(along>=-pad&&along<=l*l+pad&&side<(r.wide+1.6)*l+hx*Math.abs(c*dz+s*dx)+hz*Math.abs(s*dz-c*dx))return true;
      }
      return false;
    };
    let roads=0,houses=0;
    for(let i=0;i<links*6;i+=6){
      if(i%6144===0)await ctx.breathe();
      const ax=a[i]*.5,az=a[i+1]*.5,bx=a[i+2]*.5,bz=a[i+3]*.5;
      const x=(ax+bx)*.5,z=(az+bz)*.5;
      if(handcrafted(x,z)||protectedSite(x,z,14)||airportSite(ax,az)||airportSite(bx,bz)||
         shoreDistance(ax,az)<56||shoreDistance(bx,bz)<56||shoreDistance(x,z)<56)continue;
      this.cells(x,z).roads.push(i);roads++;
      this.insert(i,ax,az,bx,bz,Math.max(7,bytes[2*i+8]*.1+2));
    }
    for(let i=links*6;i<(plots+links)*6;i+=6){
      if(i%3072===0)await ctx.breathe();
      const x=a[i]*.5,z=a[i+1]*.5,hx=a[i+2]/8,hz=a[i+3]/8,pad=Math.hypot(hx,hz);
      if(marinaSkylineReserve(x,z,pad)||highwayClearance(x,z,pad)||railClearance(x,z,pad)||commuteClearance(x,z,pad)||handcrafted(x,z)||protectedSite(x,z,pad+5)||shoreDistance(x,z)<56+pad||a[i+4]<2)continue;
      const angle=bytes[i*2+10]*Math.PI/128,c=Math.cos(angle),s=Math.sin(angle);
      if(obstructs(x,z,hx,hz,c,s))continue;
      // Never strand a solid across a narrow lane after compressing the geography.
      let overlaps=false;
      for(const j of this.byCell.get(cellKey(x,z))??[]){
        const dx=(a[j+2]-a[j])*.5,dz=(a[j+3]-a[j+1])*.5;
        const u=x-a[j]*.5,v=z-a[j+1]*.5;
        const t=Math.min(1,Math.max(0,(u*dx+v*dz)/(dx*dx+dz*dz)));
        const px=u-t*dx,pz=v-t*dz,w=bytes[j*2+8]*.092;
        if(Math.abs(px*c-pz*s)<hx+w&&Math.abs(px*s+pz*c)<hz+w){overlaps=true;break;}
      }
      if(overlaps)continue;
      this.cells(x,z).lots.push(i);houses++;
      solids.add({x,z,angle,hx,hz,y0:5.95,y1:6+a[i+4]});
      if(a[i+4]>14&&hx>5&&bytes[i*2+11]%3===0)
        addresses.push({x:x+s*(hz+.24),z:z+c*(hz+.24),width:hx*1.4,angle,store:bytes[i*2+11]%8});
    }
    const matrix=new Matrix4(),ink=new Color(),scale=new Vector3();
    const box=this.box;
    // The road index is always present for collision, signs and routes. Only
    // allocate the much larger draw buffers for tiles within driving range.
    this.roadMesh=tile=>{
      const road=new InstancedMesh(this.slab,mat,tile.roads.length);
      road.name="OSM carriageways";
      tile.roads.sort((a,b)=>bytes[b*2+8]-bytes[a*2+8]);
      let n=0;
      for(const i of tile.roads){
        const dx=(a[i+2]-a[i])*.5,dz=(a[i+3]-a[i+1])*.5,len=Math.hypot(dx,dz),w=bytes[2*i+8]*.1;
        matrix.makeRotationY(Math.atan2(dx,dz)).scale(scale.set(w*2,1,len+w*.83));
        matrix.setPosition((a[i]+a[i+2])*.25,6.035+w*.0008,(a[i+1]+a[i+3])*.25);
        road.setMatrixAt(n,matrix);road.setColorAt(n++,ink.setRGB(7,w,Math.min(9999,Math.round(len*10))));
      }
      road.computeBoundingSphere();this.group.add(road);return road;
    };
    for(const tile of this.tiles.values()){
      await ctx.breathe();

      if(!tile.lots.length)continue;
      const mesh=tile.houses=new InstancedMesh(box,mat,tile.lots.length);
      mesh.name="OSM tower and villa footprints";
      tile.lots.sort((i,j)=>a[j+4]-a[i+4]);
      let n=0;
      for(const i of tile.lots){
        const h=a[i+4],seed=bytes[i*2+11];
        matrix.makeRotationY(bytes[i*2+10]*Math.PI/128).scale(scale.set(a[i+2]*.25,h+.08,a[i+3]*.25));
        matrix.setPosition(a[i]*.5,5.96+h*.5,a[i+1]*.5);
        mesh.setMatrixAt(n,matrix);mesh.setColorAt(n++,ink.setRGB(h>46?seed%3:3+seed%3,seed/251,(seed*37%251)/251));
        if(h>=14)tile.medium++;
        if(h>=42)tile.far++;
      }
      tile.matrices=mesh.instanceMatrix.array as Float32Array;
      tile.colours=mesh.instanceColor!.array as Float32Array;
      mesh.computeBoundingSphere();this.group.add(mesh);this.casters.push(mesh);
      // The mirror shares the sorted instance buffer. Near the water, the
      // villa rows and podiums join the distant skyline without copying it.
      if(tile.x<5400){
        const mirror=tile.mirror=new InstancedMesh(box,mat,0);
        mirror.instanceMatrix=mesh.instanceMatrix;mirror.instanceColor=mesh.instanceColor;
        mirror.count=tile.far;mirror.boundingSphere=mesh.boundingSphere;
        this.reflection.add(mirror);
      }
    }
    this.group.userData={roads,houses,tiles:this.tiles.size};
    this.architecture=mappedArchitecture(this.group,a,bytes,(x,z,r,visit)=>{
      for(let i=Math.floor((x-r)/TILE);i<=Math.floor((x+r)/TILE);i++)
        for(let j=Math.floor((z-r)/TILE);j<=Math.floor((z+r)/TILE);j++){
          const tile=this.tiles.get(i*4096+j);
          if(tile)for(const lot of tile.lots)visit(lot);
        }
    },(x,z,pad)=>this.onRoad(x,z,pad));
  }

  // The initial shadow bake sees every footprint. Afterwards the GPU gets a
  // prefix of each height-sorted tile. Reuse CPU storage for both views and
  // keep a margin on eviction so a turn at a boundary cannot churn buffers.
  private resize(t:Tile,count:number){
    const mesh=t.houses!;
    if(count===mesh.instanceMatrix.count)return;
    t.mirror?.dispose();
    mesh.dispose();
    mesh.instanceMatrix=new InstancedBufferAttribute(t.matrices!.subarray(0,count*16),16);
    mesh.instanceColor=new InstancedBufferAttribute(t.colours!.subarray(0,count*3),3);
    if(t.mirror){
      t.mirror.instanceMatrix=mesh.instanceMatrix;
      t.mirror.instanceColor=mesh.instanceColor;
    }
  }

  // Build the closest tiles first, and spread the approach ring over frames.
  // An update discards stale work immediately on teleport or change of district.
  streamStep(){
    if(!this.waiting.length)return;
    const end=performance.now()+1.25;
    while(this.waiting.length){
      const {tile,visible}=this.waiting.pop()!;
      tile.streets=this.roadMesh(tile);
      tile.streets.visible=visible;
      this.group.userData.roadTiles++;
      if(performance.now()>=end)break;
    }
  }

  update(p:Vector3,low:boolean){
    this.waiting.length=0;
    this.architecture?.update(p,low);
    // At quay level the embankment masks distant roads and shorter lots.
    // The existing terrain plan and tower batches stay active past that band.
    const walking=p.y<50&&p.z>6100&&p.z<8030&&p.x<0&&p.x> -1410;
    const lots=walking?(low?650:950):(low?2000:3250);
    const medium=walking?2100:5800, skyline=walking?10400:22500;
    const range=walking?1050:low?2250:3450;
    let roadTiles=0,footprints=0;
    for(const t of this.tiles.values()){
      const dx=Math.max(0,Math.abs(p.x-t.x)-TILE*.5),dz=Math.max(0,Math.abs(p.z-t.z)-TILE*.5);
      const d=dx*dx+dz*dz;
      if(t.houses){
        const capacity=t.houses.instanceMatrix.count;
        const near=lots+(capacity===t.lots.length?450:180);
        const mid=medium+(capacity>=t.medium?540:210);
        this.resize(t,d<near**2?t.lots.length:d<mid**2?t.medium:t.far);
        footprints+=t.houses.instanceMatrix.count;
        t.houses.count=d<lots**2?t.lots.length:d<medium**2?t.medium:t.far;
        t.houses.visible=t.houses.count>0&&d<skyline**2;
      }
      if(t.mirror){
        t.mirror.count=d<550**2?t.lots.length:d<1600**2?t.medium:t.far;
        t.mirror.visible=t.mirror.count>0&&d<5700**2;
      }
      if(t.roads.length&&!t.streets){
        if(d<500**2)t.streets=this.roadMesh(t);
        else if(d<(range+220)**2)this.waiting.push({tile:t,d,visible:d<range**2});
      }
      if(t.streets){
        if(d>(range+560)**2){
          t.streets.removeFromParent();
          t.streets.dispose();
          t.streets=undefined;
        }else{
          t.streets.visible=d<range**2;
          roadTiles++;
        }
      }
    }
    this.waiting.sort((a,b)=>b.d-a.d);
    this.group.userData.roadTiles=roadTiles;
    this.group.userData.residentFootprints=footprints;
  }
  dispose(){this.box.dispose();this.slab.dispose();this.architecture?.dispose();for(const t of this.tiles.values()){t.streets?.dispose();t.houses?.dispose();t.mirror?.dispose();}}
}
