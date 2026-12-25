import { BufferGeometry, CanvasTexture, Color, DataTexture, Float32BufferAttribute, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, Group, Mesh, MeshStandardMaterial, SRGBColorSpace, Vector3 } from "three";
import { mulberry32 } from "../../engine/noise";
import { SolidGrid } from "../city/solids";
import { fromGrid, GRID_ANGLE, toGrid } from "../layout";
import { withEarthLight } from "../light";
import { Shape } from "../street/mesh";
import type { EarthCtx, EarthFrame, HeightField, SolidBox } from "../types";
import { BARISTA, PLAZAS } from "./plan";
import { Rooftop } from "./rooftop";

type Plaza = typeof PLAZAS[number];
const stone = "#89827d", brass = "#b69b69", enamel = "#eee0bd", steel = "#373b3b", wood = "#a76741";
const scratch = new Color();
function paint(shape: Shape, hex: string) {
  scratch.set(hex);
  return shape.as(0, [scratch.r, scratch.g, scratch.b]);
}
function mesh(shape: Shape, material: MeshStandardMaterial) {
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(shape.pos, 3));
  g.setAttribute("normal", new Float32BufferAttribute(shape.nor, 3));
  g.setAttribute("color", new Float32BufferAttribute(shape.paint, 3));
  if (material.map) {
    const uv = new Float32Array(shape.size * 2);
    for (let i = 0; i < shape.size; i++) {
      const j = 3 * i, side = Math.abs(shape.nor[j]) > Math.abs(shape.nor[j + 2]);
      uv[i * 2] = shape.pos[j + (side ? 2 : 0)] * 2.5;
      uv[i * 2 + 1] = (Math.abs(shape.nor[j + 1]) > .7 ? shape.pos[j + (side ? 0 : 2)] : shape.pos[j + 1]) * 2.5;
    }
    g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  }
  g.setIndex(shape.idx);
  return new Mesh(g, material);
}

/** Separate grains for paving aggregate and painted fixtures. Both fade into hardware mipmaps. */
function surfaceFinish(paving: boolean) {
  const count = 128, bytes = new Uint8Array(count * count * 4), rnd = mulberry32(1953);
  for (let i = 0; i < bytes.length; i += 4) {
    const chip = rnd();
    const v = paving ? Math.round(180 + 58 * rnd() + (chip < .11 ? -49 : chip > .90 ? 14 : 0)) : Math.round(240 + 12 * rnd() - (chip < .015 ? 12 : 0));
    bytes[i] = v; bytes[i + 1] = v - 2; bytes[i + 2] = v - 4; bytes[i + 3] = 255;
  }
  const grain = new DataTexture(bytes, count, count);
  grain.wrapS = grain.wrapT = RepeatWrapping;
  grain.magFilter = LinearFilter;
  grain.minFilter = LinearMipmapLinearFilter;
  grain.generateMipmaps = true;
  grain.anisotropy = 4;
  grain.needsUpdate = true;
  return withEarthLight(new MeshStandardMaterial({ map: grain, bumpMap: grain, bumpScale: paving ? .0015 : .00024, roughness: paving ? .75 : .60, metalness: paving ? 0 : .05, vertexColors: true }));
}

function build(site: Plaza, height: HeightField, solids: SolidGrid, material: MeshStandardMaterial, stoneMat: MeshStandardMaterial) {
  const root = new Group(), shell = new Shape(), trim = new Shape();
  const centre = fromGrid(site.s, site.e);
  root.position.set(centre.x, height.heightAt(centre.x, centre.z), centre.z);
  root.rotation.y = GRID_ANGLE;
  const point = (x: number, z: number) => fromGrid(site.s - z, site.e + x);
  const floor = (x: number, z: number) => {
    const p = point(x, z);
    return height.heightAt(p.x, p.z) + 0.20 - root.position.y;
  };
  function obstacle(x: number, z: number, w: number, d: number, h: number, base = 0) {
    const p = point(x, z), y = height.heightAt(p.x, p.z) + 0.20;
    solids.add({ ...p, angle: GRID_ANGLE, hx: w / 2, hz: d / 2, y0: y + base, y1: y + base + h });
  }

  // Record vertex ranges while batching. A chair can break without adding a draw call for every chair.
  const portions: { shell: number[]; trim: number[]; solids: SolidBox[]; base: number }[] = [];
  let shellStart = 0, trimStart = 0, boxStart = solids.boxes.length;
  function finishPiece(base: number) {
    portions.push({ shell: [shellStart, shell.size], trim: [trimStart, trim.size], base,
      solids: solids.boxes.slice(boxStart) });
    shellStart = shell.size;
    trimStart = trim.size;
    boxStart = solids.boxes.length;
  }

  // Follow the local grade at every paving joint. One mesh for the whole block.
  const paving = new Shape();
  const end = site.length / 2, wide = site.width / 2;
  const cols = Math.ceil(site.width / 1.45), rows = Math.ceil(site.length / 1.05);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const x = -wide + site.width * i / cols, z = -end + site.length * j / rows;
      const r = x + site.width / cols - 0.012, b = z + site.length / rows - 0.012;
      paint(paving, ["#8f8c86", "#96918a", "#938e88", "#86837e"][(i * 3 + j * 7 + i * j) % 4])
        .quad([x, floor(x, b), b], [r, floor(r, b), b], [r, floor(r, z), z], [x, floor(x, z), z]);
    }
  }
  // Slight contact darkening in the paving colour under the counter and furniture.
  // Four vertices per slab, baked once from its corners; no shadow pass for this.
  for (let i = 0; i < paving.pos.length; i += 3) {
    const x = paving.pos[i], z = paving.pos[i + 2];
    const under = (cx: number, cz: number, hx: number, hz: number) =>
      Math.exp(-1.7 * (Math.max(0, Math.abs(x - cx) - hx) ** 2 + Math.max(0, Math.abs(z - cz) - hz) ** 2));
    const shade = 1 -
      .37 *
        Math.max(
          under(.8, 0, 1.1, 1.7),
          under(2.2, end * .61, .48, Math.min(7.62, end * .25)),
          under(2.2, -end * .61, .48, Math.min(7.62, end * .25)),
        );
    for (let j = 0; j < 3; j++) paving.paint[i + j] *= shade;
  }
  // Open service window faces the avenue (local -x). The barista stands behind the counter.
  const y = floor(1, 0);
  const box = (shape: Shape, colour: string, x: number, z: number, bottom: number, w: number, h: number, d: number, skip = "y") =>
    paint(shape, colour).box(x - w / 2, y + bottom, z - d / 2, x + w / 2, y + bottom + h, z + d / 2, skip);
  box(shell, site.colour, 2.14, 0, 0, .20, 2.45, 3.2);
  box(shell, site.colour, -.12, 0, 0, .62, .96, 3.2);
  box(shell, brass, -.12, 0, .96, .76, .055, 3.35);
  obstacle(-.12, 0, .62, 3.2, 1.015);
  obstacle(2.14, 0, .20, 3.2, 2.45);
  for (const z of [-1.52, 1.52]) {
    box(shell, steel, -.16, z, 1.015, .07, 1.38, .07);
    box(shell, site.colour, 1, z, 0, 2.12, .88, .1);
    obstacle(1, z, 2.12, .1, .88);
  }
  for (let i = 0; i < 17; i++) {
    const z = (i - 8) * .212;
    const canopy = site === PLAZAS[0] ? steel : i % 2 ? enamel : site.colour;
    box(shell, canopy, .90, z, 2.43, 3.05, .10, .212, "");
    box(shell, site === PLAZAS[0] ? brass : canopy, -.61, z, 2.27, .05, .18, .212, "");
  }
  obstacle(.9, 0, 3.05, 3.6, .26, 2.27);
  // Recessed slats, brass rails and goods on the counter read at walking distance.
  for (let i = 0; i < 23; i++) box(trim, ["#a66e4b", "#865a40", "#ac7958", "#956548"][i % 4], -.437, -1.48 + i * .134, .11, .024, .72, .103);
  for (let i = 0; i < 18; i++) {
    const timber = ["#bf9773", "#c59e7a", "#b78f6e", "#c9a180"][i % 4];
    box(trim, timber, 2.021, -1.50 + i * .176, .89, .032, 1.50, .174);
  }
  box(trim, "#9a7357", 1.98, 0, 2.32, .09, .07, 3.12);
  // Fixtures on the back wall give each booth depth behind its service window.
  for (const level of [1.12, 1.71]) {
    box(trim, wood, 1.84, 0, level, .46, .048, 2.96);
    for (let j = 0; j < 10; j++) {
      const z = -1.29 + j * .285, bottom = y + level + .048;
      if (site === PLAZAS[1]) {
        paint(trim, j % 3 ? "#ae7954" : "#d4c49a").bar([1.83, bottom, z], [1.83, bottom + .21, z], .093, .093, 12, true);
        paint(trim, brass).bar([1.83, bottom + .21, z], [1.83, bottom + .23, z], .096, .096, 12, true);
        box(trim, enamel, 1.74, z, level + .12, .012, .08, .095);
      } else {
        box(trim, ["#bb8249", "#a5443d", "#7b977c", "#c4b486"][j % 4], 1.85, z, level + .048, .16, .20 + (j % 3) * .045, .18);
        box(trim, enamel, 1.76, z, level + .18, .012, .04, .14);
      }
    }
  }
  if (site === PLAZAS[1]) {
    box(trim, steel, .02, -1.08, 1.02, .42, .07, .73);
    box(trim, "#756d60", .12, -1.08, 1.09, .19, .32, .68);
    for (let i = 0; i < 12; i++) box(trim, steel, -.053, -1.378 + .052 * i, 1.091, .23, .011, .012);
    for (const z of [-1.23, -.97]) {
      paint(trim, "#b8b7a5").bar([-.208,y+1.413,z],[-.224,y+1.413,z],.040,.039,18,true);
      paint(trim, enamel).bar([-.225,y+1.413,z],[-.228,y+1.413,z],.032,.032,16,true);
      paint(trim, "#a6432e").bar([-.23,y+1.413,z],[-.23,y+1.428,z+.018],.0025,.002,6,true);
    }
    for (let i = 0; i < 3; i++) {
      const z = -1.29 + .19 * i;
      paint(trim, enamel).bar([.095,y+1.487,z],[.095,y+1.57,z],.049,.059,16,true);
      paint(trim, "#cec6b5").bar([.095,y+1.575,z],[.095,y+1.59,z],.062,.058,16,true);
    }
    box(trim, brass, .005, -1.08, 1.34, .42, .14, .72);
    for (const z of [-1.28, -.91]) {
      paint(trim, steel).bar([-.06, y + 1.35, z], [-.06, y + 1.26, z], .052, .055, 12, true);
      paint(trim, wood).bar([-.06, y + 1.29, z], [-.22, y + 1.28, z], .016, .023, 8, true);
    }
  }
  for (let i = 0; i < 5; i++) {
    const z = -1.18 + i * .46;
    if (site === PLAZAS[0]) box(trim, i % 2 ? "#c7ac83" : "#b1bac1", -.14, z, 1.015, .40, .045 + i * .013, .34);
    else if (site === PLAZAS[1]) {
      if (i < 2 || i === 3) continue;
      paint(trim, enamel).bar([-.09, y + 1.02, z], [-.09, y + 1.18, z], .055, .073, 12, true);
      paint(trim, "#493122").bar([-.09, y + 1.179, z], [-.09, y + 1.181, z], .057, .057, 12, true);
    } else {
      paint(trim, steel).bar([-.06, y + 1.02, z], [-.06, y + 1.25, z], .075, .12, 12, true);
      for (let k = 0; k < 7; k++) {
        const dx = .14 * Math.cos(k), dz = .14 * Math.sin(k), top = y + 1.49 + .05 * Math.cos(3 * k);
        paint(trim, "#4c6643").bar([-.06, y + 1.18, z], [dx, top, z + dz], .009);
        paint(trim, k % 2 ? "#e9b445" : "#d88776").bar([dx, top - .04, z + dz], [dx, top + .03, z + dz], .018, .065, 7, true);
      }
    }
  }
  finishPiece(y);
  // Granite seats and cafe tables leave a clear passage down the avenue side.
  for (const dir of [-1, 1]) {
    const z = dir * (end * .61), x = 2.2, h = floor(x, z), length = Math.min(15.24, end * .50);
    paint(shell, steel).box(x - .33, h, z - length / 2 + .22, x + .33, h + .18, z + length / 2 - .22);
    paint(shell, stone).box(x - .54, h + .18, z - length / 2, x + .54, h + .46, z + length / 2);
    obstacle(x, z, 1.08, length, .46);
    finishPiece(h);
    const tx = -1.35, tz = dir * end * .65, th = floor(tx, tz);
    paint(shell, steel).bar([tx, th, tz], [tx, th + .70, tz], .07, .04, 8, true);
    paint(shell, site.colour).bar([tx, th + .70, tz], [tx, th + .74, tz], .43, .43, 24, true);
    obstacle(tx, tz, .78, .78, .74);
    finishPiece(th);
    for (const offset of [-.8, .8]) {
      const cz = tz + offset, ch = floor(tx, cz), rear = cz + Math.sign(offset) * .20;
      paint(shell, site.colour).box(tx - .21, ch + .43, cz - .2, tx + .21, ch + .47, cz + .2);
      paint(shell, site.colour).box(tx - .21, ch + .64, rear - .02, tx + .21, ch + .83, rear + .02);
      for (const dx of [-.17, .17]) {
        for (const dz of [-.16, .16]) {
          paint(trim, steel).bar([tx + dx, ch, cz + dz], [tx + dx, ch + (dz * offset > 0 ? .8 : .44), cz + dz], .016);
        }
      }
      obstacle(tx, cz, .42, .44, .80);
      finishPiece(ch);
    }
  }
  // The signs share an atlas and geometry so the masthead, menu and poster
  // take a single draw per visible stall. Text stays legible from the counter.
  const label = document.createElement("canvas");
  label.width = 768;
  label.height = 768;
  const g = label.getContext("2d")!;
  g.fillStyle = site.colour;
  g.fillRect(0, 0, 768, 128);
  g.strokeStyle = enamel;
  g.strokeRect(7, 7, 754, 114);
  g.textAlign = "center";
  g.fillStyle = enamel;
  g.font = "bold 54px Georgia";
  g.fillText(site.name, 384, 69);
  g.font = "24px sans-serif";
  g.fillText(site.trade, 384, 104);
  g.fillStyle = "#eee5cd";
  g.fillRect(0, 128, 768, 384);
  g.fillStyle = site.colour;
  g.fillRect(12, 140, 744, 360);
  g.strokeStyle = enamel;
  g.lineWidth = 2;
  g.strokeRect(20, 148, 728, 344);
  g.fillStyle = enamel;
  g.font = "italic 37px Georgia";
  const lines = site === PLAZAS[1]
    ? ["FROM THE BAR", "Short espresso", "Flat white", "Filter of the day"]
    : site === PLAZAS[0]
    ? ["THE EVENING EDITION", "Pilots return to Idlewild", "Late city edition", "Printed in Queens"]
    : ["AT THE FLOWER LINE", "Dahlias by the stem", "Market bunches", "Wrapped here"];
  g.fillText(lines[0], 384, 211);
  g.beginPath();
  g.moveTo(115, 239);
  g.lineTo(653, 239);
  g.stroke();
  for (let i = 1; i < 4; i++) {
    g.font = i === 1 ? "bold 54px Georgia" : "42px Georgia";
    g.fillText(lines[i], 384, 247 + 63 * i, 680);
  }
  const blends = ["UPTOWN BLEND", "NIGHT SHIFT", "HOUSE DECAF", "LIGHT ROAST"];
  blends.forEach((name, i) => {
    const x = i * 192;
    g.fillStyle = ["#dfceaa", "#345250", "#e4c7a0", "#965741"][i]; g.fillRect(x,512,192,256);
    g.fillStyle = i % 2 ? "#f4e9cf" : "#3c3127";
    g.strokeStyle = g.fillStyle; g.lineWidth = 3; g.strokeRect(x + 8,520,176,239);
    g.font = "bold 18px Georgia"; g.fillText("MERIDIAN",x+96,571);
    g.font = "italic 25px Georgia"; g.fillText("M",x+96,624);
    g.font = "bold 18px sans-serif"; g.fillText(name,x+96,659,170);
    g.font = "13px sans-serif"; g.fillText("ROASTED IN QUEENS",x+96,706,162);
  });
  const map = new CanvasTexture(label);
  map.anisotropy = 4;
  map.colorSpace = SRGBColorSpace;
  const signMat = withEarthLight(new MeshStandardMaterial({ map, roughness: .85 }));
  const signs = new Shape();
  function face(x: number, z: number, base: number, w: number, h: number, bottom: number, top: number, left = 0, right = 1) {
    signs.quad([x, base, z - w / 2], [x, base, z + w / 2], [x, base + h, z + w / 2], [x, base + h, z - w / 2], [left, bottom, right, top]);
  }
  face(-.646, 0, y + 2.38, 3.25, .54, 5 / 6, 1);
  // Enamel board fitted to the customer side of the timber counter.
  face(-.465, .68, y + .26, .94, .48, 1 / 3, 5 / 6);
  if (site === PLAZAS[1]) for (const level of [1.12, 1.71]) for (let j = 0; j < 10; j++) {
    const k = (j + (level < 1.5 ? 2 : 0)) % 4;
    face(1.731, -1.29 + j * .285, y + level + .078, .105, .14, 0, 1 / 3, k / 4, (k + 1) / 4);
  }
  const sign = new Mesh(signs.geometry(), signMat);
  sign.geometry.setAttribute("uv", sign.geometry.getAttribute("aUv"));
  let order: Mesh | null = null;
  if (site === PLAZAS[1]) {
    const cup = new Shape(), base = y + 1.016;
    paint(cup, enamel).bar([-.31, base, .18], [-.31, base + .15, .18], .046, .068, 18, true);
    paint(cup, site.colour).bar([-.31, base + .06, .18], [-.31, base + .102, .18], .057, .062, 18);
    paint(cup, "#46291e").bar([-.31, base + .149, .18], [-.31, base + .151, .18], .059, .059, 18, true);
    order = mesh(cup, material);
    order.visible = false;
    root.add(order);
  }
  const fine = mesh(trim, material);
  const structure = mesh(shell, material);
  const floorMesh = mesh(paving, stoneMat);
  const uv = [];
  for (let i = 0; i < paving.pos.length; i += 3) uv.push(paving.pos[i] / .32, paving.pos[i+2] / .32);
  floorMesh.geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  root.add(structure, fine, sign, floorMesh);
  root.name = site.name;
  const originalY = (shape: Shape) => Float32Array.from({ length: shape.size }, (_, i) => shape.pos[3 * i + 1]);
  const shellY = originalY(shell), trimY = originalY(trim);
  const pieces = portions.map((part, index) => {
    const surfaces = [[structure, part.shell], [fine, part.trim]] as const;
    const heights = part.solids.map(b => [b.y0, b.y1]);
    let hits = 0;
    const limit = index === 0 ? 3 : 1;
    const deform = (scale: number) => {
      for (const [m, range] of surfaces) {
        const attr = m.geometry.getAttribute("position");
        const source = m === structure ? shellY : trimY;
        for (let i = range[0]; i < range[1]; i++) {
          const y = source[i];
          attr.setY(i, part.base + (y - part.base) * scale);
        }
        if (range[1] > range[0]) attr.needsUpdate = true;
      }
      const base = part.base + root.position.y;
      part.solids.forEach((box, i) => {
        box.y0 = base + (heights[i][0] - base) * scale;
        box.y1 = base + (heights[i][1] - base) * scale;
      });
      if (index === 0) {
        for (const m of [sign, order]) if (m) {
          m.scale.y = scale;
          m.position.y = part.base * (1 - scale);
        }
        sign.visible = hits < limit;
        if (hits === limit && order) order.visible = false;
      }
    };
    return {
      boxes: part.solids,
      get intact() { return hits < limit; },
      hit() {
        if (hits === limit) return false;
        hits++;
        deform(hits === limit ? .12 : 1 - .18 * hits);
        return hits === limit;
      },
      reset() { if (hits) { hits = 0; deform(1); } },
    };
  });
  return {
    root, pieces,
    structure,
    fine,
    order,
    dispose() {
      for (const m of root.children as Mesh[]) m.geometry.dispose();
      signMat.dispose();
      map.dispose();
    },
  };
}

export class TimesSquare {
  readonly name = "square";
  readonly object = new Group();
  readonly vendor = new Vector3(BARISTA.x, 0, BARISTA.z);
  readonly rooftop = new Rooftop();
  private rooftopBoxes: SolidBox[] = [];
  private grid = new SolidGrid();
  private blocks: ReturnType<typeof build>[] = [];
  private furniture = new WeakMap<SolidBox, ReturnType<typeof build>["pieces"][number]>();
  private paving = surfaceFinish(true);
  private material = surfaceFinish(false);
  private height?: HeightField;
  readonly solids = {
    query: (x:number,z:number,r:number,out:SolidBox[]) => {
      const n=this.grid.query(x,z,r,out), more=this.rooftop.query(x,z,r,this.rooftopBoxes);
      for(let i=0;i<more;i++)out[n+i]=this.rooftopBoxes[i];
      return n+more;
    },
    deckAt: (x: number, z: number, y: number) => {
      if (!this.height || Math.abs(x - this.vendor.x) > 150 || Math.abs(z - this.vendor.z) > 150) return -Infinity;
      const p = toGrid(x, z);
      if (!PLAZAS.some((b) => Math.abs(p.e - b.e) <= b.width / 2 && Math.abs(p.s - b.s) <= b.length / 2)) return -Infinity;
      const h = this.height.heightAt(x, z) + .20;
      return h <= y ? h : -Infinity;
    },
  };
  async init(ctx: EarthCtx) {
    this.height = ctx.height;
    this.vendor.y = ctx.height.heightAt(this.vendor.x, this.vendor.z) + .20;
    for (const site of PLAZAS) {
      const block = build(site, ctx.height, this.grid, this.material, this.paving);
      this.blocks.push(block);
      for (const piece of block.pieces) for (const box of piece.boxes) this.furniture.set(box, piece);
      this.object.add(block.root);
      await ctx.breathe();
    }
    this.grid.build();
    this.rooftop.init(ctx);
    this.object.add(this.rooftop.object);
  }
  stallOpen(index: number) { return this.blocks[index]?.pieces[0].intact ?? false; }
  get cafeOpen() { return this.stallOpen(1); }
  strike(box: SolidBox) { return this.furniture.get(box)?.hit() ?? false; }
  resetDamage() {
    for (const block of this.blocks) for (const piece of block.pieces) piece.reset();
  }
  shadowCasters() {
    return this.blocks.map((b) => b.structure);
  }
  setCoffeeReady(ready: boolean) {
    const cup = this.blocks[1]?.order;
    if (cup) cup.visible = ready;
  }
  update(f: EarthFrame) {
    this.rooftop.update(f.camera.position);
    for (const block of this.blocks) {
      const d = block.root.position.distanceToSquared(f.camera.position);
      block.root.visible = d < 550 ** 2;
      block.fine.visible = d < 90 ** 2;
    }
  }
  dispose() {
    this.rooftop.dispose();
    for (const b of this.blocks) b.dispose();
    this.material.map?.dispose();
    this.material.dispose();
    this.paving.map?.dispose();
    this.paving.dispose();
  }
}
