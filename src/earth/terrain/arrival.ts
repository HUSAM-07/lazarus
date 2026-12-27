import { Float32BufferAttribute, Mesh, MeshStandardMaterial, PlaneGeometry } from "three";
import { FIELD } from "../layout";
import { withEarthLight } from "../light";
import type { HeightField } from "../types";

/** Ground behind the hangar while the erosion worker builds its height field.
 * Share the field grade and shoreline with physics. Geometric spacing keeps
 * most samples near the runway. The real apron, paint and jets draw above. */
export function arrivalGround(height:HeightField){
  const geo=new PlaneGeometry(2,2,96,72).rotateX(-Math.PI/2);
  const pos=geo.attributes.position, colour=new Float32Array(pos.count*3);
  const distance=(t:number)=>t*(1800+46000*t**6);
  for(let i=0;i<pos.count;i++){
    const x=FIELD.center.x+distance(pos.getX(i)), z=FIELD.center.z+distance(pos.getZ(i));
    const y=height.heightAt(x,z);
    pos.setXYZ(i,x,Math.max(0,y),z);
    const v=.85+.12*Math.sin(x*23+z*11);
    if(y<=0)colour.set([.022,.065,.085],i*3);
    else colour.set([.135*v,.158*v,.063*v],i*3);
  }
  geo.setAttribute("color",new Float32BufferAttribute(colour,3));
  geo.computeVertexNormals();
  const material=withEarthLight(new MeshStandardMaterial({vertexColors:true,roughness:.95}));
  const mesh=new Mesh(geo,material);
  return {mesh,dispose(){mesh.removeFromParent();geo.dispose();material.dispose();}};
}
