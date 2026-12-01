/**
 * Compiles rules/core.rules into data/generated/cosmetic.json.
 *
 *   npm run rules     after editing rules/core.rules (no network, lists untouched)
 *
 * `npm run data` runs this too, as part of a full import.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addToIndex, emptyIndex, parseLine, type RuleIndex, type SkipReason } from '../src/shared/cosmetic-syntax';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function buildRules(): RuleIndex {
  const index = emptyIndex();
  const skipped: Partial<Record<SkipReason, number>> = {};
  let added = 0;
  for (const raw of readFileSync(join(ROOT, 'rules', 'core.rules'), 'utf8').split(/\r?\n/)) {
    const result = parseLine(raw);
    if (result.ok) {
      addToIndex(index, result.line, 0);
      added++;
    } else if (result.reason !== 'comment') {
      skipped[result.reason] = (skipped[result.reason] ?? 0) + 1;
    }
  }
  console.log('cosmetic rules');
  console.log(`  own rules: ${added}`);
  console.log('  skipped lines by reason:', JSON.stringify({ own: skipped }));
  const out = join(ROOT, 'data', 'generated');
  mkdirSync(out, { recursive: true });
  const text = JSON.stringify(index);
  writeFileSync(join(out, 'cosmetic.json'), text + '\n');
  console.log(`  wrote data/generated/cosmetic.json (${(text.length / 1024).toFixed(0)} KB)`);
  return index;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) buildRules();
