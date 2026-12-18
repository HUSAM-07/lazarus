import { defineConfig } from "cf/config";

/**
 * Cloudflare deployment config (Cloudflare CLI `cf`).
 *
 * The game is 100% static files, so this is an "assets-only" Worker: no
 * server code runs; Cloudflare serves dist/ straight from its edge cache in
 * 300+ cities. Deploy with `npm run deploy` (= vite build + cf deploy ./dist).
 */
export default defineConfig({
  worker: {
    name: "saad-in-space",
    compatibilityDate: "2026-12-18",
    // Custom domain: Cloudflare creates the DNS record and TLS cert on deploy
    // (the ihusam.tech zone is on this account). With a custom domain set,
    // the workers.dev URL is off unless `workersDev: true` is added.
    domains: ["space.ihusam.tech"],
  },
});
