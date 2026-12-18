// Offline play (src/pwa/): what the service worker keeps, and that it only
// ever touches its own caches (and Doghouse's old ones).

import { describe, expect, it } from 'vitest';
import { CACHE_PREFIX, SKIP_MESSAGE, coreFiles, serviceWorkerSource } from '../src/pwa/serviceWorker';

describe('service worker', () => {
  it('keeps the shell on install, not the packs', () => {
    const files = coreFiles([
      'index.html',
      'assets/index-abc.js',
      'assets/index-abc.css',
      'assets/font-abc.woff2',
      'manifest.webmanifest',
      'icons/icon-192.png',
      'packs/rig-single/rig.glb',
      'packs/voice-esker/DOG-PUSH-0001.mp3',
      'sw.js',
    ]);
    expect(files).toEqual(['assets/font-abc.woff2', 'assets/index-abc.css', 'assets/index-abc.js', 'icons/icon-192.png', 'manifest.webmanifest']);
  });

  it('names its store flarestack- and deletes only its own older stores, Doghouse-era ones included', () => {
    const source = serviceWorkerSource('0.7.0.0-x', ['assets/index-abc.js']);
    expect(CACHE_PREFIX).toBe('flarestack-');
    expect(source).toContain("const PREFIX = 'flarestack-';");
    expect(source).toContain("const OLD_PREFIX = 'doghouse-';");
    expect(source).toContain('(k.startsWith(PREFIX) && k !== STORE) || k.startsWith(OLD_PREFIX)');
    expect(source).toContain('["./","assets/index-abc.js"]');
    expect(source).toContain(SKIP_MESSAGE);
  });

  it('is valid JavaScript', () => {
    // Parse only: the worker's globals don't exist here.
    expect(() => new Function(serviceWorkerSource('b', ['a.js']))).not.toThrow();
  });
});
