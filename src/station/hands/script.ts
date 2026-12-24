/**
 * Joined-up handwriting, as the way a pen goes: a letter is the points its line passes through (x-height 1, on the line y = 0),
 * begun where the letter before left off. Dots and crosses are put in when the word is done, as people do.
 */
const LETTERS: Record<string, { p: number[]; mark?: number[] }> = {
  a: { p: [0.62, 0.86, 0.34, 0.98, 0.06, 0.45, 0.24, 0.02, 0.56, 0.4, 0.68, 0.94, 0.64, 0.3, 0.78, 0.02, 1, 0.24] },
  c: { p: [0.66, 0.74, 0.5, 0.98, 0.3, 0.94, 0.08, 0.6, 0.14, 0.12, 0.4, 0.02, 0.72, 0.26] },
  d: { p: [0.6, 0.84, 0.34, 0.98, 0.06, 0.45, 0.24, 0.02, 0.58, 0.5, 0.7, 2.05, 0.64, 0.4, 0.78, 0.02, 1, 0.24] },
  e: { p: [0.28, 0.42, 0.5, 0.82, 0.32, 0.99, 0.1, 0.56, 0.2, 0.06, 0.44, 0.03, 0.74, 0.28] },
  f: { p: [0.32, 0.9, 0.46, 1.9, 0.3, 2.05, 0.18, 1.2, 0.14, -0.7, 0.3, -0.75, 0.3, 0, 0.62, 0.22] },
  g: { p: [0.6, 0.86, 0.32, 0.98, 0.06, 0.48, 0.24, 0.04, 0.56, 0.42, 0.66, 0.94, 0.58, -0.6, 0.3, -0.88, 0.18, -0.5, 0.9, 0.24] },
  h: { p: [0.28, 1, 0.38, 1.95, 0.24, 2.05, 0.12, 1.2, 0.08, 0.02, 0.22, 0.72, 0.48, 0.97, 0.58, 0.6, 0.56, 0.16, 0.7, 0.02, 0.92, 0.24] },
  i: { p: [0.24, 0.92, 0.2, 0.24, 0.34, 0.02, 0.56, 0.24], mark: [0.27, 1.42, 0.3, 1.38] },
  l: { p: [0.28, 1, 0.38, 1.9, 0.24, 2.05, 0.12, 1.2, 0.14, 0.2, 0.32, 0.02, 0.56, 0.24] },
  m: { p: [0.12, 0.92, 0.12, 0.04, 0.24, 0.72, 0.42, 0.96, 0.5, 0.6, 0.5, 0.04, 0.62, 0.72, 0.8, 0.96, 0.88, 0.6, 0.88, 0.14, 1.02, 0.02, 1.24, 0.24] },
  n: { p: [0.12, 0.92, 0.12, 0.04, 0.26, 0.74, 0.46, 0.96, 0.56, 0.6, 0.55, 0.14, 0.7, 0.02, 0.92, 0.24] },
  o: { p: [0.4, 0.96, 0.1, 0.62, 0.16, 0.08, 0.46, 0.08, 0.62, 0.6, 0.42, 0.95, 0.5, 0.78, 0.88, 0.82] },
  p: { p: [0.18, 0.94, 0.12, 0, 0.08, -0.85, 0.14, 0.3, 0.34, 0.92, 0.58, 0.72, 0.52, 0.16, 0.3, 0.02, 0.5, 0.02, 0.84, 0.24] },
  r: { p: [0.14, 0.86, 0.2, 1.06, 0.3, 0.88, 0.48, 0.86, 0.42, 0.3, 0.54, 0.02, 0.74, 0.24] },
  s: { p: [0.26, 0.92, 0.32, 1, 0.4, 0.62, 0.46, 0.2, 0.28, 0, 0.1, 0.1, 0.4, 0.05, 0.7, 0.24] },
  t: { p: [0.26, 1, 0.3, 1.6, 0.2, 0.6, 0.22, 0.14, 0.38, 0.02, 0.62, 0.24], mark: [0.02, 1.12, 0.3, 1.16, 0.56, 1.2] },
  u: { p: [0.14, 0.92, 0.1, 0.3, 0.26, 0.02, 0.5, 0.34, 0.6, 0.94, 0.56, 0.26, 0.7, 0.02, 0.92, 0.24] },
  w: { p: [0.12, 0.92, 0.1, 0.24, 0.26, 0.02, 0.44, 0.3, 0.48, 0.86, 0.48, 0.24, 0.64, 0.02, 0.84, 0.4, 0.86, 0.94, 0.94, 0.76, 1.16, 0.84] },
  ".": { p: [], mark: [0.16, 0.03, 0.2, 0.02] },
};
/** What there is to note in a working day, over and over. */
const TEXT = "filters clean. water sample done, air is good. wrote to them at home. all well on the station. pump started at noon, no smell and no noise. tools counted. call the ground later.".replaceAll(",", ".").split(" ");

/** Sizes on the paper (m): x-height, lines apart (as the note pads are ruled), and the steps the line is given in. */
const TALL = 0.0021, PITCH = 0.008, STEP = 0.00012;

/** A sheet full: x across from its left edge, y down from its top; `down`: the pen is on the paper on the way there. */
export function sheetOfWriting(w: number, h: number): { x: number; y: number; down: boolean }[] {
  const way: { x: number; y: number; down: boolean }[] = [], end = 0.94 * w, foot = h - 0.004;
  let x = 0.075 * w, line = 0.1 * h + 0.0115, k = 0;
  // No two letters alike: a little up or down, larger or smaller.
  const some = (n: number) => Math.sin(k * 12.9898 + n * 78.233);
  /** Through points (x-heights, from `x0`), rounded, leaning; the pen is lifted on the way to the first. */
  const draw = (pts: number[][]) => {
    const at = (i: number) => pts[Math.max(0, Math.min(pts.length - 1, i))], put = (px: number, py: number, down: boolean) => way.push({ x: px + 0.3 * py, y: line - py, down });
    // Lifted, it travels there in the air.
    const last = way.at(-1), [fx, fy] = pts[0];
    if (last) for (let i = 1, n = Math.ceil(Math.hypot(fx + 0.3 * fy - last.x, line - fy - last.y) / (STEP * 3)); i < n; i++) way.push({ x: last.x + ((fx + 0.3 * fy - last.x) * i) / n, y: last.y + ((line - fy - last.y) * i) / n, down: false });
    put(fx, fy, false);
    for (let i = 0; i + 1 < pts.length; i++) {
      const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)], n = Math.max(1, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / STEP));
      for (let j = 1; j <= n; j++) {
        const t = j / n, q = [0, 1].map((e) => 0.5 * (2 * b[e] + (c[e] - a[e]) * t + (2 * a[e] - 5 * b[e] + 4 * c[e] - d[e]) * t * t + (3 * b[e] - a[e] - 3 * c[e] + d[e]) * t ** 3));
        put(q[0], q[1], true);
      }
    }
  };
  for (let i = 0; ; i++) {
    const word = TEXT[i % TEXT.length], line0: number[][] = [[x, 0.1 * TALL]], marks: number[][][] = [];
    let at = x;
    for (const l of word) {
      const { p, mark } = LETTERS[l], tall = TALL * (1 + 0.09 * some(1)), wide = tall * (1.02 + 0.1 * some(2)), up = 0.05 * TALL * some(3), pair = (q: number[]) => q.flatMap((_, j) => (j % 2 ? [] : [[at + q[j] * wide, up + q[j + 1] * tall]]));
      const own = pair(p);
      line0.push(...own);
      if (mark) marks.push(pair(mark));
      // The next begins a little before this one's tail ends.
      at = own.length ? own.at(-1)![0] - 0.06 * wide : at + 0.35 * wide;
      k++;
    }
    if (at > end) {
      // The next line, and the word again from its start.
      (x = 0.075 * w + 0.0012 * some(4)), (line += PITCH), i--;
      if (line > foot) return way;
      continue;
    }
    draw(line0);
    for (const m of marks) draw(m);
    x = at + TALL * (0.75 + 0.15 * some(5));
  }
}
