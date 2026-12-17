import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vitest/config';

// The four-number game version (Major.Minor.Patch.Build) lives in VERSION.
// package.json keeps its own three-number version that players never see.
const version = readFileSync(new URL('./VERSION', import.meta.url), 'utf8').trim();

// The page security policy. It only goes into the built page, because the dev
// server needs a live-reload connection that this policy would block.
// Every outside address the game talks to must be listed here, and nothing else:
// Cloudflare's cookieless visit counter (its script and where it reports) and
// PostHog's anonymous play counts (src/game/analytics.ts), Kelbo, 17 Dec 2026.
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://static.cloudflareinsights.com",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "media-src 'self' blob:",
  "connect-src 'self' https://us.i.posthog.com https://cloudflareinsights.com",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

function securityPolicy(): Plugin {
  return {
    name: 'doghouse-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<meta charset="utf-8" />',
        `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
      );
    },
  };
}

export default defineConfig({
  // Relative paths, so the build works at doghouse.longlight.games and on any
  // GitHub Pages address.
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  plugins: [securityPolicy()],
  build: {
    target: 'es2022',
    // Keep the inline-asset limit at 0 so every file is a real file the
    // security policy and the size check can see.
    assetsInlineLimit: 0,
    // three.js is one big file (about 560 kB, 140 kB gzipped). It loads after
    // the first frame (src/render/stage.ts), so it doesn't slow the start.
    chunkSizeWarningLimit: 700,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
