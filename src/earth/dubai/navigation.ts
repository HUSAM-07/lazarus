import type { P2 } from "../layout";
import { connector, type Survey } from "./atlas";
import { forRoads } from "./city";
import { COURTS, DXB_CAR } from "./sites";

interface Junction extends P2 {
  edges: { node: Junction; length: number }[];
  next?: Junction;
  distance: number;
  queued: boolean;
}

/** Derive directions from the same centre lines that paint the streets. Solve
 * backwards when the destination changes, then reuse the tree as the car moves. */
export class DubaiNavigation {
  private nodes: Junction[] = [];
  private segments: { a: Junction; b: Junction; length: number }[] = [];
  private goalX = Infinity;
  private goalZ = Infinity;

  constructor(readonly survey?: Survey) {
    const index = new Map<number,Junction>();
    const node = (x: number, z: number) => {
      const key = Math.round(x*10)*1000000 + Math.round(z*10);
      let n = index.get(key);
      if (!n) {
        n = { x,z,edges:[],distance:Infinity,queued:false };
        this.nodes.push(n);
        index.set(key,n);
      }
      return n;
    };
    const join = (a: Junction,b: Junction) => {
      if (a === b) return;
      const length = Math.hypot(b.x-a.x,b.z-a.z);
      a.edges.push({node:b,length});
      b.edges.push({node:a,length});
      this.segments.push({a,b,length});
    };
    forRoads(r => {if(!survey||connector(r))join(node(r.ax,r.az),node(r.bx,r.bz));});
    join(node(DXB_CAR.x,DXB_CAR.z),node(2355,-4301));
    join(node(-1362,4700),node(-2480,4700));
    join(node(-2480,4700),node(-2990,4700));
    join(node(-1455,2770),node(-1648,2770));
    // Short driveways leave the route at the bays, clear of the pedestrian courts.
    for (const c of COURTS) {
      const z = c.z + 18;
      let closest = this.nodes[0], best = Infinity;
      for (const n of this.nodes) {
        const d = (n.x-c.x)**2+(n.z-z)**2;
        if (d < best) { closest=n; best=d; }
      }
      const turn = node(c.x, closest.z);
      join(node(c.x,z),turn);
      join(turn,closest);
    }
    // The four roundabout spurs and two island approaches meet between grid vertices.
    for (const n of this.nodes) {
      if (n.edges.length !== 1) continue;
      const ring = Math.abs(Math.hypot(n.x,n.z)-304)<5;
      if (!ring && !((n.z===2770 || n.z===4700) && n.x > -1420)) continue;
      let best = ring ? 18 : 86, target: Junction | undefined;
      for (const other of this.nodes) {
        if (other === n || other.edges.length < 2) continue;
        const d = Math.hypot(n.x-other.x,n.z-other.z);
        if (d < best) { target=other; best=d; }
      }
      if (target) join(n,target);
    }
  }

  private solve(goal: P2) {
    this.goalX = goal.x;
    this.goalZ = goal.z;
    let nearest = this.nodes[0], best = Infinity;
    for (const n of this.nodes) {
      n.distance = Infinity;
      n.next = undefined;
      const d = (n.x-goal.x)**2 + (n.z-goal.z)**2;
      if (d < best) { nearest=n; best=d; }
    }
    // Any point on the boulevard is a valid drop-off for the central tower.
    const queue = goal.x===0 && goal.z===0 ?
      this.nodes.filter(n => Math.abs(Math.hypot(n.x,n.z)-304)<1) : [nearest];
    for (const n of queue) { n.distance=0; n.queued=true; }
    for (let i=0; i<queue.length; i++) {
      const from = queue[i];
      from.queued = false;
      for (const {node,length} of from.edges) {
        const cost = from.distance + length;
        if (cost >= node.distance) continue;
        node.distance = cost;
        node.next = from;
        if (!node.queued) { queue.push(node); node.queued = true; }
      }
    }
  }

  route(p: P2, goal: P2, out: number[]) {
    if (goal.x !== this.goalX || goal.z !== this.goalZ) this.solve(goal);
    out.length = 0;
    let closest = 160**2, start: Junction | undefined;
    for (const {a,b,length} of this.segments) {
      if (!Number.isFinite(a.distance)) continue;
      const dx=b.x-a.x, dz=b.z-a.z;
      const u = Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.z-a.z)*dz)/(length*length)));
      const d = (a.x+dx*u-p.x)**2+(a.z+dz*u-p.z)**2;
      if (d >= closest) continue;
      start = u*length+a.distance < (1-u)*length+b.distance ? a : b;
      closest = d;
    }
    if (!start) return -1;
    out.push(p.x,p.z);
    for (let n: Junction | undefined = start; n; n=n.next) out.push(n.x,n.z);
    return Math.hypot(p.x-start.x,p.z-start.z) + start.distance;
  }
}
