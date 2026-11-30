import { describe, expect, it } from 'vitest';
import { LIMITS, normalizeLists, normalizeSchedule, normalizeSettings } from '../../src/shared/settings';
import { KEEP_DAYS, addToStats, dayKey, emptyStats, normalizeStats, snapshot } from '../../src/shared/stats';
import { namesIn } from '../../src/sites/music';

describe('settings', () => {
  it('fills in defaults for missing or broken input', () => {
    for (const raw of [undefined, null, 'x', 42, {}]) {
      const s = normalizeSettings(raw);
      expect(s).toMatchObject({ enabled: true, keywordMode: 'balanced', placeholders: true, features: {} });
      expect(s.schedule).toHaveLength(7);
    }
  });

  it('keeps only known feature keys with boolean values', () => {
    const s = normalizeSettings({ features: { youtube: false, bogus: true, search: 'yes' } });
    expect(s.features).toEqual({ youtube: false });
  });

  it('repairs schedules', () => {
    const schedule = normalizeSchedule([{ on: false, start: 600, end: 300 }, null, { start: -5, end: 99999 }]);
    expect(schedule[0]).toEqual({ on: false, start: 600, end: 660 });
    expect(schedule[1]).toEqual({ on: true, start: 0, end: 1440 });
    expect(schedule[2]).toEqual({ on: true, start: 0, end: 1440 });
  });

  it('trims, dedupes and caps user lists', () => {
    const many = Array.from({ length: 40 }, (_, i) => `word${i}`);
    const lists = normalizeLists({ keywords: [' Crypto ', 'crypto', '', 7, 'x'.repeat(50), ...many], ytBlocked: 'nope' });
    expect(lists.keywords[0]).toBe('Crypto');
    expect(lists.keywords[1]).toHaveLength(LIMITS.keywordLength);
    expect(lists.keywords).toHaveLength(LIMITS.keywords);
    expect(lists.ytBlocked).toEqual([]);
  });

  it('keeps allow-phrases and own rules within their limits', () => {
    const lists = normalizeLists({ allowPhrases: [' Claude Monet ', 'claude monet', 9], myRules: 'x'.repeat(LIMITS.myRulesLength + 50) });
    expect(lists.allowPhrases).toEqual(['Claude Monet']);
    expect(lists.myRules).toHaveLength(LIMITS.myRulesLength);
    expect(normalizeLists({ myRules: 42 }).myRules).toBe('');
  });

  it('accepts only the two keyword modes', () => {
    expect(normalizeSettings({ keywordMode: 'strict' }).keywordMode).toBe('strict');
    expect(normalizeSettings({ keywordMode: 'loose' }).keywordMode).toBe('balanced');
    expect(normalizeSettings({ placeholders: false }).placeholders).toBe(false);
  });
});

describe('stats', () => {
  it('counts per day, platform and kind', () => {
    const stats = emptyStats(0);
    const wed = new Date(2026, 10, 25, 12, 0);
    addToStats(stats, { platform: 'YouTube', kind: 'video', n: 3 }, wed);
    addToStats(stats, { platform: 'X', kind: 'post', n: 2 }, wed);
    expect(stats.total).toBe(5);
    expect(stats.days[dayKey(wed)]).toBe(5);
    expect(stats.byPlatform).toEqual({ YouTube: 3, X: 2 });
    expect(stats.byKind).toEqual({ video: 3, post: 2 });
  });

  it('reports today, this ISO week and this calendar month', () => {
    const stats = emptyStats(0);
    addToStats(stats, { platform: 'A', kind: 'post', n: 1 }, new Date(2026, 10, 1, 9, 0)); // Sunday 1 Nov
    addToStats(stats, { platform: 'A', kind: 'post', n: 10 }, new Date(2026, 10, 22, 9, 0)); // Sunday, previous week
    addToStats(stats, { platform: 'A', kind: 'post', n: 100 }, new Date(2026, 10, 23, 9, 0)); // Monday, this week
    addToStats(stats, { platform: 'A', kind: 'post', n: 1000 }, new Date(2026, 9, 31, 9, 0)); // October
    const now = new Date(2026, 10, 25, 12, 0);
    addToStats(stats, { platform: 'A', kind: 'post', n: 5 }, now);
    const snap = snapshot(stats, now);
    expect(snap.today).toBe(5);
    expect(snap.week).toBe(105);
    expect(snap.month).toBe(116);
    expect(snap.total).toBe(1116);
  });

  it('bounds its own size', () => {
    const stats = emptyStats(0);
    for (let day = 0; day < 120; day++) {
      addToStats(stats, { platform: 'A', kind: 'post', n: 1 }, new Date(2026, 0, 1 + day, 12, 0));
    }
    expect(Object.keys(stats.days).length).toBeLessThanOrEqual(KEEP_DAYS);
    expect(stats.total).toBe(120);
  });

  it('keeps counts only, and drops the list of recent sites that older versions stored', () => {
    const stats = normalizeStats({ total: 3, recent: [{ host: 'example.org', at: 1, platform: 'Other sites', kind: 'item', n: 3 }] });
    expect(stats).not.toHaveProperty('recent');
    addToStats(stats, { platform: 'Other sites', kind: 'item', n: 1 }, new Date(2026, 0, 1));
    expect(JSON.stringify(stats)).not.toContain('example.org');
    expect(stats.total).toBe(4);
  });

  it('survives broken stored data', () => {
    expect(normalizeStats('garbage').total).toBe(0);
    expect(normalizeStats({ total: -4, days: null }).total).toBe(0);
  });
});

describe('artist names in bylines', () => {
  it('splits on the usual separators and keeps the whole string too', () => {
    expect(namesIn('Aria Vale, DJ Null & The Echoes • Album • 2024')).toEqual(
      expect.arrayContaining(['aria vale', 'dj null', 'the echoes', 'album']),
    );
    expect(namesIn('Simon & Garfunkel')).toEqual(expect.arrayContaining(['simon & garfunkel', 'simon', 'garfunkel']));
  });

  it('drops counters and years', () => {
    expect(namesIn('2024')).toEqual([]);
    expect(namesIn('1.2M views')).toEqual([]);
    expect(namesIn('3:45')).toEqual([]);
  });
});
