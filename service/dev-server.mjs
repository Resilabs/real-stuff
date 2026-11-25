#!/usr/bin/env node
// Development stand-in for the Real Stuff classifier service.
//
// It speaks the contract in docs/CLASSIFIER_API.md and nothing more: there are
// no accounts, no billing and no rate limits, and it only listens on this
// computer. It exists to try engines and to exercise the Pro path end to end.
//
//   node service/dev-server.mjs
//       mock engine (a test double), licence key "dev"
//   ENGINE=llm LLM_URL=http://localhost:11434/v1 LLM_MODEL=<model> node service/dev-server.mjs
//       ask a language model; add LLM_KEY=<key> for a hosted provider
//
// In the extension: Settings, Real Stuff Pro, key "dev", service http://localhost:8787
import http from 'node:http';
import { engineFromEnv } from './engines.mjs';
import { createClassifierHandler } from './handler.mjs';

const port = Number(process.env.PORT ?? 8787);
const keys = (process.env.KEYS ?? 'dev').split(',').map((key) => key.trim()).filter(Boolean);
const { name, engine } = engineFromEnv();
const handler = createClassifierHandler({ engine, keys, engineName: name });

http
  .createServer((req, res) => {
    handler(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  })
  .listen(port, '127.0.0.1', () => {
    console.log(`Real Stuff development classifier on http://localhost:${port} (engine: ${name}, keys: ${keys.length})`);
  });
