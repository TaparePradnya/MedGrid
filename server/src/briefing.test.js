import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { explainInsight } from './briefing.js';

const insight = { recommended_action: 'Procure five units.' };
const original = process.env.GEMINI_API_KEY;
afterEach(() => {
  if (original === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = original;
});
test('unconfigured briefing uses the planner', async () => {
  delete process.env.GEMINI_API_KEY;
  assert.equal((await explainInsight(insight)).explanation, insight.recommended_action);
});
test('Gemini explanations reuse identical evidence', async t => {
  process.env.GEMINI_API_KEY = 'test';
  const call = t.mock.method(globalThis, 'fetch', async () => Response.json({ candidates: [{ content: { parts: [{ text: 'Review purchase.' }] } }] }));
  assert.equal((await explainInsight(insight)).provider, 'Gemini');
  assert.equal((await explainInsight(insight)).explanation, 'Review purchase.');
  assert.equal(call.mock.callCount(), 1);
});
test('provider outage surfaces an error', async t => {
  process.env.GEMINI_API_KEY = 'test';
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));
  await assert.rejects(explainInsight({ id: 'outage' }), /unavailable/);
});
test('empty provider response surfaces an error', async t => {
  process.env.GEMINI_API_KEY = 'test';
  t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  await assert.rejects(explainInsight({ id: 'empty' }), /no explanation/);
});
