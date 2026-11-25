/**
 * Keyword matching: decides whether a piece of text is "about AI".
 *
 * This is a topic filter. It says nothing about whether the text was written
 * by a model. Terms are declared as data and compiled into two regular
 * expressions (case-insensitive and case-sensitive) so a test is a single pass.
 */

import type { KeywordMode } from '../shared/settings';

interface Term {
  /** Literal phrase. Spaces match any whitespace run. */
  phrase: string;
  /** Allow a trailing version number: "gpt-4", "claude 3", "llama3". */
  versioned?: boolean;
  /** Match only in this exact letter case (for short tokens that are common words when lower-cased). */
  exactCase?: boolean;
  /** Do not require a word boundary in front (used for ".ai"). */
  noLeadingBoundary?: boolean;
  /** Custom pattern for the body instead of the escaped phrase. */
  pattern?: string;
  /**
   * The name is also an ordinary word or a common first name. In balanced mode
   * it only counts with a version number or next to another such name.
   */
  ambiguous?: boolean;
}

const TERMS: readonly Term[] = [
  // Generic
  { phrase: 'ai' },
  { phrase: 'a.i.', pattern: 'a\\.i\\.' },
  { phrase: 'agi' },
  { phrase: 'artificial intelligence' },
  { phrase: 'genai' },
  { phrase: 'aigen' },
  { phrase: 'machine learning' },
  { phrase: 'neural network' },
  { phrase: 'llm' },
  { phrase: 'chatbot' },
  { phrase: 'text-to-image' },
  // Models and assistants
  { phrase: 'gpt', versioned: true },
  { phrase: 'chatgpt', versioned: true },
  { phrase: 'claude', versioned: true, ambiguous: true },
  { phrase: 'gemini', versioned: true, ambiguous: true },
  { phrase: 'bard', ambiguous: true },
  { phrase: 'llama', versioned: true, ambiguous: true },
  { phrase: 'copilot', ambiguous: true },
  { phrase: 'grok', ambiguous: true },
  { phrase: 'autogen' },
  { phrase: 'quora poe', pattern: 'quora\\s*poe' },
  { phrase: 'jasper', ambiguous: true },
  // Labs and companies
  { phrase: 'openai' },
  { phrase: 'anthropic' },
  { phrase: 'deepmind' },
  { phrase: 'deepseek' },
  { phrase: 'perplexity', ambiguous: true },
  { phrase: 'cohere', ambiguous: true },
  { phrase: 'xai' },
  { phrase: 'google ai' },
  { phrase: 'meta ai' },
  { phrase: 'microsoft ai' },
  // Image and video generation
  { phrase: 'midjourney' },
  { phrase: 'dall-e', pattern: 'dall[- ]?e' },
  { phrase: 'stable diffusion' },
  { phrase: 'sora', ambiguous: true },
  { phrase: 'veo', ambiguous: true },
  // Domains
  { phrase: '.ai', pattern: '\\.ai', noLeadingBoundary: true },
  // Abbreviations in other languages. Exact case only: "ia" and "ki" are ordinary words elsewhere.
  { phrase: 'IA', exactCase: true },
  { phrase: 'KI', exactCase: true },
];

const LEAD = '(?<![\\w])';
const TRAIL = '(?![\\w])';

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function termSource(term: Term): string {
  const body = term.pattern ?? escapeRegExp(term.phrase).replace(/\s+/g, '\\s+');
  const version = term.versioned ? '(?:[- ]?\\d+(?:\\.\\d+)?)?' : '';
  const lead = term.noLeadingBoundary ? '' : LEAD;
  return `${lead}(?:${body})s?${version}s?${TRAIL}`;
}

function compile(terms: readonly Term[], flags: string): RegExp | null {
  if (terms.length === 0) return null;
  return new RegExp(terms.map(termSource).join('|'), flags);
}

const CLEAR_INSENSITIVE = compile(TERMS.filter((t) => !t.exactCase && !t.ambiguous), 'i');
const CLEAR_SENSITIVE = compile(TERMS.filter((t) => t.exactCase), '');
const AMBIGUOUS = TERMS.filter((t) => t.ambiguous);
const AMBIGUOUS_ANY = compile(AMBIGUOUS, 'i');
const AMBIGUOUS_NAMES = AMBIGUOUS.map((t) => t.pattern ?? escapeRegExp(t.phrase)).join('|');
/** An ambiguous name followed by a version number: "Claude 3.5", "Llama-3", "Sora 2". */
const AMBIGUOUS_VERSIONED = new RegExp(`${LEAD}(?:${AMBIGUOUS_NAMES})[- ]?\\d+(?:\\.\\d+)?${TRAIL}`, 'i');
const AMBIGUOUS_EACH = new RegExp(`${LEAD}(${AMBIGUOUS_NAMES})s?${TRAIL}`, 'gi');

/**
 * Text that must never be hidden, checked before anything else.
 * A project can list its own name here so that posts about it stay visible.
 */
export const EXEMPT_PATTERNS: RegExp[] = [];

export function isExempt(text: string): boolean {
  for (const re of EXEMPT_PATTERNS) if (re.test(text)) return true;
  return false;
}

function distinctAmbiguousNames(text: string): number {
  const seen = new Set<string>();
  for (const match of text.matchAll(AMBIGUOUS_EACH)) {
    if (match[1]) seen.add(match[1].toLowerCase());
    if (seen.size >= 2) break;
  }
  return seen.size;
}

/**
 * True when the text mentions one of the built-in AI terms.
 *
 * strict    every term counts, including names that are also ordinary words
 *           ("Claude Monet", "Gemini horoscope").
 * balanced  those names count only with a version number, or when two
 *           different ones appear together ("Gemini vs Claude").
 */
export function matchesAiTerms(text: string, mode: KeywordMode = 'strict'): boolean {
  if (!text) return false;
  if (isExempt(text)) return false;
  if (CLEAR_INSENSITIVE !== null && CLEAR_INSENSITIVE.test(text)) return true;
  if (CLEAR_SENSITIVE !== null && CLEAR_SENSITIVE.test(text)) return true;
  if (AMBIGUOUS_ANY === null) return false;
  if (mode === 'strict') return AMBIGUOUS_ANY.test(text);
  return AMBIGUOUS_VERSIONED.test(text) || distinctAmbiguousNames(text) >= 2;
}

/** Build a matcher for the user's own keywords: whole word, optional plural "s", any letter case. */
export function compileCustomKeywords(keywords: readonly string[]): RegExp | null {
  const sources = keywords
    .map((k) => k.trim())
    .filter(Boolean)
    .map((k) => `${LEAD}${escapeRegExp(k)}s?${TRAIL}`);
  if (sources.length === 0) return null;
  return new RegExp(sources.join('|'), 'i');
}

/** Phrases the user never wants treated as an AI mention. They are blanked out before matching. */
export function compileAllowPhrases(phrases: readonly string[]): RegExp | null {
  const sources = phrases
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `${LEAD}${escapeRegExp(p).replace(/\s+/g, '\\s+')}${TRAIL}`);
  if (sources.length === 0) return null;
  return new RegExp(sources.join('|'), 'gi');
}

export type TextVerdict = 'keyword' | 'custom-keyword' | null;

export interface TextRules {
  /** Skip the built-in terms because the user is searching for AI themselves, or chose a page about it. */
  skipBuiltIn: boolean;
  /** Skip custom keywords because the user is searching for one of them. */
  skipCustom: boolean;
  custom: RegExp | null;
  mode: KeywordMode;
  allow: RegExp | null;
}

/** The single entry point site modules use to judge text. */
export function judgeText(text: string, rules: TextRules): TextVerdict {
  if (!text) return null;
  const cleaned = rules.allow ? text.replace(rules.allow, ' ') : text;
  if (!rules.skipBuiltIn && matchesAiTerms(cleaned, rules.mode)) return 'keyword';
  if (!rules.skipCustom && rules.custom && !isExempt(cleaned) && rules.custom.test(cleaned)) return 'custom-keyword';
  return null;
}

export const BUILT_IN_TERM_COUNT = TERMS.length;
