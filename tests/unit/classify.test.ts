import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CLASSIFY_LIMITS, checkLicence, classifyTexts, digest, resetClassifier } from '../../src/background/classify';
import { PRO_STORAGE_KEY, loadPro, type ProState } from '../../src/shared/pro';
import { DEFAULT_SETTINGS, STORAGE_KEYS } from '../../src/shared/settings';
import { installChrome } from '../helpers/env';

const long = (word: string): string => `${word} `.repeat(100).trim();
const READY: Partial<ProState> = { key: 'secret-key', service: 'https://svc.example', plan: 'pro' };

let fetchMock: ReturnType<typeof vi.fn>;

/** A service that rates text containing "robot" as AI. */
function service(): void {
  fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
    if (!init?.body) return Response.json({ plan: 'pro', until: '2027-01-31T00:00:00Z' });
    const { items } = JSON.parse(String(init.body)) as { items: { id: string; text: string }[] };
    return Response.json({ results: items.map((item) => ({ id: item.id, ai: item.text.includes('robot') ? 0.97 : 0.03 })) });
  });
}

async function setUp(pro: Partial<ProState> = READY, switchOn = true): Promise<void> {
  await chrome.storage.sync.set({ [STORAGE_KEYS.settings]: { ...DEFAULT_SETTINGS, features: { classifier: switchOn } } });
  await chrome.storage.local.set({ [PRO_STORAGE_KEY]: pro });
}

beforeEach(() => {
  installChrome();
  resetClassifier();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  service();
});

describe('classifyTexts', () => {
  it('sends nothing on the free plan, or with the switch off', async () => {
    await setUp({ ...READY, plan: 'free' });
    expect(await classifyTexts([long('robot')])).toEqual([null]);
    await setUp(READY, false);
    expect(await classifyTexts([long('robot')])).toEqual([null]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('asks once per distinct text and answers in order', async () => {
    await setUp();
    const scores = await classifyTexts([long('robot'), 'too short', long('garden'), long('robot')]);
    expect(scores).toEqual([0.97, null, 0.03, 0.97]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://svc.example/v1/classify');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer secret-key');
    expect(init.credentials).toBe('omit');
    const body = JSON.parse(String(init.body)) as { v: number; items: { id: string; kind: string; text: string }[] };
    expect(body.v).toBe(1);
    expect(body.items).toHaveLength(2);
    expect(body.items[0]).toEqual({ id: await digest(long('robot')), kind: 'text', text: long('robot') });
  });

  it('remembers scores, keeping only hashes', async () => {
    await setUp();
    await classifyTexts([long('robot')]);
    expect(await classifyTexts([long('robot')])).toEqual([0.97]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('splits large batches', async () => {
    await setUp();
    const texts = Array.from({ length: CLASSIFY_LIMITS.batch + 3 }, (_, i) => long(`garden${i}`));
    expect(await classifyTexts(texts)).toEqual(texts.map(() => 0.03));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('drops to the free plan when the service refuses the key', async () => {
    await setUp();
    fetchMock.mockResolvedValue(new Response('{}', { status: 401 }));
    expect(await classifyTexts([long('robot')])).toEqual([null]);
    expect(await loadPro()).toMatchObject({ plan: 'free', note: 'The service did not accept this key.' });
    expect(await classifyTexts([long('garden')])).toEqual([null]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('pauses after the service fails, and hides nothing meanwhile', async () => {
    await setUp();
    fetchMock.mockResolvedValueOnce(new Response('busy', { status: 503 }));
    expect(await classifyTexts([long('robot')])).toEqual([null]);
    expect(await classifyTexts([long('robot two')])).toEqual([null]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await loadPro()).toMatchObject({ plan: 'pro' });
  });

  it('treats a network error as no verdict', async () => {
    await setUp();
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    expect(await classifyTexts([long('robot')])).toEqual([null]);
  });

  it('stops at the daily limit', async () => {
    await setUp();
    const day = new Date();
    const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    await chrome.storage.local.set({ 'classifier:budget': { day: key, used: CLASSIFY_LIMITS.perDay } });
    expect(await classifyTexts([long('robot')])).toEqual([null]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('ignores scores that are not numbers and clamps the rest', async () => {
    await setUp();
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      const { items } = JSON.parse(String(init?.body)) as { items: { id: string }[] };
      return Response.json({ results: [{ id: items[0]?.id, ai: 'high' }, { id: items[1]?.id, ai: 7 }, { id: 'someone-else', ai: 1 }] });
    });
    expect(await classifyTexts([long('robot'), long('garden')])).toEqual([null, 1]);
  });
});

describe('checkLicence', () => {
  it('confirms a good key', async () => {
    await setUp({ ...READY, plan: 'free' });
    const state = await checkLicence();
    expect(state).toMatchObject({ plan: 'pro', note: 'Pro is active. Paid until 2027-01-31.' });
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://svc.example/v1/licence');
    expect((await loadPro()).plan).toBe('pro');
  });

  it('goes back to free when the key is refused or has no plan', async () => {
    await setUp();
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 403 }));
    expect(await checkLicence()).toMatchObject({ plan: 'free', note: 'The service did not accept this key.' });
    await setUp();
    fetchMock.mockResolvedValueOnce(Response.json({ plan: 'free' }));
    expect(await checkLicence()).toMatchObject({ plan: 'free', note: 'This key has no active Pro plan.' });
  });

  it('leaves the plan alone when the service is down', async () => {
    await setUp();
    fetchMock.mockResolvedValueOnce(new Response('oops', { status: 500 }));
    expect((await checkLicence()).plan).toBe('pro');
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    expect((await checkLicence()).plan).toBe('pro');
  });

  it('sends nothing without a key or without a usable address', async () => {
    await setUp({ key: '', service: 'https://svc.example', plan: 'pro' });
    expect(await checkLicence()).toMatchObject({ plan: 'free', note: '' });
    await setUp({ key: 'k', service: 'http://not-https.example', plan: 'pro' });
    expect((await checkLicence()).plan).toBe('free');
    await setUp({ key: 'k', service: '', plan: 'pro' });
    expect(await checkLicence()).toMatchObject({ plan: 'free', note: 'This release has no classifier service yet.' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
