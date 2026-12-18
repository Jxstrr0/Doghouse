// The Longlight Passport (https://longlight.games/passport), a studio piece.
// Adapted from Hull-Down src/persist/passport.ts (17 Dec 2026)
//
// The Passport collects a small "stamp" from every Longlight game: its id,
// version and a few headline numbers. This builds Flare Stack's stamp from the
// career and keeps it in localStorage under `flarestack.passport`, where the
// bridge page (public/passport-stamp.html) lets the Passport read it. The
// "Add to Longlight Passport" button on the pause card sends the same stamp
// by link.
//
// Numbers only: never a seed, a save, a well's or anyone's name, or anything
// the player typed. The stamp is not a save: it is rebuilt from the career
// each time the game pauses or hides, and it is never in a save, a save
// code, a backup file or the cloud copy. src/passportStamp.ts is the studio
// kit, copied in unchanged.

import { t, tDynamic } from '../data/strings';
import { daysSinceLostTime, type Career } from './career';
import { makeStamp, openPassport, passportSupported, saveStamp, type PassportStamp, type PassportStat } from '../passportStamp';

export const PASSPORT_KEY = 'flarestack.passport';
export const PASSPORT_GAME = 'flarestack';

/** The stamp for a career, or null before its first well is handed over (so a new career never wipes a proud stamp). */
export function careerStamp(career: Career | null, ver: string): PassportStamp | null {
  if (!career || career.wellsDrilled < 1) return null;
  const stats: PassportStat[] = [
    { id: 'wells', label: t('passport.wells'), value: career.wellsDrilled },
    { id: 'rank', label: t('passport.rank'), value: tDynamic(`career.rank.${career.rank}`) },
    { id: 'reputation', label: t('passport.reputation'), value: career.reputation },
  ];
  if (career.kicksKilledCleanly > 0) stats.push({ id: 'kicks_killed', label: t('passport.kicks'), value: career.kicksKilledCleanly });
  const days = daysSinceLostTime(career);
  stats.push({ id: 'days_no_lti', label: t('passport.safeDays'), value: days ?? Math.floor(career.day), unit: t('passport.days') });
  return makeStamp({ game: PASSPORT_GAME, ver, headline: t('passport.headline'), stats });
}

let last = '';

/** Keeps the stamp for the bridge page, writing only when it changed. */
export function keepStamp(career: Career | null): void {
  try {
    const stamp = careerStamp(career, __APP_VERSION__);
    if (!stamp) return;
    const text = JSON.stringify(stamp);
    if (text !== last && saveStamp(PASSPORT_KEY, stamp)) last = text;
  } catch {
    // The stamp is a nicety: the game goes on without it.
  }
}

/** Can this browser open the Passport? The button is hidden when not. */
export const canOpenPassport = (): boolean => passportSupported();

/**
 * The pause card's button: build the stamp, keep it, then open the Passport
 * with it, straight from the tap. False when there is no stamp yet; `failed`
 * runs if the Passport could not be opened.
 */
export function sendToPassport(career: Career | null, failed: () => void): boolean {
  const stamp = careerStamp(career, __APP_VERSION__);
  if (!stamp) return false;
  if (saveStamp(PASSPORT_KEY, stamp)) last = JSON.stringify(stamp);
  openPassport(stamp).catch(failed);
  return true;
}
