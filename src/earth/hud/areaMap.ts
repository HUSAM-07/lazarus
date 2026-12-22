import { CITY, FIELD, RIVER, inland, mountain, riverDistance } from "../layout";

/**
 * The area map, drawn once from the layout functions themselves (so it can't
 * disagree with the ground): coast and contour lines by marching squares over
 * a grid of `inland()` and `mountain()`. About 15 ms per map, at start-up.
 */
export interface AreaMap {
  canvas: HTMLCanvasElement;
  /** Centre and width of the square it covers (m). */
  x: number;
  z: number;
  span: number;
}

const ICE = "169,216,255", INK = "243,247,249";

/** Trace value = level through an n×n grid as line segments. */
function contour(g: CanvasRenderingContext2D, v: Float32Array, n: number, level: number, px: number) {
  g.beginPath();
  const cut = (a: number, b: number) => (level - a) / (b - a);
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = v[j * n + i], b = v[j * n + i + 1], c = v[(j + 1) * n + i + 1], d = v[(j + 1) * n + i];
      const ka = a > level, kb = b > level, kc = c > level, kd = d > level;
      if (ka === kb && kb === kc && kc === kd) continue;
      const p: number[] = [];
      if (ka !== kb) p.push(i + cut(a, b), j);
      if (kb !== kc) p.push(i + 1, j + cut(b, c));
      if (kc !== kd) p.push(i + cut(d, c), j + 1);
      if (kd !== ka) p.push(i, j + cut(a, d));
      for (let k = 0; k + 3 < p.length; k += 4) {
        g.moveTo(p[k] * px, p[k + 1] * px);
        g.lineTo(p[k + 2] * px, p[k + 3] * px);
      }
    }
  }
  g.stroke();
}

export function drawAreaMap(x: number, z: number, span: number, detail: boolean): AreaMap {
  const S = 588, n = 148, px = S / (n - 1); // 196 units × 3: sharp up to 2560 wide on a 2× screen
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = S;
  const g = canvas.getContext("2d")!;
  const land = new Float32Array(n * n), high = new Float32Array(n * n);
  const at = (i: number) => (i / (n - 1) - 0.5) * span;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const wx = x + at(i), wz = z + at(j), k = j * n + i;
      land[k] = inland(wx, wz);
      high[k] = land[k] > 0 ? mountain(wx, wz) : 0;
    }
  const X = (wx: number) => ((wx - x) / span + 0.5) * S, Z = (wz: number) => ((wz - z) / span + 0.5) * S;

  // A dark wash under it all: enough to hold the lines over bright haze, too soft to read as a panel.
  const wash = g.createRadialGradient(S / 2, S / 2, S * 0.1, S / 2, S / 2, S * 0.5);
  wash.addColorStop(0, "rgba(6,14,24,0.5)");
  wash.addColorStop(0.75, "rgba(6,14,24,0.34)");
  wash.addColorStop(1, "rgba(6,14,24,0)");
  g.fillStyle = wash;
  g.fillRect(0, 0, S, S);

  // Land: a faint fill, painted one pixel per grid cell and scaled up (squares side by side would show their seams).
  const small = document.createElement("canvas");
  small.width = small.height = n;
  const sg = small.getContext("2d")!, img = sg.createImageData(n, n);
  for (let k = 0; k < n * n; k++) {
    img.data.fill(255, k * 4, k * 4 + 3);
    img.data[k * 4 + 3] = 32 * Math.max(0, Math.min(1, 0.5 + (land[k] / span) * n));
  }
  sg.putImageData(img, 0, 0);
  g.drawImage(small, -px / 2, -px / 2, n * px, n * px);
  g.lineWidth = 1.5;
  for (const [level, a] of [[0.15, 0.16], [0.4, 0.2], [0.7, 0.25], [0.95, 0.3]]) {
    g.strokeStyle = `rgba(${INK},${a})`;
    contour(g, high, n, level, px);
  }
  // River.
  g.strokeStyle = `rgba(${ICE},0.75)`;
  g.lineWidth = detail ? 3 : 1.5;
  g.lineJoin = g.lineCap = "round";
  g.beginPath();
  RIVER.forEach((p, i) => (i ? g.lineTo(X(p.x), Z(p.z)) : g.moveTo(X(p.x), Z(p.z))));
  g.stroke();
  // Downtown: a street-grid hatch, only where there is land to build on.
  if (detail) {
    g.fillStyle = `rgba(${INK},0.62)`;
    for (let wx = -CITY.radius; wx <= CITY.radius; wx += 260)
      for (let wz = -CITY.radius; wz <= CITY.radius; wz += 260) {
        const r = Math.hypot(wx, wz), cx = CITY.x + wx, cz = CITY.z + wz;
        if (r > CITY.radius || inland(cx, cz) < 60 || riverDistance(cx, cz) < 60) continue;
        const s = r < CITY.core ? 5 : 2.6;
        g.fillRect(X(cx) - s / 2, Z(cz) - s / 2, s, s);
      }
  }
  // Coast: the line everything else hangs on.
  g.strokeStyle = `rgba(${ICE},0.95)`;
  g.lineWidth = 2.6;
  contour(g, land, n, 0, px);
  // The field: runway and pad, or a marker when it is too small to draw.
  g.strokeStyle = g.fillStyle = "#fff";
  if (detail) {
    g.lineWidth = 5;
    g.lineCap = "butt";
    g.beginPath();
    g.moveTo(X(FIELD.runway.x0), Z(FIELD.runway.z));
    g.lineTo(X(FIELD.runway.x1), Z(FIELD.runway.z));
    g.stroke();
    g.lineWidth = 2;
    g.beginPath();
    g.arc(X(FIELD.pad.x), Z(FIELD.pad.z) + 5, 6, 0, 7);
    g.stroke();
  } else {
    g.lineWidth = 2;
    g.strokeRect(X(FIELD.center.x) - 5, Z(FIELD.center.z) - 5, 10, 10);
  }
  // Fade the square's edges away, then the scale: one fine line.
  g.globalCompositeOperation = "destination-in";
  for (const [x1, y1] of [[S, 0], [0, S]]) {
    const f = g.createLinearGradient(0, 0, x1, y1);
    f.addColorStop(0, "transparent");
    f.addColorStop(0.09, "#000");
    f.addColorStop(0.91, "#000");
    f.addColorStop(1, "transparent");
    g.fillStyle = f;
    g.fillRect(0, 0, S, S);
  }
  g.globalCompositeOperation = "source-over";
  const bar = detail ? 5000 : 50000, w = (bar / span) * S;
  g.fillStyle = `rgba(${INK},0.8)`;
  g.fillRect(S - 30 - w, S - 26, w, 2);
  g.font = '400 25px "PP Frama Text", "Helvetica Neue", Arial, sans-serif';
  g.textAlign = "right";
  g.fillText(`${bar / 1000} km`, S - 30, S - 36);
  return { canvas, x, z, span };
}
