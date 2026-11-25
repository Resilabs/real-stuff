import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { tallyAt } from '../../scripts/eval-classifier';
import { engineFromEnv, llm, mock, parseScore } from '../../service/engines.mjs';
import { SERVICE_LIMITS, createClassifierHandler } from '../../service/handler.mjs';

let server: http.Server | null = null;

async function start(engine: (text: string) => Promise<number | null>) {
  const handler = createClassifierHandler({ engine, keys: ['good'], engineName: 'test' });
  server = http.createServer((req, res) => void handler(req, res));
  await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (body: unknown, key = 'good') =>
    fetch(`${base}/v1/classify`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { base, post, stats: handler.stats };
}

afterEach(() => {
  server?.close();
  server = null;
});

describe('service contract', () => {
  it('answers the browser preflight without a key', async () => {
    const { base } = await start(mock);
    const response = await fetch(`${base}/v1/classify`, { method: 'OPTIONS' });
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(response.headers.get('access-control-allow-headers')).toContain('authorization');
  });

  it('refuses unknown keys', async () => {
    const { base, post } = await start(mock);
    expect((await post({ items: [] }, 'bad')).status).toBe(401);
    expect((await fetch(`${base}/v1/licence`)).status).toBe(401);
  });

  it('confirms the plan for a known key', async () => {
    const { base } = await start(mock);
    const response = await fetch(`${base}/v1/licence`, { headers: { Authorization: 'Bearer good' } });
    expect(await response.json()).toEqual({ plan: 'pro' });
  });

  it('scores each text once, whoever sends it and under whatever id', async () => {
    const engine = vi.fn(mock);
    const { post, stats } = await start(engine);
    const items = [
      { id: 'a', kind: 'text', text: 'Let us delve into the rich tapestry of synergy.' },
      { id: 'b', kind: 'text', text: 'Fixed the fence today.' },
      { id: 'c', kind: 'image', text: 'not text' },
    ];
    const first = (await (await post({ v: 1, items })).json()) as { results: unknown; engine: string };
    expect(first).toEqual({ results: [{ id: 'a', ai: 0.99 }, { id: 'b', ai: 0.02 }], engine: 'test' });
    const again = (await (await post({ v: 1, items: [{ id: 'renamed', kind: 'text', text: items[1]?.text }] })).json()) as { results: unknown };
    expect(again.results).toEqual([{ id: 'renamed', ai: 0.02 }]);
    expect(engine).toHaveBeenCalledTimes(2);
    expect(stats).toEqual({ requests: 2, items: 3, engineCalls: 2 });
  });

  it('leaves out texts the engine cannot judge, and survives an engine that throws', async () => {
    const { post } = await start(async (text) => {
      if (text === 'boom') throw new Error('engine down');
      return text === 'unsure' ? null : 5;
    });
    const response = await post({ items: [{ id: '1', kind: 'text', text: 'boom' }, { id: '2', kind: 'text', text: 'unsure' }, { id: '3', kind: 'text', text: 'fine' }] });
    expect(((await response.json()) as { results: unknown }).results).toEqual([{ id: '3', ai: 1 }]);
  });

  it('rejects bad requests', async () => {
    const { base, post } = await start(mock);
    expect((await post({ items: 'nope' })).status).toBe(400);
    expect((await post({ items: Array.from({ length: SERVICE_LIMITS.items + 1 }, () => ({})) })).status).toBe(400);
    const raw = await fetch(`${base}/v1/classify`, { method: 'POST', headers: { Authorization: 'Bearer good' }, body: '{not json' });
    expect(raw.status).toBe(400);
    expect((await fetch(`${base}/v1/other`, { headers: { Authorization: 'Bearer good' } })).status).toBe(404);
  });
});

describe('engines', () => {
  it.each([
    ['0.85', 0.85],
    ['Probability: 0.9', 0.9],
    ['1', 1],
    ['0', 0],
    ['I would say 0.25, roughly.', 0.25],
    ['85%', null],
    ['10', null],
    ['1.5', null],
    ['no idea', null],
    [undefined, null],
  ])('reads %j as %j', (reply, expected) => {
    expect(parseScore(reply)).toBe(expected);
  });

  it('asks a language model over the chat-completions format', async () => {
    const fetchImpl = vi.fn(async () => Response.json({ choices: [{ message: { content: '0.8' } }] }));
    const engine = llm({ url: 'http://localhost:11434/v1/', model: 'some-model', key: 'k', fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(await engine('A post.')).toBe(0.8);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://localhost:11434/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer k');
    const body = JSON.parse(String(init.body)) as { model: string; messages: { role: string; content: string }[] };
    expect(body.model).toBe('some-model');
    expect(body.messages.map((m) => m.role)).toEqual(['system', 'user']);
    expect(body.messages[1]?.content).toBe('A post.');
  });

  it('fails loudly when the model does', async () => {
    const engine = llm({ url: 'http://x/v1', model: 'm', fetchImpl: (async () => new Response('no', { status: 500 })) as unknown as typeof fetch });
    await expect(engine('A post.')).rejects.toThrow('500');
  });

  it('picks the engine from the environment', () => {
    expect(engineFromEnv({}).name).toBe('mock');
    expect(engineFromEnv({ ENGINE: 'llm', LLM_URL: 'http://x/v1', LLM_MODEL: 'm' }).name).toBe('llm:m');
    expect(() => engineFromEnv({ ENGINE: 'llm' })).toThrow('LLM_URL');
    expect(() => engineFromEnv({ ENGINE: 'magic' })).toThrow('Unknown ENGINE');
  });
});

describe('evaluation tally', () => {
  it('counts what a cut-off would catch and what it would wrongly hide', () => {
    const rows = [
      { label: 'ai' as const, score: 0.95 },
      { label: 'ai' as const, score: 0.6 },
      { label: 'ai' as const, score: null },
      { label: 'human' as const, score: 0.92 },
      { label: 'human' as const, score: 0.1 },
      { label: 'human' as const, score: 0.2 },
    ];
    expect(tallyAt(rows, 0.9)).toEqual({ cut: 0.9, aiCaught: 1, aiTotal: 2, humanHidden: 1, humanTotal: 3 });
    expect(tallyAt(rows, 0.5)).toMatchObject({ aiCaught: 2, humanHidden: 1 });
  });
});
