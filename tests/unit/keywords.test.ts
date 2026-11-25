import { describe, expect, it } from 'vitest';
import { compileAllowPhrases, compileCustomKeywords, judgeText, matchesAiTerms, type TextRules } from '../../src/detect/keywords';

const rules = (patch: Partial<TextRules> = {}): TextRules => ({
  skipBuiltIn: false,
  skipCustom: false,
  custom: null,
  mode: 'strict',
  allow: null,
  ...patch,
});

describe('built-in AI terms', () => {
  it.each([
    'New AI tool released',
    'ai is everywhere',
    'I asked ChatGPT about it',
    'chatgpt-4 vs GPT4',
    'Claude 3.5 writes code',
    'Gemini 2 launch',
    'fine-tuning LLMs at home',
    'stable   diffusion prompts',
    'made with DALL-E',
    'dall e 3 images',
    'check out example.ai today',
    'the A.I. boom',
    'artificial intelligence and society',
    'Resumen de IA',
    'Übersicht mit KI',
    '@grok is this true',
    'OpenAI announces Sora',
    'text-to-image models',
  ])('matches %j', (text) => {
    expect(matchesAiTerms(text)).toBe(true);
  });

  it.each([
    'She said the mail was late',
    'Maintain your bike chain',
    'Hawaii travel guide',
    'Claudette Colbert films',
    'geminids meteor shower',
    'la familia', // lower-case "ia" inside a word
    'via ferrata', // "ia" at the end of a word
    'aikido class on kiwi street',
    'the .aiff audio format',
    'paint, said Aiden',
    '',
  ])('does not match %j', (text) => {
    expect(matchesAiTerms(text)).toBe(false);
  });

  it('in strict mode, counts names that are also ordinary words', () => {
    expect(matchesAiTerms('Claude Monet at the museum')).toBe(true);
    expect(matchesAiTerms('Gemini horoscope')).toBe(true);
    expect(matchesAiTerms('The bard of Avon')).toBe(true);
  });
});

describe('custom keywords', () => {
  const custom = compileCustomKeywords(['prompt engineering', 'NFT', '  ', 'c++']);

  it('matches whole words in any case, with an optional plural', () => {
    expect(custom?.test('Prompt Engineering tips')).toBe(true);
    expect(custom?.test('my nfts are gone')).toBe(true);
    expect(custom?.test('learning C++ today')).toBe(true);
  });

  it('does not match inside other words', () => {
    expect(custom?.test('confetti')).toBe(false);
    expect(custom?.test('nftables firewall')).toBe(false);
  });

  it('returns null for an empty list', () => {
    expect(compileCustomKeywords([])).toBeNull();
    expect(compileCustomKeywords(['', '   '])).toBeNull();
  });
});

describe('judgeText', () => {
  const custom = compileCustomKeywords(['crypto']);

  it('reports which rule matched', () => {
    expect(judgeText('new ai model', rules({ custom }))).toBe('keyword');
    expect(judgeText('crypto prices', rules({ custom }))).toBe('custom-keyword');
    expect(judgeText('gardening tips', rules({ custom }))).toBeNull();
  });

  it('stands down when the user is searching for the term themselves', () => {
    expect(judgeText('new ai model', rules({ skipBuiltIn: true, custom }))).toBeNull();
    expect(judgeText('crypto and ai', rules({ skipBuiltIn: true, custom }))).toBe('custom-keyword');
    expect(judgeText('crypto prices', rules({ skipCustom: true, custom }))).toBeNull();
  });
});

describe('balanced mode', () => {
  it.each([
    'Claude Monet at the museum',
    'Gemini horoscope for today',
    'The bard of Avon',
    'A llama at the petting zoo',
    'Jasper National Park trails',
    'My copilot on the road trip',
    'Sora no Otoshimono season 2 review', // a number that belongs to something else
  ])('leaves %j alone', (text) => {
    expect(matchesAiTerms(text, 'balanced')).toBe(false);
  });

  it.each([
    'Claude 3.5 writes code',
    'Llama-3 benchmarks',
    'Sora 2 is out',
    'Gemini vs Claude: which is better',
    'I asked ChatGPT and Gemini',
    'New AI model released',
    'OpenAI announces Sora',
  ])('still matches %j', (text) => {
    expect(matchesAiTerms(text, 'balanced')).toBe(true);
  });

  it('is what judgeText uses when asked', () => {
    expect(judgeText('Claude Monet at the museum', rules({ mode: 'balanced' }))).toBeNull();
    expect(judgeText('Claude Monet at the museum', rules({ mode: 'strict' }))).toBe('keyword');
  });
});

describe('allow phrases', () => {
  const allow = compileAllowPhrases(['Claude Monet', 'AI Weiwei']);

  it('blanks out the phrase before matching', () => {
    expect(judgeText('Claude Monet at the museum', rules({ allow }))).toBeNull();
    expect(judgeText('ai   weiwei retrospective', rules({ allow }))).toBeNull();
  });

  it('does not excuse other AI terms in the same text', () => {
    expect(judgeText('Claude Monet, reimagined by ChatGPT', rules({ allow }))).toBe('keyword');
  });

  it('is null for an empty list', () => {
    expect(compileAllowPhrases([])).toBeNull();
  });
});
