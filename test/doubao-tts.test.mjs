import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { defaultDoubaoSpeaker, doubaoNarrationSequence, recordingVoiceStyle, synthesizeDoubao } from '../doubao-tts.mjs';

test('Doubao narration reads split NDJSON audio through the completion event', async () => {
  const events=[];
  const audio = await synthesizeDoubao('开始录屏。', { key: 'test-only', speechRate: 6,onUsage:event=>events.push(event) }, async (url, options) => {
    assert.equal(url, 'https://openspeech.bytedance.com/api/v3/tts/unidirectional');
    assert.equal(options.headers['X-Api-Key'], 'test-only');
    assert.equal(options.headers['X-Api-Resource-Id'], 'seed-tts-2.0');
    assert.equal(options.headers['X-Control-Require-Usage-Tokens-Return'],'text_words');
    assert.match(options.headers['X-Api-Request-Id'], /^[\da-f-]{36}$/);
    assert.equal(options.redirect, 'error');
    assert.deepEqual(JSON.parse(options.body).req_params, { text: '开始录屏。', speaker: defaultDoubaoSpeaker,
      audio_params: { format: 'mp3', sample_rate: 24000, speech_rate: 6 } });
    const encoder = new TextEncoder();
    return new Response(new ReadableStream({ start(controller) {
      for (const chunk of ['{"code":0,"data":"AQ', 'I="}\r\n{"code":0,"data":"AwQ=","usage":{"text_words":5}}\n', '{"code":20000000,"data":null}']) controller.enqueue(encoder.encode(chunk));
      controller.close();
    } }));
  });
  assert.deepEqual(audio, Buffer.from([1, 2, 3, 4]));
  assert.equal(events.length,1);
  assert.equal(events[0].billedWords,5);
});

test('a partial stream and an upstream auth error never produce a narration file', async () => {
  const config = { key: 'test-only' };
  await assert.rejects(synthesizeDoubao('开始录屏。', config, async () => new Response('{"code":0,"data":"AQI="}\n')), /未返回完整音频/);
  await assert.rejects(synthesizeDoubao('开始录屏。', config, async () => new Response('{"code":45000000,"message":"test-only"}\n')), error =>
    error.status === 422 && /鉴权失败/.test(error.message) && !error.message.includes('test-only'));
});

test('a continuous voice take uses one style and provider context, and caches only completed takes', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'biai-narration-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const config = { key: 'test-only', speaker: 'configured-speaker', speechRate: -5 };
  const calls = [];
  let fail = true;
  const request = async (_, options) => {
    const { req_params: params } = JSON.parse(options.body);
    calls.push(params);
    return new Response(fail && params.text === '核对计划。' ? '{"code":0,"data":"AQI="}\n' : '{"code":20000000,"data":"AQI="}\n');
  };
  const lines = ['填写资料。', '核对计划。'];
  await assert.rejects(doubaoNarrationSequence(directory, lines, config, request), /未返回完整音频/);
  assert.deepEqual(await readdir(directory), []);
  fail = false;
  const paths = await doubaoNarrationSequence(directory, lines, config, request);
  assert.deepEqual(await Promise.all(paths.map(path => readFile(path))), [Buffer.from([1, 2]), Buffer.from([1, 2])]);
  assert.deepEqual(await doubaoNarrationSequence(directory, lines, config, request), paths);
  assert.equal(calls.length, 4);
  assert.deepEqual(calls.map(params => params.text), [...lines, ...lines]);
  const additions = calls.map(params => JSON.parse(params.additions));
  const [failed, , completed, continued] = additions;
  assert.match(completed.section_id, /^[\da-f-]{36}$/);
  assert.equal(completed.section_id, continued.section_id);
  assert.notEqual(failed.section_id, completed.section_id);
  assert.deepEqual(additions.map(params => params.context_texts), Array.from({ length: 4 }, () => [recordingVoiceStyle]));
  assert.ok(calls.every(params => params.speaker === config.speaker && params.audio_params.speech_rate === config.speechRate));
  await doubaoNarrationSequence(directory, ['填写资料。', '保存计划。'], config, request);
  assert.equal(calls.length, 6);
  assert.notEqual(JSON.parse(calls[4].additions).section_id, completed.section_id);
});
