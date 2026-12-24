// A small software renderer, so that the sculpt can be judged without waiting for Chrome: z-buffer, 2×2 samples, sun with shadows traced through the field, sky and occlusion.
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";
export function png(file, w, h, rgb) {
  const crcT = new Int32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? -306674912 ^ (n >>> 1) : n >>> 1; return n; });
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length); b.write(t, 4); d.copy(b, 8); let c = -1; for (let i = 4; i < 8 + d.length; i++) c = crcT[(c ^ b[i]) & 255] ^ (c >>> 8); b.writeInt32BE(~c, 8 + d.length); return b; };
  const raw = Buffer.alloc(h * (w * 3 + 1));
  for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, rgb.byteOffset + y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  const hd = Buffer.alloc(13); hd.writeUInt32BE(w); hd.writeUInt32BE(h, 4); hd[8] = 8; hd[9] = 2;
  writeFileSync(file, Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", hd), chunk("IDAT", deflateSync(raw, { level: 6 })), chunk("IEND", Buffer.alloc(0))]));
}
/** meshes: [{pos, nor, idx, ao?, col?(3 a vertex), sh?}]; views: [{eye, at, fov, w, h}] side by side. */
export function render(file, meshes, views, { sun = [0.55, 0.45, 0.7], bg = [0.32, 0.35, 0.4] } = {}) {
  const SS = 2, H = Math.max(...views.map((v) => v.h)), W = views.reduce((s, v) => s + v.w, 0), out = new Uint8Array(W * H * 3);
  const sl = Math.hypot(...sun); sun = sun.map((x) => x / sl);
  let ox = 0;
  for (const v of views) {
    const w = v.w * SS, h = v.h * SS, zb = new Float32Array(w * h).fill(1e9), cb = new Float32Array(w * h * 3);
    for (let i = 0; i < w * h; i++) { cb[i * 3] = bg[0]; cb[i * 3 + 1] = bg[1]; cb[i * 3 + 2] = bg[2]; }
    const nrm = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const F = nrm(v.at.map((x, i) => x - v.eye[i])), R = nrm(cross(F, [0, 1, 0])), U = cross(R, F), foc = h / 2 / Math.tan((v.fov * Math.PI) / 360);
    for (const m of meshes) {
      const n = m.pos.length / 3, sx = new Float32Array(n), sy = new Float32Array(n), sz = new Float32Array(n), c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const x = m.pos[i * 3] - v.eye[0], y = m.pos[i * 3 + 1] - v.eye[1], z = m.pos[i * 3 + 2] - v.eye[2];
        const d = x * F[0] + y * F[1] + z * F[2];
        sz[i] = d; sx[i] = w / 2 + ((x * R[0] + y * R[1] + z * R[2]) / d) * foc; sy[i] = h / 2 - ((x * U[0] + y * U[1] + z * U[2]) / d) * foc;
        const nx = m.nor[i * 3], ny = m.nor[i * 3 + 1], nz = m.nor[i * 3 + 2], ao = m.ao ? m.ao[i] : 1;
        const l = Math.max(0, nx * sun[0] + ny * sun[1] + nz * sun[2]) * (m.sh ? m.sh[i] : 1);
        const vd = Math.hypot(x, y, z), hx = sun[0] - x / vd, hy = sun[1] - y / vd, hz = sun[2] - z / vd, hl = Math.hypot(hx, hy, hz), sp = Math.pow(Math.max(0, (nx * hx + ny * hy + nz * hz) / hl), 28) * 0.16 * (l > 0 ? 1 : 0);
        const col = m.col ? [m.col[i * 3], m.col[i * 3 + 1], m.col[i * 3 + 2]] : [0.6, 0.55, 0.5], sky = (0.36 + 0.2 * ny) * ao;
        for (let k = 0; k < 3; k++) c[i * 3 + k] = col[k] * (l * [2.3, 2.1, 1.8][k] + sky * [0.9, 1, 1.2][k]) + sp * (m.sh ? m.sh[i] : 1);
      }
      for (let t = 0; t < m.idx.length; t += 3) {
        const a = m.idx[t], b = m.idx[t + 1], d = m.idx[t + 2];
        if (sz[a] < 1e-3 || sz[b] < 1e-3 || sz[d] < 1e-3) continue;
        const ar = (sx[b] - sx[a]) * (sy[d] - sy[a]) - (sx[d] - sx[a]) * (sy[b] - sy[a]);
        if (ar >= 0 && !m.both) continue;
        const x0 = Math.max(0, Math.floor(Math.min(sx[a], sx[b], sx[d]))), x1 = Math.min(w - 1, Math.ceil(Math.max(sx[a], sx[b], sx[d]))), y0 = Math.max(0, Math.floor(Math.min(sy[a], sy[b], sy[d]))), y1 = Math.min(h - 1, Math.ceil(Math.max(sy[a], sy[b], sy[d])));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const px = x + 0.5, py = y + 0.5, w0 = ((sx[b] - px) * (sy[d] - py) - (sx[d] - px) * (sy[b] - py)) / ar, w1 = ((sx[d] - px) * (sy[a] - py) - (sx[a] - px) * (sy[d] - py)) / ar, w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          const z = w0 * sz[a] + w1 * sz[b] + w2 * sz[d], q = y * w + x;
          if (z >= zb[q]) continue;
          zb[q] = z;
          for (let k = 0; k < 3; k++) cb[q * 3 + k] = w0 * c[a * 3 + k] + w1 * c[b * 3 + k] + w2 * c[d * 3 + k];
        }
      }
    }
    for (let y = 0; y < v.h; y++) for (let x = 0; x < v.w; x++) for (let k = 0; k < 3; k++) {
      let s = 0;
      for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) { const e = cb[((y * SS + j) * w + x * SS + i) * 3 + k]; s += Math.pow(e / (1 + e * 0.28), 1 / 2.2); }
      out[(y * W + ox + x) * 3 + k] = Math.min(255, (s / SS / SS) * 255);
    }
    ox += v.w;
  }
  png(file, W, H, out);
}
/** Soft sun shadow per vertex by marching the field. */
export function shadows(m, f, sun, e, far) {
  const l = Math.hypot(...sun), s = sun.map((x) => x / l), sh = new Float32Array(m.pos.length / 3);
  for (let i = 0; i < sh.length; i++) {
    let t = e * 3, r = 1;
    const x = m.pos[i * 3] + m.nor[i * 3] * e, y = m.pos[i * 3 + 1] + m.nor[i * 3 + 1] * e, z = m.pos[i * 3 + 2] + m.nor[i * 3 + 2] * e;
    if (m.nor[i * 3] * s[0] + m.nor[i * 3 + 1] * s[1] + m.nor[i * 3 + 2] * s[2] <= 0) continue;
    for (let k = 0; k < 40 && t < far && r > 0.02; k++) { const d = f(x + s[0] * t, y + s[1] * t, z + s[2] * t); r = Math.min(r, (d / t) * 14); t += Math.max(e * 1.5, d * 0.8); }
    sh[i] = Math.max(0, Math.min(1, r));
  }
  return sh;
}
