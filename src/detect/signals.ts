/**
 * Shared content signals beyond plain keywords: hashtags that mark AI-made
 * media and viewer comments calling a video out as AI.
 */

/** Hashtags (without '#') that creators use on AI-made media. */
export const AI_HASHTAGS: readonly string[] = [
  'aigenerated', 'ai-generated', 'aigeneratedart', 'aigeneratedvideo', 'aigc', 'madewithai', 'generativeai',
  'aiart', 'aiartwork', 'aiartist', 'aiimage', 'aiphoto', 'aiphotography',
  'aivideo', 'aivideos', 'aivideogenerator', 'aianimation', 'aianimated', 'aifilm', 'aicinema', 'aimovie', 'aicartoon',
  'aivoice', 'aivoiceover', 'voicecloning', 'voiceclone', 'artificialvoice', 'aicover', 'aimusic', 'aisong',
  'aistory', 'aimeme', 'aimemes', 'funnyai', 'aiasmr', 'aitrend', 'aislop',
  'aicat', 'aicats', 'aidog', 'aianimals', 'aibaby', 'aigirl', 'aimodel', 'aiavatar',
  'aiinfluencer', 'aiinfluencers', 'virtualinfluencer', 'aicharacter', 'aipersonality', 'aiactor', 'aituber',
  'deepfake', 'deepfakes', 'deepfakevideo', 'aifake',
];

const HASHTAG_SET = new Set(AI_HASHTAGS);

/** Any hashtag starting with one of these counts too ("aicute", "aicuteanimals"). */
const HASHTAG_PREFIXES = ['aicute'];

const HASHTAG_RE = /#([\p{L}\p{N}_-]+)/gu;

export function extractHashtags(text: string): string[] {
  const tags: string[] = [];
  for (const m of text.matchAll(HASHTAG_RE)) {
    if (m[1]) tags.push(m[1].toLowerCase());
  }
  return tags;
}

export function isAiHashtag(tag: string): boolean {
  const t = tag.replace(/^#/, '').toLowerCase();
  if (HASHTAG_SET.has(t)) return true;
  return HASHTAG_PREFIXES.some((p) => t.startsWith(p));
}

/** First AI hashtag found in the text, or null. */
export function findAiHashtag(text: string): string | null {
  for (const tag of extractHashtags(text)) if (isAiHashtag(tag)) return tag;
  return null;
}

/* ------------------------------- comment signal ------------------------------ */

/** Phrases viewers use when calling out AI-made videos. */
export const AI_COMMENT_PHRASES: readonly string[] = [
  'ai slop',
  'ai generated',
  'ai-generated',
  'ai voice',
  'ai narration',
  'ai video',
  'ai script',
  'ai garbage',
  'ai crap',
  'made by ai',
  'made with ai',
  'this is ai',
  'written by chatgpt',
  'clanker',
];

export const COMMENT_SIGNAL = {
  /** How many leading comments are inspected. */
  sample: 25,
  /** Distinct phrases that must appear across the sample. */
  distinctPhrases: 3,
} as const;

function phraseRegex(phrase: string): RegExp {
  const body = phrase
    .split(/\s+/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\s+');
  return new RegExp(`(?<![\\w])${body}(?![\\w])`, 'i');
}

const PHRASE_PATTERNS: readonly RegExp[] = AI_COMMENT_PHRASES.map(phraseRegex);

/** Does the text use any call-out phrase as whole words? */
export function mentionsCalloutPhrase(text: string): boolean {
  return PHRASE_PATTERNS.some((re) => re.test(text));
}

/**
 * True when enough distinct call-out phrases appear in the leading comments.
 * A video whose own title uses one of the phrases is skipped, because then the
 * comments are probably discussing the topic, not accusing the uploader.
 */
export function commentsSuggestAi(comments: readonly string[], title: string): boolean {
  if (mentionsCalloutPhrase(title)) return false;
  const sample = comments.slice(0, COMMENT_SIGNAL.sample).join(' \n ');
  let distinct = 0;
  for (const re of PHRASE_PATTERNS) {
    if (re.test(sample) && ++distinct >= COMMENT_SIGNAL.distinctPhrases) return true;
  }
  return false;
}
