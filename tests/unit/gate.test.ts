import { describe, expect, it } from 'vitest';
import { effectiveEnabled, evaluateGate, hasFeature, inScheduleWindow, searchQueryOf, type GateInput } from '../../src/shared/gate';
import { DEFAULT_SETTINGS, allDaySchedule, type Settings } from '../../src/shared/settings';

const settings = (patch: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, ...patch });
const noon = new Date(2026, 10, 25, 12, 0); // a Wednesday
const input = (patch: Partial<GateInput>): GateInput => ({
  settings: settings(),
  host: 'www.youtube.com',
  path: '/',
  siteOff: false,
  pageOff: false,
  override: null,
  now: noon,
  ...patch,
});

describe('features and plans', () => {
  it('gives free features to everyone and pro features only to pro', () => {
    expect(hasFeature(settings(), 'search')).toBe(true);
    expect(hasFeature(settings({ features: { shopping: true } }), 'shopping')).toBe(false);
    expect(hasFeature(settings({ plan: 'pro', features: { shopping: true } }), 'shopping')).toBe(true);
    expect(hasFeature(settings({ plan: 'pro' }), 'shopping')).toBe(false); // pro features start switched off
  });
});

describe('schedule', () => {
  const workHours = allDaySchedule().map(() => ({ on: true, start: 9 * 60, end: 17 * 60 }));
  const scheduled = settings({ plan: 'pro', features: { schedule: true }, schedule: workHours });

  it('is active only inside the window', () => {
    expect(inScheduleWindow(workHours, new Date(2026, 10, 25, 8, 59))).toBe(false);
    expect(inScheduleWindow(workHours, new Date(2026, 10, 25, 9, 0))).toBe(true);
    expect(inScheduleWindow(workHours, new Date(2026, 10, 25, 16, 59))).toBe(true);
    expect(inScheduleWindow(workHours, new Date(2026, 10, 25, 17, 0))).toBe(false);
  });

  it('skips days that are switched off', () => {
    const weekdays = workHours.map((d, i) => ({ ...d, on: i !== 0 && i !== 6 }));
    expect(inScheduleWindow(weekdays, new Date(2026, 10, 28, 12, 0))).toBe(false); // Saturday
    expect(inScheduleWindow(weekdays, new Date(2026, 10, 27, 12, 0))).toBe(true); // Friday
  });

  it('is ignored without the schedule feature', () => {
    expect(effectiveEnabled(settings({ schedule: workHours }), null, new Date(2026, 10, 25, 22, 0))).toBe(true);
  });

  it('lets a manual flip win until the schedule agrees with it', () => {
    const evening = new Date(2026, 10, 25, 22, 0);
    expect(effectiveEnabled(scheduled, null, evening)).toBe(false);
    expect(effectiveEnabled(scheduled, { state: true, setAt: 0 }, evening)).toBe(true);
    // Next morning the schedule is on as well, so the override no longer matters.
    expect(effectiveEnabled(scheduled, { state: true, setAt: 0 }, noon)).toBe(true);
    // Switched off by hand during work hours.
    expect(effectiveEnabled(scheduled, { state: false, setAt: 0 }, noon)).toBe(false);
  });
});

describe('gate', () => {
  it('is active on a covered site with defaults', () => {
    expect(evaluateGate(input({}))).toMatchObject({ active: true, reason: null });
  });

  it.each([
    [{ settings: settings({ enabled: false }) }, 'disabled'],
    [{ siteOff: true }, 'site-off'],
    [{ pageOff: true }, 'page-off'],
    [{ host: 'chatgpt.com' }, 'excluded-host'],
    [{ host: 'copilot.microsoft.com', settings: settings({ plan: 'pro', features: { microsoft365: true } }) }, 'excluded-host'],
    [{ host: 'www.bing.com', path: '/chat' }, 'excluded-host'],
    [{ host: 'www.nytimes.com' }, 'news-site'],
    [{ host: 'www.linkedin.com' }, 'plan'],
    [{ host: 'www.amazon.co.uk' }, 'plan'],
    [{ settings: settings({ features: { youtube: false } }) }, 'feature-off'],
    [{ host: 'www.amazon.de', settings: settings({ plan: 'pro' }) }, 'feature-off'],
  ] as [Partial<GateInput>, string][])('%j is off because %s', (patch, reason) => {
    expect(evaluateGate(input(patch))).toMatchObject({ active: false, reason });
  });

  it('runs on news sites and shops once the pro feature is on', () => {
    const pro = settings({ plan: 'pro', features: { news: true, shopping: true } });
    expect(evaluateGate(input({ host: 'www.nytimes.com', settings: pro })).active).toBe(true);
    expect(evaluateGate(input({ host: 'www.amazon.co.uk', settings: pro })).active).toBe(true);
  });

  it('reports the schedule as the reason outside scheduled hours', () => {
    const scheduled = settings({
      plan: 'pro',
      features: { schedule: true },
      schedule: allDaySchedule().map(() => ({ on: true, start: 0, end: 60 })),
    });
    expect(evaluateGate(input({ settings: scheduled }))).toMatchObject({ active: false, reason: 'schedule' });
  });
});

describe('searchQueryOf', () => {
  it.each([
    ['https://www.google.com/search?q=AI+art', 'ai art'],
    ['https://www.youtube.com/results?search_query=chatgpt', 'chatgpt'],
    ['https://www.reddit.com/search/?q=llm&type=posts', 'llm'],
    ['https://www.instagram.com/explore/tags/aiart/', 'aiart'],
    ['https://x.com/hashtag/OpenAI', 'openai'],
    ['https://example.com/blog/post', ''],
    ['not a url', ''],
  ])('%s -> %j', (url, expected) => {
    expect(searchQueryOf(url)).toBe(expected);
  });
});
