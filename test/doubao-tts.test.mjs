import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultDoubaoSpeaker, synthesizeDoubao } from '../doubao-tts.mjs';

test('Doubao narration reads split NDJSON audio through the completion event', async () => {
  const audio = await synthesizeDoubao('开始录屏。', { key: 'test-only', speechRate: 6 }, async (url, options) => {
    assert.equal(url, 'https://openspeech.bytedance.com/api/v3/tts/unidirectional');
    assert.equal(options.headers['X-Api-Key'], 'test-only');
    assert.equal(options.headers['X-Api-Resource-Id'], 'seed-tts-2.0');
    assert.match(options.headers['X-Api-Request-Id'], /^[\da-f-]{36}$/);
    assert.equal(options.redirect, 'error');
    assert.deepEqual(JSON.parse(options.body).req_params, { text: '开始录屏。', speaker: defaultDoubaoSpeaker,
      audio_params: { format: 'mp3', sample_rate: 24000, speech_rate: 6 } });
    const encoder = new TextEncoder();
    return new Response(new ReadableStream({ start(controller) {
      for (const chunk of ['{"code":0,"data":"AQ', 'I="}\r\n{"code":0,"data":"AwQ="}\n', '{"code":20000000,"data":null}']) controller.enqueue(encoder.encode(chunk));
      controller.close();
    } }));
  });
  assert.deepEqual(audio, Buffer.from([1, 2, 3, 4]));
});

test('a partial stream and an upstream auth error never produce a narration file', async () => {
  const config = { key: 'test-only' };
  await assert.rejects(synthesizeDoubao('开始录屏。', config, async () => new Response('{"code":0,"data":"AQI="}\n')), /未返回完整音频/);
  await assert.rejects(synthesizeDoubao('开始录屏。', config, async () => new Response('{"code":45000000,"message":"test-only"}\n')), error =>
    error.status === 422 && /鉴权失败/.test(error.message) && !error.message.includes('test-only'));
});
