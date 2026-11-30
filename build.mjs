// Build script: bundles the TypeScript entry points and copies static files.
//   node build.mjs               the public build, in dist/: what goes to the store. No Pro.
//   node build.mjs --pro         the same code with Real Stuff Pro, for development
//   node build.mjs --out <dir>   write somewhere other than dist/
//   node build.mjs --watch       rebuild on change
import { build, context } from 'esbuild';
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, rm, writeFile, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const watch = args.includes('--watch');
const pro = args.includes('--pro');
const outAt = args.indexOf('--out');
const out = path.resolve(root, outAt >= 0 ? (args[outAt + 1] ?? 'dist') : 'dist');

/**
 * The public build has no Pro. Wherever a source file has a ".public.ts" twin
 * next to it, the public build takes the twin: settings loses the Pro section
 * and the module that talks to a classifier service is replaced by an inert
 * one, so the package holds no code that could send anything anywhere.
 */
const publicEdition = {
  name: 'public-edition',
  setup(builder) {
    builder.onResolve({ filter: /^\.\.?\// }, (found) => {
      const twin = `${path.resolve(found.resolveDir, found.path)}.public.ts`;
      return existsSync(twin) ? { path: twin } : undefined;
    });
  },
};

const common = {
  bundle: true,
  target: ['chrome116', 'firefox128'],
  legalComments: 'none',
  logLevel: 'info',
  sourcemap: watch ? 'inline' : false,
  minify: false, // readable output makes store review and debugging easier
  plugins: pro ? [] : [publicEdition],
};

const bundles = [
  // The service worker is an ES module; everything else is a classic script.
  { entryPoints: { background: 'src/background/index.ts' }, format: 'esm' },
  { entryPoints: { content: 'src/content/main.ts', frames: 'src/content/frames.ts' }, format: 'iife' },
  { entryPoints: { popup: 'src/ui/popup.ts', options: 'src/ui/options.ts' }, format: 'iife' },
];

async function copyStatic() {
  await cp(path.join(root, 'static'), out, { recursive: true });
  const generated = path.join(root, 'data', 'generated');
  try {
    await access(path.join(generated, 'cosmetic.json'));
  } catch {
    throw new Error('data/generated is missing. Run "npm run data" first.');
  }
  await mkdir(path.join(out, 'data'), { recursive: true });
  await cp(generated, path.join(out, 'data'), { recursive: true });

  // The bundled lists come with attribution duties, so the notices travel with the build.
  await cp(path.join(root, 'THIRD_PARTY_NOTICES.md'), path.join(out, 'THIRD_PARTY_NOTICES.md'));

  // Keep the manifest version in step with package.json.
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  const manifestPath = path.join(out, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.version = pkg.version;
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
}

/** A public package must not be able to reach a classifier. Fail the build if it could. */
async function checkPublic() {
  const worker = await readFile(path.join(out, 'background.js'), 'utf8');
  const remote = worker.split('fetch(').slice(1).filter((rest) => !rest.startsWith('chrome.runtime.getURL('));
  if (remote.length > 0 || worker.includes('Bearer')) {
    throw new Error('The public build contains code that calls a remote service. Check the ".public.ts" twins.');
  }
  const settings = await readFile(path.join(out, 'options.js'), 'utf8');
  if (settings.includes('Licence key')) throw new Error('The public build still contains the Pro settings section.');
}

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await copyStatic();

const options = bundles.map((bundle) => ({ ...common, ...bundle, outdir: out, absWorkingDir: root }));
const where = path.relative(root, out) || '.';
if (watch) {
  for (const option of options) await (await context(option)).watch();
  console.log(`watching for changes in ${where}/ (static files are copied once at start)`);
} else {
  await Promise.all(options.map((option) => build(option)));
  if (!pro) await checkPublic();
  console.log(`built ${where}/ (${pro ? 'with Pro, for development' : 'public build, no Pro'})`);
}
