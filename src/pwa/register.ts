// Adapted from SeasonTicket src/pwa/register.ts (17 Dec 2026).
//
// Installs the service worker (src/pwa/serviceWorker.ts) on the built game and
// says when an update is ready: a small bar with Reload and Later. The new
// version only takes over when the player taps Reload, so a tour is never cut
// off; the page saves the tour as it unloads (main.ts, pagehide), so Reload
// picks up exactly where the player was.

import { t } from '../data/strings';
import { SKIP_MESSAGE } from './serviceWorker';

/** itch.io swaps the files on every upload, so no offline copy there. */
const ITCH = /(^|\.)(itch\.zone|itch\.io|hwcdn\.net)$/;

export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || ITCH.test(location.hostname) || !('serviceWorker' in navigator)) return;
  // After the page has loaded, so the worker's downloads don't slow the first screen.
  const start = (): void => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .then((reg) => {
        const offer = (worker: ServiceWorker | null): void => {
          // The first install has no old version to replace: no bar on a first visit.
          if (worker && navigator.serviceWorker.controller) showUpdate(worker);
        };
        offer(reg.waiting);
        reg.addEventListener('updatefound', () => {
          const next = reg.installing;
          next?.addEventListener('statechange', () => {
            if (next.state === 'installed') offer(next);
          });
        });
        // Phones keep a tab open for days: look for an update whenever the game comes back.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') void reg.update().catch(() => {});
        });
      })
      .catch(() => {
        // No offline play (a private window, say): the game works as a normal page.
      });
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}

let shown = false;

function showUpdate(worker: ServiceWorker): void {
  if (shown) return;
  shown = true;
  const bar = document.createElement('div');
  bar.className = 'update-bar';
  bar.setAttribute('role', 'status');
  const text = document.createElement('span');
  text.textContent = t('update.ready');
  const reload = document.createElement('button');
  reload.type = 'button';
  reload.className = 'update-bar__button';
  reload.textContent = t('update.reload');
  const later = document.createElement('button');
  later.type = 'button';
  later.className = 'update-bar__button update-bar__button--quiet';
  later.textContent = t('update.later');
  later.addEventListener('click', () => bar.remove());
  reload.addEventListener('click', () => {
    reload.disabled = true;
    navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
    // A newer build may have replaced the one this bar was shown for: ask whichever is waiting now.
    void navigator.serviceWorker.getRegistration().then((reg) => (reg?.waiting ?? worker).postMessage(SKIP_MESSAGE));
  });
  bar.append(text, reload, later);
  document.body.append(bar);
}
