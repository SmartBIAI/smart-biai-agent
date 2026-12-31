import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createMockRequest } from './helpers/mock-api.mjs';
import { normalizeGenerationIntent } from '../generation-models.js';
import { accountCountry } from '../web/account-properties.js';
import { createAccountTagControls } from '../web/account-tag-controls.js';
import { createAutomationControls } from '../web/automation.js';
import { createContentControls } from '../web/content-operations.js';
import { accountTagScope, createAccountTags } from '../account-tags.mjs';
import { DatabaseSync } from 'node:sqlite';
import { accounts as defaultAccounts, mockAccountWorks } from '../mock.mjs';

async function until(check, label) {
  for (let index = 0; index < 150; index++) { const result = check(); if (result) return result; await wait(20); }
  throw new Error(`Timed out: ${label}`);
}

async function app({ agentReply, initialAccounts, initialPublications, initialGenerations, initialImages, initialConversations, initialProjects = [], initialFiles = [], agentPlanner, agentEnabled, initialTags, retryPublish, historyWorks = mockAccountWorks, mobile = false, savedMode = 'mock', publicDemo = false } = {}) {
  const { window } = new JSDOM('', { url: 'https://example.com/agent/', runScripts: 'outside-only', pretendToBeVisual: true });
  if (savedMode !== null) window.sessionStorage.setItem('biai:/agent/-mode', savedMode);
  window.matchMedia = () => ({ matches: mobile, addEventListener() {} });
  window.HTMLDialogElement.prototype.showModal ||= function () { this.open = true; };
  window.HTMLDialogElement.prototype.close ||= function () { this.open = false; this.dispatchEvent(new window.Event('close')); };
  window.HTMLElement.prototype.scrollTo ||= function () {};
  window.normalizeGenerationIntent = normalizeGenerationIntent;
  Object.assign(window, { accountCountry, createAccountTagControls, createAutomationControls, createContentControls });
  const tagDb = new DatabaseSync(':memory:');
  tagDb.exec('PRAGMA foreign_keys=ON');
  const tagStore = createAccountTags(tagDb), scope = accountTagScope('mock');
  tagStore.remember(scope, initialAccounts || defaultAccounts);
  if (initialTags) initialTags(tagStore, scope);
  let clock = Date.now();
  window.Date.now = () => clock;
  const requests = [];
  const storage = new Map();
  if(agentEnabled)storage.set('ui',JSON.stringify({generations:initialGenerations||[],images:initialImages||[],publications:initialPublications||[],conversations:initialConversations||[]}));
  const request = createMockRequest({ storage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) }, key: 'ui', now: () => clock, planner:agentPlanner });
  window.fetch = async (url, options = {}) => {
    const path = String(url).split('/api/')[1];
    const body = typeof options.body === 'string' ? JSON.parse(options.body) : options.body;
    requests.push({ path, body, mode: options.headers?.['X-BIAI-Mode'] });
    try {
      const workPage = path.match(/^accounts\/(\d+)\/works\?(.+)$/);
      const query = workPage && new URLSearchParams(workPage[2]);
      if (path.startsWith('assets/files?')) {
        const filter = new URLSearchParams(path.split('?')[1]);
        const items = initialFiles.filter(file => (!filter.get('type') || file.type === filter.get('type')) &&
          (!filter.get('source') || file.source === filter.get('source')) && file.name.includes(filter.get('q') || ''));
        const offset = Number(filter.get('offset') || 0);
        return { ok: true, status: 200, json: async () => ({ items: items.slice(offset, offset + 20), nextOffset: offset + 20 < items.length ? offset + 20 : null }) };
      }
      if (path.startsWith('assets/files/')) return { ok: true, status: 200, json: async () => initialFiles.find(file => file.id === path.split('/').at(-1)) };
      let data = workPage ? await historyWorks(workPage[1], Number(query.get('pageNo')), {
        source: query.get('source') ?? 'all', order: query.get('order') ?? 'newest',
        publications: (initialPublications || []).filter(item => item.accountId === workPage[1])
      }) :
        path === 'accounts' ? { accounts: initialAccounts || defaultAccounts, limited: false } :
        path === 'projects' ? initialProjects :
        retryPublish && /^publications\/[^/]+\/retry$/.test(path) ? await retryPublish(path.split('/')[1], body) :
        path === 'account-tags' ? body ? tagStore.save(scope, body) : tagStore.snapshot(scope) :
        path === 'account-tags/assign' ? tagStore.assign(scope, body) : path === 'account-tags/delete' ? tagStore.remove(scope, body) :
        path === 'files' ? { id: 'ff5a283c-aec3-4c8e-828f-4146cde85334', name: body.name, size: body.size } : path === 'agent' && agentReply ? agentReply : await request(path, body);
      if (path === 'bootstrap' && initialAccounts) data = { ...data, accounts: initialAccounts };
      if (path === 'bootstrap' && agentEnabled) data = { ...data, agent:{enabled:true} };
      if (path === 'bootstrap') data = { ...data, accountTags: tagStore.snapshot(scope) };
      if (path === 'publications' && !body && initialPublications) data = structuredClone(initialPublications);
      if (path === 'generations' && !body && initialGenerations) data = structuredClone(initialGenerations);
      if (path === 'images' && !body && initialImages) data = structuredClone(initialImages);
      return { ok: true, status: 200, json: async () => data };
    }
    catch (error) { return { ok: false, status: error.status || 500, json: async () => ({ error: error.message }) }; }
  };
  const html = (await readFile(new URL('../web/index.html', import.meta.url), 'utf8')).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
  window.document.write(html);
  if (publicDemo) window.document.documentElement.dataset.publicDemo = 'true';
  const source = (await readFile(new URL('../web/app.js', import.meta.url), 'utf8'))
    .replace("import { normalizeGenerationIntent } from './generation-models.js';", '')
    .replace("import { accountCountry } from './account-properties.js';", '')
    .replace("import { createAccountTagControls } from './account-tag-controls.js';", '')
    .replace("import { createAutomationControls } from './automation.js';", '')
    .replace("import { createContentControls } from './content-operations.js';", '')
    .replaceAll('import.meta.url', JSON.stringify('https://example.com/agent/app.js'));
  await window.eval(`(async () => { ${source}\n })()`);
  return { window, document: window.document, requests, tagStore, tagScope: scope, advance: (milliseconds = 20000) => { clock += milliseconds; },
    change(element, value) { element.value = value; element.dispatchEvent(new window.Event('change', { bubbles: true })); },
    submit(form) { form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); },
    async attach(name = 'cap.png', type = 'image/png') {
      const input = window.document.querySelector('#attachment-files');
      Object.defineProperty(input, 'files', { configurable: true, value: [new window.File(['reference'], name, {type})] });
      input.dispatchEvent(new window.Event('change', {bubbles:true}));
      await until(() => window.document.querySelector('#attached .attachment-chip'), 'uploaded reference');
    },
    async close() { await wait(20); window.close(); tagDb.close(); } };
}

test('self-hosted workbench starts in live mode and respects an explicit switch to mock mode', async () => {
  const ui = await app({ savedMode: null });
  try {
    const selector = ui.document.querySelector('#run-mode');
    assert.equal(selector.value, 'live');
    assert.equal(ui.requests.find(item => item.path === 'bootstrap').mode, 'live');
    ui.change(selector, 'mock');
    await until(() => ui.requests.some(item => item.path === 'bootstrap' && item.mode === 'mock') && !selector.disabled, 'mock workbench');
    assert.equal(ui.window.sessionStorage.getItem('biai:/agent/-mode'), 'mock');
  } finally { await ui.close(); }
});

test('static experience starts in mock mode even if live mode was previously saved', async () => {
  const ui = await app({ savedMode: 'live', publicDemo: true });
  try {
    assert.equal(ui.document.querySelector('#run-mode').value, 'mock');
    assert.equal(ui.requests.find(item => item.path === 'bootstrap').mode, 'mock');
  } finally { await ui.close(); }
});

test('Agent home shows project guidance on first visit and lets users edit a shortcut before sending', async () => {
  const ui = await app();
  const { document } = ui;
  try {
    await until(() => document.querySelector('.agent-first-project:not([hidden])'), 'first project guidance');
    assert.equal(document.querySelector('.agent-intro h1').textContent, '开始一项社媒运营任务');
    assert.ok(document.querySelector('.agent-home-recent').hidden);
    const shortcut = document.querySelector('[data-prompt-kind="video"]');
    const before = ui.requests.length;
    shortcut.click();
    const field = document.querySelector('#composer textarea');
    assert.equal(document.activeElement, field);
    assert.equal(field.value, shortcut.dataset.message);
    assert.equal(field.selectionStart, field.value.length);
    assert.equal(ui.requests.length, before);
    assert.ok(document.querySelector('#chat-scroll').hidden);
    document.querySelector('.agent-first-project button').click();
    assert.match(field.value, /创建一个新的产品推广项目/);
  } finally { await ui.close(); }
});

test('Agent home with a project and no history omits first-project guidance', async () => {
  const ui = await app({ initialProjects: [{ id: 'existing-project' }] });
  try {
    await until(() => ui.document.querySelector('.agent-page[data-projects="present"]'), 'loaded projects');
    assert.ok(ui.document.querySelector('.agent-first-project').hidden);
    assert.ok(ui.document.querySelector('.agent-home-recent').hidden);
  } finally { await ui.close(); }
});

test('Agent home resumes stored conversations and shows a video preview only when video records exist', async () => {
  const conversation = { id: '9de57108-af6a-43cc-a751-47a2a8e22a32', title: '美国账号查询', updated: Date.now(), revision: 1, chat: [{ type: 'user', text: '查询美国账号' }], drafts: [] };
  const video = { id: '0d21a6f3-a37c-43e5-a578-84e09eca69c9', status: 'completed', created: Date.now(), url: 'https://media.example.com/video.mp4', parameters: { prompt: '马克杯视频', duration: 6, ratio: '9:16' } };
  for (const generations of [[], [video]]) {
    const ui = await app({ agentEnabled: true, initialGenerations: generations, initialConversations: [conversation], mobile: true });
    const { document } = ui;
    try {
      assert.match(document.querySelector('#chat-scroll').textContent, /查询美国账号/);
      document.querySelector('[data-action="new-chat"]').click();
      await until(() => document.querySelector('.empty-conversation.has-history'), 'home with history');
      assert.ok(document.querySelector('.agent-first-project').hidden);
      assert.equal(document.querySelector('.agent-home-videos').hidden, !generations.length);
      assert.equal(document.querySelector('.agent-recent-tabs').hidden, !generations.length);
      if (generations.length) {
        const tab = document.querySelector('[data-view="videos"]');
        tab.click();
        assert.equal(tab.getAttribute('aria-pressed'), 'true');
        document.querySelector('#agent-video-list button').click();
        assert.ok(document.querySelector('#video-dialog').open);
        assert.equal(document.querySelector('#video-dialog video').src, video.url);
        document.querySelector('#video-dialog').close();
        document.querySelector('[data-view="history"]').click();
      }
      document.querySelector('#agent-history-list button').click();
      await until(() => !document.querySelector('#chat-scroll').hidden, 'resume history');
      assert.match(document.querySelector('#chat-scroll').textContent, /查询美国账号/);
    } finally { await ui.close(); }
  }
});

test('Agent image form supports model switching, explicit confirmation, preview and history', async () => {
  const ui = await app(); const { document } = ui;
  try {
    document.querySelector('[data-action="prompt"][data-message*="海报"]').click();
    ui.submit(document.querySelector('#composer'));
    await until(() => document.querySelector('[data-form="image-generation"]'), 'image draft');
    let form = document.querySelector('[data-form="image-generation"]');
    assert.equal(form.elements.model.options.length, 12);
    const prompt = form.elements.prompt;
    prompt.value = '晨光下的马克杯产品图'; prompt.dispatchEvent(new ui.window.Event('input', { bubbles: true }));
    assert.equal(document.querySelector('[data-form="image-generation"] textarea'), prompt);
    ui.change(form.elements.model, 'smartbiai-banana-2');
    form = document.querySelector('[data-form="image-generation"]');
    assert.ok(form.elements.ratio); assert.equal(form.elements.size, undefined);
    ui.change(form.elements.n, '2'); ui.submit(form);
    await until(() => document.querySelector('[data-form="image-generation"] button[type="submit"]')?.textContent === '确认生成图片', 'image quote');
    assert.equal(ui.requests.filter(item => item.path === 'images' && item.body).length, 0);
    form = document.querySelector('[data-form="image-generation"]');
    ui.change(form.elements.model, 'smartbiai-gpt-img-2-6-sunburst');
    form = document.querySelector('[data-form="image-generation"]');
    assert.ok(form.elements.size); assert.equal(form.elements.ratio, undefined);
    assert.equal(form.querySelector('.quote').textContent, '尚未报价');
    ui.submit(form);
    await until(() => document.querySelector('[data-form="image-generation"] button[type="submit"]')?.textContent === '确认生成图片', 'new image quote');
    ui.submit(document.querySelector('[data-form="image-generation"]'));
    await until(() => document.querySelector('[data-image-result]'), 'image task');
    ui.advance();
    await until(() => document.querySelectorAll('[data-image-result] img').length === 2, 'image results');
    document.querySelector('[data-action="preview-image"]').click();
    assert.equal(document.querySelector('#image-dialog').open, true);
    assert.ok(document.querySelector('#image-dialog img').src.endsWith('/demo-assets/sample-cover.jpg'));
    document.querySelector('#image-dialog').close();
    await until(() => document.querySelector('#conversation-history').options.length > 1, 'saved conversation');
    const savedId = document.querySelector('#conversation-history').value;
    document.querySelector('[data-action="new-chat"]').click();
    await until(() => document.querySelector('.agent-intro:not([hidden])'), 'new conversation');
    ui.change(document.querySelector('#conversation-history'), savedId);
    await until(() => document.querySelectorAll('[data-image-result] img').length === 2, 'restored image conversation');
  } finally { await ui.close(); }
});

test('video form shows all models and updates resolution and duration options', async () => {
  const ui = await app(); const { document } = ui;
  try {
    document.querySelector('[data-action="prompt"][data-message*="产品视频"]').click();
    ui.submit(document.querySelector('#composer'));
    await until(() => document.querySelector('[data-form="generation"]'), 'video draft');
    let form = document.querySelector('[data-form="generation"]');
    assert.equal(form.elements.model.options.length, 10);
    assert.equal(form.elements.model.value, 'smartbiai-sd-2-0-mini-260619');
    ui.change(form.elements.model, 'smartbiai-sd-2-5-260719');
    form = document.querySelector('[data-form="generation"]');
    assert.ok([...form.elements.duration.options].some(option => option.value === '30'));
    assert.ok([...form.elements.duration.options].some(option => option.value === '-1'));
    assert.ok([...form.elements.resolution.options].some(option => option.value === '1080p'));
    ui.change(form.elements.duration, '30');
    ui.change(form.elements.resolution, '1080p');
    ui.change(form.elements.model, 'smartbiai-sd-2-0-lite-260722');
    form = document.querySelector('[data-form="generation"]');
    assert.equal(form.elements.resolution.value, '720p');
    assert.equal(form.elements.duration.value, '15');
    assert.ok(![...form.elements.duration.options].some(option => option.value === '-1'));
    assert.equal(form.elements.prompt.value.includes('马克杯'), true);
    ui.change(form.elements.model, 'seedance-2-5-v7-261209');
    form = document.querySelector('[data-form="generation"]');
    assert.equal(form.elements.model.value, 'seedance-2-5-v7-261209');
    assert.equal(form.elements.duration.options[form.elements.duration.options.length - 1].value, '30');
    assert.deepEqual([...form.elements.resolution.options].map(option => option.value), ['480p', '720p', '1080p']);
    assert.ok(![...form.elements.duration.options].some(option => option.value === '-1'));
    ui.change(form.elements.duration, '30');
    ui.change(form.elements.model, 'seedance-2-0-v7-261209');
    form = document.querySelector('[data-form="generation"]');
    assert.equal(form.elements.duration.value, '15');
    assert.equal(form.elements.duration.options[form.elements.duration.options.length - 1].value, '15');
    assert.ok(![...form.elements.duration.options].some(option => option.value === '-1'));
    assert.equal(form.elements.model.options[form.elements.model.selectedIndex].textContent, 'Seedance2.0 V7');
  } finally { await ui.close(); }
});

test('an explicit image request cannot open a video form even if an older AI reply selects video', async () => {
  const ui = await app({ agentReply: { generate: true, generateImage: false, prompt: '生成一段视频', accounts: [] } });
  try {
    const form = ui.document.querySelector('#composer');
    form.elements.message.value = '生成图片'; ui.submit(form);
    await until(() => ui.document.querySelector('[data-form="image-generation"]'), 'image form after stale video intent');
    assert.equal(ui.document.querySelector('[data-form="generation"]'), null);
    assert.equal(ui.document.querySelector('[data-form="image-generation"]').elements.prompt.value, '生成图片');
    assert.equal(ui.requests.filter(request => request.path === 'images' && request.body).length, 0);
  } finally { await ui.close(); }
});

test('uploaded reference and the reported product usage prompt open an image draft and retain its attachment', async () => {
  const ui = await app({ agentReply: { mediaType: 'video', generate: true, generateImage: false, prompt: '生成一段视频', accounts: [] } });
  try {
    assert.ok(ui.document.querySelector('#attachment-files').accept.split(',').includes('.avif'));
    await ui.attach('cap.avif', 'image/avif');
    assert.match(ui.document.querySelector('#attached .attachment-chip img').getAttribute('src'), /\/preview$/);
    const message = '用参考图中的挡水帽，生成一张产品使用图，小孩在浴盆带着图中挡水帽洗头。';
    const composer = ui.document.querySelector('#composer'); composer.elements.message.value = message; ui.submit(composer);
    await until(() => ui.document.querySelector('[data-form="image-generation"]'), 'referenced product image draft');
    const form = ui.document.querySelector('[data-form="image-generation"]');
    assert.equal(form.elements.prompt.value, message);
    assert.equal(form.elements.n.value, '1'); assert.ok(form.textContent.includes('cap.avif'));
    assert.equal(ui.document.querySelector('[data-form="generation"]'), null);
    assert.deepEqual(ui.requests.find(item => item.path === 'agent').body.fileIds, ['ff5a283c-aec3-4c8e-828f-4146cde85334']);
    ui.submit(form);
    await until(() => ui.requests.some(item => item.path === 'images/quote'), 'referenced image quote');
    assert.deepEqual(ui.requests.find(item => item.path === 'images/quote').body.fileIds, ['ff5a283c-aec3-4c8e-828f-4146cde85334']);
    assert.equal(ui.requests.some(item => item.path === 'images' && item.body), false);
  } finally { await ui.close(); }
});

test('unclear requests keep references across history and resolve once after a user media choice', async () => {
  const ui = await app({ agentReply: { mediaType: 'video', generate: true, generateImage: false, accounts: [] } });
  try {
    await ui.attach();
    const composer = ui.document.querySelector('#composer'); composer.elements.message.value = '用参考图生成一个'; ui.submit(composer);
    await until(() => ui.document.querySelector('[data-action="choose-media"]'), 'media clarification');
    assert.equal(ui.document.querySelector('[data-form="generation"]'), null);
    assert.equal(ui.document.querySelector('[data-form="image-generation"]'), null);
    await until(() => ui.document.querySelector('#conversation-history').options.length > 1, 'saved clarification');
    const saved = ui.document.querySelector('#conversation-history').value;
    ui.document.querySelector('[data-action="new-chat"]').click();
    await until(() => ui.document.querySelector('.agent-intro:not([hidden])'), 'new conversation');
    ui.change(ui.document.querySelector('#conversation-history'), saved);
    await until(() => ui.document.querySelector('[data-action="choose-media"]'), 'restored clarification');
    const button = ui.document.querySelector('[data-action="choose-media"][data-media-type="image"]');
    button.click(); button.click();
    await until(() => ui.document.querySelector('[data-form="image-generation"]'), 'chosen image draft');
    assert.equal(ui.document.querySelectorAll('[data-form="image-generation"]').length, 1);
    assert.ok(ui.document.querySelector('[data-form="image-generation"]').textContent.includes('cap.png'));
    assert.equal(ui.requests.filter(item => item.path === 'agent').length, 1);
    assert.equal(ui.requests.some(item => (item.path === 'images' || item.path === 'generations') && item.body), false);
  } finally { await ui.close(); }
});

test('a text reply can choose video for an unclear referenced request', async () => {
  const ui = await app();
  try {
    await ui.attach();
    let composer = ui.document.querySelector('#composer'); composer.elements.message.value = '用参考图生成一个'; ui.submit(composer);
    await until(() => ui.document.querySelector('[data-action="choose-media"]'), 'media clarification');
    composer = ui.document.querySelector('#composer'); composer.elements.message.value = '视频'; ui.submit(composer);
    await until(() => ui.document.querySelector('[data-form="generation"]'), 'chosen video draft');
    const form = ui.document.querySelector('[data-form="generation"]');
    assert.equal(form.elements.prompt.value, '用参考图生成一个'); assert.ok(form.textContent.includes('cap.png'));
    assert.equal(ui.document.querySelector('[data-form="image-generation"]'), null);
  } finally { await ui.close(); }
});

const manyAccounts = Array.from({ length: 65 }, (_, index) => ({
  id: String(1000 + index), name: `品牌${index}`, alias: `Brand ${index}`, platform: index % 2 ? 'YouTube' : 'TikTok',
  country: index < 45 ? index % 2 ? '美国' : 'US' : index < 60 ? 'GB' : '', authStatus: 20, authorization: '已授权'
}));
const manyWorks = [1000, 1001].flatMap(accountId => Array.from({ length: accountId === 1000 ? 47 : 21 }, (_, index) => ({
  id: `work-${accountId}-${index}`, accountId: String(accountId), title: `作品${accountId}-${index}`, status: 'completed', updated: 1000000 + index, zone: 'UTC'
})));
function scrollBottom(ui, container) {
  Object.defineProperties(container, {clientHeight: {configurable:true,value:300},scrollHeight:{configurable:true,value:2000}});
  container.scrollTop = 1700;
  container.dispatchEvent(new ui.window.Event('scroll'));
}
async function accountPage() {
  const ui = await app({ initialAccounts: manyAccounts, initialPublications: manyWorks });
  ui.window.location.hash = '#accounts';
  await until(() => ui.document.querySelector('[data-account-filter="countries"]'), 'accounts page');
  return ui;
}

test('account and work lists independently add 20 rows on scroll and reset works when changing accounts', async () => {
  const ui = await accountPage(); const {document} = ui;
  try {
    document.querySelector('[data-tab="workspace"]').click();
    const left = document.querySelector('#account-table');
    assert.equal(left.querySelectorAll('tbody tr').length,20);
    await until(() => document.querySelectorAll('#account-works .work-row').length === 20, 'first work page');
    scrollBottom(ui,left);
    assert.equal(left.querySelectorAll('tbody tr').length,40); assert.equal(left.scrollTop,1700);
    assert.equal(document.querySelectorAll('#account-works .work-row').length,20);
    scrollBottom(ui,left); assert.equal(left.querySelectorAll('tbody tr').length,60);
    scrollBottom(ui,left); assert.equal(left.querySelectorAll('tbody tr').length,65);
    assert.equal(left.querySelector('[data-action="load-account-list"]'),null);
    const right = document.querySelector('#account-works');
    scrollBottom(ui,right); await until(() => right.querySelectorAll('.work-row').length === 40, 'second work page');
    assert.equal(left.querySelectorAll('tbody tr').length,65); assert.equal(right.scrollTop,1700);
    scrollBottom(ui,right); await until(() => right.querySelectorAll('.work-row').length === 47, 'last work page');
    assert.equal(right.querySelector('[data-action="load-account-list"]'),null);
    assert.equal(right.querySelector('.work-row strong').textContent,'作品1000-46');
    document.querySelector('[data-action="account"][data-id="1001"]').click();
    await until(() => document.querySelectorAll('#account-works .work-row').length === 20, 'first page for the next account');
    assert.equal(document.querySelector('#account-works').scrollTop,0); assert.equal(left.scrollTop,1700);
  } finally { await ui.close(); }
});

test('account work sources share details and can reorder works while retaining the workspace task link', async () => {
  const publication = { id: 'local-work', accountId: '101', title: '工作台作品', status: 'completed', updated: 1, zone: 'UTC' };
  const socialUrl = 'https://www.tiktok.com/@example/video/123';
  const ui = await app({ initialPublications: [publication], historyWorks: (...args) => {
    const page = mockAccountWorks(...args);
    return { ...page, list: page.list.map(work => work.source === 'other' ? { ...work, socialUrl } : work) };
  } });
  const { document } = ui;
  try {
    ui.window.location.hash = '#accounts';
    const rows = () => [...document.querySelectorAll('#account-works .work-row')];
    const buttons = () => [...document.querySelectorAll('[data-action="account-work-tab"]')];
    await until(() => rows().length === 3, 'all works include both sources');
    assert.deepEqual(buttons().map(button => button.textContent), ['全部', '工作台发布', '其他来源']);
    assert.equal(buttons()[0].getAttribute('aria-pressed'), 'true');
    ui.change(document.querySelector('#account-work-order'), 'oldest');
    await until(() => rows()[0]?.textContent.includes(publication.title), 'oldest includes the local work first');
    const taskLink = rows()[0].querySelector('.work-row-meta small + .work-task-link');
    assert.equal(taskLink.getAttribute('href'), '#tasks/local-work');
    rows()[0].querySelector('[data-action="work-data"]').click();
    const dialog = document.querySelector('#account-data-dialog');
    assert.ok(dialog.open);
    assert.equal(dialog.querySelector('[data-work-task]').getAttribute('href'), '#tasks/local-work');
    assert.equal(dialog.querySelector('.work-platform-link'), null);
    assert.match(dialog.lastElementChild.textContent, /— 表示暂无数据/);
    dialog.close();
    buttons()[2].click();
    await until(() => rows().length === 2, 'other source only');
    assert.equal(document.querySelector('.work-task-link'), null);
    rows()[0].querySelector('[data-action="work-data"]').click();
    assert.ok(dialog.open);
    assert.equal(dialog.querySelector('[data-work-task]'), null);
    const platformLink = dialog.querySelector('.work-platform-link');
    assert.equal(platformLink.href, socialUrl);
    assert.equal(platformLink.target, '_blank');
    assert.ok(platformLink.relList.contains('noopener'));
    assert.ok(dialog.querySelector('.work-preview video[controls]'));
    assert.doesNotMatch(dialog.textContent, /打开视频/);
    dialog.close();
    buttons()[1].click();
    await until(() => rows().length === 1 && rows()[0].textContent.includes(publication.title), 'workspace source only');
    assert.equal(document.querySelector('#account-work-order').value, 'oldest');
    rows()[0].querySelector('.work-task-link').click();
    await until(() => ui.window.location.hash === '#tasks/local-work', 'task details opened from work row');
    assert.equal(dialog.open, false);
  } finally { await ui.close(); }
});

test('mobile account details navigate back to the same filtered list', async () => {
  const ui = await app({ mobile: true });
  const { document, window } = ui;
  try {
    document.querySelector('#mobile-navigation a[href="#accounts"]').click();
    const search = await until(() => document.querySelector('#account-search'), 'mobile account list');
    search.value = 'Brand Main';
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.equal(document.querySelectorAll('#account-table tbody tr').length, 1);
    document.querySelector('[data-action="account"][data-id="101"]').click();
    assert.equal(window.location.hash, '#accounts/101');
    assert.ok(document.querySelector('.shell.account-route-open'));
    await until(() => document.querySelector('[data-action="work-data"]'), 'mobile work list');
    document.querySelector('[data-action="work-data"]').click();
    const details = document.querySelector('#account-data-dialog');
    assert.equal(details.dataset.kind, 'work');
    assert.ok(details.querySelector('video[controls]'));
    assert.doesNotMatch(details.textContent, /打开视频/);
    details.close();
    document.querySelector('[data-action="back-accounts"]').click();
    await until(() => !document.querySelector('.shell.account-route-open'), 'returned to account list');
    assert.equal(window.location.hash, '#accounts');
    assert.equal(document.querySelector('#account-search').value, 'Brand Main');
  } finally { await ui.close(); }
});

test('history shows account and work metrics and ignores a late page after switching accounts', async () => {
  let finishPage;
  const pending = new Promise(resolve => { finishPage = resolve; });
  const historyWorks = (id, page) => {
    if (id === '102') return mockAccountWorks(id, page);
    if (page === 2) return pending;
    const pageData = mockAccountWorks(id, 1);
    const rows = Array.from({ length: 20 }, (_, index) => ({ ...pageData.list[index % 2], key: `history-${index}`, id: `history-${index}` }));
    return { list: rows, total: 21, hasMore: true };
  };
  const ui = await app({ historyWorks });
  const { document } = ui;
  try {
    ui.window.location.hash = '#accounts';
    await until(() => document.querySelector('#account-works .work-row'), 'loaded account history');
    assert.equal(document.querySelectorAll('#account-works .work-row').length, 20);
    document.querySelector('[data-action="account-profile"]').click();
    const detail = document.querySelector('#account-data-dialog');
    assert.match(detail.textContent, /12,500/);
    assert.match(detail.textContent, /72%/);
    detail.close();
    document.querySelector('[data-id="history-0"]').click();
    assert.match(detail.textContent, /完播率42%/);
    assert.match(detail.textContent, /应用下载—/);
    assert.ok(detail.querySelector('video'));
    detail.close();
    document.querySelector('[data-id="history-1"]').click();
    assert.match(detail.textContent, /评论0/);
    detail.close();
    scrollBottom(ui, document.querySelector('#account-works'));
    assert.ok(ui.requests.some(item => item.path === 'accounts/101/works?pageNo=2'));
    document.querySelector('[data-action="account"][data-id="102"]').click();
    await until(() => document.querySelector('#account-works')?.textContent.includes('桌面收纳入门'), 'second account history');
    finishPage({ list: [{ ...mockAccountWorks('101', 1).list[0], id: 'late', title: '迟到的数据' }], total: 21, hasMore: false });
    await wait(20);
    assert.doesNotMatch(document.querySelector('#account-works').textContent, /迟到的数据/);
    document.querySelector('[data-action="sync-accounts"]').click();
    await until(() => !document.querySelector('[data-action="sync-accounts"]').disabled, 'account sync finished');
    assert.ok(ui.requests.some(item => item.path === 'accounts'));
    assert.equal(document.querySelector('.account-summary h2').textContent, '品牌视频频道');
  } finally { await ui.close(); }
});

test('country, platform and search filters combine across the whole loaded account catalog and restart at 20', async () => {
  const ui = await accountPage(); const {document} = ui;
  try {
    const country = document.querySelector('[data-account-filter="countries"][value="US"]');
    assert.equal(document.querySelectorAll('[data-account-filter="countries"][value="US"]').length,1);
    assert.ok(document.querySelector('[data-account-filter="countries"][value="__unknown__"]'));
    country.click();
    let left = document.querySelector('#account-table');
    assert.equal(left.querySelectorAll('tbody tr').length,20); assert.ok(left.textContent.includes('20 / 45'));
    assert.ok([...left.querySelectorAll('tbody tr')].every(row => row.querySelector('[data-account-country]').textContent==='美国（US）'));
    left.querySelector('[data-action="load-account-list"]').click();
    assert.equal(left.querySelectorAll('tbody tr').length,40);
    document.querySelector('[data-account-filter="platforms"][value="YouTube"]').click();
    assert.equal(left.querySelectorAll('tbody tr').length,20); assert.equal(left.scrollTop,0);
    assert.ok([...left.querySelectorAll('tbody tr')].every(row => row.querySelector('[data-account-platform]').textContent==='YouTube'));
    const search = document.querySelector('#account-search'); search.value='Brand 43'; search.dispatchEvent(new ui.window.Event('input',{bubbles:true}));
    assert.equal(left.querySelectorAll('tbody tr').length,1); assert.ok(left.textContent.includes('品牌43'));
    search.value='missing'; search.dispatchEvent(new ui.window.Event('input',{bubbles:true}));
    assert.equal(left.querySelectorAll('tbody tr').length,0); assert.ok(document.querySelector('#account-detail').textContent.includes('选择社媒账号'));
    search.value=''; search.dispatchEvent(new ui.window.Event('input',{bubbles:true}));
    document.querySelector('[data-tag-action="clear-filters"]').click(); document.querySelector('[data-account-filter="countries"][value="__unknown__"]').click();
    assert.equal(left.querySelectorAll('tbody tr').length,5); assert.ok(left.textContent.includes('品牌64'));
    await until(() => document.querySelector('#account-works').textContent.includes('暂无已发布作品'), 'selected account works are empty');
  } finally { await ui.close(); }
});

test('account tags combine multi-platform/country filters, any/all matching, untagged selection and loaded-row bulk changes', async () => {
  const catalog = [
    { id:'101',name:'美国主号',platform:'TikTok',country:'美国',authStatus:20,authorization:'已授权' },
    { id:'102',name:'美国主页',platform:'Facebook',country:'USA',authStatus:10,authorization:'未授权' },
    { id:'103',name:'日本账号',platform:'Instagram',country:'JP',authStatus:20,authorization:'已授权' },
    { id:'104',name:'印尼频道',platform:'YouTube',country:'印尼',authStatus:20,authorization:'已授权' }
  ];
  let brand, priority;
  const ui = await app({ initialAccounts:catalog, initialTags(store,scope) {
    brand=store.save(scope,{name:'品牌A',color:'blue'}).tagId;
    priority=store.save(scope,{name:'重点运营',color:'purple'}).tagId;
    store.assign(scope,{accountIds:['101','102'],tagIds:[brand],action:'add'});
    store.assign(scope,{accountIds:['101','103'],tagIds:[priority],action:'add'});
  }});
  const {document}=ui, ids=()=>[...document.querySelectorAll('#account-table [data-select-account]')].map(input=>input.dataset.selectAccount);
  try {
    ui.window.location.hash='#accounts';await until(()=>document.querySelector('[data-account-filter="tags"]'),'tagged account page');
    document.querySelector('[data-account-filter="platforms"][value="TikTok"]').click();
    document.querySelector('[data-account-filter="platforms"][value="Facebook"]').click();
    document.querySelector('[data-account-filter="countries"][value="US"]').click();
    assert.deepEqual(ids(),['101','102']);
    document.querySelector('[data-tag-action="clear-filters"]').click();
    document.querySelector(`[data-account-filter="tags"][value="${brand}"]`).click();
    document.querySelector(`[data-account-filter="tags"][value="${priority}"]`).click();
    assert.deepEqual(ids(),['101','102','103']);
    ui.change(document.querySelector('[data-tag-match]'),'all');assert.deepEqual(ids(),['101']);
    document.querySelector('[data-untagged]').click();assert.deepEqual(ids(),['104']);
    assert.equal(document.querySelectorAll('[data-account-filter="tags"]:checked').length,0);
    document.querySelector('[data-tag-action="clear-filters"]').click();
    document.querySelector('[data-select-accounts]').click();
    assert.match(document.querySelector('[data-selection-count]').textContent,/4/);
    document.querySelector('[data-tag-action="bulk-add"]').click();
    await until(()=>document.querySelector('#account-tags-dialog[open] [data-tag-form="assign"]'),'bulk tag editor');
    document.querySelector(`#account-tags-dialog input[name="tag"][value="${brand}"]`).click();
    ui.submit(document.querySelector('#account-tags-dialog [data-tag-form="assign"]'));
    await until(()=>!document.querySelector('#account-tags-dialog').open,'bulk addition complete');
    assert.equal(ui.tagStore.snapshot(ui.tagScope).tags.find(tag=>tag.id===brand).count,4);
    assert.ok(ui.tagStore.snapshot(ui.tagScope).assignments['103'].includes(priority));
    assert.match(document.querySelector('#account-table').textContent,/未授权/,'local tags do not grant authorization');
    document.querySelector('[data-tag-action="bulk-remove"]').click();
    await until(()=>document.querySelector('#account-tags-dialog[open] [data-tag-form="assign"]'),'bulk removal editor');
    document.querySelector(`#account-tags-dialog input[name="tag"][value="${brand}"]`).click();
    ui.submit(document.querySelector('#account-tags-dialog [data-tag-form="assign"]'));
    await until(()=>!document.querySelector('#account-tags-dialog').open,'bulk removal complete');
    assert.equal(ui.tagStore.snapshot(ui.tagScope).tags.find(tag=>tag.id===brand).count,0);
    assert.ok(ui.tagStore.snapshot(ui.tagScope).assignments['103'].includes(priority));
    document.querySelector('[data-account-filter="countries"][value="JP"]').click();
    assert.equal(document.querySelector('#account-batch-bar').hidden,true,'filter changes clear selection');
    assert.ok(!ui.requests.some(request=>['images','generations','publications'].includes(request.path)&&request.body),'tag edits never submit generation or publishing');
  } finally {await ui.close();}
});

test('tag manager creates, renames and confirms deletion while account edits stage quick-created tags until save', async () => {
  const ui=await app();const {document}=ui;
  const dialog=()=>document.querySelector('#account-tags-dialog');
  try {
    ui.window.location.hash='#accounts';await until(()=>document.querySelector('[data-tag-action="manage"]'),'accounts');
    document.querySelector('[data-tag-action="manage"]').click();
    await until(()=>dialog().open,'manager');
    let form=dialog().querySelector('[data-tag-form="save-tag"]');
    form.elements.name.value=' Brand Ａ ';form.elements.color.value='blue';ui.submit(form);
    await until(()=>dialog().querySelector('.tag-manager-row'),'created tag');
    let tag=ui.tagStore.snapshot(ui.tagScope).tags[0];assert.equal(tag.name,'Brand A');
    assert.ok(document.querySelector(`[data-account-filter="tags"][value="${tag.id}"]`),'new tag is immediately filterable');
    dialog().querySelector('[data-tag-action="rename"]').click();
    form=dialog().querySelector('[data-tag-form="save-tag"]');form.elements.name.value='重点运营';ui.submit(form);
    await until(()=>dialog().querySelector('.tag-manager-row')?.textContent.includes('重点运营'),'renamed tag');
    dialog().querySelector('[data-tag-action="close"]').click();
    document.querySelector('[data-tag-action="edit-account"]').click();
    await until(()=>dialog().open&&dialog().querySelector('[data-tag-form="assign"]'),'account editor');
    dialog().querySelector(`input[name="tag"][value="${tag.id}"]`).click();
    form=dialog().querySelector('[data-tag-form="quick-create"]');form.elements.name.value='新品';ui.submit(form);
    await until(()=>dialog().querySelectorAll('input[name="tag"]').length===2&&!dialog().querySelector('[data-tag-form="assign"] button[type="submit"]').disabled,'quick-created tag');
    assert.equal(ui.tagStore.snapshot(ui.tagScope).assignments['101'],undefined,'creation alone does not assign the tag');
    ui.submit(dialog().querySelector('[data-tag-form="assign"]'));
    await until(()=>!dialog().open,'account labels saved');
    assert.equal(ui.tagStore.snapshot(ui.tagScope).assignments['101'].length,2);
    assert.match(document.querySelector('.account-detail-tags').textContent,/重点运营/);
    assert.match(document.querySelector('.account-detail-tags').textContent,/新品/);
    document.querySelector('[data-tag-action="manage"]').click();await until(()=>dialog().open,'reopened manager');
    dialog().querySelector(`[data-tag-action="delete"][data-tag-id="${tag.id}"]`).click();
    assert.match(dialog().textContent,/关联 1 个账号/);
    assert.equal(ui.tagStore.snapshot(ui.tagScope).tags.length,2,'deletion waits for confirmation');
    dialog().querySelector('[data-tag-action="confirm-delete"]').click();
    await until(()=>dialog().querySelectorAll('.tag-manager-row').length===1,'tag removed');
    assert.equal(ui.tagStore.snapshot(ui.tagScope).assignments['101'].length,1);
    assert.doesNotMatch(document.querySelector('.account-detail-tags').textContent,/重点运营/);
  } finally {await ui.close();}
});

function taskFixtures() {
  const publications = Array.from({length:83}, (_,index) => ({id:`task-${index}`,accountId:String(1000+index%2),title:`发布标题${index}`,status:['completed','scheduled','queued'][index%3],created:1000000+index,updated:2000000+index,zone:'UTC'}));
  const generations = Array.from({length:57}, (_,index) => ({id:`video-${index}`,mode:'mock',status:'completed',created:1000000+index,expiresAt:Date.now()+86400000,
    url:'https://example.com/video.mp4',parameters:{model:'smartbiai-sd-2-0-mini-260619',prompt:`视频创作${index}`,duration:6}}));
  const images = Array.from({length:43}, (_,index) => ({id:`image-${index}`,mode:'mock',status:'completed',created:1000000+index,
    parameters:{model:'smartbiai-gpt-img-2',prompt:`图片创作${index}`,n:1},results:[{index:0,status:'succeeded',url:'https://example.com/image.png'}]}));
  return {publications,generations,images};
}

async function taskPage() {
  const fixtures=taskFixtures();
  const ui=await app({initialAccounts:manyAccounts,initialPublications:fixtures.publications,initialGenerations:fixtures.generations,initialImages:fixtures.images});
  ui.window.location.hash='#tasks';
  await until(()=>ui.document.querySelector('#task-table.record-scroll'),'task page');
  return {...ui,fixtures};
}

test('publication, video and image tabs each append 20 records until the final partial batch', async () => {
  const ui=await taskPage(); const {document}=ui;
  try {
    for(const [tab,total] of [['all',83],['scheduled',28],['publishing',27],['completed',28],['generation',57],['image',43]]) {
      const assets = ['generation','image'].includes(tab);
      if (!assets) document.querySelector(`[data-action="task-tab"][data-tab="${tab}"]`).click();
      else {
        ui.window.location.hash = '#assets/' + tab;
        await until(() => document.querySelector(`.asset-tabs a[href="#assets/${tab}"][aria-current="page"]`), 'asset tab');
      }
      const container=document.querySelector(assets ? '#asset-list' : '#task-table');
      const rowSelector = assets ? '.asset-row' : 'tbody tr';
      assert.equal(container.querySelectorAll(rowSelector).length,20,tab);
      for(let count=40;count<total+20;count+=20){
        scrollBottom(ui,container);
        assert.equal(container.querySelectorAll(rowSelector).length,Math.min(count,total),tab);
        assert.equal(container.scrollTop,1700,tab);
      }
      assert.equal(container.querySelector(assets ? '[data-action="asset-more"]' : '[data-action="load-task-list"]'),null,tab);
      assert.ok(container.textContent.includes(assets ? `已显示 ${total} / ${total} 条` : `已显示全部 ${total} 条`),tab);
    }
  } finally { await ui.close(); }
});

test('task filtering resets batches and live updates preserve list and detail scroll positions', async () => {
  const ui=await taskPage();const {document}=ui;
  try {
    const container=document.querySelector('#task-table');
    scrollBottom(ui,container); assert.equal(container.querySelectorAll('tbody tr').length,40);
    document.querySelector('[data-action="task"][data-id="task-21"]').click();
    assert.equal(document.querySelector('#task-detail').hidden,false);
    document.querySelector('#task-detail').scrollTop=75;
    ui.fixtures.publications[21].title='更新后的发布标题';
    await until(()=>container.textContent.includes('更新后的发布标题'),'background task update');
    assert.equal(container.querySelectorAll('tbody tr').length,40);
    assert.equal(container.scrollTop,1700);assert.equal(document.querySelector('#task-detail').scrollTop,75);
    document.querySelector('[data-action="close-task"]').click();
    assert.equal(container.scrollTop,1700);assert.equal(document.querySelector('#task-detail').hidden,true);
    document.querySelector('[data-action="task"][data-id="task-21"]').click();
    assert.equal(document.querySelector('#task-detail').scrollTop,0);
    document.querySelector('[data-action="close-task"]').click();
    ui.change(document.querySelector('#task-account'),'1001');
    assert.equal(container.querySelectorAll('tbody tr').length,20);assert.equal(container.scrollTop,0);
    container.querySelector('[data-action="load-task-list"]').click();assert.equal(container.querySelectorAll('tbody tr').length,40);
    const search=document.querySelector('#task-search');search.value='发布标题81';search.dispatchEvent(new ui.window.Event('input',{bubbles:true}));
    assert.equal(container.querySelectorAll('tbody tr').length,1);assert.ok(container.textContent.includes('发布标题81'));
    search.value='not found';search.dispatchEvent(new ui.window.Event('input',{bubbles:true}));
    assert.equal(container.querySelectorAll('tbody tr').length,0);assert.ok(container.textContent.includes('没有符合条件的发布任务'));
  } finally { await ui.close(); }
});

test('failed publication offers immediate and scheduled confirmation and links to the new attempt', async () => {
  const source = { id: 'original', mode: 'mock', accountId: '101', title: '同一个视频', zone: 'UTC', planned: null,
    created: Date.now(), updated: Date.now(), status: 'failed', canRepublish: true };
  const publications = [source, { ...source, id: 'uncertain', status: 'unknown', canRepublish: false }];
  const ui = await app({ initialPublications: publications, retryPublish(id, body) {
    assert.equal(id, source.id);
    const next = { ...source, id: 'next', retryOf: id, status: 'scheduled', canRepublish: false, ...body };
    publications.unshift(next);
    return next;
  } });
  try {
    const { document, window } = ui;
    window.location.hash = '#tasks';
    const retry = await until(() => document.querySelector('[data-action="retry-publication"][data-id="original"]'), 'retry action');
    assert.ok(!document.querySelector('[data-action="retry-publication"][data-id="uncertain"]'));
    const actions = retry.closest('.task-row-actions');
    assert.deepEqual([...actions.querySelectorAll('button')].map(button => button.textContent), ['详情', '重新发布']);
    retry.click();
    const form = document.querySelector('[data-publication-retry]');
    assert.equal(form.elements.mode.value, 'now');
    assert.equal(form.elements.planned.required, false);
    assert.ok(!ui.requests.some(item => item.path.endsWith('/retry')));
    const scheduled = form.querySelector('input[value="scheduled"]');
    scheduled.checked = true;
    scheduled.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(form.elements.planned.required, true);
    const date = new Date(Date.now() + 86400_000).toISOString().slice(0, 16);
    form.elements.planned.value = date;
    ui.submit(form);
    await until(() => window.location.hash === '#tasks/next', 'new task');
    const call = ui.requests.find(item => item.path.endsWith('/retry'));
    assert.equal(call.body.planned, Date.parse(date + 'Z'));
    assert.equal(call.body.zone, 'UTC');
    assert.ok(await until(() => document.querySelector('#task-detail a[href="#tasks/original"]'), 'linked original task'));
  } finally { await ui.close(); }
});

test('video and image actions remain available after loading later batches', async () => {
  const ui=await taskPage();const {document}=ui;
  try {
    assert.ok(!document.querySelector('[data-tab="generation"]'));
    ui.window.location.hash = '#assets/generation';
    const videos = await until(() => document.querySelector('#asset-list[aria-label="视频生成任务列表"]'), 'video assets');
    scrollBottom(ui,videos);
    const video = document.querySelector('[data-action="asset-task"][data-id="video-35"]');
    assert.match(video.textContent, /^详情/);
    video.click();
    assert.equal(document.querySelector('#asset-detail-dialog').open,true);
    assert.ok(document.querySelector('#asset-detail-dialog video').src.includes('example.com/video.mp4'));
    document.querySelector('#asset-detail-dialog').close();
    assert.equal(document.activeElement, video);
    ui.window.location.hash = '#assets/image';
    const images = await until(() => document.querySelector('#asset-list[aria-label="图片生成任务列表"]'), 'image assets');
    scrollBottom(ui,images);
    document.querySelector('[data-action="asset-task"][data-id="image-35"]').click();
    document.querySelector('#asset-detail-dialog [data-asset-preview]').click();
    assert.equal(document.querySelector('#image-dialog').open,true);
    assert.equal(ui.window.location.hash,'#assets/image');
  } finally { await ui.close(); }
});

test('mobile assets retain file filters across tabs and open file details in place', async () => {
  const file = { id:'reference', name:'商品展示参考图.avif', type:'image', size:2048, source:'project-reference',
    created:Date.now(), available:true, relations:[{kind:'project',id:'project-1',title:'新品推广'}] };
  const documentFile = { id:'document', name:'操作指南.pdf', type:'document', source:'conversation', created:Date.now() };
  const ui = await app({ mobile:true, initialFiles:[file, documentFile] });
  try {
    const { document, window } = ui;
    window.location.hash='#assets';
    const list = await until(() => document.querySelector('#asset-list .asset-rows')?.parentElement, 'asset files');
    assert.equal(list.querySelectorAll('.asset-row').length,2);
    assert.equal(list.querySelectorAll('.asset-size')[1].textContent, '—');
    ui.change(document.querySelector('[data-asset-filter="source"]'),'project-reference');
    await until(() => list.querySelectorAll('.asset-row').length === 1, 'filtered asset files');
    const button = list.querySelector('[data-action="asset-file"]');
    assert.match(button.textContent, /^详情/);
    button.click();
    const detail = await until(() => document.querySelector('#asset-detail-dialog[open]'), 'asset details');
    assert.match(detail.querySelector('h2').textContent,/商品展示参考图/);
    assert.ok(detail.querySelector('a[download]'));
    assert.ok(detail.querySelector('a[href="#projects/project-1"]'));
    detail.close();
    assert.equal(document.activeElement, button);
    window.location.hash='#assets/image';
    await until(() => document.querySelector('[data-asset-view="image"]'), 'image list');
    window.location.hash='#assets/files';
    await until(() => document.querySelector('[data-asset-view="files"]'), 'return to file list');
    assert.equal(document.querySelector('[data-asset-filter="source"]').value,'project-reference');
    assert.equal(document.querySelectorAll('#asset-list .asset-row').length,1);
  } finally { await ui.close(); }
});

test('Agent protocol restores a failed task, switches model and retains references without submitting generation',async()=>{
  const file={id:'ff5a283c-aec3-4c8e-828f-4146cde85334',name:'original.jpg',size:128,type:'image'};
  const sourceId='308c1704-7a84-4d36-8355-8007b16f4811',conversationId='4c9d4950-50a3-44a8-bcca-d867dd3d0ac2';
  const image={id:sourceId,mode:'mock',status:'failed',created:Date.now(),credits:5,parameters:{model:'smartbiai-gpt-img-2-6-sunburst',prompt:'保留原始参考图中的产品外观和场景构图。',n:1,size:'1024x1024',quality:'auto',fileIds:[file.id],references:[],maskFileId:null},results:[],error:'测试失败记录'};
  const initialConversation={id:conversationId,title:'原始创作',revision:1,updated:Date.now(),chat:[{type:'user',text:'原始需求',files:[file]},{type:'image-result',id:sourceId}],drafts:[]};
  const plans=[];
  const planner=async state=>{
    plans.push(structuredClone(state));
    return state.observations.length?{calls:[{tool:'respond',arguments:{text:'沿用原素材，已准备另一模型的草稿，请确认。'}}]}:
      {calls:[{tool:'prepare_generation',arguments:{kind:'image',source:{kind:'image',id:sourceId},changes:{model:'smartbiai-gpt-img-2'}}}]};
  };
  const ui=await app({agentEnabled:true,agentPlanner:planner,initialImages:[image],initialConversations:[initialConversation]});
  try{
    const composer=ui.document.querySelector('#composer');composer.elements.message.value='保留前面的设置，用另一款已开通模型再试一下。';ui.submit(composer);
    await until(()=>ui.document.querySelector('[data-form="image-generation"]'),'Agent retry draft');
    const form=ui.document.querySelector('[data-form="image-generation"]');
    const messages = [...ui.document.querySelectorAll('.message')];
    assert.ok(messages.findIndex(item => item.textContent.includes('沿用原素材，已准备另一模型的草稿，请确认。')) < messages.findIndex(item => item.contains(form)));
    assert.equal(form.elements.model.value,'smartbiai-gpt-img-2');assert.equal(form.elements.prompt.value,image.parameters.prompt);
    assert.ok(form.textContent.includes(file.name));assert.equal(form.querySelector('button[type=submit]').textContent,'确认生成图片');
    assert.equal(ui.requests.some(request=>request.path==='images'&&request.body),false);
    const request=ui.requests.find(request=>request.path==='agent').body;
    assert.equal(request.protocol,'agent.v1');assert.equal(request.conversationId,conversationId);assert.ok(request.revision>1);
    assert.equal(Object.hasOwn(request,'history'),false);assert.equal(plans[0].context.resources.find(item=>item.id===sourceId).status,'failed');
    assert.ok(ui.document.querySelector(`[data-image-result="${sourceId}"]`));
    ui.submit(form);await until(()=>ui.requests.some(request=>request.path==='images'&&request.body),'confirmed retry submission');
    const submitted=ui.requests.find(request=>request.path==='images'&&request.body).body;
    assert.notEqual(submitted.id,sourceId);assert.deepEqual(submitted.fileIds,[file.id]);
  }finally{await ui.close();}
});

test('the result adjustment button uses a structured tool action and keeps explicit confirmation',async()=>{
  const initialConversation={id:'4c9d4950-50a3-44a8-bcca-d867dd3d0ac2',title:'创作记录',revision:1,updated:Date.now(),chat:[{type:'user',text:'原始创作'},{type:'image-result',id:'308c1704-7a84-4d36-8355-8007b16f4811'}],drafts:[]};
  const image={id:'308c1704-7a84-4d36-8355-8007b16f4811',mode:'mock',status:'failed',created:Date.now(),parameters:{model:'smartbiai-gpt-img-2',prompt:'原始参考场景',n:1,size:'1024x1024',quality:'auto',fileIds:[],references:[],maskFileId:null},results:[]};
  const ui=await app({agentEnabled:true,initialImages:[image],initialConversations:[initialConversation]});
  try{
    ui.document.querySelector('[data-action="agent-adjust"]').click();
    await until(()=>ui.document.querySelector('[data-form="image-generation"]'),'adjustment draft');
    assert.equal(ui.requests.find(request=>request.path==='agent').body.command.tool,'prepare_generation');
    assert.equal(ui.document.querySelector('[data-form="image-generation"]').elements.prompt.value,image.parameters.prompt);
    assert.equal(ui.requests.some(request=>request.path==='images'&&request.body),false);
  }finally{await ui.close();}
});

test('draft controls cannot be edited or confirmed while a multi-turn operation is pending',async()=>{
  const id='308c1704-7a84-4d36-8355-8007b16f4811';let release;
  const gate=new Promise(resolve=>{release=resolve;});
  const conversation={id:'4c9d4950-50a3-44a8-bcca-d867dd3d0ac2',title:'待确认创作',revision:1,updated:Date.now(),chat:[{type:'user',text:'初始创作'},{type:'image-generation',id}],drafts:[{id,kind:'image',parameters:{model:'smartbiai-gpt-img-2',prompt:'初始产品图',n:1,size:'1024x1024',quality:'auto'},links:[],files:[],credits:5}]};
  const planner=async state=>{
    if(state.observations.length)return {calls:[{tool:'respond',arguments:{text:'草稿已更新，请确认。'}}]};
    await gate;return {calls:[{tool:'prepare_generation',arguments:{kind:'image',source:{kind:'draft',id},changes:{n:2}}}]};
  };
  const ui=await app({agentEnabled:true,agentPlanner:planner,initialConversations:[conversation]});
  try{
    const form=ui.document.querySelector('[data-form="image-generation"]'),composer=ui.document.querySelector('#composer');
    composer.elements.message.value='调整当前草稿，其余保留。';ui.submit(composer);
    await until(()=>ui.document.querySelector('[data-form="image-generation"]').elements.prompt.disabled,'pending controls');
    const pendingForm=ui.document.querySelector('[data-form="image-generation"]');
    assert.equal(pendingForm.querySelector('button[type=submit]').disabled,true);ui.submit(pendingForm);
    assert.equal(ui.requests.some(request=>request.path==='images'&&request.body),false);
    release();
    await until(()=>ui.document.querySelector('[data-form="image-generation"]').elements.n.value==='2','updated draft');
    assert.equal(ui.document.querySelector('[data-form="image-generation"]').elements.prompt.disabled,false);
  }finally{release();await ui.close();}
});

test('queued image slots show progress without unavailable-link placeholders and preserve ready image indices', async () => {
  const id = '308c1704-7a84-4d36-8355-8007b16f4811';
  const image = { id, mode: 'mock', status: 'generating', created: Date.now(), parameters: { model: 'smartbiai-gpt-img-2', prompt: '产品场景图', n: 3 }, results: [
    { index: 0, status: 'queued' }, { index: 1, status: 'succeeded', url: 'https://example.com/ready.png' }, { index: 2, status: 'generating' }
  ] };
  const conversation = { id: '4c9d4950-50a3-44a8-bcca-d867dd3d0ac2', title: '图片生成中', revision: 1, chat: [{ type: 'image-result', id }], drafts: [] };
  const ui = await app({ agentEnabled: true, initialImages: [image], initialConversations: [conversation] });
  try {
    const card = ui.document.querySelector('[data-image-result]');
    assert.ok(card.querySelector('.progress i'));
    assert.equal(card.querySelectorAll('.image-placeholder').length, 0);
    assert.ok(!card.textContent.includes('暂无可用链接'));
    const ready = card.querySelector('[data-action="preview-image"]');
    assert.equal(ready.dataset.index, '1');
    ready.click();
    assert.equal(ui.document.querySelector('#image-dialog img').src, 'https://example.com/ready.png');
  } finally { await ui.close(); }
});

test('generation errors retain full safe text in chat, lists and dialogs with keyboard and click details', async () => {
  const reason = '模型返回：<img src=x onerror=alert(1)>\n' + '请更换参考素材，再检查生成参数。'.repeat(120);
  const videoId = '99f3f515-ed67-463d-801a-2f0ba6d151d3', imageId = '308c1704-7a84-4d36-8355-8007b16f4811';
  const video = { id: videoId, mode: 'mock', status: 'failed', error: reason, created: Date.now(), parameters: { model: 'smartbiai-sd-2-0-mini-260619', prompt: '视频测试', duration: 6 } };
  const image = { id: imageId, mode: 'mock', status: 'partial', error: reason, created: Date.now(), parameters: { model: 'smartbiai-gpt-img-2', prompt: '图片测试', n: 2 }, results: [{ index: 0, status: 'failed', error: '第一张校验失败' }] };
  const conversation = { id: '4c9d4950-50a3-44a8-bcca-d867dd3d0ac2', title: '失败原因', revision: 1, chat: [{ type: 'result', id: videoId }, { type: 'image-result', id: imageId }], drafts: [] };
  const ui = await app({ agentEnabled: true, initialImages: [image], initialGenerations: [video], initialConversations: [conversation] });
  try {
    const { document, window } = ui;
    const trigger = document.querySelector('[data-result] [data-error-detail]');
    assert.equal(trigger.querySelector('.error-summary').textContent, reason);
    assert.equal(trigger.querySelector('img'), null);
    trigger.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }));
    const tooltip = document.querySelector('#generation-error-tooltip');
    assert.equal(tooltip.hidden, false); assert.equal(tooltip.textContent, reason); assert.equal(tooltip.querySelector('img'), null);
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(tooltip.hidden, true);
    trigger.focus(); assert.equal(tooltip.hidden, false);
    trigger.click(); assert.equal(tooltip.hidden, false);
    trigger.click(); assert.equal(tooltip.hidden, true);
    assert.ok(document.querySelector('[data-image-result]').textContent.includes('第一张校验失败'));
    window.location.hash = '#assets/generation';
    await until(() => document.querySelector('#asset-list[aria-label="视频生成任务列表"]'), 'video assets');
    assert.equal(document.querySelector('#asset-list .error-summary').textContent, reason);
    assert.equal(document.querySelector('#asset-list [data-action="preview-video"]'), null);
    document.querySelector('#asset-list [data-action="asset-task"]').click();
    const detail = document.querySelector('#asset-detail-dialog');
    assert.equal(detail.querySelector('.asset-error-block p').textContent, reason);
    assert.equal(detail.querySelector('video, img'), null);
    detail.close();
    window.location.hash = '#assets/image';
    await until(() => document.querySelector('#asset-list[aria-label="图片生成任务列表"]'), 'image assets');
    assert.equal(document.querySelector('#asset-list .error-summary').textContent, reason);
    document.querySelector('#asset-list [data-action="asset-task"]').click();
    assert.ok(detail.textContent.includes('第一张校验失败'));
    assert.equal(detail.querySelector('[data-asset-preview]'), null);
  } finally { await ui.close(); }
});

test('background image and video reads follow independent 10-second and 15-second intervals', async () => {
  const ui = await app();
  const count = path => ui.requests.filter(item => item.path === path && !item.body).length;
  try {
    const images = count('images'), videos = count('generations');
    ui.advance(9999); await wait(1100);
    assert.equal(count('images'), images); assert.equal(count('generations'), videos);
    ui.advance(1); await until(() => count('images') === images + 1, '10-second image read');
    assert.equal(count('generations'), videos);
    ui.advance(5000); await until(() => count('generations') === videos + 1, '15-second video read');
    assert.equal(count('images'), images + 1);
  } finally { await ui.close(); }
});

test('historical Agent explanations display before their generation form and remain before it after a new turn', async () => {
  const id = '308c1704-7a84-4d36-8355-8007b16f4811';
  const conversation = { id: '4c9d4950-50a3-44a8-bcca-d867dd3d0ac2', title: '历史草稿', revision: 1,
    chat: [{ type: 'user', text: '创作一个产品图' }, { type: 'image-generation', id }, { type: 'text', agent: true, text: '请先检查这份参数再确认。' }],
    drafts: [{ id, kind: 'image', parameters: { model: 'smartbiai-gpt-img-2', prompt: '产品图', n: 1, size: '1024x1024', quality: 'auto' }, files: [], links: [], credits: 5 }] };
  const ui = await app({ agentEnabled: true, initialConversations: [conversation] });
  try {
    const messages = [...ui.document.querySelectorAll('.message')];
    assert.ok(messages.findIndex(item => item.textContent.includes('请先检查这份参数再确认。')) < messages.findIndex(item => item.querySelector('[data-form="image-generation"]')));
    assert.equal(ui.requests.some(item => item.path === 'images' && item.body), false);
  } finally { await ui.close(); }
});
