import { defineConfig } from "vite";
import highways from "./src/earth/dubai/highways.json" with { type:"json" };
import lakes from "./src/earth/dubai/lakes.json" with { type: "json" };
import islets from "./src/earth/dubai/islets.json" with { type: "json" };

export default defineConfig({
  // Offer the ODbL shoreline data separately from the game bundle.
  plugins: [{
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
