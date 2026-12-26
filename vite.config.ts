import { defineConfig } from "vite";

export default defineConfig({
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
