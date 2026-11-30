import type { ContentKind } from '../engine/hider';
import type { FeatureKey } from './features';
import type { OffReason } from './gate';
import type { CompiledRule } from './cosmetic-syntax';
import type { ProState } from './pro';
import type { StatsSnapshot } from './stats';

/** Which bundled list a lookup runs against. */
export type LookupKind =
  | 'yt-handle'
  | 'yt-channel-id'
  | 'channel-name'
  | 'spotify-artist'
  | 'apple-artist'
  | 'artist-name'
  | 'image-url';

export interface DataInfo {
  cosmeticRules: number;
  cosmeticHosts: number;
  ytHandles: number;
  ytChannelIds: number;
  spotifyArtists: number;
  appleArtists: number;
  artistNames: number;
  assistedArtists: number;
  imageEntries: number;
  strictImageEntries: number;
  sources: { name: string; license: string; commit: string; url: string }[];
}

/** content script / UI -> background */
export type Request =
  | { t: 'cosmetic'; host: string }
  /** `wide` also consults the stricter lists (mixed image sites, AI-assisted artists). */
  | { t: 'lookup'; kind: LookupKind; values: string[]; wide: boolean }
  | { t: 'count'; n: number; platform: string; kind: ContentKind; host: string; again?: boolean }
  | { t: 'page-reset' }
  /** Set the badge to what is hidden right now, without touching statistics. */
  | { t: 'page-set'; n: number }
  | { t: 'stats' }
  | { t: 'stats-reset' }
  | { t: 'tab-count'; tabId: number }
  | { t: 'data-info' }
  /** Pro: ask the classifier about pieces of text. Scores come back in the same order. */
  | { t: 'classify'; texts: string[] }
  /** Pro: ask the service whether the saved licence key is good, and store the answer. */
  | { t: 'pro-check' };

export interface ResponseMap {
  cosmetic: { rules: CompiledRule[] };
  lookup: { hits: boolean[] };
  count: { ok: true };
  'page-reset': { ok: true };
  'page-set': { ok: true };
  stats: StatsSnapshot;
  'stats-reset': { ok: true };
  'tab-count': { count: number };
  'data-info': DataInfo;
  /** 0 = written by a person, 1 = AI, null = no verdict. */
  classify: { scores: (number | null)[] };
  'pro-check': ProState;
}

export type ResponseFor<R extends Request> = ResponseMap[R['t']];

/** popup -> content script */
export type PageRequest = { t: 'page-info' } | { t: 'page-report' };

export interface PageInfo {
  host: string;
  path: string;
  active: boolean;
  reason: OffReason | null;
  platform: string;
  feature: FeatureKey;
  hidden: number;
}

/** What the extension did on a page, for checking selectors against the live site. */
export interface PageReport {
  version: string;
  url: string;
  site: string;
  active: boolean;
  reason: OffReason | null;
  keywordMode: string;
  hidden: number;
  /** "reason/kind" -> count, for elements hidden by site modules. */
  hides: Record<string, number>;
  /** Every rule that applies on this host, with how many elements it matches right now. */
  rules: { selector: string; matches: number }[];
  scans: number;
  scanMsTotal: number;
  scanMsMax: number;
  /** Pro classifier on this page: posts asked about, posts hidden, and verdicts that arrived after the post was on screen. */
  classifier: { on: boolean; asked: number; flagged: number; late: number };
}
