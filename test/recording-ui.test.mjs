import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as ready } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createRecordingControls } from '../web/recording.js';
import { recordingLayouts } from '../recording-media.mjs';

test('workbench shows queued, in-progress and failed analysis in both tabs and retries with the same parameters', async t => {
  const { window } = new JSDOM('<article></article>');
  t.after(() => window.close());
  const { document } = window;
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new window.Event('close')); };
  const sources = [{ id: 'first', name: 'front.mp4' }, { id: 'second', name: 'detail.mov' }];
  const batch = { id: 'batch', stage: 'queued', fileName: 'front.mp4', sourceFileId: 'first', created: 1, clips: [], sources, goals: '产品介绍', language: 'en' };
  let status = batch;
  const controls = createRecordingControls({ document, appPath: '/', escape: String, formatDate: String,
    request: async route => {
      if (route === 'projects/project/recordings') return [batch];
      if (route === 'recordings/batch' && status instanceof Error) throw status;
      if (route === 'recordings/batch') return status;
      throw Error(route);
    }
  });
  const host = document.querySelector('article');
  await controls.mount(host, { id: 'project', name: '测试项目', recordings: sources }, 'live');
  t.after(() => controls.unmount());
  const progress = host.querySelector('[data-recording-progress]');
  const refresh = host.querySelector('[data-recording-refresh]');
  const retry = host.querySelector('[data-recording-reanalyze]');
  assert.match(progress.textContent, /等待分析.*已收到 2 段/s);
  assert.equal(retry.hidden, true);
  host.querySelector('[data-recording-tab="source"]').click();
  assert.equal(host.querySelectorAll('[data-source-file-view] option').length, 2);
  assert.equal(progress.hidden, false);
  status = { ...batch, stage: 'analyzing', analysisProgress: { phase: 'source', completed: 1, total: 2, updatedAt: 2 } };
  refresh.click();
  await ready();
  assert.match(progress.textContent, /正在分析第 2\/2 段原片 · detail\.mov/);
  status = Error('offline');
  refresh.click();
  await ready();
  assert.match(progress.textContent, /暂时无法刷新/);
  status = { ...batch, stage: 'failed', analysisError: '同一批次的源视频总时长最多 6 分钟。' };
  refresh.click();
  await ready();
  assert.match(progress.textContent, /分析失败.*总时长最多 6 分钟/s);
  assert.doesNotMatch(progress.textContent, /暂时无法刷新/);
  assert.equal(retry.hidden, false);
  retry.click();
  const form = document.querySelector('dialog[open] form');
  assert.equal(form.elements.goals.value, '产品介绍');
  assert.equal(form.elements.language.value, 'en');
  assert.equal(form.querySelector('[name=extraProjectFile][value=second]').checked, true);
});

test('multiple project sources can be submitted, previewed, replaced and reordered in the recording editor', async t => {
  const {window}=new JSDOM('<article></article>');
  t.after(()=>window.close());
  const {document}=window;
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  window.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new window.Event('close'));};
  window.HTMLMediaElement.prototype.pause=()=>{};
  window.HTMLMediaElement.prototype.play=async()=>{};
  window.HTMLElement.prototype.scrollIntoView=()=>{};
  const sources=[{id:'first',name:'main.mp4',duration:21},{id:'second',name:'detail.mov',duration:9}];
  const scenes=[{sourceId:'second',label:'细节',start:2,end:7}];
  const shots=[{sourceId:'first',start:10,end:15,text:'第一段旁白'},{sourceId:'second',start:1,end:4,text:'第二段旁白'}];
  const clip={purpose:'clip',title:'商品展示',status:'draft',editable:true,draftRevision:1,draftReady:true};
  const batch={id:'batch',fileName:'main.mp4',sourceDuration:21,sources,scenes,stage:'ready',clips:[clip]};
  const requests=[];
  const controls=createRecordingControls({document,appPath:'/agent/',escape:String,formatDate:String,upload(){},
    request:async(route,body)=>{
      requests.push({route,body});
      if(route==='projects/project/recordings')return [];
      if(route==='recordings' && requests.filter(item=>item.route==='recordings').length===1)throw Error('提交结果暂未返回');
      if(route==='recordings'||route.endsWith('/draft'))return batch;
      if(route.endsWith('/edit'))return {revision:1,title:'商品展示',layout:'16:9',format:'16:9',sourceDuration:21,scenes,sources,shots,layouts:recordingLayouts};
      return {};
    }});
  const host=document.querySelector('article');
  await controls.mount(host,{id:'project',name:'商品',recordings:sources},'mock');
  controls.newSource();
  let form=document.querySelector('dialog[open] form');
  form.elements.projectFile.value='first';
  form.querySelector('[name=extraProjectFile][value=second]').checked=true;
  form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  await ready();
  assert.equal(requests.filter(item=>item.route==='recordings').length,1);
  assert.match(form.querySelector('[data-recording-error]').textContent,/提交结果暂未返回/);
  form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  await ready();
  const [firstAttempt,retry]=requests.filter(item=>item.route==='recordings');
  assert.deepEqual(firstAttempt.body.fileIds,['first','second']);
  assert.deepEqual(retry.body,firstAttempt.body);
  host.querySelector('[data-edit-recording]').click();
  await ready();
  const editor=document.querySelector('.recording-editor');
  form=editor.querySelector('form');
  assert.match(form.querySelector('[data-shot-navigation]').textContent,/main\.mp4.*00:10\.000–00:15\.000.*detail\.mov/s);
  const select=form.querySelector('[data-shot-source]');
  select.value='second';
  select.dispatchEvent(new window.Event('change',{bubbles:true}));
  const firstRow=form.querySelector('[data-shot]');
  assert.equal(firstRow.querySelector('[data-start]').value,'');
  assert.match(editor.querySelector('video').getAttribute('src'),/file=second$/);
  firstRow.querySelector('[data-scene]').value='0';
  firstRow.querySelector('[data-scene]').dispatchEvent(new window.Event('change',{bubbles:true}));
  const drag=new window.Event('dragstart',{bubbles:true,cancelable:true});
  Object.defineProperty(drag,'dataTransfer',{value:{setData(){}}});
  form.querySelector('[data-select-shot="0"]').dispatchEvent(drag);
  form.querySelector('[data-select-shot="1"]').dispatchEvent(new window.Event('drop',{bubbles:true,cancelable:true}));
  form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  await ready();
  assert.deepEqual(requests.find(item=>item.route.endsWith('/draft')).body.shots,
    [shots[1],{sourceId:'second',start:2,end:7,text:'第一段旁白'}]);
});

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
  assert.equal(document.querySelector('#recording-title').textContent, '素材成片');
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

test('the mounted recording workspace exposes source steps, versioned previews, and an explicit single-clip redo', async t => {
  const {window} = new JSDOM('<article></article>');
  t.after(() => window.close());
  const {document} = window;
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new window.Event('close')); };
  window.HTMLMediaElement.prototype.play = async () => {};
  window.HTMLMediaElement.prototype.pause = () => {};
  const clip = {purpose:'tutorial', title:'操作教程', revision:2, status:'completed', editable:true,
    result:{revision:2, duration:20, format:'9:16', exports:['video','cover','subtitles']},
    history:[{revision:2,exports:['video','cover','subtitles']},{revision:1,exports:['video']}]};
  const batch = {id:'batch', sourceFileId:'source', fileName:'screen.mp4', sourceDuration:78, created:1, analyzed:true, stage:'ready',
    scenes:[{label:'打开项目',start:4.25,end:8}], clips:[clip]};
  const requests = [];
  const controls = createRecordingControls({document, appPath:'/agent/', escape:String, formatDate:String, upload() {},
    request:async (route, body) => {
      requests.push({route,body});
      if (route === 'projects/project/recordings') return [batch];
      if (route.includes('/report?')) return {title:clip.title, duration:20, format:'9:16', language:'en', shots:[], quality:{decoded:true}};
      if (route.endsWith('/redo')) return {...batch, clips:[{...clip, revision:3, status:'queued'}]};
      throw Error(route);
    }
  });
  const host = document.querySelector('article');
  await controls.mount(host,{id:'project',name:'录屏验收'},'mock');
  host.querySelector('[data-recording-tab="source"]').click();
  assert.match(host.querySelector('[data-recording-source]').textContent,/00:04.250–00:08.000.*打开项目/s);
  const source = host.querySelector('[data-recording-source] video');
  host.querySelector('[data-source-scene]').click();
  assert.equal(source.currentTime,4.25);
  host.querySelector('[data-recording-reanalyze]').click();
  const form = document.querySelector('dialog[open] form');
  assert.match(form.textContent, /选择源视频.*核对成片草稿.*制作所选视频/s);
  assert.match(form.textContent, /商品实拍、软件录屏、服务演示或游戏实机/);
  assert.equal(form.querySelector('[type="submit"]').textContent, '分析源视频');
  assert.equal(form.elements.projectFile.value,'source');
  assert.ok(form.elements.recording.multiple);
  form.querySelector('[data-source-close]').click();
  assert.equal(requests.length,1);

  host.querySelector('[data-recording-tab="clips"]').click();
  host.querySelector('[data-preview]').click();
  await ready();
  const dialog = document.querySelector('dialog[open]');
  assert.match(dialog.textContent,/预览成片/);
  const select = dialog.querySelector('[data-review-version]');
  select.value = '1';
  select.dispatchEvent(new window.Event('change',{bubbles:true}));
  await ready();
  assert.match(dialog.querySelector('video').src,/v=1$/);
  dialog.querySelector('[data-open-full-review]').click();
  await ready();
  assert.equal(dialog.querySelector('[data-review-form]'),null);
  assert.match(dialog.querySelector('.recording-downloads a').href,/v=1&download=1$/);
  dialog.querySelector('[data-review-close]').click();

  host.querySelector('[data-redo]').click();
  assert.equal(requests.some(call=>call.route.endsWith('/redo')),false);
  document.querySelector('[data-redo-confirm]').click();
  await ready();
  assert.deepEqual(requests.at(-1),{route:'recordings/batch/tutorial/redo',body:{revision:2}});
  assert.match(host.querySelector('[data-recording-clips]').textContent,/第 2 版/);
  controls.unmount();
});
