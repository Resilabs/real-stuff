import { describe, expect, it } from 'vitest';
import { addToIndex, emptyIndex, parseLine, rulesForHost } from '../../src/shared/cosmetic-syntax';

function parsed(line: string) {
  const result = parseLine(line);
  if (!result.ok) throw new Error(`expected "${line}" to parse, got ${result.reason}`);
  return result.line;
}

describe('parseLine', () => {
  it('parses plain hiding rules with domains', () => {
    const line = parsed('example.com,~shop.example.com,google.*##.ai-box');
    expect(line.include).toEqual(['example.com', 'google.*']);
    expect(line.exclude).toEqual(['shop.example.com']);
    expect(line.rule.s).toBe('.ai-box');
  });

  it('parses generic rules', () => {
    expect(parsed('##div.ai-chat').include).toEqual([]);
  });

  it('parses has-text and upward', () => {
    const rule = parsed('duckduckgo.com#?#li span:has-text(/^Duck\\.ai$/):upward(li)').rule;
    expect(rule.s).toBe('li span');
    expect(rule.t).toBe('^Duck\\.ai$');
    expect(rule.tr).toBe(1);
    expect(rule.u).toBe('li');
    const plain = parsed('bing.com#?#.item:has-text(AI Generated)').rule;
    expect(plain.t).toBe('ai generated');
    expect(plain.tr).toBeUndefined();
  });

  it('parses actions', () => {
    expect(parsed('example.com##.x:style(opacity: 0 !important)').rule).toMatchObject({ a: 'style', v: 'opacity: 0 !important' });
    expect(parsed('example.com##.x:remove()').rule).toMatchObject({ a: 'remove' });
    expect(parsed('example.com##a:remove-attr(data-ai)').rule).toMatchObject({ a: 'rmattr', v: 'data-ai' });
    expect(parsed('example.com##a:remove-class(ai)').rule).toMatchObject({ a: 'rmclass', v: 'ai' });
  });

  it('parses a leading matches-path', () => {
    const rule = parsed('example.com##:matches-path(/search) .ai-answer').rule;
    expect(rule.p).toBe('/search');
    expect(rule.s).toBe('.ai-answer');
  });

  it.each([
    ['! a comment', 'comment'],
    ['', 'comment'],
    ['||ads.example.com^', 'network'],
    ['example.com##+js(set-constant, ai, false)', 'scriptlet'],
    ['example.com#@#.ai-box', 'exception'],
    ['example.com##^script:has-text(ai)', 'html'],
    ['example.com##.a:has-text(x):has(.b)', 'procedural'],
    ['example.com##div:matches-attr(class="/ai/")', 'procedural'],
  ])('skips %j as %s', (line, reason) => {
    expect(parseLine(line)).toEqual({ ok: false, reason });
  });
});

describe('rulesForHost', () => {
  const index = emptyIndex();
  addToIndex(index, parsed('example.com,~shop.example.com##.a'), 0);
  addToIndex(index, parsed('google.*##.b'), 1);
  addToIndex(index, parsed('##.generic'), 2);
  addToIndex(index, parsed('www.google.*##.c'), 0);
  const selectors = (host: string, generic = false) => rulesForHost(index, host, generic).map((r) => r.s);

  it('matches a domain and its subdomains', () => {
    expect(selectors('example.com')).toEqual(['.a']);
    expect(selectors('blog.example.com')).toEqual(['.a']);
    expect(selectors('notexample.com')).toEqual([]);
  });

  it('honours negated domains', () => {
    expect(selectors('shop.example.com')).toEqual([]);
  });

  it('matches entities across public suffixes', () => {
    expect(selectors('www.google.com')).toEqual(['.b', '.c']);
    expect(selectors('www.google.co.uk')).toEqual(['.b', '.c']);
    expect(selectors('maps.google.de')).toEqual(['.b']);
    expect(selectors('google.example.com')).toEqual(['.a']); // a subdomain of example.com, not Google
    expect(selectors('google.evil.co')).toEqual([]);
  });

  it('adds generic rules only on request', () => {
    expect(selectors('example.org')).toEqual([]);
    expect(selectors('example.org', true)).toEqual(['.generic']);
  });

  it('keeps the source of each rule', () => {
    expect(rulesForHost(index, 'www.google.com', true).map((r) => r.src)).toEqual([1, 2, 0]);
  });
});
