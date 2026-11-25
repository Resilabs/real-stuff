/**
 * Feature catalogue. Every user-facing switch is one FeatureKey.
 * Everything that runs on the device is free for everyone; the groups only
 * decide where a switch appears in settings and whether it starts on. The one
 * exception is the "pro" group: checks that need a classifier service, which
 * cost money to run for every post they look at (src/shared/pro.ts).
 */

export type FeatureGroup = 'core' | 'more' | 'tools' | 'strict' | 'pro';

export type FeatureKey =
  // core: on by default
  | 'search'
  | 'youtube'
  | 'x'
  | 'meta'
  | 'reddit'
  | 'pinterest'
  | 'music'
  | 'otherSites'
  // more sites: off by default
  | 'linkedin'
  | 'workspace'
  | 'microsoft365'
  | 'pdfReaders'
  | 'news'
  | 'shopping'
  // tools: off by default
  | 'customLists'
  | 'schedule'
  // stricter matching: off by default
  | 'strictImages'
  | 'assistedArtists'
  // pro: needs a licence key and the classifier service
  | 'classifier';

export interface FeatureInfo {
  key: FeatureKey;
  group: FeatureGroup;
  /** Value used when the user has never touched the switch. */
  defaultOn: boolean;
  title: string;
  hint: string;
}

export const FEATURES: readonly FeatureInfo[] = [
  {
    key: 'search',
    group: 'core',
    defaultOn: true,
    title: 'AI answers on search engines',
    hint: 'Hides AI Overviews, AI Mode and assistant answers on Google, Bing, DuckDuckGo, Brave, Ecosia and Yahoo, and filters known AI image sites from image results.',
  },
  {
    key: 'youtube',
    group: 'core',
    defaultOn: true,
    title: 'AI videos on YouTube and TikTok',
    hint: 'Hides AI-related videos and AI summaries, warns on videos labelled or tagged as AI, and applies the channel blocklist.',
  },
  {
    key: 'x',
    group: 'core',
    defaultOn: true,
    title: 'AI posts and Grok on X',
    hint: 'Hides AI-related posts and the Grok buttons and panels.',
  },
  {
    key: 'meta',
    group: 'core',
    defaultOn: true,
    title: 'AI posts on Instagram, Facebook and Threads',
    hint: 'Hides posts that carry an AI label, an AI hashtag, or AI-related text.',
  },
  {
    key: 'music',
    group: 'core',
    defaultOn: true,
    title: 'AI artists on music services',
    hint: 'Hides and skips listed AI artists on Spotify, YouTube Music, Apple Music and SoundCloud. Most entries are suspected, not confirmed.',
  },
  {
    key: 'reddit',
    group: 'core',
    defaultOn: true,
    title: 'AI answers and posts on Reddit',
    hint: 'Hides Reddit Answers and AI-related posts.',
  },
  {
    key: 'pinterest',
    group: 'core',
    defaultOn: true,
    title: 'AI pins on Pinterest',
    hint: 'Hides pins labelled as AI modified and AI-related pins.',
  },
  {
    key: 'otherSites',
    group: 'core',
    defaultOn: true,
    title: 'AI-related content on other websites',
    hint: 'Scans lists and feeds on any other site and tucks away entries that mention AI.',
  },
  {
    key: 'linkedin',
    group: 'more',
    defaultOn: false,
    title: 'AI-related posts on LinkedIn',
    hint: 'Hides feed posts that mention AI.',
  },
  {
    key: 'workspace',
    group: 'more',
    defaultOn: false,
    title: 'AI in Gmail and Google Docs',
    hint: 'Hides Gemini entry points and AI-related promotional emails.',
  },
  {
    key: 'microsoft365',
    group: 'more',
    defaultOn: false,
    title: 'Copilot in Outlook and Microsoft 365',
    hint: 'Hides Copilot buttons and panes in Outlook, Word, Excel, PowerPoint, SharePoint and OneDrive.',
  },
  {
    key: 'pdfReaders',
    group: 'more',
    defaultOn: false,
    title: 'AI assistants in PDF tools',
    hint: 'Hides AI assistants and summaries in Adobe Acrobat, Foxit, Xodo, Nitro and iLovePDF.',
  },
  {
    key: 'news',
    group: 'more',
    defaultOn: false,
    title: 'AI-related stories on news sites',
    hint: 'Turns on the generic scanner for major news sites, which are skipped otherwise.',
  },
  {
    key: 'shopping',
    group: 'more',
    defaultOn: false,
    title: 'AI summaries on Amazon and eBay',
    hint: 'Hides AI review summaries, shopping assistants and generated highlights.',
  },
  {
    key: 'customLists',
    group: 'tools',
    defaultOn: false,
    title: 'Custom keywords and YouTube channel lists',
    hint: 'Your own keywords to hide everywhere, and YouTube channels to always hide or always show.',
  },
  {
    key: 'schedule',
    group: 'tools',
    defaultOn: false,
    title: 'Scheduled filtering',
    hint: 'Only filter during the days and hours you choose.',
  },
  {
    key: 'strictImages',
    group: 'strict',
    defaultOn: false,
    title: 'Strict image filtering',
    hint: 'Also hides image results from large sites that mix AI and human work, such as Pinterest, Shutterstock, DeviantArt and ArtStation.',
  },
  {
    key: 'assistedArtists',
    group: 'strict',
    defaultOn: false,
    title: 'AI-assisted artists',
    hint: 'Also hides music artists who use AI for part of their work, not only fully AI projects.',
  },
  {
    key: 'classifier',
    group: 'pro',
    defaultOn: false,
    title: 'Classifier check for long posts',
    hint: 'Asks the Real Stuff classifier about long posts that nothing else caught on X, Reddit and LinkedIn, and tucks away the ones it rates as AI-written behind a Show bar.',
  },
];

const BY_KEY = new Map<FeatureKey, FeatureInfo>(FEATURES.map((f) => [f.key, f]));

export function featureInfo(key: FeatureKey): FeatureInfo {
  const info = BY_KEY.get(key);
  if (!info) throw new Error(`Unknown feature: ${key}`);
  return info;
}
