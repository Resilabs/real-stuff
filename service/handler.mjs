// The classifier service contract (docs/CLASSIFIER_API.md) as a plain Node
// request handler. Shared by the development server and the browser test, so
// the contract the extension is tested against is the one written down.
import { createHash } from 'node:crypto';

const CORS = {
  // Requests carry a bearer key and no cookies, so any origin may ask.
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Max-Age': '600',
};

export const SERVICE_LIMITS = { items: 32, chars: 4000, bodyBytes: 256 * 1024, cacheEntries: 50_000 };

function reply(res, status, body) {
  res.writeHead(status, { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('too large'));
        req.destroy();
      } else {
        chunks.push(chunk);
      }
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/**
 * @param {object} options
 * @param {(text: string) => Promise<number | null>} options.engine  Scores one text: 0 = a person, 1 = AI, null = cannot say.
 * @param {Iterable<string>} options.keys  Licence keys that are accepted.
 * @param {string} [options.engineName]
 * @returns {((req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>) & { stats: { requests: number, items: number, engineCalls: number } }}
 */
export function createClassifierHandler({ engine, keys, engineName = 'unnamed' }) {
  const accepted = new Set(keys);
  /** Text hash -> score. The same viral post is scored once, whoever asks. */
  const cache = new Map();
  const stats = { requests: 0, items: 0, engineCalls: 0 };

  const handler = async (req, res) => {
    const path = new URL(req.url ?? '/', 'http://service').pathname.replace(/\/+$/, '');
    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS).end();
      return;
    }
    const key = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '')?.[1]?.trim() ?? '';
    if (!accepted.has(key)) {
      reply(res, 401, { error: 'unknown key' });
      return;
    }
    if (req.method === 'GET' && path.endsWith('/v1/licence')) {
      reply(res, 200, { plan: 'pro' });
      return;
    }
    if (req.method === 'POST' && path.endsWith('/v1/classify')) {
      let payload;
      try {
        payload = JSON.parse(await readBody(req, SERVICE_LIMITS.bodyBytes));
      } catch {
        reply(res, 400, { error: 'the body is not JSON, or is too large' });
        return;
      }
      const items = Array.isArray(payload?.items) ? payload.items : null;
      if (!items || items.length > SERVICE_LIMITS.items) {
        reply(res, 400, { error: `"items" must be a list of at most ${SERVICE_LIMITS.items}` });
        return;
      }
      stats.requests++;
      const results = [];
      for (const item of items) {
        if (!item || typeof item.id !== 'string' || item.id.length > 64 || item.kind !== 'text' || typeof item.text !== 'string') continue;
        stats.items++;
        const text = item.text.slice(0, SERVICE_LIMITS.chars);
        // The cache is keyed by a hash made here, never by the id the caller sent.
        const hash = createHash('sha256').update(text).digest('hex').slice(0, 32);
        let ai = cache.get(hash);
        if (ai === undefined) {
          stats.engineCalls++;
          try {
            ai = await engine(text);
          } catch {
            ai = null;
          }
          if (typeof ai === 'number' && Number.isFinite(ai)) {
            ai = Math.min(1, Math.max(0, ai));
            if (cache.size >= SERVICE_LIMITS.cacheEntries) cache.delete(cache.keys().next().value);
            cache.set(hash, ai);
          } else {
            ai = null;
          }
        }
        if (ai !== null) results.push({ id: item.id, ai });
      }
      reply(res, 200, { results, engine: engineName });
      return;
    }
    reply(res, 404, { error: 'not found' });
  };
  handler.stats = stats;
  return handler;
}
