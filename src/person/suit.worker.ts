import { PersonAsset } from "./asset";
import { suitGeometry } from "./suitGeometry";

self.onmessage = ({data}:MessageEvent<PersonAsset>) => {
  const kit=suitGeometry(Object.setPrototypeOf(data,PersonAsset.prototype));
  // Multiple views can share one underlying person.bin buffer.
  const buffers=new Set<ArrayBuffer>([kit.pores.buffer]);
  for(const table of [kit.skin,kit.suit,...kit.hair.map(h=>h.attrs)])
    for(const {array} of Object.values(table))buffers.add(array.buffer as ArrayBuffer);
  for(const index of [kit.detail,kit.medium,kit.distant,kit.face,kit.farFace,...kit.hair.map(h=>h.index)])
    buffers.add(index.buffer as ArrayBuffer);
  self.postMessage(kit,{transfer:[...buffers]});
};
