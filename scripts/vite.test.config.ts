import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
// The dev server for scripted runs: no live reload, so editing one file never restarts somebody else's test.
export default defineConfig({ root: fileURLToPath(new URL("..", import.meta.url)), server: { port: 5198, strictPort: true, hmr: false }, cacheDir: "node_modules/.vite-test" });
