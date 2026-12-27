import type { InstancedBufferAttribute, InstancedBufferGeometry } from "three";
import type { SolidBox } from "../types";

/** Each LOD of a city chunk shares these attributes. Ownership costs four bytes per instance.
 * Only buildings hit during this visit allocate editable views of their original geometry. */
export type DamageStage = 0 | 1 | 2 | 3;

interface Batch {
  facade: boolean;
  owners: Int32Array;
  pos: InstancedBufferAttribute;
  size: InstancedBufferAttribute;
  tint: InstancedBufferAttribute;
}
interface Row {
  batch: Batch;
  i: number;
  y: number;
  height: number;
  red: number;
  green: number;
  blue: number;
  flags: number;
  sizeW: number;
}
interface Site {
  id: number;
  rows: Row[];
  bounds: { box: SolidBox; bottom: number; top: number }[];
  ground: number;
  height: number;
  damage: number;
  progress: number;
}

export class BuildingDamage {
  onRubble?: (id: number, bounds: readonly SolidBox[]) => void;
  onPower?: (id: number, on: boolean) => void;
  onShape?: (id: number, scale: number) => void;
  private batches: Batch[] = [];
  private touched = new Map<number, Site>();
  private settling = new Set<Site>();
  register(geometry: InstancedBufferGeometry, owners: Int32Array) {
    const attribute = (key: string) => geometry.getAttribute(key) as InstancedBufferAttribute;
    const batch={facade:geometry.hasAttribute("aStyle"),owners,pos:attribute("aPos"),size:attribute("aSize"),tint:attribute("aTint")};
    this.batches.push(batch);
    // A distant building can have collapsed before its trim came into range.
    if(this.touched.size){
      const changed=new Set<Site>();
      for(let i=0;i<owners.length;i++){
        const site=this.touched.get(owners[i]);
        if(site){site.rows.push(this.row(batch,i));changed.add(site);}
      }
      for(const site of changed)this.apply(site,site.progress);
    }
  }

  private row(batch:Batch,i:number):Row {
    const {pos,size,tint}=batch;
    return {batch,i,y:pos.getY(i),height:size.getY(i),red:tint.getX(i),green:tint.getY(i),blue:tint.getZ(i),flags:tint.getW(i),sizeW:size.getW(i)};
  }

  strike(id: number, ground: number, height: number, nearby: SolidBox[], count: number, burst = false) {
    let site = this.touched.get(id);
    if (!site) {
      const rows: Row[] = [];
      for (const batch of this.batches) {
        const { owners } = batch;
        for (let i = owners.indexOf(id); i >= 0; i = owners.indexOf(id, i + 1)) {
          rows.push(this.row(batch,i));
        }
      }
      const bounds = [];
      for (let i = 0; i < count; i++) {
        const box = nearby[i];
        if (box.building === id) bounds.push({ box, bottom: box.y0, top: box.y1 });
      }
      site = { id, rows, bounds, ground, height, damage: 0, progress: 0 };
      this.touched.set(id, site);
    }
    if (site.damage === 3) return false;
    const before = this.stage(id);
    site.damage = Math.min(3, site.damage + (burst ? 1 : 3 / (2.8 + Math.min(9, height / 13))));
    if (before < 2 && site.damage >= 2) this.onPower?.(id, false);
    this.settling.add(site);
    return site.damage === 3;
  }

  stage(id: number): DamageStage {
    const damage = this.touched.get(id)?.damage ?? 0;
    return damage >= 3 ? 3 : damage >= 2 ? 2 : damage > 0 ? 1 : 0;
  }

  /** The same instantaneous height as the collision hull and facade. */
  height(id: number, original: number) {
    return original * this.scale(original, this.touched.get(id)?.progress ?? 0);
  }

  private scale(height: number, damage: number) {
    if (damage <= 1) return 1;
    const fraction = Math.min(1, damage - (damage < 2 ? 1 : 2));
    const eased = fraction * fraction * (3 - 2 * fraction);
    const rubble = Math.min(.16, 2.1 / Math.max(1, height));
    return damage < 2 ? 1 - .40 * eased : .60 + (rubble - .60) * eased;
  }

  update(dt: number) {
    if (!(dt > 0)) return;
    for (const site of this.settling) {
      const previous = this.scale(site.height, site.progress);
      site.progress = Math.min(site.damage, site.progress + dt * (site.damage === 3 ? .83 : 1.55));
      this.apply(site, site.progress);
      if (site.progress === site.damage) {
        this.settling.delete(site);
        if (site.damage === 3) this.onRubble?.(site.id, site.bounds.map(b => b.box));
      }
      const scale = this.scale(site.height, site.progress);
      if (previous !== scale || site.progress === site.damage) this.onShape?.(site.id, scale);
    }
  }

  reset() {
    for (const [id, site] of this.touched) {
      this.apply(site, 0);
      site.progress = 0;
      this.onShape?.(id, 1);
      if (site.damage >= 2) this.onPower?.(id, true);
    }
    this.touched.clear();
    this.settling.clear();
  }

  private apply(site: Site, damage: number) {
    // Scorch first. On failure, the rendered storeys and their collision boxes settle together.
    const scale = this.scale(site.height, damage);
    const shade = 1 - .17 * Math.min(1, damage) - .19 * Math.max(0, damage-1);
    // The flag word is integral for intact facades; two fractional bits carry the damage material on every LOD.
    const material = damage >= 2.82 ? 3 : damage > 1.06 ? 2 : damage > 0 ? 1 : 0;
    for (const { batch, i, y, height, red, green, blue, flags, sizeW } of site.rows) {
      batch.pos.setY(i, site.ground + (y - site.ground) * scale);
      batch.size.setY(i, height * scale);
      if (!batch.facade) batch.size.setW(i, sizeW + (1-scale)*.5);
      batch.tint.setXYZW(i, red * shade, green * shade, blue * shade, flags + (batch.facade ? material * .25 : 0));
      for (const a of [batch.pos, batch.size, batch.tint]) {
        // Low-detail batches can be invisible for minutes. Bound outstanding GPU update ranges.
        if (a.updateRanges.length < 32) a.addUpdateRange(i * 4, 4);
        else if (a.updateRanges[0].count !== a.array.length) {
          a.clearUpdateRanges();
          a.addUpdateRange(0, a.array.length);
        }
        a.needsUpdate = true;
      }
    }
    for (const { box, bottom, top } of site.bounds) {
      box.y0 = site.ground + (bottom - site.ground) * scale;
      box.y1 = site.ground + (top - site.ground) * scale;
    }
  }
}
