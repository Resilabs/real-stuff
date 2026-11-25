/**
 * Builds data/generated/*.json from the upstream lists in data/sources.json
 * plus this project's own rule file.
 *
 *   npm run data                       import every enabled source (clones into .cache/upstream)
 *   npm run data -- --local <dir>      read existing clones from <dir>/<owner>_<repo>
 *   npm run data -- --with aislist     also import a source that is disabled by default
 *   npm run data -- --rules <file>     add a uBlock-format cosmetic list you supply (applies on covered sites)
 *   npm run data -- --rules-extra <file>   the same, for rules that should only apply with "extra rules" on
 *
 * No third-party cosmetic list is fetched automatically. Whether to bundle one,
 * and which, is a decision for a person; see docs/OPEN_QUESTIONS.md.
 *
 * Upstream files are treated as data only. Nothing from them is executed.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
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

const active = sources.filter((s) => s.enabled || withIds.has(s.id));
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

// Optional rule lists supplied by hand. Source 1 applies on the covered sites, source 2 only as "extra rules".
const suppliedRules: { file: string; rules: number; extra: boolean }[] = [];
for (const [option, src] of [['--rules', 1], ['--rules-extra', 2]] as const) {
  for (const file of flag(option)) {
    const count = importRules(`${option} ${basename(file)}`, readFileSync(resolve(file), 'utf8'), src);
    console.log(`  ${basename(file)}: ${count} rules`);
    suppliedRules.push({ file: basename(file), rules: count, extra: src === 2 });
  }
}
console.log('  skipped lines by reason:', JSON.stringify(skipped));
writeJson('cosmetic.json', index);

/* -------------------------------- image hosts ------------------------------- */

console.log('image hosts');
const imageDomains = new Set<string>();
const imagePaths = new Set<string>();
const imagePatterns = new Set<string>();

function importUBlacklist(text: string): void {
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('@')) continue;
    const pattern = /^\/(.+)\/([a-z]*)$/.exec(line);
    if (pattern && pattern[1]) {
      try {
        new RegExp(pattern[1], pattern[2]?.includes('i') ? 'i' : '');
        imagePatterns.add(pattern[2]?.includes('i') ? `${pattern[1]}\ti` : pattern[1]);
      } catch {
        /* skip patterns JavaScript cannot compile */
      }
      continue;
    }
    const match = /^\*:\/\/(?:\*\.)?([^/\s]+)(\/.*)$/.exec(line);
    if (!match || !match[1] || !match[2]) continue;
    const host = match[1].toLowerCase().replace(/^www\./, '');
    const path = match[2];
    if (path === '/*' || path === '/') imageDomains.add(host);
    else imagePaths.add(`${host}|${path.replace(/\*$/, '')}`);
  }
}

const laylavish = byId.get('laylavish');
if (laylavish) {
  const dir = repoDir(laylavish);
  importUBlacklist(read(dir, 'list_uBlacklist.txt'));
  importUBlacklist(read(dir, 'list_uBlacklist_nuclear.txt'));
  record(laylavish, dir, { domains: imageDomains.size, paths: imagePaths.size, patterns: imagePatterns.size });
}
writeJson('image-hosts.json', {
  domains: [...imageDomains].sort(),
  paths: [...imagePaths].sort(),
  patterns: [...imagePatterns].sort(),
});

/* ------------------------------- music artists ------------------------------ */

console.log('music artists');
const spotifyIds = new Set<string>();
const appleIds = new Set<string>();
const ytChannelIds = new Set<string>();
const artistNames = new Set<string>();

function addName(name: unknown): void {
  if (typeof name !== 'string') return;
  const n = name.trim().toLowerCase();
  if (n.length >= 2) artistNames.add(n);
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
    spotifyIds.add(id);
    addName(name);
    n++;
  }
  record(cennoxx, dir, { artists: n });
}

const soul = byId.get('souloverai');
if (soul) {
  const dir = repoDir(soul);
  const artists = JSON.parse(read(dir, 'dist/artists.json')) as Record<string, unknown>[];
  let n = 0;
  for (const artist of artists) {
    if (artist.removed === true) continue;
    if (typeof artist.spotify === 'string' && /^[A-Za-z0-9]{22}$/.test(artist.spotify)) spotifyIds.add(artist.spotify);
    if (typeof artist.apple === 'string' && /^\d+$/.test(artist.apple)) appleIds.add(artist.apple);
    if (typeof artist.youtube === 'string' && /^UC[\w-]{22}$/.test(artist.youtube)) ytChannelIds.add(artist.youtube);
    addName(artist.name);
    n++;
  }
  record(soul, dir, { artists: n });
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
  console.log(`  NOTE: ${aislist.name} is ${aislist.license}. Do not ship it in a commercial build without permission.`);
}

writeJson('lists.json', {
  ytHandles: [...ytHandles].sort().join('\n'),
  ytChannelIds: [...ytChannelIds].sort().join('\n'),
  spotifyArtists: [...spotifyIds].sort().join('\n'),
  appleArtists: [...appleIds].sort().join('\n'),
  artistNames: [...artistNames].sort().join('\n'),
});

for (const supplied of suppliedRules) {
  lock.push({
    id: `rules:${supplied.file}`,
    name: `${supplied.file} (${supplied.extra ? 'extra ' : ''}rule list supplied at build time)`,
    url: '',
    license: 'see the list itself',
    commercialUse: false,
    commit: '',
    counts: { rules: supplied.rules },
  });
}

writeJson('sources.lock.json', {
  generatedAt: new Date().toISOString().slice(0, 10),
  sources: lock,
  totals: {
    cosmeticRules: index.rules.length,
    cosmeticHosts: Object.keys(index.exact).length + Object.keys(index.entity).length,
    ytHandles: ytHandles.size,
    ytChannelIds: ytChannelIds.size,
    spotifyArtists: spotifyIds.size,
    appleArtists: appleIds.size,
    artistNames: artistNames.size,
    imageDomains: imageDomains.size,
    imagePaths: imagePaths.size,
    imagePatterns: imagePatterns.size,
  },
});
console.log('done');
