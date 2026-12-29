import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createVoiceCatalog, parseOfficialVoices, rankRecordingVoices } from '../voice-catalog.mjs';

const sample = ['# 在线音色列表', '## 豆包语音合成模型2.0', '|通用场景|Vivi 2.0|zh_female_vv_uranus_bigtts|中文|',
  '|通用场景|小何 2.0|zh_female_xiaohe_uranus_bigtts|中文|', '|教育场景|测试老师|zh_male_teach_uranus_bigtts|中文|',
  '## 豆包语音合成模型2.0 外语音色列表', '|教学场景|English narrator|en_male_test_uranus_bigtts|英语|',
  '## 豆包语音合成模型1.0', '|通用场景|旧版|zh_female_old_mars_bigtts|中文|'].join('\n');

test('public directory imports only the 2.0 sections and ranks by narration language and purpose', () => {
  const html = `<script>window._ROUTER_DATA = ${JSON.stringify({ loaderData: { doc: { curDoc: { MDContent: sample } } } })}</script>`;
  const voices = parseOfficialVoices(html);
  assert.equal(voices.length, 4);
  assert.equal(voices.some(item => item.id.includes('_mars_')), false);
  const english = rankRecordingVoices(voices, { brand: 'Professional software' }, { title: 'Import tutorial', text: 'Choose a file, then press Next.' });
  assert.deepEqual(english.recommended.map(item => item.id), ['en_male_test_uranus_bigtts']);
  const chinese = rankRecordingVoices(voices, { brand: '专业的产品讲解' }, { title: '操作教程', text: '点击下一步，保存作品。' });
  assert.equal(chinese.recommended[0].id, 'zh_female_xiaohe_uranus_bigtts');
});

test('successful voice verification is scoped and a failed sync retains the last directory', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const voice = { id: 'zh_female_vv_uranus_bigtts', name: 'Vivi 2.0', languages: ['zh'], categories: '通用' };
  let offline = false;
  const catalog = createVoiceCatalog(db, { clock: () => 123, download: async () => {
    if (offline) throw Error('offline');
    return [voice];
  } });
  await catalog.sync();
  catalog.verify('key-a', voice.id);
  assert.equal(catalog.view('key-a').voices[0].verified, true);
  assert.equal(catalog.view('key-b').voices[0].verified, false);
  offline = true;
  await assert.rejects(catalog.sync(), /本地列表仍可使用/);
  assert.equal(catalog.view('key-a').synced, 123);
  assert.equal(catalog.view('key-a').total, 1);
});

test('public sync accepts a page larger than 4 MiB and stops once the directory script is complete', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const bytes = new TextEncoder().encode(`<script>window._ROUTER_DATA = ${JSON.stringify({ loaderData: { doc: { curDoc: { MDContent: sample } } } })}</script>`);
  const split = bytes.length - 4;
  const chunks = [new TextEncoder().encode(' '.repeat(5 * 1024 * 1024)), bytes.slice(0, split), bytes.slice(split)];
  let canceled = false, read = 0;
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({
    pull(controller) {
      if (read < chunks.length) controller.enqueue(chunks[read++]);
      else assert.fail('The remaining page should not be downloaded after the directory.');
    },
    cancel() { canceled = true; }
  }, { highWaterMark: 0 })));
  const catalog = createVoiceCatalog(db);
  await catalog.sync();
  assert.equal(catalog.view().source, 'public');
  assert.equal(catalog.view().total, 4);
  assert.ok(canceled);
});

test('oversized official pages stop reading and retain the previous successful catalog', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const page = `<script>window._ROUTER_DATA = ${JSON.stringify({ loaderData: { doc: { curDoc: { MDContent: sample } } } })}</script>`;
  t.mock.method(globalThis, 'fetch', async () => new Response(page));
  const catalog = createVoiceCatalog(db, { clock: () => 123 });
  await catalog.sync();
  let canceled = false;
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(1024 * 1024)); },
    cancel() { canceled = true; }
  }, { highWaterMark: 0 })));
  await assert.rejects(catalog.sync(), /已保留本地列表/);
  assert.ok(canceled);
  assert.equal(catalog.view().synced, 123);
  assert.equal(catalog.view().total, 4);
});
