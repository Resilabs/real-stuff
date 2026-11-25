/**
 * Builds data/generated/*.json from the upstream lists in data/sources.json
 * plus this project's own rule file.
 *
 *   npm run data                         import every enabled source (clones into .cache/upstream)
 *   npm run data -- --local <dir>        read existing clones from <dir>/<owner>_<repo>
 *   npm run data -- --without aislist    leave an enabled source out (for example for a commercial build)
 *   npm run data -- --with <id>          add a source that is disabled by default
 *
 * Each list keeps its own licence. Lists with different terms go into separate
 * files so that one can be dropped without touching the others.
 * Upstream files are treated as data only. Nothing from them is executed.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addToIndex, emptyIndex, parseLine, type SkipReason } from '../src/shared/cosmetic-syntax';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'data', 'generated');
const CACHE = join(ROOT, '.cache', 'upstream');

interface Source {
  id: string;
  name: string;
  repo: string;
  license: string;
  commercialUse: boolean;
  enabled: boolean;
  provides: string;
}

const args = process.argv.slice(2);
function flag(name: string): string[] {
  const out: string[] = [];
  args.forEach((a, i) => {
    if (a === name && args[i + 1]) out.push(args[i + 1]!);
  });
  return out;
}
const localDir = flag('--local')[0];
const withIds = new Set(flag('--with'));
const withoutIds = new Set(flag('--without'));

const sources: Source[] = JSON.parse(readFileSync(join(ROOT, 'data', 'sources.json'), 'utf8')).sources;

function repoDir(source: Source): string {
  const [owner, repo] = source.repo.replace('https://github.com/', '').split('/');
  const folder = `${owner}_${repo}`;
  if (localDir) {
    const dir = resolve(localDir, folder);
    if (!existsSync(dir)) throw new Error(`Missing local clone: ${dir}`);
    return dir;
  }
  const dir = join(CACHE, folder);
  if (!existsSync(dir)) {
    mkdirSync(CACHE, { recursive: true });
    console.log(`cloning ${source.repo}`);
    execFileSync('git', ['clone', '--quiet', '--depth', '1', `${source.repo}.git`, dir], { stdio: 'inherit' });
  }
  return dir;
}

function commitOf(dir: string): string {
  try {
    return execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

function read(dir: string, file: string): string {
  return readFileSync(join(dir, file), 'utf8');
}

function writeJson(name: string, value: unknown): void {
  mkdirSync(OUT, { recursive: true });
  const text = JSON.stringify(value);
  writeFileSync(join(OUT, name), text + '\n');
  console.log(`  wrote data/generated/${name} (${(text.length / 1024).toFixed(0)} KB)`);
}

const active = sources.filter((s) => (s.enabled || withIds.has(s.id)) && !withoutIds.has(s.id));
const byId = new Map(active.map((s) => [s.id, s]));
const lock: { id: string; name: string; url: string; license: string; commercialUse: boolean; commit: string; counts: Record<string, number> }[] = [];

function record(source: Source, dir: string, counts: Record<string, number>): void {
  lock.push({
    id: source.id,
    name: source.name,
    url: source.repo,
    license: source.license,
    commercialUse: source.commercialUse,
    commit: commitOf(dir),
    counts,
  });
}

/* ------------------------------ cosmetic rules ------------------------------ */

const index = emptyIndex();
const skipped: Record<string, Partial<Record<SkipReason, number>>> = {};

function importRules(label: string, text: string, src: number): number {
  let added = 0;
  const tally = (skipped[label] ??= {});
  for (const raw of text.split(/\r?\n/)) {
    const result = parseLine(raw);
    if (result.ok) {
      addToIndex(index, result.line, src);
      added++;
    } else if (result.reason !== 'comment') {
      tally[result.reason] = (tally[result.reason] ?? 0) + 1;
    }
  }
  return added;
}

console.log('cosmetic rules');
const own = importRules('own', readFileSync(join(ROOT, 'rules', 'core.rules'), 'utf8'), 0);
console.log(`  own rules: ${own}`);

console.log('  skipped lines by reason:', JSON.stringify(skipped));
writeJson('cosmetic.json', index);

/* -------------------------------- image hosts ------------------------------- */

console.log('image hosts');

interface ImageList {
  domains: Set<string>;
  paths: Set<string>;
  patterns: Set<string>;
}
const newImageList = (): ImageList => ({ domains: new Set(), paths: new Set(), patterns: new Set() });
/** Sites that publish AI images. */
const images = newImageList();
/** Large sites that mix AI and human work. Only applied with the "strict images" switch. */
const strictImages = newImageList();
let rejectedPatterns = 0;

/**
 * Upstream patterns run against every image URL, so a pathological one could
 * stall lookups. Keep only short patterns without nested quantifiers or
 * backreferences.
 */
function safePattern(source: string): boolean {
  if (source.length > 160) return false;
  if (/\\[1-9]/.test(source)) return false;
  if (/\([^()]*[+*][^()]*\)[+*{]/.test(source)) return false;
  if (/(?:\.\*|\.\+)[^)]*(?:\.\*|\.\+)[^)]*(?:\.\*|\.\+)/.test(source)) return false;
  return true;
}

function importUBlacklist(text: string, into: ImageList): void {
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('@')) continue;
    const pattern = /^\/(.+)\/([a-z]*)$/.exec(line);
    if (pattern && pattern[1]) {
      const insensitive = pattern[2]?.includes('i') ?? false;
      try {
        new RegExp(pattern[1], insensitive ? 'i' : '');
      } catch {
        rejectedPatterns++;
        continue;
      }
      if (!safePattern(pattern[1])) {
        rejectedPatterns++;
        continue;
      }
      into.patterns.add(insensitive ? `${pattern[1]}\ti` : pattern[1]);
      continue;
    }
    const match = /^\*:\/\/(?:\*\.)?([^/\s]+)(\/.*)$/.exec(line);
    if (!match || !match[1] || !match[2]) continue;
    const host = match[1].toLowerCase().replace(/^www\./, '');
    const path = match[2];
    if (path === '/*' || path === '/') into.domains.add(host);
    else into.paths.add(`${host}|${path.replace(/\*$/, '')}`);
  }
}

const laylavish = byId.get('laylavish');
if (laylavish) {
  const dir = repoDir(laylavish);
  importUBlacklist(read(dir, 'list_uBlacklist.txt'), images);
  importUBlacklist(read(dir, 'list_uBlacklist_nuclear.txt'), strictImages);
  record(laylavish, dir, {
    domains: images.domains.size,
    paths: images.paths.size,
    patterns: images.patterns.size,
    strictEntries: strictImages.domains.size + strictImages.paths.size + strictImages.patterns.size,
  });
  if (rejectedPatterns) console.log(`  rejected ${rejectedPatterns} pattern(s) that failed the safety check`);
}
const flat = (list: ImageList) => ({
  domains: [...list.domains].sort(),
  paths: [...list.paths].sort(),
  patterns: [...list.patterns].sort(),
});
writeJson('image-hosts.json', { ...flat(images), strict: flat(strictImages) });

/* ------------------------------- music artists ------------------------------ */

console.log('music artists');
interface ArtistSets {
  spotify: Set<string>;
  apple: Set<string>;
  youtube: Set<string>;
  names: Set<string>;
}
const newArtistSets = (): ArtistSets => ({ spotify: new Set(), apple: new Set(), youtube: new Set(), names: new Set() });
/** Projects listed as AI-made (confirmed, fully AI, or suspected). */
const artists = newArtistSets();
/** Artists the source marks as using AI for part of their work. Only applied with the "AI-assisted artists" switch. */
const assisted = newArtistSets();

function addName(into: ArtistSets, name: unknown): void {
  if (typeof name !== 'string') return;
  const n = name.trim().toLowerCase();
  if (n.length >= 2) into.names.add(n);
}

/** Minimal CSV reader: handles quoted fields with doubled quotes. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch !== '\r') field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const cennoxx = byId.get('cennoxx');
if (cennoxx) {
  const dir = repoDir(cennoxx);
  let n = 0;
  for (const [name, id] of parseCsv(read(dir, 'SpotifyAiArtists.csv')).slice(1)) {
    if (!id || !/^[A-Za-z0-9]{22}$/.test(id)) continue;
    artists.spotify.add(id);
    addName(artists, name);
    n++;
  }
  record(cennoxx, dir, { artists: n });
}

const soul = byId.get('souloverai');
if (soul) {
  const dir = repoDir(soul);
  const entries = JSON.parse(read(dir, 'dist/artists.json')) as Record<string, unknown>[];
  let n = 0;
  let partial = 0;
  for (const artist of entries) {
    if (artist.removed === true) continue;
    // "partial" means AI is used for part of the work; everything else is listed as an AI project.
    const into = artist.disclosure === 'partial' ? assisted : artists;
    if (into === assisted) partial++;
    if (typeof artist.spotify === 'string' && /^[A-Za-z0-9]{22}$/.test(artist.spotify)) into.spotify.add(artist.spotify);
    if (typeof artist.apple === 'string' && /^\d+$/.test(artist.apple)) into.apple.add(artist.apple);
    if (typeof artist.youtube === 'string' && /^UC[\w-]{22}$/.test(artist.youtube)) into.youtube.add(artist.youtube);
    addName(into, artist.name);
    n++;
  }
  record(soul, dir, { artists: n, partial });
}
// The source that records how an artist uses AI is the more specific one. An
// artist it marks as "partial" comes out of the default lists even when a flat
// list elsewhere includes them (the Spotify list repeats all of them), and is
// applied only with the "AI-assisted artists" switch.
for (const key of ['spotify', 'apple', 'youtube', 'names'] as const) {
  for (const value of assisted[key]) artists[key].delete(value);
}

/* ------------------------------ YouTube channels ----------------------------- */

console.log('youtube channels');
const ytHandles = new Set<string>();
const aislist = byId.get('aislist');
if (aislist) {
  const dir = repoDir(aislist);
  for (const raw of read(dir, 'AiSList/aislist_blocklist.txt').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('!')) continue;
    const handle = line.replace(/^@/, '').toLowerCase();
    if (/^[^\s/]{1,60}$/.test(handle)) ytHandles.add(handle);
  }
  record(aislist, dir, { handles: ytHandles.size });
  console.log(`  NOTE: ${aislist.name} is ${aislist.license}: non-commercial use only. Build with --without aislist otherwise.`);
}

const joined = (set: Set<string>) => [...set].sort().join('\n');
writeJson('lists.json', {
  ytChannelIds: joined(artists.youtube),
  spotifyArtists: joined(artists.spotify),
  appleArtists: joined(artists.apple),
  artistNames: joined(artists.names),
  assisted: {
    ytChannelIds: joined(assisted.youtube),
    spotifyArtists: joined(assisted.spotify),
    appleArtists: joined(assisted.apple),
    artistNames: joined(assisted.names),
  },
});
// Always written, so the build does not depend on whether the source was included.
writeJson('yt-handles.json', { license: aislist ? aislist.license : '', ytHandles: joined(ytHandles) });

writeJson('sources.lock.json', {
  generatedAt: new Date().toISOString().slice(0, 10),
  sources: lock,
  totals: {
    cosmeticRules: index.rules.length,
    ytHandles: ytHandles.size,
    ytChannelIds: artists.youtube.size,
    spotifyArtists: artists.spotify.size,
    appleArtists: artists.apple.size,
    artistNames: artists.names.size,
    assistedArtists: assisted.spotify.size,
    imageEntries: images.domains.size + images.paths.size + images.patterns.size,
    strictImageEntries: strictImages.domains.size + strictImages.paths.size + strictImages.patterns.size,
  },
});
console.log('done');
