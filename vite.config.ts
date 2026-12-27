import { defineConfig, type Plugin } from "vite";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { transformAtlas } from "./src/earth/dubai/atlasPack.ts";
import highways from "./src/earth/dubai/highways.json" with { type:"json" };
import lakes from "./src/earth/dubai/lakes.json" with { type: "json" };
import islets from "./src/earth/dubai/islets.json" with { type: "json" };

function packedSurvey(): Plugin {
  let source:Buffer, fileName:string;
  return {
    name: "packed-dubai-survey",
    apply: "build",
    config() {
      const raw = readFileSync("public/earth/dubai-atlas.bin");
      const packed = transformAtlas(Uint8Array.from(raw).buffer, false);
      if (!raw.equals(Buffer.from(transformAtlas(packed,true)))) throw Error("Dubai survey round trip");
      source = gzipSync(new Uint8Array(packed),{level:7});
      fileName = "assets/dubai-survey-" + createHash("sha256").update(source).digest("hex").slice(0,16) + ".bin";
      return { define: {"import.meta.env.VITE_DUBAI_SURVEY":JSON.stringify(fileName)} };
    },
    generateBundle() {
      this.emitFile({type:"asset",fileName,source});
    },
  };
}

export default defineConfig({
  // Offer the ODbL shoreline data separately from the game bundle.
  plugins: [packedSurvey(), {
    name: "dubai-shoreline-downloads",
    generateBundle() {
      for (const [name, data] of Object.entries({lakes, islets, highways}))
        this.emitFile({type:"asset", fileName:"earth/dubai-"+name+".json", source:JSON.stringify(data)});
    },
  }],
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 1500,
    rolldownOptions: {
      input: { index: "index.html", play: "play/index.html" },
      output: {
        // three + postprocessing (~700 kB) change far less often than the game.
        // In their own hashed chunk, a game update re-downloads only the game code.
        codeSplitting: { groups: [{ name: "vendor", test: /node_modules[\\/](three|postprocessing)[\\/]/ }] },
      },
    },
  },
  server: { port: 5173 },
});
