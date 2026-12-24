import { loadPack } from "../pack";
import { buildCar } from "./build";
import { unpackCar } from "./mesh";

/** The car from its file; without one (it didn't arrive), 5 to 12 s of meshing and shading. Off the main thread. */
self.onmessage = async (e: MessageEvent<string>) => {
  const mesh = await loadPack(e.data).then(unpackCar).catch((err) => (console.warn("the car is built here:", err), buildCar()));
  (self as unknown as Worker).postMessage(mesh, Object.values(mesh).flatMap((m) => [m.p.buffer, m.n.buffer, m.look.buffer, m.par.buffer, m.uv.buffer, m.i.buffer]));
};
