import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";

// VibeGuardGate developer docs — static, auth-free (no product UI, no engine).
export default defineConfig({
  site: "https://vibeguardgate.github.io",
  trailingSlash: "ignore",
  integrations: [mdx(), sitemap()],
});
