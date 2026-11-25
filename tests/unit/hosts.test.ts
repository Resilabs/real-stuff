import { describe, expect, it } from 'vitest';
import { classifyHost, isAiToolHost, isExcludedHost, isNewsSite, normalizeHost } from '../../src/shared/hosts';

describe('classifyHost', () => {
  it.each([
    ['www.google.com', 'google'],
    ['www.google.co.uk', 'google'],
    ['google.de', 'google'],
    ['mail.google.com', 'gmail'],
    ['docs.google.com', 'gworkspace'],
    ['drive.google.com', 'gworkspace'],
    ['www.bing.com', 'bing'],
    ['duckduckgo.com', 'altsearch'],
    ['search.brave.com', 'altsearch'],
    ['www.ecosia.org', 'altsearch'],
    ['search.yahoo.com', 'altsearch'],
    ['www.youtube.com', 'youtube'],
    ['m.youtube.com', 'youtube'],
    ['music.youtube.com', 'ytmusic'],
    ['www.tiktok.com', 'tiktok'],
    ['x.com', 'x'],
    ['twitter.com', 'x'],
    ['www.instagram.com', 'instagram'],
    ['www.facebook.com', 'facebook'],
    ['www.threads.com', 'threads'],
    ['old.reddit.com', 'reddit'],
    ['de.pinterest.com', 'pinterest'],
    ['www.pinterest.co.uk', 'pinterest'],
    ['www.linkedin.com', 'linkedin'],
    ['open.spotify.com', 'spotify'],
    ['soundcloud.com', 'soundcloud'],
    ['music.apple.com', 'applemusic'],
    ['www.imdb.com', 'imdb'],
    ['www.amazon.com', 'amazon'],
    ['www.amazon.co.jp', 'amazon'],
    ['www.ebay.de', 'ebay'],
    ['outlook.live.com', 'microsoft365'],
    ['contoso.sharepoint.com', 'microsoft365'],
    ['acrobat.adobe.com', 'pdf'],
    ['www.ilovepdf.com', 'pdf'],
    ['example.org', 'generic'],
  ])('%s -> %s', (host, site) => {
    expect(classifyHost(host).site).toBe(site);
  });

  it('does not mistake look-alike hosts for the brand', () => {
    expect(classifyHost('aws.amazon.com').site).not.toBe('amazon');
    expect(classifyHost('notgoogle.example.com').site).toBe('generic');
    expect(classifyHost('max.com').site).toBe('generic'); // ends in "x.com" but is not X
    expect(classifyHost('netflix.com').site).toBe('generic');
    expect(classifyHost('copilot.microsoft.com').site).not.toBe('microsoft365');
  });
});

describe('exclusions', () => {
  it('excludes AI products and work tools', () => {
    expect(isExcludedHost('chatgpt.com')).toBe(true);
    expect(isExcludedHost('www.claude.ai')).toBe(true);
    expect(isExcludedHost('docs.github.com')).toBe(true);
    expect(isAiToolHost('gemini.google.com')).toBe(true);
    expect(isAiToolHost('github.com')).toBe(false);
  });

  it('excludes government hosts by suffix', () => {
    expect(isExcludedHost('www.irs.gov')).toBe(true);
    expect(isExcludedHost('www.gov.uk')).toBe(true);
  });

  it('excludes AI paths on ordinary hosts', () => {
    expect(isExcludedHost('www.bing.com', '/chat')).toBe(true);
    expect(isExcludedHost('www.bing.com', '/search')).toBe(false);
  });

  it('leaves ordinary sites alone', () => {
    expect(isExcludedHost('example.org')).toBe(false);
    expect(isExcludedHost('news.ycombinator.com')).toBe(false);
  });
});

describe('news sites', () => {
  it('matches hosts and subdomains', () => {
    expect(isNewsSite('www.bbc.co.uk')).toBe(true);
    expect(isNewsSite('edition.cnn.com')).toBe(true);
    expect(isNewsSite('example.org')).toBe(false);
  });
});

it('normalizeHost strips www and case', () => {
  expect(normalizeHost('WWW.Example.COM')).toBe('example.com');
});
