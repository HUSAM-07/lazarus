import {isletFaces} from "./landmarkIslands";
import {SolidGrid} from "../city/solids";
import {Batch,limestone,sand} from "./landmarkKit";
import {marinaSkyline} from "./marinaSkyline";
import {harbour} from "./landmarkHarbour";
import {lakeTowers} from "./landmarkLakes";
import {burj,frame,sail} from "./landmarkBuildings";
import {buildLaunchDocks,LAUNCH_DOCKS} from "./launchDocks";
import {crescentResort,island,islandStrips,royalResort} from "./landmarkPalm";
import {airfield} from "./landmarkAirport";

// Only the immutable city meshes go to the worker. The live grid will
// receive these same boxes and road segments before the first physics step.
type Deck = Parameters<SolidGrid["addDeck"]>;
class StaticGrid extends SolidGrid {
  readonly spans: Deck[] = [];
  override addDeck(...span: Deck) { this.spans.push(span); }
}

export async function landmarkBatches(breathe: () => Promise<void>) {
  const grid = new StaticGrid();
  const parts: {name: string; range: number; data: ReturnType<Batch["pack"]>}[] = [];
  function show(batch: Batch, name: string, range = Infinity) {
    const data = batch.pack();
    if (data.vertices.length) parts.push({name, range, data});
  }
  for(const [name,build,range] of [["Burj Khalifa",burj,2100],["Burj Al Arab",sail,1600],["Dubai Frame",frame,900],["Jumeirah Lakes Towers",lakeTowers,1300],["Marina skyline",marinaSkyline,990],["Marina yacht berths",harbour,520],["Dubai International Airport",airfield,2000]] as const){
    const main=new Batch(),details=new Batch();build(main,details,grid);show(main,name);
    await breathe();show(details,name+" details",range);await breathe();
  }
  // The trunk and each group of fronds own separate bounds so the opposite shore can be culled.
  for(let start=0;start<islandStrips.length;start+=4){
    const main=new Batch(),details=new Batch();
    for(const strip of islandStrips.slice(start,start+4)){island(strip,main,details,grid);await breathe();}
    show(main,"Palm shore "+start);show(details,"Palm gardens "+start,950);await breathe();
  }
  const world=new Batch();
  for(const {a,b,c,bank} of isletFaces)world.face([a,b,c],bank?limestone:sand,[0,1,0]);
  show(world,"The World islands");await breathe();
  const hotel=new Batch(),details=new Batch();crescentResort(hotel,details,grid);show(hotel,"Crescent resort");show(details,"Resort balconies",900);
  await breathe();
  const royal=new Batch(),terraces=new Batch();royalResort(royal,terraces,grid);
  show(royal,"Atlantis The Royal");show(terraces,"Sky pools",1150);await breathe();
  for(const dock of LAUNCH_DOCKS){
    const pier=new Batch(), fittings=new Batch();
    buildLaunchDocks(pier,fittings,grid,dock);show(pier,dock.name+" pier");show(fittings,dock.name+" moorings",320);
  }
  return {parts, boxes: grid.boxes, spans: grid.spans};
}
