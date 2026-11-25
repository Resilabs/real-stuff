import { describe, expect, it } from 'vitest';
import { DEFAULT_PRO, REVIEW, classifierActive, normalizePro, reviewSample, serviceBase, servicePath, type ProState } from '../../src/shared/pro';
import { DEFAULT_SETTINGS, type Settings } from '../../src/shared/settings';

const pro = (patch: Partial<ProState> = {}): ProState => ({ ...DEFAULT_PRO, ...patch });
const switchedOn: Settings = { ...DEFAULT_SETTINGS, features: { classifier: true } };

describe('pro state', () => {
  it('starts on the free plan with nothing saved', () => {
    for (const raw of [undefined, null, 'x', 7, {}]) expect(normalizePro(raw)).toEqual(DEFAULT_PRO);
  });

  it('trims what was typed and accepts only the two plans', () => {
    const state = normalizePro({ key: '  abc  ', service: ' https://svc.example ', plan: 'enterprise', checkedAt: 'soon', note: 9 });
    expect(state).toEqual({ key: 'abc', service: 'https://svc.example', plan: 'free', checkedAt: 0, note: '' });
    expect(normalizePro({ plan: 'pro', checkedAt: 5 })).toMatchObject({ plan: 'pro', checkedAt: 5 });
  });
});

describe('service address', () => {
  it.each([
    ['https://svc.example', 'https://svc.example'],
    ['https://svc.example/', 'https://svc.example'],
    ['https://svc.example/api//', 'https://svc.example/api'],
    ['http://localhost:8787', 'http://localhost:8787'],
    ['http://127.0.0.1:8787/', 'http://127.0.0.1:8787'],
  ])('%s is accepted', (service, base) => {
    expect(serviceBase(pro({ service }))).toBe(base);
  });

  it.each(['', 'svc.example', 'http://svc.example', 'ftp://svc.example', 'https://user:secret@svc.example', 'javascript:alert(1)'])(
    '%j is refused',
    (service) => {
      expect(serviceBase(pro({ service }))).toBeNull();
    },
  );

  it('builds the two endpoints', () => {
    expect(servicePath('https://svc.example/api', 'classify')).toBe('https://svc.example/api/v1/classify');
    expect(servicePath('https://svc.example', 'licence')).toBe('https://svc.example/v1/licence');
  });
});

describe('classifierActive', () => {
  const ready = pro({ key: 'k', service: 'https://svc.example', plan: 'pro' });

  it('needs the switch, a Pro plan, a key and a service', () => {
    expect(classifierActive(switchedOn, ready)).toBe(true);
    expect(classifierActive(DEFAULT_SETTINGS, ready)).toBe(false);
    expect(classifierActive(switchedOn, { ...ready, plan: 'free' })).toBe(false);
    expect(classifierActive(switchedOn, { ...ready, key: '' })).toBe(false);
    expect(classifierActive(switchedOn, { ...ready, service: 'http://svc.example' })).toBe(false);
  });

  it('is off for everyone by default', () => {
    expect(classifierActive(DEFAULT_SETTINGS, DEFAULT_PRO)).toBe(false);
  });
});

describe('reviewSample', () => {
  it('refuses text that is too short to judge', () => {
    expect(reviewSample('A short post.')).toBe('');
    expect(reviewSample('word '.repeat(60))).toBe(''); // 299 characters once trimmed
  });

  it('collapses whitespace and cuts long text at a word', () => {
    const sample = reviewSample(`  first\n\n second ${'lorem ipsum '.repeat(400)}`);
    expect(sample.startsWith('first second lorem')).toBe(true);
    expect(sample.length).toBeLessThanOrEqual(REVIEW.maxChars);
    expect(sample.endsWith('lorem') || sample.endsWith('ipsum')).toBe(true);
  });

  it('passes text of an acceptable length through whole', () => {
    const text = 'word '.repeat(100).trim();
    expect(reviewSample(text)).toBe(text);
  });
});
