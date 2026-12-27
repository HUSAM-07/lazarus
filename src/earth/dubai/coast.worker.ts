import {coastGrid} from "./coastGrid";

// Transfer, don't clone, the full-resolution height, normal and material buffers.
void coastGrid(async()=>{}).then(grid=>{
  self.postMessage(grid,{transfer:[grid.pos.buffer,grid.land.buffer,grid.normals.buffer]});
}).catch(()=>self.postMessage(null));
