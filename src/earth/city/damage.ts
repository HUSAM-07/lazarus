import type { InstancedBufferAttribute, InstancedBufferGeometry } from "three";
import type { SolidBox } from "../types";

/** Each LOD of a city chunk shares these attributes. Ownership costs four bytes per instance.
 * Only buildings hit during this visit allocate editable views of their original geometry. */
interface Batch {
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
}
interface Site {
  rows: Row[];
  bounds: { box: SolidBox; bottom: number; top: number }[];
  ground: number;
  height: number;
  damage: number;
  progress: number;
}

export class BuildingDamage {
  onPower?: (id: number, on: boolean) => void;
  private batches: Batch[] = [];
  private touched = new Map<number, Site>();
  private settling = new Set<Site>();
  register(geometry: InstancedBufferGeometry, owners: Int32Array) {
    const attribute = (key: string) => geometry.getAttribute(key) as InstancedBufferAttribute;
    this.batches.push({ owners, pos: attribute("aPos"), size: attribute("aSize"), tint: attribute("aTint") });
  }

  strike(id: number, ground: number, height: number, nearby: SolidBox[], count: number, burst = false) {
    let site = this.touched.get(id);
    if (!site) {
      const rows: Row[] = [];
      for (const batch of this.batches) {
        const { owners, pos, size, tint } = batch;
        for (let i = owners.indexOf(id); i >= 0; i = owners.indexOf(id, i + 1)) {
          rows.push({ batch, i, y: pos.getY(i), height: size.getY(i), red: tint.getX(i), green: tint.getY(i), blue: tint.getZ(i) });
        }
      }
      const bounds = [];
      for (let i = 0; i < count; i++) {
        const box = nearby[i];
        if (box.building === id) bounds.push({ box, bottom: box.y0, top: box.y1 });
      }
      site = { rows, bounds, ground, height, damage: 0, progress: 0 };
      this.touched.set(id, site);
    }
    if (site.damage >= 1) return false;
    const powered = site.damage < .55;
    site.damage = Math.min(1, site.damage + (burst ? .58 : 1 / (2.8 + Math.min(9, height / 13))));
    if (powered && site.damage >= .55) this.onPower?.(id, false);
    this.settling.add(site);
    return site.damage === 1;
  }

  height(id: number, original: number) {
    const damage = this.touched.get(id)?.damage ?? 0;
    return original * this.scale(original, damage);
  }

  private scale(height: number, damage: number) {
    const t = Math.max(0, (damage - .55) / .45);
    return 1 - t * t * (1 - Math.min(.16, 2.1 / Math.max(1, height)));
  }

  update(dt: number) {
    for (const site of this.settling) {
      site.progress = Math.min(site.damage, site.progress + dt * (site.damage === 1 ? .48 : 1.5));
      this.apply(site, site.progress);
      if (site.progress === site.damage) this.settling.delete(site);
    }
  }

  reset() {
    for (const [id, site] of this.touched) {
      this.apply(site, 0);
      if (site.damage >= .55) this.onPower?.(id, true);
    }
    this.touched.clear();
    this.settling.clear();
  }

  private apply(site: Site, damage: number) {
    // Scorch first. On failure, the rendered storeys and their collision boxes settle together.
    const scale = this.scale(site.height, damage);
    const shade = 1 - damage * .7;
    for (const { batch, i, y, height, red, green, blue } of site.rows) {
      batch.pos.setY(i, site.ground + (y - site.ground) * scale);
      batch.size.setY(i, height * scale);
      batch.tint.setXYZ(i, red * shade, green * shade, blue * shade);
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
