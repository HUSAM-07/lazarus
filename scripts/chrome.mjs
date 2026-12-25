// Scripted Chrome for tests: always muted, one at a time (a lock: two at once would share the GPU and spoil
// both the pictures and the timings), errors collected, screenshots checked for black frames.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

const LOCK = join(tmpdir(), "lazarus-chrome.lock");
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** First come, first served: a ticket each, "<time>-<pid>"; those of dead processes are thrown away. */
const QUEUE = join(tmpdir(), "lazarus-chrome.queue");
function myTurn(ticket) {
  for (const t of readdirSync(QUEUE).sort()) {
    if (t === ticket) return true;
    try {
      process.kill(Number(t.split("-")[1]), 0);
      return false;
    } catch (e) {
      if (e.code !== "ESRCH") return false;
      rmSync(join(QUEUE, t), { force: true });
    }
  }
  return true;
}

async function lock() {
  const t0 = Date.now(), ticket = `${t0}-${process.pid}`;
  mkdirSync(QUEUE, { recursive: true });
  writeFileSync(join(QUEUE, ticket), "");
  for (;;) {
    if (!myTurn(ticket)) {
      await sleep(400);
      continue;
    }
    try {
      mkdirSync(LOCK);
      writeFileSync(join(LOCK, "pid"), String(process.pid));
      rmSync(join(QUEUE, ticket), { force: true });
      return Date.now() - t0;
    } catch {
      let pid = 0;
      try {
        pid = Number(readFileSync(join(LOCK, "pid"), "utf8"));
        process.kill(pid, 0);
      } catch (e) {
        if (e.code === "ESRCH" || (pid === 0 && Date.now() - t0 > 3000)) rmSync(LOCK, { recursive: true, force: true });
      }
      await sleep(150 + Math.random() * 250);
    }
  }
}
const unlock = () => {
  try {
    if (readFileSync(join(LOCK, "pid"), "utf8") === String(process.pid)) rmSync(LOCK, { recursive: true, force: true });
  } catch {}
};

/** Mean brightness 0..255 of an 8-bit RGB(A) PNG. */
export function luminance(png) {
  let p = 8, w = 0, h = 0, ch = 4;
  const idat = [];
  while (p < png.length) {
    const len = png.readUInt32BE(p), type = png.toString("latin1", p + 4, p + 8), d = png.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") (w = d.readUInt32BE(0)), (h = d.readUInt32BE(4)), (ch = d[9] === 6 ? 4 : 3);
    if (type === "IDAT") idat.push(d);
    p += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat)), row = w * ch;
  let prev = new Uint8Array(row), cur = new Uint8Array(row), sum = 0;
  for (let y = 0, o = 0; y < h; y++) {
    const f = raw[o++];
    for (let i = 0; i < row; i++) {
      const a = i >= ch ? cur[i - ch] : 0, b = prev[i], c = i >= ch ? prev[i - ch] : 0;
      let v = raw[o++];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[i] = v;
    }
    for (let i = 0; i < row; i += ch) sum += 0.2126 * cur[i] + 0.7152 * cur[i + 1] + 0.0722 * cur[i + 2];
    [prev, cur] = [cur, prev];
  }
  return sum / (w * h);
}

/**
 * Open a page. Waits for the lock first, so call it only when you're ready, and close() soon.
 * maxSeconds: a hard stop, so a hung page can't hold the lock.
 */
export async function open(url, { width = 1440, height = 900, maxSeconds = 150 } = {}) {
  const windows = process.platform === "win32";
  const paths = windows ? [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA]
    .filter(Boolean).map(dir => join(dir, "Google", "Chrome", "Application", "chrome.exe"))
    : ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"];
  const binary = process.env.CHROME_PATH ?? paths.find(existsSync);
  if (!binary || !existsSync(binary)) throw new Error("Set CHROME_PATH to the Chrome executable to run browser checks.");
  const waited = await lock();
  const profile = mkdtempSync(join(tmpdir(), "lazarus-chrome-"));
  const port = 9400 + Math.floor(Math.random() * 400);
  const chrome = spawn(
    binary,
    ["--headless=new", "--mute-audio", ...(process.platform === "darwin" ? ["--use-angle=metal"] : []), "--enable-gpu", "--ignore-gpu-blocklist", "--hide-scrollbars", "--no-first-run", "--disable-extensions", "--force-device-scale-factor=1", `--window-size=${width},${height}`, `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, "about:blank"],
    { stdio: "ignore" },
  );
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    clearTimeout(guard);
    chrome.kill();
    await sleep(300);
    unlock();
    try {
      rmSync(profile, { recursive: true, force: true });
    } catch {}
  };
  const guard = setTimeout(() => {
    console.error(`chrome.mjs: over ${maxSeconds} s, closing`);
    close().then(() => process.exit(3));
  }, maxSeconds * 1000);
  process.on("exit", () => (chrome.kill(), unlock()));
  for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(130));
  let target;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(200);
    try {
      target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === "page");
    } catch {}
  }
  if (!target) throw new Error("Chrome did not start");
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map(), errors = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) return void (pending.get(d.id)?.(d), pending.delete(d.id));
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
    if (d.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(d.params.type))
      errors.push(`${d.params.type}: ` + d.params.args.map((a) => a.value ?? a.description).join(" ").slice(0, 1500));
  };
  const send = (method, params = {}) => new Promise((r) => (pending.set(++id, r), ws.send(JSON.stringify({ id, method, params }))));
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url });
  /** Evaluate in the page (promises awaited); throws on a page error. */
  const ev = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text);
    return r.result?.result?.value;
  };
  /** Wait until an expression is truthy. */
  const until = async (expression, seconds = 60) => {
    const t0 = Date.now();
    while (Date.now() - t0 < seconds * 1000) {
      try {
        if (await ev(expression)) return true;
      } catch {}
      await sleep(150);
    }
    throw new Error(`timed out waiting for: ${expression}\n${errors.join("\n")}`);
  };
  /** Screenshot to a file; returns its mean brightness (near 0 = a black frame: look for NaN). */
  const shot = async (file) => {
    const png = Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64");
    writeFileSync(file, png);
    return +luminance(png).toFixed(1);
  };
  return { ev, until, shot, send, errors, close, waited };
}
