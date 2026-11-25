/**
 * Feature catalogue. Every user-facing toggle is one FeatureKey.
 *
 * `tier` mirrors how the reference product splits free and paid behaviour.
 * Entitlement checks live in shared/gate.ts; this file only describes.
 */

export type Tier = 'free' | 'pro';

export type FeatureKey =
  // free
  | 'search'
  | 'youtube'
  | 'x'
  | 'meta'
  | 'reddit'
  | 'pinterest'
  | 'music'
  | 'otherSites'
  // pro
  | 'voiceDetection'
  | 'textDetection'
  | 'customLists'
  | 'workspace'
  | 'microsoft365'
  | 'pdfReaders'
  | 'news'
  | 'shopping'
  | 'schedule'
  | 'darkMode'
  // extra that goes beyond the reference product: only shown in builds that bundle a supplied rule list
  | 'extendedRules';

export interface FeatureInfo {
  key: FeatureKey;
  tier: Tier;
  /** Value used when the user has never touched the toggle. */
  defaultOn: boolean;
  title: string;
  hint: string;
  /** True when the feature is not part of the reference product. */
  extra?: boolean;
}

export const FEATURES: readonly FeatureInfo[] = [
  {
    key: 'search',
    tier: 'free',
    defaultOn: true,
    title: 'AI answers on search engines',
    hint: 'Hides AI Overviews, AI Mode and assistant answers on Google, Bing, DuckDuckGo, Brave, Ecosia and Yahoo, and filters known AI image hosts from image results.',
  },
  {
    key: 'youtube',
    tier: 'free',
    defaultOn: true,
    title: 'AI videos on YouTube and TikTok',
    hint: 'Hides AI-related videos and AI summaries, warns on videos labelled or tagged as AI, and applies the channel blocklist.',
  },
  {
    key: 'x',
    tier: 'free',
    defaultOn: true,
    title: 'AI posts and Grok on X',
    hint: 'Hides AI-related posts and the Grok buttons and panels.',
  },
  {
    key: 'meta',
    tier: 'free',
    defaultOn: true,
    title: 'AI posts on Instagram, Facebook and Threads',
    hint: 'Hides posts that carry an AI label, an AI hashtag, or AI-related text.',
  },
  {
    key: 'music',
    tier: 'free',
    defaultOn: true,
    title: 'AI artists on music services',
    hint: 'Hides and skips listed AI artists on Spotify, YouTube Music, Apple Music and SoundCloud.',
  },
  {
    key: 'reddit',
    tier: 'free',
    defaultOn: true,
    title: 'AI answers and posts on Reddit',
    hint: 'Hides Reddit Answers and AI-related posts.',
  },
  {
    key: 'pinterest',
    tier: 'free',
    defaultOn: true,
    title: 'AI pins on Pinterest',
    hint: 'Hides pins labelled as AI modified and AI-related pins.',
  },
  {
    key: 'otherSites',
    tier: 'free',
    defaultOn: true,
    title: 'AI-related content on other websites',
    hint: 'Scans lists and feeds on any other site and hides entries that mention AI.',
  },
  {
    key: 'voiceDetection',
    tier: 'pro',
    defaultOn: false,
    title: 'AI-voiced videos',
    hint: 'Samples audio from videos on YouTube, TikTok and Instagram and sends it to your configured detection service.',
  },
  {
    key: 'textDetection',
    tier: 'pro',
    defaultOn: false,
    title: 'AI-written posts on LinkedIn and Facebook',
    hint: 'Sends long post text to your configured detection service and hides posts it flags. Also enables AI filtering on LinkedIn.',
  },
  {
    key: 'customLists',
    tier: 'pro',
    defaultOn: false,
    title: 'Custom keywords and YouTube channel lists',
    hint: 'Your own keywords to hide everywhere, and YouTube channels to always hide or always show.',
  },
  {
    key: 'workspace',
    tier: 'pro',
    defaultOn: false,
    title: 'AI in Gmail and Google Docs',
    hint: 'Hides Gemini entry points and AI-related promotional emails.',
  },
  {
    key: 'microsoft365',
    tier: 'pro',
    defaultOn: false,
    title: 'Copilot in Outlook and Microsoft 365',
    hint: 'Hides Copilot buttons and panes in Outlook, Word, Excel, PowerPoint, SharePoint and OneDrive.',
  },
  {
    key: 'pdfReaders',
    tier: 'pro',
    defaultOn: false,
    title: 'AI assistants in PDF tools',
    hint: 'Hides AI assistants and summaries in Adobe Acrobat, Foxit, Xodo, Nitro and iLovePDF.',
  },
  {
    key: 'news',
    tier: 'pro',
    defaultOn: false,
    title: 'AI-related stories on news sites',
    hint: 'Turns on the generic scanner for major news sites, which are skipped otherwise.',
  },
  {
    key: 'shopping',
    tier: 'pro',
    defaultOn: false,
    title: 'AI summaries on Amazon and eBay',
    hint: 'Hides AI review summaries, shopping assistants and generated highlights.',
  },
  {
    key: 'schedule',
    tier: 'pro',
    defaultOn: false,
    title: 'Scheduled blocking',
    hint: 'Only block during the days and hours you choose.',
  },
  {
    key: 'darkMode',
    tier: 'pro',
    defaultOn: false,
    title: 'Dark mode',
    hint: 'Dark theme for the popup and settings.',
  },
  {
    key: 'extendedRules',
    tier: 'free',
    defaultOn: false,
    extra: true,
    title: 'Extra rules on other sites',
    hint: 'Applies the rule list that was added to this build on every site, not only on the sites covered above.',
  },
];

const BY_KEY = new Map<FeatureKey, FeatureInfo>(FEATURES.map((f) => [f.key, f]));

export function featureInfo(key: FeatureKey): FeatureInfo {
  const info = BY_KEY.get(key);
  if (!info) throw new Error(`Unknown feature: ${key}`);
  return info;
}
