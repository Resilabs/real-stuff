import { rulesForHost, type CompiledRule, type RuleIndex } from '../shared/cosmetic-syntax';
import type { DataInfo, LookupKind } from '../shared/messages';

/**
 * Bundled data lives in the worker, not in pages. Content scripts ask for the
 * few rules or list answers they need, so no tab pays for megabytes of lists.
 * Everything loads lazily and is rebuilt whenever the worker restarts.
 */

interface ArtistLists {
  ytChannelIds: string;
  spotifyArtists: string;
  appleArtists: string;
  artistNames: string;
}

interface ListsFile extends ArtistLists {
  /** Artists who use AI for part of their work; consulted only for "wide" lookups. */
  assisted: ArtistLists;
}

interface HandlesFile {
  license: string;
  ytHandles: string;
}

interface ImageList {
  domains: string[];
  paths: string[];
  patterns: string[];
}

interface ImageHostsFile extends ImageList {
  /** Large mixed sites; consulted only for "wide" lookups. */
  strict: ImageList;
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

const artistSets = (file: ArtistLists) => ({
  ytChannelIds: toSet(file.ytChannelIds),
  spotifyArtists: toSet(file.spotifyArtists),
  appleArtists: toSet(file.appleArtists),
  artistNames: toSet(file.artistNames),
});

const lists = lazy(async () => {
  const file = await loadJson<ListsFile>('lists.json');
  return { ...artistSets(file), assisted: artistSets(file.assisted) };
});

const handles = lazy(async () => toSet((await loadJson<HandlesFile>('yt-handles.json')).ytHandles));

interface CompiledImageList {
  domains: Set<string>;
  paths: Map<string, string[]>;
  patterns: RegExp[];
}

function compileImageList(file: ImageList): CompiledImageList {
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
}

const imageHosts = lazy(async () => {
  const file = await loadJson<ImageHostsFile>('image-hosts.json');
  return { main: compileImageList(file), strict: compileImageList(file.strict) };
});

export async function cosmeticRulesFor(host: string): Promise<CompiledRule[]> {
  return rulesForHost(await cosmetic(), host, false);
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

function onImageList(list: CompiledImageList, url: URL, host: string): boolean {
  const labels = host.split('.');
  for (let i = 0; i < labels.length - 1; i++) {
    const suffix = labels.slice(i).join('.');
    if (list.domains.has(suffix)) return true;
    const templates = list.paths.get(suffix);
    if (templates && templates.some((t) => pathMatches(t, url.pathname))) return true;
  }
  const target = host + url.pathname + url.search;
  return list.patterns.some((re) => re.test(target));
}

/** Is this URL on a host or path known for AI-generated images? `wide` adds the large mixed sites. */
export async function isAiImageUrl(raw: string, wide: boolean): Promise<boolean> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  const data = await imageHosts();
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  return onImageList(data.main, url, host) || (wide && onImageList(data.strict, url, host));
}

export async function lookup(kind: LookupKind, values: string[], wide: boolean): Promise<boolean[]> {
  if (kind === 'image-url') return Promise.all(values.map((value) => isAiImageUrl(value, wide)));
  if (kind === 'yt-handle') {
    const listed = await handles();
    return values.map((v) => listed.has(v.replace(/^@/, '').toLowerCase()));
  }
  const data = await lists();
  const inSet = (pick: (sets: ReturnType<typeof artistSets>) => Set<string>, value: string) =>
    pick(data).has(value) || (wide && pick(data.assisted).has(value));
  switch (kind) {
    case 'yt-channel-id':
      return values.map((v) => inSet((s) => s.ytChannelIds, v));
    case 'spotify-artist':
      return values.map((v) => inSet((s) => s.spotifyArtists, v));
    case 'apple-artist':
      return values.map((v) => inSet((s) => s.appleArtists, v));
    case 'channel-name':
    case 'artist-name':
      return values.map((v) => inSet((s) => s.artistNames, v.trim().toLowerCase()));
    default:
      return values.map(() => false);
  }
}

const imageCount = (list: CompiledImageList) =>
  list.domains.size + [...list.paths.values()].reduce((n, entries) => n + entries.length, 0) + list.patterns.length;

export async function dataInfo(): Promise<DataInfo> {
  const [rules, l, h, images, lock] = await Promise.all([
    cosmetic(),
    lists(),
    handles(),
    imageHosts(),
    loadJson<LockFile>('sources.lock.json').catch(() => ({ sources: [] }) as LockFile),
  ]);
  return {
    cosmeticRules: rules.rules.length,
    cosmeticHosts: Object.keys(rules.exact).length + Object.keys(rules.entity).length,
    ytHandles: h.size,
    ytChannelIds: l.ytChannelIds.size,
    spotifyArtists: l.spotifyArtists.size,
    appleArtists: l.appleArtists.size,
    artistNames: l.artistNames.size,
    assistedArtists: l.assisted.spotifyArtists.size,
    imageEntries: imageCount(images.main),
    strictImageEntries: imageCount(images.strict),
    sources: lock.sources.map((s) => ({ name: s.name, license: s.license, commit: s.commit, url: s.url })),
  };
}
