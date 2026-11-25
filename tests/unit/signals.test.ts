import { describe, expect, it } from 'vitest';
import { commentsSuggestAi, extractHashtags, findAiHashtag, isAiHashtag, mentionsCalloutPhrase } from '../../src/detect/signals';

describe('hashtags', () => {
  it('extracts tags in lower case', () => {
    expect(extractHashtags('Sunset #AIArt #Travel2024 and #ai-generated')).toEqual(['aiart', 'travel2024', 'ai-generated']);
  });

  it('recognises AI tags, including prefix families', () => {
    expect(isAiHashtag('#AIGenerated')).toBe(true);
    expect(isAiHashtag('aicuteanimals')).toBe(true);
    expect(isAiHashtag('travel')).toBe(false);
    expect(isAiHashtag('aid')).toBe(false);
  });

  it('finds the first AI tag in text', () => {
    expect(findAiHashtag('my trip #travel #aivideo #fun')).toBe('aivideo');
    expect(findAiHashtag('no tags here, just ai talk')).toBeNull();
    expect(findAiHashtag('#paint #maintenance')).toBeNull();
  });
});

describe('comment call-outs', () => {
  const callouts = ['this is AI slop', 'obviously AI generated', 'the AI voice is so annoying', 'nice video'];

  it('fires when enough distinct phrases appear', () => {
    expect(commentsSuggestAi(callouts, 'Top 10 ocean facts')).toBe(true);
  });

  it('needs several different phrases, not one repeated', () => {
    expect(commentsSuggestAi(['ai slop', 'AI slop again', 'more ai slop'], 'Top 10 ocean facts')).toBe(false);
  });

  it('is skipped when the title itself is about the topic', () => {
    expect(commentsSuggestAi(callouts, 'Why AI slop is taking over YouTube')).toBe(false);
  });

  it('only looks at the leading comments', () => {
    const padded = [...Array.from({ length: 25 }, () => 'great video'), ...callouts];
    expect(commentsSuggestAi(padded, 'Top 10 ocean facts')).toBe(false);
  });

  it('matches phrases as whole words', () => {
    expect(mentionsCalloutPhrase('user videoaislopfan said hi')).toBe(false);
    expect(mentionsCalloutPhrase('Pure AI   slop.')).toBe(true);
  });
});
