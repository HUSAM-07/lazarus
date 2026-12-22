import { solveLandscape } from "./landscape";

/** About 3 s of arithmetic: off the main thread, so space keeps its frame rate while the land wears down. */
self.onmessage = (e: MessageEvent<{ quick: boolean }>) => {
  const l = solveLandscape(e.data.quick);
  (self as unknown as Worker).postMessage(l, [l.planOuter.buffer, l.planInner.buffer, l.outer.buffer, l.inner.buffer, l.outerFlow.buffer, l.innerFlow.buffer]);
};
