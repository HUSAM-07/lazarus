import { defineConfig, type Plugin } from "vite";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { packPilot } from "./scripts/pack-pilot.ts";
import { transformAtlas } from "./src/earth/dubai/atlasPack.ts";
import highways from "./src/earth/dubai/highways.json" with { type:"json" };
import lakes from "./src/earth/dubai/lakes.json" with { type: "json" };
import islets from "./src/earth/dubai/islets.json" with { type: "json" };

// A small, independently usable layer in the lazy Dubai chunk. Keep the
// original coordinates, widths and heights. Street names arrive with detail.
function skyline(raw:Buffer) {
  const links=raw.readUInt32LE(4),plots=raw.readUInt32LE(8);
  const preview=Buffer.alloc(raw.length);
  let roads=0,houses=0,offset=16;
  for(let i=0;i<links+plots;i++){
    const start=16+i*12;
    if(i<links ? raw[start+8]<80 : raw.readInt16LE(start+8)<35)continue;
    raw.copy(preview,offset,start,start+12);
    if(i<links){roads++;preview.writeUInt16LE(0,offset+10);}
    else houses++;
    offset+=12;
  }
  preview.writeUInt32LE(raw.readUInt32LE(0),0);
  preview.writeUInt32LE(roads,4);
  preview.writeUInt32LE(houses,8);
  preview.writeUInt32LE(2,12);
  preview.write("[]",offset);
  return preview.subarray(0,offset+2).toString("base64");
}

function packedSurvey(): Plugin {
  let source:Buffer, fileName:string;
  return {
    name: "packed-dubai-survey",
    apply: "build",
    async config() {
      const raw = readFileSync("public/earth/dubai-atlas.bin");
      const packed = transformAtlas(Uint8Array.from(raw).buffer, false);
      if (!raw.equals(Buffer.from(transformAtlas(packed,true)))) throw Error("Dubai survey round trip");
      source = gzipSync(new Uint8Array(packed),{level:7});
      fileName = "assets/dubai-survey-" + createHash("sha256").update(source).digest("hex").slice(0,16) + ".bin";
      return { define: {
        "import.meta.env.VITE_PILOT_PREVIEW":JSON.stringify(await packPilot(readFileSync("public/earth/cast/8.bin"))),
        "import.meta.env.VITE_DUBAI_SURVEY":JSON.stringify(fileName),
        "import.meta.env.VITE_DUBAI_SKYLINE":JSON.stringify(skyline(raw)),
      } };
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
