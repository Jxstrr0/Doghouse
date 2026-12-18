// Save safety: backup files that round-trip every slot, the quiet reminder,
// and asking the browser to keep storage once (never crashing without it).

import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeSaveCode, encodeSaveCode } from '../../src/game/save/code';
import {
  backupAgeText,
  backupFileName,
  backupReminderDue,
  backupText,
  hasProgress,
  keepStorage,
  lastBackupAt,
  markBackedUp,
  readBackupText,
  storageKept,
} from '../../src/game/save/safety';
import { newTour, toSave } from '../../src/game/session';
import saveTuning from '../../src/data/tuning/save.json';

const DAY = 24 * 60 * 60 * 1000;

afterEach(() => vi.unstubAllGlobals());

function fakeStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
    key: (i) => [...data.keys()][i] ?? null,
  };
}

describe('backup files', () => {
  it('are named flarestack-backup-YYYY-MM-DD.txt in the local date', () => {
    expect(backupFileName(new Date(2026, 11, 7))).toBe('flarestack-backup-2026-12-07.txt');
  });

  it('hold every slot and read back to the same tours', () => {
    const a = encodeSaveCode(toSave(newTour()));
    const b = encodeSaveCode(toSave(newTour({ ...newTour().settings, well: 'practice' })));
    const text = backupText(
      [
        { slot: 1, code: a },
        { slot: 3, code: b },
      ],
      new Date(2026, 11, 17),
    );
    expect(text.split('\n')[0]).toContain('2026-12-17');
    const found = readBackupText(text);
    expect(found.map((f) => f.slot)).toEqual([1, 3]);
    expect(decodeSaveCode(found[1]!.code).tour.wellId).toBe('practice');
  });

  it('read a bare code (a file saved by hand) as one code with no slot', () => {
    const code = encodeSaveCode(toSave(newTour()));
    expect(readBackupText(`my tour\r\n${code}\r\n`)).toEqual([{ slot: null, code }]);
    expect(readBackupText('nothing here')).toEqual([]);
  });
});

describe('the backup reminder', () => {
  const now = 100 * DAY;
  it('waits for real progress', () => {
    expect(hasProgress(saveTuning.progressSeconds - 1)).toBe(false);
    expect(hasProgress(saveTuning.progressSeconds)).toBe(true);
    expect(backupReminderDue(false, null, now)).toBe(false);
  });
  it(`shows with no backup, or none for ${saveTuning.backupReminderDays} days`, () => {
    expect(backupReminderDue(true, null, now)).toBe(true);
    expect(backupReminderDue(true, now - (saveTuning.backupReminderDays - 1) * DAY, now)).toBe(false);
    expect(backupReminderDue(true, now - saveTuning.backupReminderDays * DAY, now)).toBe(true);
  });
  it('says how long ago in words', () => {
    expect(backupAgeText(null, now)).toBe('never');
    expect(backupAgeText(now - 1000, now)).toBe('today');
    expect(backupAgeText(now - DAY - 1000, now)).toBe('yesterday');
    expect(backupAgeText(now - 5 * DAY, now)).toBe('5 days ago');
  });
  it('remembers the last backup under flarestack.* and survives no storage', () => {
    const storage = fakeStorage();
    vi.stubGlobal('localStorage', storage);
    expect(lastBackupAt()).toBeNull();
    markBackedUp(12345);
    expect(lastBackupAt()).toBe(12345);
    expect(storage.key(0)?.startsWith('flarestack.')).toBe(true);
    vi.stubGlobal('localStorage', undefined);
    expect(lastBackupAt()).toBeNull();
    expect(() => markBackedUp(1)).not.toThrow();
  });
});

describe('keeping storage', () => {
  it("can't tell, quietly, where the browser has no storage API", async () => {
    vi.stubGlobal('navigator', {});
    expect(await storageKept()).toBeNull();
    expect(await keepStorage()).toBeNull();
  });

  it('asks the browser once a visit', async () => {
    const persist = vi.fn(() => Promise.resolve(false));
    vi.stubGlobal('navigator', { storage: { persist, persisted: () => Promise.resolve(false) } });
    expect(await keepStorage()).toBe(false);
    expect(await keepStorage()).toBe(false);
    expect(persist).toHaveBeenCalledTimes(1);
  });
});
