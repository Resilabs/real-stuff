import type { ContentKind } from '../engine/hider';
import type { FeatureKey } from './features';
import type { OffReason } from './gate';
import type { CompiledRule } from './cosmetic-syntax';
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

export interface ClassifierVerdict {
  ok: boolean;
  /** 'ai' | 'human' | other label reported by the service */
  prediction?: string;
  /** 0..1 */
  confidence?: number;
  error?: string;
}

export interface DataInfo {
  cosmeticRules: number;
  /** Rules from lists supplied at build time, as opposed to this project's own rules. */
  suppliedRules: number;
  cosmeticHosts: number;
  ytHandles: number;
  ytChannelIds: number;
  spotifyArtists: number;
  appleArtists: number;
  artistNames: number;
  imageDomains: number;
  imagePaths: number;
  imagePatterns: number;
  sources: { name: string; license: string; commit: string; url: string }[];
}

/** content script / UI -> background */
export type Request =
  | { t: 'cosmetic'; host: string; extended: boolean }
  | { t: 'lookup'; kind: LookupKind; values: string[] }
  | { t: 'count'; n: number; platform: string; kind: ContentKind; host: string }
  | { t: 'page-reset' }
  | { t: 'classify-text'; text: string }
  | { t: 'classify-audio'; base64: string; mime: string }
  | { t: 'stats' }
  | { t: 'stats-reset' }
  | { t: 'tab-count'; tabId: number }
  | { t: 'data-info' };

export interface ResponseMap {
  cosmetic: { rules: CompiledRule[] };
  lookup: { hits: boolean[] };
  count: { ok: true };
  'page-reset': { ok: true };
  'classify-text': ClassifierVerdict;
  'classify-audio': ClassifierVerdict;
  stats: StatsSnapshot;
  'stats-reset': { ok: true };
  'tab-count': { count: number };
  'data-info': DataInfo;
}

export type ResponseFor<R extends Request> = ResponseMap[R['t']];

/** popup / background -> content script */
export type PageRequest = { t: 'page-info' };

export interface PageInfo {
  host: string;
  path: string;
  active: boolean;
  reason: OffReason | null;
  platform: string;
  feature: FeatureKey;
  hidden: number;
}
