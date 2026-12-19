import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";

// CodeSluice developer docs — static, auth-free (no product UI, no engine).
// Deployed to GitHub Pages as an org project site: https://codesluice.github.io/open/
// Override with SITE / BASE env vars (e.g. a custom domain -> BASE=/).
const site = process.env.SITE || "https://codesluice.github.io";
const base = process.env.BASE || "/open";

export default defineConfig({
  site,
  base,
  trailingSlash: "ignore",
  integrations: [mdx(), sitemap()],
});
