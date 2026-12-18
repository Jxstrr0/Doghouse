// Cloud backup (src/game/save/cloud.ts): the copy's shape, cloud codes, and
// what goes over the wire.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLOUD_KEY,
  CLOUD_URL,
  Cloud,
  cleanCloudCode,
  cloudCopy,
  newCloudCode,
  readCloudCopy,
  readCloudState,
  showCloudCode,
} from '../../src/game/save/cloud';

describe('the cloud copy', () => {
  it('round-trips every slot and only uses letters the Worker accepts', () => {
    const codes = [
      { slot: 1 as const, code: 'FLR1:abc-_09.abcdefg' },
      { slot: 3 as const, code: 'FLR1:xyz.1234567' },
    ];
    const copy = cloudCopy(codes);
    expect(copy.startsWith('FLR1:')).toBe(true);
    expect(/^[A-Za-z0-9+/=_.:$-]+$/.test(copy)).toBe(true); // the saves Worker's BACKUP_CHARS
    expect(readCloudCopy(copy)).toEqual(codes);
  });

  it('ignores anything that is not a slot code', () => {
    expect(readCloudCopy('DOG1:a.b$9$junk$1$DOG1:c.d$2$DOG1:e.f$2')).toEqual([{ slot: 2, code: 'DOG1:c.d' }]);
    expect(readCloudCopy('')).toEqual([]);
  });

  it('reads a copy made while the game was called Doghouse, old and new codes mixed', () => {
    expect(readCloudCopy('DOG1:a.b$1$FLR1:c.d$3')).toEqual([
      { slot: 1, code: 'DOG1:a.b' },
      { slot: 3, code: 'FLR1:c.d' },
    ]);
  });
});

describe('cloud codes', () => {
  it('are 16 unmistakable letters and numbers, shown in fours', () => {
    const code = newCloudCode();
    expect(code).toMatch(/^[2-9A-HJ-NP-Z]{16}$/);
    expect(cleanCloudCode(showCloudCode(code).toLowerCase())).toBe(code);
    expect(cleanCloudCode('K7QF-2MXP-9WCD-HT4')).toBeNull();
    expect(cleanCloudCode({ toString: () => 'x' })).toBeNull();
  });

  it('read back as off when the stored settings are odd', () => {
    expect(readCloudState('{nope')).toEqual({ code: null, on: false, last: 0, fp: '' });
    expect(readCloudState('[1]').on).toBe(false);
  });
});

describe('sending', () => {
  const stored = new Map<string, string>();
  beforeEach(() => {
    stored.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, v: string) => void stored.set(k, v),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('sends nothing while off, then the copy under a new code, never the code in the body', async () => {
    const fetch = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const cloud = new Cloud({ copy: async () => 'DOG1:a.b$1', busy: () => false });
    cloud.soon();
    await cloud.send(false);
    expect(fetch).not.toHaveBeenCalled();
    cloud.setOn(true);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    const code = cloud.state.code as string;
    expect(url).toBe(CLOUD_URL + code);
    expect(init.method).toBe('PUT');
    expect(init.credentials).toBe('omit');
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['code', 'savedAt']);
    expect(body.code).toBe('DOG1:a.b$1');
    expect(String(init.body)).not.toContain(code);
    await vi.waitFor(() => expect(JSON.parse(stored.get(CLOUD_KEY) as string).last).toBeGreaterThan(0));
    // The same copy again is not sent.
    cloud.soon();
    await cloud.send(false);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('waits while the tour runs', async () => {
    const fetch = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    let running = true;
    const cloud = new Cloud({ copy: async () => 'DOG1:a.b$1', busy: () => running });
    stored.set(CLOUD_KEY, JSON.stringify({ on: true }));
    cloud.soon();
    await cloud.send(false);
    expect(fetch).not.toHaveBeenCalled();
    running = false;
    await cloud.send(false);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('finds a copy by typed code and says why when it cannot', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 'DOG1:a.b$2', savedAt: 5 }), { status: 200 })));
    const cloud = new Cloud({ copy: async () => null, busy: () => false });
    expect(await cloud.find('k7qf 2mxp 9wcd ht4r')).toEqual({ ok: true, copy: 'DOG1:a.b$2', savedAt: 5 });
    expect((await cloud.find('short')).ok).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
    expect(await cloud.find('K7QF2MXP9WCDHT4R')).toMatchObject({ ok: false });
  });
});
