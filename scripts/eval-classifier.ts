/**
 * Measure a classifier engine before trusting it. Runs labelled samples
 * through the service and prints, for several cut-off scores, how much AI text
 * would be caught and how often a person's own writing would be hidden.
 *
 *   npm run eval -- --data samples.jsonl [--service http://localhost:8787] [--key dev]
 *
 * samples.jsonl holds one JSON object per line:
 *   {"text": "...", "label": "ai"}      or      {"text": "...", "label": "human"}
 *
 * Texts go through the same sampling as the extension, so posts that are too
 * short for the extension to ask about are skipped here as well.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { REVIEW, reviewSample, servicePath } from '../src/shared/pro';

export interface Scored {
  label: 'ai' | 'human';
  score: number | null;
}

export interface Tally {
  cut: number;
  aiCaught: number;
  aiTotal: number;
  humanHidden: number;
  humanTotal: number;
}

/** What hiding at `cut` would do to samples that received a score. */
export function tallyAt(rows: Scored[], cut: number): Tally {
  const judged = rows.filter((row): row is { label: 'ai' | 'human'; score: number } => row.score !== null);
  const ai = judged.filter((row) => row.label === 'ai');
  const human = judged.filter((row) => row.label === 'human');
  return {
    cut,
    aiCaught: ai.filter((row) => row.score >= cut).length,
    aiTotal: ai.length,
    humanHidden: human.filter((row) => row.score >= cut).length,
    humanTotal: human.length,
  };
}

const percent = (part: number, whole: number): string => (whole === 0 ? 'n/a' : `${((100 * part) / whole).toFixed(1)}%`);

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const arg = (name: string, fallback = ''): string => {
    const at = args.indexOf(`--${name}`);
    return at >= 0 ? (args[at + 1] ?? fallback) : fallback;
  };
  const file = arg('data');
  if (!file) throw new Error('Usage: npm run eval -- --data samples.jsonl [--service http://localhost:8787] [--key dev]');
  const service = arg('service', 'http://localhost:8787').replace(/\/+$/, '');
  const key = arg('key', 'dev');

  const samples: { label: 'ai' | 'human'; text: string }[] = [];
  let skipped = 0;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const row = JSON.parse(line) as { text?: unknown; label?: unknown };
    if ((row.label !== 'ai' && row.label !== 'human') || typeof row.text !== 'string') throw new Error(`Bad line: ${line.slice(0, 80)}`);
    const text = reviewSample(row.text);
    if (text) samples.push({ label: row.label, text });
    else skipped++;
  }

  const rows: Scored[] = [];
  for (let at = 0; at < samples.length; at += 16) {
    const batch = samples.slice(at, at + 16);
    const response = await fetch(servicePath(service, 'classify'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ v: 1, items: batch.map((sample, i) => ({ id: String(at + i), kind: 'text', text: sample.text })) }),
    });
    if (!response.ok) throw new Error(`The service answered ${response.status}`);
    const body = (await response.json()) as { results?: { id: string; ai: number }[] };
    const scores = new Map((body.results ?? []).map((result) => [result.id, result.ai]));
    batch.forEach((sample, i) => rows.push({ label: sample.label, score: scores.get(String(at + i)) ?? null }));
    process.stderr.write(`\rscored ${rows.length}/${samples.length}`);
  }
  process.stderr.write('\n');

  const unscored = rows.filter((row) => row.score === null).length;
  console.log(`${samples.length} samples sent, ${skipped} skipped as shorter than ${REVIEW.minChars} characters, ${unscored} without a score.`);
  console.log('cut-off   AI caught            people wrongly hidden');
  for (const cut of [0.5, 0.7, 0.8, 0.9, 0.95, 0.99]) {
    const t = tallyAt(rows, cut);
    const caught = `${t.aiCaught}/${t.aiTotal} (${percent(t.aiCaught, t.aiTotal)})`;
    const hidden = `${t.humanHidden}/${t.humanTotal} (${percent(t.humanHidden, t.humanTotal)})`;
    console.log(`${cut.toFixed(2).padEnd(9)} ${caught.padEnd(20)} ${hidden}${cut === REVIEW.hideAt ? '   <- the extension hides here' : ''}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(String(error instanceof Error ? error.message : error));
    process.exit(1);
  });
}
