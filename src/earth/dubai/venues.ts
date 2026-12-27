import { DoubleSide, Group, MeshStandardMaterial, type Mesh, type Vector3 } from "three";
import { withEarthLight } from "../light";
import type { EarthCtx, EarthFrame } from "../types";
import type { CitySolids } from "./city";
import { landmarkMaterial } from "./landmarkKit";
import { VenuePlot, venueSigns, type VenueAction } from "./venueKit";
import { buildFountain } from "./venuesFountain";
import { buildMall } from "./venuesMall";
import { venuePeople } from "./venuesPeople";
import { buildSouk, CREEK_SOUK } from "./venuesSouk";
import type {ParkWalk} from "./parkWalks";
import type {MarinaPeoplePlan} from "./marinaPeople";

export function createVenues(ctx:EarthCtx,solids:CitySolids) {
  const group=new Group(),material=landmarkMaterial(),casters:Mesh[]=[];
  const glass=withEarthLight(new MeshStandardMaterial({
    transparent:true,depthWrite:false,opacity:.19,roughness:.19,metalness:.17,vertexColors:true,side:DoubleSide,
  }));
  group.name="Dubai Mall and Dubai Creek Souk";
  const low=ctx.quality==="low";
  const mall=new VenuePlot(solids),souk=new VenuePlot(solids);
  buildMall(mall);
  const fountain=buildFountain(mall,low);
  buildSouk(souk);
  const plots=[
    {plot:mall,name:"Dubai Mall and Burj Lake",x:123,z:-60},
    {plot:souk,name:"Dubai Creek Souk",...CREEK_SOUK},
  ].map(({plot,name,x,z})=>{
    const site=new Group();
    site.name=name;
    group.add(site);
    const shell=plot.shell.mesh(name+" structures",material);
    const detail=plot.detail.mesh(name+" close detail",material);
    const glazing=plot.glazing.mesh(name+" storefront glazing",glass);
    glazing.renderOrder=3;
    const signs=venueSigns(plot.signs,name+" bilingual signage");
    for (const mesh of [shell,detail,glazing]){
      mesh.matrixAutoUpdate=false;
      if(mesh.geometry.getAttribute("position").count)site.add(mesh);
    }
    if(signs)site.add(signs.mesh);
    casters.push(shell);
    return {site,shell,detail,glazing,signs,x,z};
  });
  plots[0].site.add(fountain.group);
  const people=venuePeople(group,[...mall.routes,...souk.routes],mall.floor,low);
  const actions=[...mall.actions,...souk.actions];
  function actionAt(p:Vector3) {
    let best:VenueAction|undefined,min=Infinity;
    for(const a of actions){
      if(Math.abs(p.y-(a.y??mall.floor))>1.35)continue;
      const d=(p.x-a.x)**2+(p.z-a.z)**2;
      if(d<(a.reach??2.35)**2&&d<min){min=d;best=a;}
    }
    return best;
  }
  return {
    group,casters,
    addActions(list:VenueAction[]){actions.push(...list);},
    addParkWalks(routes:readonly ParkWalk[]){people?.addParkWalks(routes);},
    addMarinaPeople(plan:MarinaPeoplePlan){people?.addMarinaPeople(plan);},
    prompt(p:Vector3){return actionAt(p)?.label??"";},
    use(p:Vector3){return actionAt(p)?.use()??"";},
    update(frame:EarthFrame){
      const p=frame.camera.position;
      for(const {site,detail,glazing,signs,x,z} of plots){
        const d=(p.x-x)**2+(p.z-z)**2+(p.y*.81)**2;
        site.visible=d<5100**2;
        detail.visible=d<(low?410:720)**2;
        glazing.visible=d<(low?290:520)**2;
        if(signs)signs.mesh.visible=d<400**2;
      }
      const close=(p.x-170)**2+(p.z-17)**2+(p.y*.81)**2<(low?520:920)**2;
      fountain.update(frame.time,frame.height,frame.camera.fov,close);
      people?.update(frame);
    },
    dispose(){
      fountain.dispose();
      people?.dispose();
      for(const p of plots){
        p.signs?.dispose();
        p.shell.geometry.dispose();
        p.detail.geometry.dispose();
        p.glazing.geometry.dispose();
      }
      material.dispose();glass.dispose();
      group.removeFromParent();group.clear();
    },
  };
}
