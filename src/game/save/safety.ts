// Adapted from Lombard src/persist/safety.ts (17 Dec 2026)
//
// Save safety: ask the browser to keep Flare Stack's storage, remember when the
// player last made a backup, and write and read backup files.
//
// The browser can clear a site's storage when the phone runs low on space
// (Safari also clears sites not opened for weeks). A save code, or a backup
// file of them, is the way back. Backup files stay on the player's phone:
// nothing here sends anything anywhere.
//
// Nothing here throws to callers. Missing APIs (old browsers, Node in tests)
// read as "can't tell" and are skipped quietly.

import { t } from '../../data/strings';
import saveTuning from '../../data/tuning/save.json';
import { findCode } from './code';
import { isSlotNo, type SlotNo } from './slots';

/** When the player last copied a save code or saved a backup file, ms since 1970. */
const LAST_BACKUP_KEY = 'flarestack.backup.v1';
const DAY_MS = 24 * 60 * 60 * 1000;

// --- Asking the browser to keep our storage -------------------------------------------

type StorageApi = { persist?: () => Promise<boolean>; persisted?: () => Promise<boolean> };

function storageApi(): StorageApi | null {
  try {
    const s = (globalThis.navigator as { storage?: StorageApi } | undefined)?.storage;
    return s && typeof s.persisted === 'function' ? s : null;
  } catch {
    return null;
  }
}

/** true: the browser promised to keep our saves; false: it may clear them; null: can't tell. */
export async function storageKept(): Promise<boolean | null> {
  const s = storageApi();
  if (!s?.persisted) return null;
  try {
    return await s.persisted();
  } catch {
    return null;
  }
}

let asked = false;

/**
 * Asks the browser to keep this site's storage, at most once a visit. Call it
 * only once there's progress worth keeping (Firefox shows a prompt; Chrome
 * and Safari decide quietly). Resolves to the kept state, or null.
 */
export async function keepStorage(): Promise<boolean | null> {
  const s = storageApi();
  if (!s?.persist) return null;
  try {
    if (await s.persisted?.()) return true;
    if (asked) return false;
    asked = true;
    return await s.persist();
  } catch {
    return null;
  }
}

// --- The last backup ------------------------------------------------------------------

/** When the player last copied a save code or saved a backup file, or null if never (or unknown). */
export function lastBackupAt(): number | null {
  try {
    const n = Number(JSON.parse(localStorage.getItem(LAST_BACKUP_KEY) ?? 'null')?.at);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

export function markBackedUp(now: number): void {
  try {
    localStorage.setItem(LAST_BACKUP_KEY, JSON.stringify({ at: now }));
  } catch {
    // Storage blocked: the reminder may show again next time.
  }
}

/** True once a tour has gone far enough to be worth keeping. */
export function hasProgress(seconds: number): boolean {
  return seconds >= saveTuning.progressSeconds;
}

/** Should the quiet backup reminder show? Only with real progress, and no backup for a while. */
export function backupReminderDue(progress: boolean, last: number | null, now: number): boolean {
  if (!progress) return false;
  if (last === null) return true;
  return now - last >= saveTuning.backupReminderDays * DAY_MS;
}

/** "today", "yesterday", "5 days ago" or "never". */
export function backupAgeText(last: number | null, now: number): string {
  if (last === null) return t('backup.age.never');
  const days = Math.floor(Math.max(0, now - last) / DAY_MS);
  if (days === 0) return t('backup.age.today');
  return days === 1 ? t('backup.age.yesterday') : t('backup.age.days', { n: days });
}

// --- Backup files -----------------------------------------------------------------------

/** YYYY-MM-DD in the player's own date. */
function isoDate(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** `flarestack-backup-YYYY-MM-DD.txt`. */
export function backupFileName(date: Date): string {
  return `flarestack-backup-${isoDate(date)}.txt`;
}

/**
 * A backup file's text: a line saying what it is, then one line per slot,
 * "Slot 2: FLR1:..." (older files say DOG1:, and still load) (readBackupText reads the slot from the digit before the
 * colon, so the word "Slot" may be translated). Plain text, so it can also be opened and a code copied
 * out by hand.
 */
export function backupText(codes: { slot: SlotNo; code: string }[], date: Date): string {
  const lines = [t('backup.fileHeading', { date: isoDate(date) })];
  for (const { slot, code } of codes) lines.push(t('backup.fileLine', { n: slot, code }));
  return `${lines.join('\n')}\n`;
}

/**
 * The codes in a backup file, by slot. A file holding a bare code (one saved
 * by hand) comes back as one code with no slot.
 */
export function readBackupText(text: string): { slot: SlotNo | null; code: string }[] {
  const found: { slot: SlotNo | null; code: string }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const at = findCode(line)?.at ?? -1;
    if (at < 0) continue;
    const label = /(\d)\s*:\s*$/.exec(line.slice(0, at));
    const slot = label ? Number(label[1]) : null;
    found.push({ slot: isSlotNo(slot) ? slot : null, code: line.slice(at).trim() });
  }
  return found;
}

export type FileResult = 'shared' | 'downloaded' | 'cancelled' | 'failed';

/**
 * Hands the player a text file: the share sheet first (on iPhone it offers
 * "Save to Files" and works in a Home Screen app), else a download.
 */
export function saveBackupFile(text: string, name: string): Promise<FileResult> {
  return handOverFile(new Blob([text], { type: 'text/plain' }), name);
}

/**
 * Hands the player any file (a backup, the well report's picture): the share
 * sheet first, else a download. Nothing leaves the phone unless the player
 * picks somewhere to send it.
 */
export async function handOverFile(blob: Blob, name: string): Promise<FileResult> {
  try {
    const file = new File([blob], name, { type: blob.type });
    if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return 'shared';
      } catch (err) {
        // The player closed the share sheet: not saved, nothing to report.
        if ((err as { name?: string })?.name === 'AbortError') return 'cancelled';
        // Anything else (not allowed here): try a download.
      }
    }
  } catch {
    // No File or share support: try a download.
  }
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.append(a);
    a.click();
    a.remove();
    // Give the browser a moment to start the download before letting go.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return 'downloaded';
  } catch {
    return 'failed';
  }
}

/** A chosen backup file's text. Throws a player-safe message for a file far too big to be a backup. */
export async function readBackupFile(file: File): Promise<string> {
  // Codes are plain ASCII, so bytes are characters; three slots and their labels fit well inside this.
  if (file.size > saveTuning.maxCodeChars * 3 + 1024) throw new Error(t('backup.fileTooBig'));
  return file.text();
}
