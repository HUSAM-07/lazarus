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
  const pieces = new Map<string, Buffer>();
  function split(name:string, data:Buffer){
    const size=512*1024;
    const base="assets/"+name+"-"+createHash("sha256").update(data).digest("hex").slice(0,16);
    for(let i=0;i*size<data.length;i++)pieces.set(base+"-"+i+".bin",data.subarray(i*size,(i+1)*size));
    return {base,size,bytes:data.length};
  }
  return {
    name: "packed-dubai-survey",
    apply: "build",
    async config() {
      const raw = readFileSync("public/earth/dubai-atlas.bin");
      const packed = transformAtlas(Uint8Array.from(raw).buffer, false);
      if (!raw.equals(Buffer.from(transformAtlas(packed,true)))) throw Error("Dubai survey round trip");
      const survey=split("dubai-survey",gzipSync(new Uint8Array(packed),{level:7}));
      return { define: {
        "import.meta.env.VITE_LAND_PARTS":JSON.stringify(split("ny-land",readFileSync("public/earth/land.bin"))),
        "import.meta.env.VITE_CAR_PARTS":JSON.stringify(split("car-model",readFileSync("public/earth/car.bin"))),
        "import.meta.env.VITE_PILOT_PREVIEW":JSON.stringify(await packPilot(readFileSync("public/earth/cast/8.bin"))),
        "import.meta.env.VITE_DUBAI_SURVEY":JSON.stringify(survey),
        "import.meta.env.VITE_DUBAI_SKYLINE":JSON.stringify(skyline(raw)),
      } };
    },
    // Discover lazy region dependencies in the first HTML response. The
    // landing page stays independent and reduced-data visits opt out.
    transformIndexHtml: {
      order:"post",
      handler(html,ctx){
        if(!ctx.bundle)return html;
        if(ctx.path==="/index.html"){
          // A deliberate Play gesture is the first opportunity to start
          // transfers. No scene runs on the landing page.
          const entry=Object.values(ctx.bundle).find(c=>c.type==="chunk"&&c.isEntry&&c.name==="play");
          if(entry?.type!=="chunk")return html;
          const files=new Set([entry.fileName,...entry.imports]);
          // A player reaching for Play can reuse these on the next page.
          // Keep the landing page free of game code until that gesture.
          for(const file of Object.keys(ctx.bundle))
            if (/^assets\/(play-.*\.css|session-.*\.(js|css)|(?:dubai|landmarks)-.*\.js)$/.test(file)) files.add(file);
          const urls=["/play/",...[...files].map(file=>"/"+file)];
          return [{tag:"script",injectTo:"body",children:`
            if(!navigator.connection?.saveData){
              let started=false;
              function preparePlay(){
                if(started||document.hidden)return;
                started=true;
                for(const url of ${JSON.stringify(urls)}){
                  const hint=document.createElement("link");
                  hint.rel="prefetch";hint.href=url;document.head.append(hint);
                }
              }
              for(const link of document.querySelectorAll("a.play")){
                for(const event of ["pointerenter","focus","touchstart"])
                  link.addEventListener(event,preparePlay,{once:true,passive:true});
              }
            }`}];
        }
        if(ctx.path!=="/play/index.html")return html;
        const files=new Set<string>();
        const include=(file:string)=>{
          const chunk=ctx.bundle![file];
          if(!chunk || chunk.type!=="chunk" || files.has(file) || chunk.isEntry || html.includes('href="/'+file+'"'))return;
          files.add(file);
          chunk.imports.forEach(include);
        };
        for(const chunk of Object.values(ctx.bundle))
          if(chunk.type==="chunk" && ["session","dubai","landmarks"].includes(chunk.name))include(chunk.fileName);
        if(!files.size)return html;
        // Load the Earth stylesheet alongside the session. Otherwise the
        // dynamic import waits for a second round trip after menu startup.
        const css=Object.keys(ctx.bundle).filter(file=>/^assets\/session-.*\.css$/.test(file));
        const hints = `<script>
          if(!document.hidden && !navigator.connection?.saveData){
            for(const file of ${JSON.stringify(css)}){
              const link=document.createElement("link");
              link.rel="preload";link.as="style";link.crossOrigin="anonymous";
              link.href="/"+file;document.head.append(link);
            }
            for(const file of ${JSON.stringify([...files])}){
              const link=document.createElement("link");
              link.rel="modulepreload";link.crossOrigin="anonymous";
              link.fetchPriority="low";link.href="/"+file;document.head.append(link);
            }
          }</script>`;
        // Keep charset first and avoid waiting on the entry stylesheet.
        return html.replace('<script type="module"', hints+'\n    <script type="module"');
      }
    },
    generateBundle() {
      for(const [fileName,source] of pieces)this.emitFile({type:"asset",fileName,source});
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
