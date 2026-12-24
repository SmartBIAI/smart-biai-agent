import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planRecordingDrafts } from '../integrations.mjs';

const config = { provider: 'doubao', model: 'doubao-seed-2-1-lite-260915', key: 'fixture-key' };
const frames = [{ time: 0, url: 'data:image/jpeg;base64,AA==', candidate: 1 }];
const complete = { status: 'completed', output: [
  { type: 'reasoning', summary: [{ text: 'not the answer' }] },
  { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '{"drafts":[]}' }] }
] };

test('recording vision requests use structured output with reasoning disabled and pair screenshots with candidates', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const body = JSON.parse(options.body);
    assert.deepEqual(body.thinking, { type: 'disabled' });
    assert.deepEqual(body.text, { format: { type: 'json_object' } });
    assert.equal(body.store, false);
    assert.match(body.input[0].content[1].text, /0 秒.*候选 1/);
    assert.equal(body.input[0].content[2].image_url, frames[0].url);
    return Response.json(complete);
  });
  assert.deepEqual(await planRecordingDrafts(config, 'analyze a recording', { language: 'en' }, frames), { drafts: [] });
  assert.equal(fetch.mock.callCount(), 1);
});

test('recording vision falls back only for a format rejection and rejects a truncated answer', async t => {
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const body = JSON.parse(options.body);
    requests++;
    if (requests === 1) return Response.json({ error: { message: 'This endpoint does not support text.format' } }, { status: 400 });
    assert.equal(body.text, undefined);
    assert.deepEqual(body.thinking, { type: 'disabled' });
    return Response.json({ ...complete, status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } });
  });
  await assert.rejects(planRecordingDrafts(config, 'analyze a recording', {}, frames), /达到输出上限/u);
  assert.equal(requests, 2);
});
