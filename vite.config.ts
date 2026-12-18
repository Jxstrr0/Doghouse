import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vitest/config';
import { coreFiles, serviceWorkerSource } from './src/pwa/serviceWorker';

// The four-number game version (Major.Minor.Patch.Build) lives in VERSION.
// package.json keeps its own three-number version that players never see.
const version = readFileSync(new URL('./VERSION', import.meta.url), 'utf8').trim();

// The page security policy. It only goes into the built page, because the dev
// server needs a live-reload connection that this policy would block.
// Every outside address the game talks to must be listed here, and nothing else:
// Cloudflare's cookieless visit counter (its script and where it reports) and
// PostHog's anonymous play counts (src/game/analytics.ts), Kelbo, 17 Dec 2026;
// Longlight's cloud saves, this game's own folder only (src/game/save/cloud.ts,
// the studio wire-up Kelbo asked for in milestone 7), and the account
// service's yes-or-no Supporter answer (src/game/supporter.ts). The game's old
// address, where the hand-over page that brings Doghouse saves across lives
// (src/game/save/moved.ts; Kelbo asked for the rename and its rollover, 18 Dec 2026).
// Nothing else may be framed. Big files (music, later voice packs) may come
// from the studio's assets host, this game's own folder only
// (assets.longlight.games/flarestack/, Kelbo's OK 18 Dec 2026).
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://static.cloudflareinsights.com",
  "style-src 'self'",
  "img-src 'self' data: blob: https://assets.longlight.games/flarestack/",
  "font-src 'self'",
  "media-src 'self' blob: https://assets.longlight.games/flarestack/",
  "connect-src 'self' https://assets.longlight.games/flarestack/ https://us.i.posthog.com https://cloudflareinsights.com https://saves.longlight.games/v1/flarestack/ https://account.longlight.games/api/me",
  "frame-src https://doghouse.longlight.games",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

function securityPolicy(): Plugin {
  return {
    name: 'flarestack-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<meta charset="utf-8" />',
        `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
      );
    },
  };
}

/** Files in public/ the worker stores on install (they are not in the bundle). */
const PUBLIC_CORE = ['manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'];

// Adapted from SeasonTicket vite.config.ts (17 Dec 2026).
/** Writes sw.js beside the built game, listing the files to keep for offline play (src/pwa). */
function serviceWorker(): Plugin {
  return {
    name: 'flarestack-sw',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const files = coreFiles([...Object.keys(bundle), ...PUBLIC_CORE]);
      // The build's name comes from the version and the bundle's file names,
      // which carry content hashes: a build whose code is unchanged (a
      // docs-only commit) keeps the same store, so players aren't asked to
      // update for nothing.
      let hash = 5381;
      for (const ch of [version, ...files].join()) hash = (hash * 33 + ch.charCodeAt(0)) >>> 0;
      const build = `${version}-${hash.toString(36)}`;
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: serviceWorkerSource(build, files) });
    },
  };
}

export default defineConfig({
  // Relative paths, so the build works at flarestack.longlight.games and on any
  // GitHub Pages address.
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  plugins: [securityPolicy(), serviceWorker()],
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
