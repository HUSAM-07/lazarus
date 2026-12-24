import { loadPack } from "../pack";
import { solveLandscape, unpackLand } from "./landscape";

/** The land from its file; without one (it didn't arrive), 17 s of arithmetic. Off the main thread: space keeps its frame rate. */
self.onmessage = async (e: MessageEvent<{ quick: boolean; innerN: number; file: string }>) => {
  const { quick, innerN, file } = e.data;
  const l = await loadPack(file).then((p) => unpackLand(p, innerN)).catch((err) => (console.warn("the land is worked out here:", err), solveLandscape(quick, innerN)));
  (self as unknown as Worker).postMessage(l, [l.park.ground.buffer, l.park.map.buffer, l.kindOuter.buffer, l.kindInner.buffer, l.shore.buffer, l.planOuter.buffer, l.planInner.buffer, l.outer.buffer, l.inner.buffer, l.outerFlow.buffer, l.innerFlow.buffer]);
};
