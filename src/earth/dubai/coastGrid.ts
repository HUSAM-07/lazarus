import {clamp,coastX,mainlandHeight,shoreDistance} from "./layout";
import {DESERT_ROAD_END,DUNE_COARSE_STEP,DUNE_EAST,DUNE_FINE_EAST,DUNE_NORTH,DUNE_SOUTH,DUNE_STEP,DUNE_WEST,sculptedSand} from "./desertHeight";
import {quayX,START,END} from "./marinaLayout";

function axis(lo:number,hi:number,step:number,far:number){
  const a=[];for(let i=lo;i<=hi;i+=step)a.push(i);
  let d=step*1.5;
  for(let p=a[0]-d;p> -far;p-=d){a.unshift(p);d*=1.34;}
  d=step*1.5;for(let p=a[a.length-1]+d;p<far;p+=d){a.push(p);d*=1.34;}
  a.unshift(-far);a.push(far);return a;
}
export async function coastGrid(breathe:()=>Promise<void>){
  const xs=axis(-1940,5200,32,128000).filter(x=>x<5200||x>DUNE_EAST);
  for(let x=5210;x<DUNE_WEST;x+=112)xs.push(x);
  for(let x=DUNE_WEST;x<DUNE_FINE_EAST;x+=DUNE_STEP)xs.push(x);
  for(let x=DUNE_FINE_EAST;x<=DUNE_EAST;x+=DUNE_COARSE_STEP)xs.push(x);
  // Only tighten grid spacing through the lake basins. Do not let an
  // adaptive seam cross the quay, even while airborne.
  const zs=axis(-12700,15500,34,128000).filter(z=>z<DUNE_NORTH||z>DUNE_SOUTH);
  for(let z=DUNE_NORTH;z<=DUNE_SOUTH;z+=DUNE_STEP)zs.push(z);
  for(let x=-18;x<207;x+=3)if(!xs.includes(x))xs.push(x);
  for(let x=-630;x< -440;x+=5)if(!xs.includes(x))xs.push(x);
  for(let z=START-5;z<=END+5;z+=5)if(!zs.includes(z))zs.push(z);
  xs.sort((a,b)=>a-b);
  for(let z=6360;z<7510;z+=3)if((z<6670||z>7060)&&!zs.includes(z))zs.push(z);
  zs.sort((a,b)=>a-b);
  const nx=xs.length,nz=zs.length;
  const pos=new Float32Array(nx*nz*3),land=new Float32Array(nx*nz*2),normals=new Float32Array(nx*nz*3);
  for(let j=0;j<zs.length;j++){
    const z=zs[j],coast=coastX(z),eastGrid=z>=DUNE_NORTH&&z<=DUNE_SOUTH;
    for(let i=0;i<xs.length;i++){
      const x=xs[i],n=j*nx+i,y=eastGrid&&x>=DUNE_WEST&&x<=DUNE_EAST?sculptedSand(x,z):mainlandHeight(x,z);
      // Hide the sloping beach under the masonry quay. The promenade mesh
      // supplies the finished surface and uses the same grade as collision.
      const bank=z>=START&&z<=END?x-quayX(z):Infinity;
      pos[n*3]=x;pos[n*3+1]=bank>=-7&&bank<62?bank<6?Math.min(y,-.45):y-.25:y;pos[n*3+2]=z;
      land[n*2]=x>=5310?x-coast:shoreDistance(x,z);
      land[n*2+1]=clamp(Math.max((x-DESERT_ROAD_END)/2080,(Math.abs(z)-15300)/5300));
    }
    if(j%8===0)await breathe();
  }
  // A derivative based on each axis's actual step keeps the normal continuous
  // across adaptive tiles and allows the large index and vertex buffers to be built once.
  for(let j=0;j<nz;j++){
    const a=Math.max(0,j-1),b=Math.min(nz-1,j+1),dz=zs[b]-zs[a];
    for(let i=0;i<nx;i++){
      const l=Math.max(0,i-1),r=Math.min(nx-1,i+1),offset=(j*nx+i)*3;
      const gx=(pos[(j*nx+l)*3+1]-pos[(j*nx+r)*3+1])/(xs[r]-xs[l]);
      const gz=(pos[(a*nx+i)*3+1]-pos[(b*nx+i)*3+1])/dz;
      const inv=1/Math.sqrt(1+gx*gx+gz*gz);
      normals[offset]=gx*inv;normals[offset+1]=inv;normals[offset+2]=gz*inv;
    }
    if(j%24===0)await breathe();
  }
  return {xs,zs,pos,land,normals};
}
