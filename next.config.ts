import type { NextConfig } from "next"
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare"
import { IMAGE_FORMATS } from "./src/lib/image-cache"
import { imageRemotePatterns } from "./src/lib/image-remote-patterns"

const nextConfig: NextConfig = {
  turbopack: {},
  env: {
    // Versions the service worker URL (and so its caches) per build — see
    // public/sw.js. Workers Builds sets the commit SHA; local builds fall back
    // to the build time.
    NEXT_PUBLIC_SW_VERSION:
      process.env.WORKERS_CI_COMMIT_SHA?.slice(0, 12) || Date.now().toString(36),
  },
  images: {
    // One list for Next and the Worker's image cache key (src/lib/image-cache.ts).
    formats: IMAGE_FORMATS,
    remotePatterns: imageRemotePatterns(process.env.NEXT_PUBLIC_SUPABASE_URL),
  },
  // The sign-up page moved to its Polish slug. The old path keeps answering with a
  // redirect (query string included), per BACKWARD_COMPATIBILITY.md.
  async redirects() {
    return [{ source: "/signup", destination: "/rejestracja", permanent: true }]
  },
}

// The Workers AI binding (wrangler.jsonc "ai") only exists remotely, so wrangler
// opens a remote session for it, which needs Cloudflare credentials. `next dev`
// has them (wrangler login); a `next build` in GitHub Actions has none and
// would fail, and nothing calls the binding while building.
initOpenNextCloudflareForDev({ remoteBindings: process.env.NODE_ENV === "development" })

export default nextConfig
