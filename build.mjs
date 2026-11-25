// Build script: bundles the TypeScript entry points and copies static files into dist/.
//   node build.mjs            production build
//   node build.mjs --watch    rebuild on change
import { build, context } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(root, 'dist');
const watch = process.argv.includes('--watch');

const common = {
  bundle: true,
  target: ['chrome116', 'firefox128'],
  legalComments: 'none',
  logLevel: 'info',
  sourcemap: watch ? 'inline' : false,
  minify: false, // readable output makes store review and debugging easier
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

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await copyStatic();

const options = bundles.map((bundle) => ({ ...common, ...bundle, outdir: out, absWorkingDir: root }));
if (watch) {
  for (const option of options) await (await context(option)).watch();
  console.log('watching for changes (static files are copied once at start)');
} else {
  await Promise.all(options.map((option) => build(option)));
  console.log('built dist/');
}
