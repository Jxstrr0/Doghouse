// Anonymous play counts (Kelbo, 17 Dec 2026: the game's full studio setup),
// the same way Prairie Engine Works and Hull Down do it.
// Adapted from Hull-Down src/ui/analytics.ts and src/data/analytics.ts (17 Dec 2026).
//
// Short notes go to PostHog (the studio's analytics service, stored in the
// United States) in its cookieless mode: nothing is stored on the phone for
// it, no id is made here, and PostHog throws the IP address away and tells
// visits apart with a code that changes every day. There is no SDK: each
// batch of notes is one small POST built here, so what leaves the phone is
// exactly what this file writes. No screen recordings, no autocapture, no
// person profiles.
//
// What a note may carry: its name, the game version, seconds played, the
// kind of device, and a few plain numbers about the tour. clean() lets
// through numbers, true or false and short plain words only. Never a save, a
// save code, a name, anything typed, or any id.
//
// Off on itch.io, off on any address but flarestack.longlight.games (a local
// copy, a preview), and off when the player switches Play counts off on the
// pause card. That choice is `flarestack.analytics` on this phone, "off" only
// while switched off. It is not part of the tour save, so it never goes in a
// save code, a backup or a cloud copy.
//
// The studio's privacy page (https://longlight.games/privacy.html) says all
// of this in plain words: keep the two in step.

/** The fixed values this file works from. Not tuning numbers, so they live here. */
export const ANALYTICS = {
  /** PostHog's public project token: it can only send notes, never read them. */
  token: 'phc_pu8YscfDveLzvjrL9YFFZUVsnMKpKj5unJZwBQKvpbAP',
  /** Where a batch of notes goes. */
  url: 'https://us.i.posthog.com/i/v0/e/',
  /** Notes are sent only from the live game. */
  host: 'flarestack.longlight.games',
  /** "off" on this phone once the player switches play counts off. */
  key: 'flarestack.analytics',
  /** Notes go out together this long after the first one is queued, ms. */
  waitMs: 1500,
  /** At most this many notes a visit, so a loop can never flood the plan. */
  maxNotes: 400,
  /** itch.io and its file hosts: never counted there. */
  itch: /(^|\.)(itch\.zone|itch\.io|hwcdn\.net)$/,
  /** The kind of device, the system and the browser, from the browser's own description: first match wins. */
  devices: [
    [/iPad|Tablet/i, 'Tablet'],
    [/Mobi|iPhone|iPod|Android/i, 'Mobile'],
  ] as [RegExp, string][],
  otherDevice: 'Desktop',
  systems: [
    [/iPhone|iPad|iPod/, 'iOS'],
    [/Android/, 'Android'],
    [/Windows/, 'Windows'],
    [/CrOS/, 'Chrome OS'],
    [/Mac OS X/, 'Mac OS X'],
    [/Linux/, 'Linux'],
  ] as [RegExp, string][],
  browsers: [
    [/Edg\//, 'Microsoft Edge'],
    [/Firefox\/|FxiOS/, 'Firefox'],
    [/Chrome\/|CriOS/, 'Chrome'],
    [/Safari\//, 'Safari'],
  ] as [RegExp, string][],
} as const;

const A = ANALYTICS;

type Fact = number | boolean | string;
type Facts = Record<string, Fact>;
type Note = { event: string; properties: Facts; timestamp: string };
/** The small part of localStorage the switch needs. */
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const queue: Note[] = [];
let noted = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let shared: Facts | null = null;

/** Only plain facts leave: a finite number, true or false, or a short word of letters, digits, spaces and . : + - _ */
export function clean(props: unknown): Facts {
  const out: Facts = {};
  if (!props || typeof props !== 'object') return out;
  for (const [key, value] of Object.entries(props)) {
    if (!/^[a-z_]{1,24}$/.test(key)) continue;
    if (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) out[key] = value;
    else if (typeof value === 'string' && /^[\w .:+-]{1,40}$/.test(value)) out[key] = value;
  }
  return out;
}

/** A note's name: lower-case words joined by _, or one of PostHog's own $ names. */
export function goodName(name: string): boolean {
  return /^\$?[a-z_]{1,32}$/.test(name);
}

/** True on itch.io and the hosts it serves game files from. */
export function onItch(hostname: string): boolean {
  return A.itch.test(hostname);
}

function localStore(): Store | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The player's choice on this phone. On unless switched off; a storage that can't be read counts as on. */
export function countsWanted(storage: Store | null = localStore()): boolean {
  try {
    return storage?.getItem(A.key) !== 'off';
  } catch {
    return true;
  }
}

/** Notes are sent only from the live game, never on itch.io, and never once the player switched them off. */
export function countsOn(hostname: string, wanted: boolean): boolean {
  return hostname === A.host && !onItch(hostname) && wanted;
}

/** The pause card's switch. On stores nothing; Off stores "off" and drops whatever was waiting to go. */
export function setCountsOn(on: boolean, storage: Store | null = localStore()): void {
  try {
    if (on) storage?.removeItem(A.key);
    else {
      queue.length = 0;
      storage?.setItem(A.key, 'off');
    }
  } catch {
    // A storage that can't be written: the switch shows the old state again on the next frame.
  }
}

/** The kind of device, its system and its browser, from the browser's own description. */
export function deviceFacts(ua: string): { $device_type: string; $os: string; $browser: string } {
  const first = (table: readonly (readonly [RegExp, string])[], none: string): string =>
    table.find(([test]) => test.test(ua))?.[1] ?? none;
  return { $device_type: first(A.devices, A.otherDevice), $os: first(A.systems, ''), $browser: first(A.browsers, '') };
}

/** An address with everything after the path cut off, so nothing in a query or a # rides along. */
export function bareUrl(address: string): string {
  try {
    const url = new URL(address);
    return url.origin + url.pathname;
  } catch {
    return '';
  }
}

/** The facts every note shares, worked out once: where the game is, the kind of device, how it was reached. */
function base(): Facts {
  if (shared) return shared;
  const ua = navigator.userAgent || '';
  const from = bareUrl(document.referrer);
  let zone = '';
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    // No time zone to give: the note goes without one.
  }
  let pwa = false;
  try {
    pwa =
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
  } catch {
    // An old browser without display modes: not installed.
  }
  shared = {
    // Cookieless: PostHog makes the daily code itself, and keeps no person.
    distinct_id: '$posthog_cookieless',
    $cookieless_mode: true,
    $process_person_profile: false,
    $lib: 'longlight-lite',
    token: A.token,
    $host: location.host,
    $pathname: location.pathname,
    $current_url: location.origin + location.pathname,
    // PostHog needs the browser's own description to make the daily code, then drops it.
    $raw_user_agent: ua,
    $timezone: zone,
    $browser_language: navigator.language || '',
    ...deviceFacts(ua),
    $screen_width: screen.width,
    $screen_height: screen.height,
    $viewport_width: window.innerWidth,
    $viewport_height: window.innerHeight,
    $referrer: from || '$direct',
    $referring_domain: from ? new URL(from).hostname : '$direct',
    site: A.host,
    version: __APP_VERSION__,
    pwa,
  };
  return shared;
}

/** Send what is waiting. A beacon when the page is going away, since it outlives the page. Offline or blocked: dropped, never kept. */
function send(beacon = false): void {
  clearTimeout(timer);
  timer = undefined;
  if (queue.length === 0) return;
  const body = JSON.stringify({ api_key: A.token, batch: queue.splice(0), sent_at: new Date().toISOString() });
  try {
    if (beacon && navigator.sendBeacon) {
      navigator.sendBeacon(A.url, new Blob([body], { type: 'text/plain' }));
      return;
    }
    fetch(A.url, { method: 'POST', body, headers: { 'Content-Type': 'text/plain' }, keepalive: true, credentials: 'omit' }).catch(
      () => undefined,
    );
  } catch {
    // Nothing to do: a note that can't go is dropped.
  }
}

/** Queue a note. It goes out a moment later with any others. */
export function track(name: string, props?: Record<string, unknown>): void {
  try {
    if (!countsOn(location.hostname, countsWanted()) || noted >= A.maxNotes || !goodName(name)) return;
    noted += 1;
    const properties = { ...clean(props), ...base(), played_s: Math.round(performance.now() / 1000) };
    queue.push({ event: name, properties, timestamp: new Date().toISOString() });
    if (timer === undefined) timer = setTimeout(send, A.waitMs);
  } catch {
    // Counting must never get in the way of the game.
  }
}

/** Once, as the game starts: the page view, and a send whenever the game is put away or closed. */
export function startCounts(): void {
  // A phone often never says goodbye: send what is waiting whenever the game is put away.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') send(true);
  });
  window.addEventListener('pagehide', () => {
    track('$pageleave');
    send(true);
  });
  track('$pageview');
}
