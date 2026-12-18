// Adapted from SeasonTicket src/ui/career/supporter.ts (17 Dec 2026)
//
// Longlight Supporter check (studio kit, December 2026).
//
// Asks Longlight's account service whether this player is a Longlight
// Supporter. The service answers yes or no and nothing else: the game never
// sees an email address or anything about the player. A player signs in once
// on longlight.games. A yes shows a thank-you line on the pause card and the
// crew kit Kelbo chose (18 Dec 2026): Longlight-coloured hard hats, a pennant
// on the derrick (src/render/rig.ts, crew.ts) and a Supporter badge on the
// share card. Perks are looks only, never anything free today.
//
// The answer is kept on this phone under 'flarestack.supporter', so it still
// shows offline. A yes is kept for 60 days while the player is signed out,
// because Safari may end the sign-in after about a week; a "no" from a
// signed-in check (a cancelled monthly Supporter, say) clears it at once.
// A per-device key: never in the save, a save code or the cloud copy.

const ME_URL = 'https://account.longlight.games/api/me';
export const SUPPORT_URL = 'https://longlight.games/support.html';
const KEY = 'flarestack.supporter';
const KEEP_MS = 60 * 24 * 3600 * 1000; // how long a yes lasts while signed out
const WAIT_MS = 6000; // give up on a slow check after this
const AGAIN_MS = 30 * 1000; // re-check at most this often (on returning to the tab)
/** itch.io and its file hosts: the sign-in cookie never reaches the check there. */
const ITCH = /(^|\.)(itch\.zone|itch\.io|hwcdn\.net)$/;

type Listener = (yes: boolean) => void;

const onItch = (): boolean => typeof location !== 'undefined' && ITCH.test(location.hostname);

function read(): boolean {
  // The check never runs on itch, so a yes found in storage there was put in by something else.
  if (onItch()) return false;
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { yes?: unknown; at?: unknown } | null;
    const now = Date.now();
    return !!v && v.yes === true && typeof v.at === 'number' && now - v.at < KEEP_MS && v.at <= now + 60_000;
  } catch {
    return false;
  }
}

const subs = new Set<Listener>();
let yes: boolean | null = null;
let last = 0;

function set(now: boolean): void {
  try {
    if (now) localStorage.setItem(KEY, JSON.stringify({ yes: true, at: Date.now() }));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage full or blocked: the answer lasts this visit only */
  }
  if (now === isSupporter()) return;
  yes = now;
  for (const fn of subs) {
    try {
      fn(now);
    } catch {
      /* one listener's error never stops the others */
    }
  }
}

/** Ask the account service again. Offline or down: keep what this phone already knows. */
export async function checkSupporter(): Promise<void> {
  if (typeof fetch !== 'function' || onItch()) return;
  last = Date.now();
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), WAIT_MS) : undefined;
  try {
    const r = await fetch(ME_URL, { credentials: 'include', cache: 'no-store', signal: ctl?.signal ?? null });
    if (!r.ok) return;
    const d = (await r.json()) as { signedIn?: unknown; supporter?: unknown };
    if (d && d.signedIn === true) set(d.supporter === true);
    // Signed out: keep a recent yes (see the note at the top).
  } catch {
    /* offline or the service is down */
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** True when this phone knows the player is a Longlight Supporter. */
export function isSupporter(): boolean {
  if (yes === null) yes = read();
  return yes;
}

/** Calls fn(yes) whenever the answer changes. Returns a function that stops it. */
export function onSupporter(fn: Listener): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}

/** The check only runs on the live game: the account service answers that address alone. */
const LIVE_HOST = 'flarestack.longlight.games';

/** Starts the check, and checks again when the player comes back from signing in in another tab. */
export function startSupporter(): void {
  if (typeof document === 'undefined' || location.hostname !== LIVE_HOST) return;
  void checkSupporter();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - last > AGAIN_MS) void checkSupporter();
  });
}
