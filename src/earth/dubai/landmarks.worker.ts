import {landmarkBatches} from "./landmarkBatches";

void landmarkBatches(async()=>{}).then(city=>{
  const transfer = city.parts.flatMap(({data})=>[data.vertices.buffer, data.indices.buffer]);
  self.postMessage(city,{transfer});
}).catch(()=>self.postMessage(null));
