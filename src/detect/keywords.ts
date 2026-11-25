/**
 * Keyword matching: decides whether a piece of text is "about AI".
 *
 * This is a topic filter. It says nothing about whether the text was written
 * by a model. Terms are declared as data and compiled into two regular
 * expressions (case-insensitive and case-sensitive) so a test is a single pass.
 */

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
  { phrase: 'claude', versioned: true },
  { phrase: 'gemini', versioned: true },
  { phrase: 'bard' },
  { phrase: 'llama', versioned: true },
  { phrase: 'copilot' },
  { phrase: 'grok' },
  { phrase: 'autogen' },
  { phrase: 'quora poe', pattern: 'quora\\s*poe' },
  { phrase: 'jasper' },
  // Labs and companies
  { phrase: 'openai' },
  { phrase: 'anthropic' },
  { phrase: 'deepmind' },
  { phrase: 'deepseek' },
  { phrase: 'perplexity' },
  { phrase: 'cohere' },
  { phrase: 'xai' },
  { phrase: 'google ai' },
  { phrase: 'meta ai' },
  { phrase: 'microsoft ai' },
  // Image and video generation
  { phrase: 'midjourney' },
  { phrase: 'dall-e', pattern: 'dall[- ]?e' },
  { phrase: 'stable diffusion' },
  { phrase: 'sora' },
  { phrase: 'veo' },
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

const AI_INSENSITIVE = compile(TERMS.filter((t) => !t.exactCase), 'i');
const AI_SENSITIVE = compile(TERMS.filter((t) => t.exactCase), '');

/**
 * Text that must never be hidden, checked before anything else.
 * The reference product exempts its own brand name and campaign hashtag here.
 * We ship none; see docs/OPEN_QUESTIONS.md.
 */
export const EXEMPT_PATTERNS: RegExp[] = [];

export function isExempt(text: string): boolean {
  for (const re of EXEMPT_PATTERNS) if (re.test(text)) return true;
  return false;
}

/** True when the text mentions one of the built-in AI terms. */
export function matchesAiTerms(text: string): boolean {
  if (!text) return false;
  if (isExempt(text)) return false;
  return (AI_INSENSITIVE !== null && AI_INSENSITIVE.test(text)) || (AI_SENSITIVE !== null && AI_SENSITIVE.test(text));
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

export type TextVerdict = 'keyword' | 'custom-keyword' | null;

export interface TextRules {
  /** Skip the built-in terms because the user is searching for AI themselves. */
  skipBuiltIn: boolean;
  /** Skip custom keywords because the user is searching for one of them. */
  skipCustom: boolean;
  custom: RegExp | null;
}

/** The single entry point site modules use to judge text. */
export function judgeText(text: string, rules: TextRules): TextVerdict {
  if (!text) return null;
  if (!rules.skipBuiltIn && matchesAiTerms(text)) return 'keyword';
  if (!rules.skipCustom && rules.custom && !isExempt(text) && rules.custom.test(text)) return 'custom-keyword';
  return null;
}

export const BUILT_IN_TERM_COUNT = TERMS.length;
