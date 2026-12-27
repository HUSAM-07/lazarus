import { bakeBlueNoise, bakeCells, bakeRegion } from "./weather";

// No GL state is needed to generate the CPU weather fields.
const run=async()=>{};
void Promise.all([bakeCells(run),bakeRegion(run),bakeBlueNoise(run)]).then(arrays=>{
  self.postMessage(arrays,{transfer:arrays.map(a=>a.buffer)});
});
