import { rulesForHost, type CompiledRule, type RuleIndex } from '../shared/cosmetic-syntax';
import type { DataInfo, LookupKind } from '../shared/messages';

/**
 * Bundled data lives in the worker, not in pages. Content scripts ask for the
 * few rules or list answers they need, so no tab pays for megabytes of lists.
 * Everything loads lazily and is rebuilt whenever the worker restarts.
 */

interface ListsFile {
  ytHandles: string;
  ytChannelIds: string;
  spotifyArtists: string;
  appleArtists: string;
  artistNames: string;
}

interface ImageHostsFile {
  domains: string[];
  paths: string[];
  patterns: string[];
}

interface LockFile {
  sources: { id: string; name: string; url: string; license: string; commit: string }[];
}

async function loadJson<T>(file: string): Promise<T> {
  const response = await fetch(chrome.runtime.getURL(`data/${file}`));
  if (!response.ok) throw new Error(`Cannot load ${file}: ${response.status}`);
  return (await response.json()) as T;
}

function lazy<T>(factory: () => Promise<T>): () => Promise<T> {
  let value: Promise<T> | null = null;
  return () => {
    if (!value) {
      value = factory().catch((error) => {
        value = null;
        throw error;
      });
    }
    return value;
  };
}

const toSet = (joined: string): Set<string> => new Set(joined ? joined.split('\n') : []);

const cosmetic = lazy(() => loadJson<RuleIndex>('cosmetic.json'));

const lists = lazy(async () => {
  const file = await loadJson<ListsFile>('lists.json');
  return {
    ytHandles: toSet(file.ytHandles),
    ytChannelIds: toSet(file.ytChannelIds),
    spotifyArtists: toSet(file.spotifyArtists),
    appleArtists: toSet(file.appleArtists),
    artistNames: toSet(file.artistNames),
  };
});

const imageHosts = lazy(async () => {
  const file = await loadJson<ImageHostsFile>('image-hosts.json');
  const paths = new Map<string, string[]>();
  for (const entry of file.paths) {
    const bar = entry.indexOf('|');
    if (bar < 0) continue;
    const host = entry.slice(0, bar);
    const list = paths.get(host) ?? [];
    list.push(entry.slice(bar + 1));
    paths.set(host, list);
  }
  const patterns: RegExp[] = [];
  for (const source of file.patterns) {
    const [body, flags] = source.split('\t');
    try {
      if (body) patterns.push(new RegExp(body, flags ?? ''));
    } catch {
      /* skip */
    }
  }
  return { domains: new Set(file.domains), paths, patterns };
});

export async function cosmeticRulesFor(host: string, extended: boolean): Promise<CompiledRule[]> {
  return rulesForHost(await cosmetic(), host, extended);
}

/** "/a/ * /b/" style path templates: a star stands for one path segment. */
function pathMatches(template: string, path: string): boolean {
  if (!template.includes('*')) return path.startsWith(template);
  const source = template
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('[^/]*');
  try {
    return new RegExp('^' + source).test(path);
  } catch {
    return false;
  }
}

/** Is this URL on a host or path known for AI-generated images? */
export async function isAiImageUrl(raw: string): Promise<boolean> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  const data = await imageHosts();
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const labels = host.split('.');
  for (let i = 0; i < labels.length - 1; i++) {
    const suffix = labels.slice(i).join('.');
    if (data.domains.has(suffix)) return true;
    const templates = data.paths.get(suffix);
    if (templates && templates.some((t) => pathMatches(t, url.pathname))) return true;
  }
  const target = host + url.pathname + url.search;
  return data.patterns.some((re) => re.test(target));
}

export async function lookup(kind: LookupKind, values: string[]): Promise<boolean[]> {
  if (kind === 'image-url') return Promise.all(values.map(isAiImageUrl));
  const data = await lists();
  switch (kind) {
    case 'yt-handle':
      return values.map((v) => data.ytHandles.has(v.replace(/^@/, '').toLowerCase()));
    case 'yt-channel-id':
      return values.map((v) => data.ytChannelIds.has(v));
    case 'spotify-artist':
      return values.map((v) => data.spotifyArtists.has(v));
    case 'apple-artist':
      return values.map((v) => data.appleArtists.has(v));
    case 'channel-name':
    case 'artist-name':
      return values.map((v) => data.artistNames.has(v.trim().toLowerCase()));
    default:
      return values.map(() => false);
  }
}

export async function dataInfo(): Promise<DataInfo> {
  const [rules, l, images, lock] = await Promise.all([
    cosmetic(),
    lists(),
    imageHosts(),
    loadJson<LockFile>('sources.lock.json').catch(() => ({ sources: [] }) as LockFile),
  ]);
  return {
    cosmeticRules: rules.rules.length,
    suppliedRules: rules.rules.filter((rule) => rule.src > 0).length,
    cosmeticHosts: Object.keys(rules.exact).length + Object.keys(rules.entity).length,
    ytHandles: l.ytHandles.size,
    ytChannelIds: l.ytChannelIds.size,
    spotifyArtists: l.spotifyArtists.size,
    appleArtists: l.appleArtists.size,
    artistNames: l.artistNames.size,
    imageDomains: images.domains.size,
    imagePaths: [...images.paths.values()].reduce((n, list) => n + list.length, 0),
    imagePatterns: images.patterns.length,
    sources: lock.sources.map((s) => ({ name: s.name, license: s.license, commit: s.commit, url: s.url })),
  };
}
