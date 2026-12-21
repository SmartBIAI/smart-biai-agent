import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as ready } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createRecordingControls } from '../web/recording.js';

test('the recording editor previews the original and submits explicit cuts and narration for one output', async t => {
  const { window } = new JSDOM('');
  t.after(() => window.close());
  const { document } = window;
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new window.Event('close')); };
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.HTMLMediaElement.prototype.play = async () => {};
  let paused = false;
  window.HTMLMediaElement.prototype.pause = () => { paused = true; };
  const shots = [
    { start: 0, end: 5, text: '原旁白一。' }, { start: 15, end: 24, text: '原旁白二。' }, { start: 26, end: 32, text: '原旁白三。' }
  ];
  const batch = { id: 'batch', fileName: 'source.mp4', created: 1, analyzed: true, clips: [
    { purpose: 'tutorial', title: '操作教程', revision: 1, status: 'completed', editable: true, result: { revision: 1, duration: 20, shotCount: 3, voiced: 3 } }
  ] };
  const sent = [];
  const controls = createRecordingControls({ document, appPath: '/agent/', escape: value => String(value), formatDate: String, upload() {},
    request: async (route, body, mode) => {
      sent.push({ route, body, mode });
      if (route === 'projects/project/recordings') return [batch];
      if (route.endsWith('/edit')) return { revision: 1, sourceDuration: 78, scenes: [{ label: '推广计划', start: 12.5, end: 21 }], shots };
      return { ...batch, clips: [{ ...batch.clips[0], revision: 2, status: 'queued' }] };
    }
  });
  await controls.open({ id: 'project', name: '录屏验收' }, 'mock');
  document.querySelector('[data-edit-recording="tutorial"]').click();
  await ready();
  const editor = document.querySelector('.recording-editor');
  const video = editor.querySelector('video');
  assert.match(video.getAttribute('src'), /\/agent\/api\/recordings\/batch\/source\?mode=mock/);
  const row = editor.querySelector('[data-shot]');
  assert.equal(row.querySelector('[data-end]').value, '00:05.000');
  const choice = row.querySelector('[data-scene]');
  choice.value = '0';
  choice.dispatchEvent(new window.Event('change', { bubbles: true }));
  row.querySelector('[data-end]').value = '00:19.750';
  row.querySelector('[data-play-shot]').click();
  assert.equal(video.currentTime, 12.5);
  video.currentTime = 20;
  video.dispatchEvent(new window.Event('timeupdate'));
  assert.equal(video.currentTime, 19.75);
  assert.equal(paused, true);

  row.querySelector('[data-narration]').value = '使用更新的旁白。';
  editor.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await ready();
  assert.deepEqual(sent.at(-1), { route: 'recordings/batch/tutorial/redo', mode: 'mock',
    body: { revision: 1, shots: [{ start: 12.5, end: 19.75, text: '使用更新的旁白。' }, ...shots.slice(1)] }
  });
  assert.equal(editor.open, false);
  assert.match(document.querySelector('[data-recording-clips]').textContent, /第 1 版/);
  controls.close();
});

test('confirmation sends only the currently selected ready drafts', async t => {
  const { window } = new JSDOM('');
  t.after(() => window.close());
  const { document } = window;
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new window.Event('close')); };
  const batch = { id: 'batch', stage: 'ready', fileName: 'screen.mp4', created: 1, analyzed: true, clips: [
    { purpose: 'full', title: '完整教程', status: 'draft', draftReady: true, editable: true, draftRevision: 2, plannedDuration: 40, format: '16:9', revision: 1 },
    { purpose: 'short', title: '局部操作', status: 'draft', draftReady: true, editable: true, draftRevision: 4, plannedDuration: 15, format: '9:16', revision: 1 },
    { purpose: 'manual', title: '自定义', status: 'draft', draftReady: false, editable: true, draftRevision: 1, format: '16:9', revision: 1 }
  ] };
  const calls = [];
  const controls = createRecordingControls({ document, appPath: '/', escape: String, formatDate: String, upload() {},
    request: async (route, body, mode) => {
      calls.push({ route, body, mode });
      if (route === 'projects/project/recordings') return [batch];
      return { ...batch, clips: batch.clips.map(clip => clip.purpose === 'short' ? { ...clip, status: 'queued' } : clip) };
    }
  });
  await controls.open({ id: 'project', name: '录屏验收' }, 'live');
  document.querySelector('[data-draft-choice="full"]').click();
  assert.equal(document.querySelector('[data-draft-choice="manual"]').disabled, true);
  document.querySelector('[data-confirm-recordings]').click();
  await ready();
  assert.deepEqual(calls.at(-1), { route: 'recordings/batch/confirm', mode: 'live', body: { selected: [{ purpose: 'short', revision: 4 }] } });
  assert.equal(document.querySelector('[data-draft-choice="full"]').checked, false);
  controls.close();
});
