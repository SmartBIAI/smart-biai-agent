import { normalizeGenerationIntent } from './generation-models.js';
import { accountCountry } from './account-properties.js';
import { createAccountTagControls } from './account-tag-controls.js';
import { createAutomationControls } from './automation.js';
import { createContentControls } from './content-operations.js';

const icons = {
  image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m3 17 5-5 4 4 3-3 6 6"/>',
  audio: '<path d="M3 12h2m3-4v8m4-12v16m4-12v8m3-4h2"/>',
  agent: '<path d="M8 10h8m-8 4h5M6 20l3-3h8a4 4 0 0 0 4-4V8a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v5a4 4 0 0 0 3 4z"/>',
  accounts: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2"/>',
  tasks: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4m8-4v4M3 10h18m-13 5h3"/>',
  automation: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2M7 2 4 5m13-3 3 3"/>',
  projects: '<path d="M3 7h7l2 2h9v11H3zM3 7V4h8l2 3h8v2"/>',
  campaigns: '<path d="M3 10v4h4l11 5V5L7 10zM7 14l2 6h4l-2-4M21 9v6"/>',
  creation: '<rect x="3" y="4" width="18" height="14" rx="2"/><path d="m10 8 5 3-5 3zM8 21h8"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M10 3h4l1 3 3 1 3 3v4l-3 3-3 1-1 3h-4l-1-3-3-1-3-3v-4l3-3 3-1z"/>',
  arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
  send: '<path d="M12 19V5m-6 6 6-6 6 6"/>',
  video: '<rect x="3" y="5" width="13" height="14" rx="3"/><path d="m16 10 5-3v10l-5-3"/>',
  play: '<path d="m9 5 11 7-11 7z"/>',
  plus: '<path d="M12 5v14m-7-7h14"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 5 5"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/>',
  link: '<path d="M13 11a3 3 0 0 0-4.5 0l-3 3a3 3 0 1 0 4 4l1.5-1.5m0-3a3 3 0 0 0 4.5 0l3-3a3 3 0 1 0-4-4L13 8"/>',
  sparkle: '<path d="M12 2c.7 6 3.3 8.6 9 10-5.7 1.4-8.3 4-9 10-1.2-6-4-8.6-10-10 6-1.4 8.8-4 10-10ZM20 2v5m-2.5-2.5h5"/>',
  more: '<rect x="3" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="3" width="7" height="7" rx="1.4"/><rect x="3" y="14" width="7" height="7" rx="1.4"/><rect x="14" y="14" width="7" height="7" rx="1.4"/>',
  dots: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  sidebar: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/>',
  back: '<path d="m15 5-7 7 7 7"/>', chevron: '<path d="m9 5 7 7-7 7"/>',
  diagonal: '<path d="M6 18 18 6M9 6h9v9"/>',
  clip: '<path d="m20 11-8 8a5 5 0 1 1-7-7l9-9a3.4 3.4 0 0 1 4.8 4.8L10 16.6a1.6 1.6 0 1 1-2.3-2.3l8-8"/>',
  file: '<path d="M6 3h8l4 4v14H6zM14 3v5h4m-9 4h6m-6 4h6"/>',
  refresh: '<path d="M20 9A8 8 0 0 0 6 6L3 9m0-5v5h5m-4 6a8 8 0 0 0 14 3l3-3m0 5v-5h-5"/>',
  tag: '<path d="m4 13 9-9h6l2 2v6l-9 9a2 2 0 0 1-3 0l-5-5a2 2 0 0 1 0-3Z"/><circle cx="16.5" cy="8.5" r="1"/>',
  copy: '<rect x="8" y="7" width="12" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h2"/>',
  heart: '<path d="M12 21 4.5 13.6C-.5 8.6 6.7 2.2 12 8c5.3-5.8 12.5.6 7.5 5.6Z"/>',
  comment: '<path d="M4 5h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H8l-5 3V7a2 2 0 0 1 1-2Z"/>',
  share: '<path d="m21 10-8-7v5C6 8 3 12 3 19c2-4 6-6 10-6v5z"/>',
  bookmark: '<path d="M6 4h12v17l-6-4-6 4z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  edit: '<path d="m13 6 5 5m-12 8-2 1 1-6L16 3l5 5L10 19z"/>'
};

const icon = (name, size = 19) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round">${icons[name]}</svg>`;
const appPath = new URL('.', import.meta.url).pathname;
const conversationKey = appPath === '/' ? 'biai' : `biai:${appPath}`;
const savedMode = sessionStorage.getItem(`${conversationKey}-mode`);
const publicDemo = document.documentElement.dataset.publicDemo === 'true';
const pages = { agent: '智能助手', accounts: '社媒账号', projects: '项目管理', campaigns: '推广计划', creation: '内容制作', automation: '自动化任务', tasks: '发布任务', assets: '我的资产', settings: '连接设置' };
const main = document.querySelector('#main');
const navigation = document.querySelector('#navigation');
const shell = main.closest('.shell');
const breadcrumb = document.querySelector('#breadcrumb');
const narrowLayout = window.matchMedia?.('(max-width: 860px)');
const mobileNavigation = document.querySelector('#mobile-navigation');
const moreDialog = document.querySelector('#mobile-more');
const videoDialog = document.querySelector('#video-dialog');
const imageDialog = document.querySelector('#image-dialog');
const fileDialog = document.querySelector('#file-dialog');
const assetDialog = document.querySelector('#asset-detail-dialog');
const publicationRetryDialog = document.querySelector('#publication-retry-dialog');
const accountDataDialog = document.querySelector('#account-data-dialog');
const zoneLabels = {
  'Asia/Shanghai': '上海', 'Asia/Tokyo': '东京', 'America/New_York': '纽约',
  'America/Los_Angeles': '洛杉矶', 'Europe/London': '伦敦', UTC: 'UTC'
};
const pubStatuses = {
  queued: ['等待发布', 'purple'], scheduled: ['已排期', 'purple'], publishing: ['发布中', 'blue'],
  awaiting_review: ['待审核', 'orange'], rejected: ['审核未通过', 'red'],superseded:['已由新版排期替换','gray'],
  completed: ['发布完成', 'green'], expired: ['素材已过期', 'red'], missed: ['已错过', 'red'], canceled: ['已取消', 'gray'],
  submitting: ['正在发送', 'blue'], queued_upstream: ['平台处理中', 'blue'], failed: ['发布失败', 'red'], unknown: ['状态待确认', 'orange']
};

const state = {
  page: '', accounts: [], models: [], imageModels: [], settings: {}, generations: [], images: [], publications: [],
  chat: [], drafts: new Map(), intentBusy: false, agentPending: false, formBusy: 0, uploadBusy: false, attachments: [], accountId: '', accountFilter: '', accountSearch: '',
  accountCountry: '', accountRows: 20, workTab: 'all', workOrder: 'newest', accountWorkPage: null, accountSync: null, socialSync: null, accountDetailOpen: false, accountBatch: false,
  taskTab: 'all', taskId: '', taskSearch: '', taskAccount: '', taskRows: 20, assetTab: 'files', loaded: false,
  mode: publicDemo || savedMode === 'mock' ? 'mock' : 'live', issues: {},
  history: [], conversation: null, historyBusy: false
};
let nextSocialRead = 0;
let socialReadVersion = 0;
const modeSelect = document.querySelector('#run-mode');
const automationControls = createAutomationControls({ document, main, request, notify, escape: esc, formatDate: dateFormat,
  context: () => ({ page: state.page, mode: state.mode, accounts: state.accounts, models: state.models, zone: defaultZone(), chat: state.chat, mayPublish }),
  upload:uploadProjectFile,
  recordingUrl: reference => recordingMediaUrl(reference, 'video'),
  openRecording: (projectId, batchId) => contentControls.openRecording(projectId, batchId),
  preview: async id => {
    const mode = state.mode;
    try {
      const video = findVideo(id) || await request(`generations/${id}`, undefined, mode);
      if (mode !== state.mode) return;
      upsert(state.generations, video);
      videoDialog.dataset.videoId = id;
      renderVideoDialog(video);
      videoDialog.showModal();
      if (!video.url && mode === 'live') void refreshDialogVideo();
    } catch (error) { notify(error.message); }
  }
});
const contentControls=createContentControls({document,main,request,notify,escape:esc,formatDate:dateFormat,appPath,icon,preparePublication: draftRecordingPublication,
  context:()=>({page:state.page,mode:state.mode,accounts:state.accounts.map(account=>({...account,tags:accountTagControls.tagsFor(account)})),models:state.models,zone:defaultZone(),mayPublish,video:findVideo}),
  upload:uploadProjectFile});
async function uploadProjectFile(file, kind, source, contextId){
    const max=kind==='document'?12:100;
    if(!file.size||file.size>max*1024*1024)throw Error('请选择非空且不超过 '+max+' MB 的文件。');
    const endpoint=kind==='document'?'projects/documents':'files';
    const headers = {'Content-Type':'application/octet-stream','X-File-Name':encodeURIComponent(file.name)};
    if (source) headers['X-BIAI-Upload-Source'] = source;
    if (contextId) headers['X-BIAI-Upload-Context'] = contextId;
    const response=await fetch(appPath+'api/'+endpoint,{method:'POST',headers,body:file});
    if(response.status===401)return loginRequired();const result=await response.json();if(!response.ok)throw Error(result.error||'素材上传失败。');return result;
}
const accountTagControls = createAccountTagControls({ document, request, notify, getMode: () => state.mode, getAccounts: () => state.accounts,
  changed: ({ reset = false, clearSearch = false, metadata = false } = {}) => {
    if (clearSearch) { state.accountSearch = ''; const search = document.querySelector('#account-search'); if (search) search.value = ''; }
    if (state.page === 'accounts') {
      if (metadata) { const filters = document.querySelector('#account-filter-controls'); if (filters) filters.innerHTML = accountTagControls.filtersHTML(); }
      updateAccounts({ reset });
    }
  }
});
const generationPolls = new Map();
let conversationDirty = false;
let conversationTimer;
let conversationSave = Promise.resolve(true);
const agentControls = new Map();

function setAgentPending(pending) {
  state.agentPending=pending;
  if(pending){
    for(const control of main.querySelectorAll('[data-form="generation"] input,[data-form="generation"] select,[data-form="generation"] textarea,[data-form="generation"] button,[data-form="image-generation"] input,[data-form="image-generation"] select,[data-form="image-generation"] textarea,[data-form="image-generation"] button,[data-form="publication"] input,[data-form="publication"] select,[data-form="publication"] textarea,[data-form="publication"] button,[data-action="content-confirm"],[data-action="automation-confirm-draft"]')){
      if(!agentControls.has(control))agentControls.set(control,control.disabled);
      control.disabled=true;
    }
  }else{for(const [control,disabled] of agentControls)control.disabled=disabled;agentControls.clear();}
}

function esc(value = '') {
  return String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

function errorContent(message) {
  return `<button type="button" class="error-trigger" data-error-detail aria-label="查看完整错误信息"><span class="error-summary">${esc(message)}</span>${icon('info', 15)}</button>`;
}

function generationError(message, compact = false) {
  return message ? `<p class="form-error generation-error${compact ? ' compact' : ''}">${errorContent(message)}</p>` : '';
}

const errorTooltip = document.createElement('div');
errorTooltip.id = 'generation-error-tooltip';
errorTooltip.className = 'error-tooltip';
errorTooltip.setAttribute('role', 'tooltip');
errorTooltip.tabIndex = 0;
errorTooltip.hidden = true;
document.body.append(errorTooltip);
let errorTrigger = null;
let errorPinned = false;
let errorHideTimer;

function hideErrorDetails() {
  clearTimeout(errorHideTimer);
  errorTrigger?.removeAttribute('aria-describedby');
  errorTrigger?.setAttribute('aria-expanded', 'false');
  errorTrigger = null;
  errorPinned = false;
  errorTooltip.hidden = true;
}

function showErrorDetails(trigger, pinned = false) {
  hideErrorDetails();
  errorTrigger = trigger;
  errorPinned = pinned;
  const container = trigger.closest('dialog[open]') || document.body;
  if (errorTooltip.parentElement !== container) container.append(errorTooltip);
  errorTooltip.textContent = trigger.querySelector('.error-summary').textContent;
  errorTooltip.hidden = false;
  trigger.setAttribute('aria-describedby', errorTooltip.id);
  trigger.setAttribute('aria-expanded', 'true');
  const rect = trigger.getBoundingClientRect();
  const { width, height } = errorTooltip.getBoundingClientRect();
  errorTooltip.style.left = `${Math.max(12, Math.min(rect.left, innerWidth - width - 12))}px`;
  const below = innerHeight - rect.bottom - 20;
  const top = below < height && rect.top > height + 20 ? rect.top - height - 8 : rect.bottom + 8;
  errorTooltip.style.top = `${Math.max(12, Math.min(top, innerHeight - height - 12))}px`;
}

function deferHideError() {
  clearTimeout(errorHideTimer);
  if (!errorPinned) errorHideTimer = setTimeout(hideErrorDetails, 150);
}

document.addEventListener('mouseover', event => {
  const trigger = event.target.closest?.('[data-error-detail]');
  if (trigger && trigger !== errorTrigger) showErrorDetails(trigger);
  if (trigger || errorTooltip.contains(event.target)) clearTimeout(errorHideTimer);
});
document.addEventListener('mouseout', event => {
  if (event.target.closest?.('[data-error-detail]') || errorTooltip.contains(event.target)) deferHideError();
});
document.addEventListener('focusin', event => {
  if (event.target.matches?.('[data-error-detail]')) showErrorDetails(event.target);
  if (errorTooltip.contains(event.target)) clearTimeout(errorHideTimer);
});
document.addEventListener('focusout', event => {
  if (event.target.matches?.('[data-error-detail]') || errorTooltip.contains(event.target)) deferHideError();
});
document.addEventListener('click', event => {
  const trigger = event.target.closest?.('[data-error-detail]');
  if (trigger) { if (trigger === errorTrigger && errorPinned) hideErrorDetails(); else showErrorDetails(trigger, true); }
  else if (!errorTooltip.contains(event.target)) hideErrorDetails();
});
document.addEventListener('keydown', event => { if (event.key === 'Escape') hideErrorDetails(); });
document.addEventListener('scroll', event => { if (!errorTooltip.contains(event.target)) hideErrorDetails(); }, true);
window.addEventListener('resize', hideErrorDetails);

function selected(option, value) { return option === value ? ' selected' : ''; }
function findAccount(id) { return state.accounts.find(account => account.id === id); }
function taskAccount(task) { return task.account ?? findAccount(task.accountId); }
function findVideo(id) { return state.generations.find(video => video.id === id); }
function findImage(id) { return state.images.find(image => image.id === id); }
function durationLabel(value) { return value === -1 ? '自动时长' : `${value} 秒`; }
function chooseModel(catalog, hint = '', preferred = '') {
  const normalized = hint.toLowerCase().replaceAll(' ', '');
  return catalog.find(model => normalized && [model.id, model.name].some(value => value.toLowerCase().replaceAll(' ', '') === normalized)) || catalog.find(model => model.id === preferred) || catalog[0];
}
function defaultZone() { return state.settings.preferences?.zone || 'Asia/Shanghai'; }
function mayPublish(account) { return account.authStatus === 20 && account.canPublish !== false; }
function badge(label, color = 'gray') { return `<span class="badge ${color}"><span></span>${esc(label)}</span>`; }
function publicationBadge(status) { return badge(...pubStatuses[status]); }

function dateFormat(timestamp, zone = defaultZone()) {
  if (!timestamp) return '—';
  return new Intl.DateTimeFormat('zh-CN', { timeZone: zone, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(timestamp);
}

function timeParts(timestamp, zone) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
  return Object.fromEntries(formatter.formatToParts(timestamp).map(part => [part.type, part.value]));
}

function dateInput(timestamp, zone) {
  const { year, month, day, hour, minute } = timeParts(timestamp, zone);
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

function toTimestamp(value, zone) {
  if (!value) throw new Error('请选择预约时间。');
  const baseline = Date.parse(`${value}Z`);
  if (!Number.isFinite(baseline)) throw new Error('请选择有效时间。');
  const offsets = [-86400000, 0, 86400000].map(delta => {
    const sample = baseline + delta;
    return Date.parse(`${dateInput(sample, zone)}Z`) - sample;
  });
  const candidates = [...new Set(offsets)].map(offset => baseline - offset).filter(candidate => dateInput(candidate, zone) === value);
  if (!candidates.length) throw new Error('该时区的这个时间不存在，请选择其他时间。');
  if (candidates.length > 1) throw new Error('此时间遇到夏令时切换，请改选其他时间。');
  return candidates[0];
}

function scheduleSuggestion(message, zone) {
  const explicit = message.match(/(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d)/);
  if (explicit) return `${explicit[1]}T${explicit[2]}`;
  const today = dateInput(Date.now(), zone).slice(0, 10);
  const base = Date.parse(`${today}T00:00Z`);
  let day = /后天/.test(message) ? 2 : /明天|明早/.test(message) ? 1 : /今天/.test(message) ? 0 : null;
  const week = message.match(/(下|本)周([一二三四五六日天])/);
  if (week) {
    const currentWeekday = (new Date(base).getUTCDay() + 6) % 7;
    const targetWeekday = '一二三四五六日'.indexOf(week[2] === '天' ? '日' : week[2]);
    day = targetWeekday - currentWeekday + (week[1] === '下' ? 7 : 0);
  }
  const calendar = message.match(/(?:(\d{4})年)?(\d{1,2})月(\d{1,2})[日号]/);
  let next = day === null ? '' : new Date(base + day * 86400000).toISOString().slice(0, 10);
  if (calendar) {
    const year = calendar[1] ?? today.slice(0, 4);
    next = `${year}-${calendar[2].padStart(2, '0')}-${calendar[3].padStart(2, '0')}`;
    const timestamp = Date.parse(`${next}T00:00Z`);
    if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== next) return '';
  }
  if (!next) return '';
  const clock = message.match(/(\d{1,2})\s*(?:[:：](\d{2})|点\s*(\d{1,2})?\s*分?)/);
  if (!clock && !/明早/.test(message)) return '';
  let hour = clock ? Number(clock[1]) : 9;
  const minute = clock ? Number(clock[2] ?? clock[3] ?? 0) : 0;
  if (/下午|晚上/.test(message) && hour < 12) hour += 12;
  if (hour > 23 || minute > 59) return '';
  return `${next}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function suggestedZone(message) {
  if (/北京时间|中国时间/.test(message)) return 'Asia/Shanghai';
  return Object.entries(zoneLabels).find(([, label]) => message.includes(label))?.[0] || defaultZone();
}

function zoneOptions(value) {
  return Object.entries(zoneLabels).map(([zone, label]) => `<option value="${zone}"${selected(zone, value)}>${label} · ${zone}</option>`).join('');
}

async function request(path, body, mode = state.mode) {
  const headers = { 'X-BIAI-Mode': mode };
  const response = await fetch(`${appPath}api/${path}`, body === undefined ? { headers } : {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  if (response.status === 401) return loginRequired();
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error ?? '暂时无法完成操作。'), { status: response.status });
  return data;
}

function loginRequired() {
  location.replace(`${appPath}login?next=${encodeURIComponent(`${appPath}${location.search}${location.hash}`)}`);
  throw Object.assign(new Error('登录已过期，请重新登录。'), { status: 401 });
}

let toastTimer;
function notify(message) {
  const toast = document.querySelector('#toast');
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3600);
}

function navigate() {
  const hash = location.hash.slice(1).split('/');
  if (assetDialog.open) assetDialog.close();
  if (hash[0] === 'tasks' && ['images', 'generation'].includes(hash[1])) {
    location.replace(hash[1] === 'images' ? '#assets/image' : '#assets/generation');
    return;
  }
  const previousPage = state.page;
  const wasAccountDetail = state.accountDetailOpen;
  state.page = Object.hasOwn(pages, hash[0]) ? hash[0] : 'agent';
  if (previousPage === 'creation' && state.page !== 'creation') contentControls.leaveCreation();
  const accountRoute = state.page === 'accounts' && hash[1];
  state.accountDetailOpen = Boolean(accountRoute);
  if (state.page === 'tasks' && hash[1]) {
    state.taskId = hash[1];
    state.taskTab = 'all';
    state.taskAccount = '';
    state.taskSearch = '';
  }
  if (state.page === 'tasks' && previousPage === 'assets' && !hash[1]) state.taskId = '';
  if (accountRoute && findAccount(hash[1])) {
    state.accountId = hash[1];
    if (!history.state?.accountFromList) {
      state.accountFilter = '';
      state.accountSearch = '';
      state.accountCountry = '';
      accountTagControls.resetFilters();
    }
  }
  renderNavigation();
  if (!state.loaded) return;
  if (state.page === 'accounts' && previousPage === 'accounts' && main.querySelector('.accounts-page') && (wasAccountDetail || state.accountDetailOpen)) {
    const search = document.querySelector('#account-search');
    if (search.value !== state.accountSearch) search.value = state.accountSearch;
    updateAccounts();
    resizeListPanels();
    focusAccountRoute();
    return;
  }
  if (state.page === 'automation') { automationControls.render(hash[1], hash[2]); return; }
  if (state.page === 'creation') { void contentControls.renderCreation(); return; }
  if (state.page === 'assets') {
    state.assetTab = ['image', 'generation'].includes(hash[1]) ? hash[1] : 'files';
    renderAssets(hash[2]);
    return;
  }
  if (['projects','campaigns'].includes(state.page)) { contentControls.render(state.page,hash[1]); return; }
  ({ agent: renderAgent, accounts: renderAccounts, tasks: renderTasks, settings: renderSettings })[state.page]();
  if (state.page === 'agent' && hash[1] && state.history.some(item => item.id === hash[1]) && hash[1] !== state.conversation?.id) {
    void changeConversation(hash[1]);
  }
}

function renderNavigation() {
  const navLink = (key, label) => `<a href="#${key}" title="${pages[key]}"${key === state.page ? ' aria-current="page"' : ''}>${icon(key === 'agent' ? 'sparkle' : key)}<span>${label}</span></a>`;
  navigation.innerHTML = Object.entries(pages).filter(([key]) => key !== 'assets').map(([key, label]) => navLink(key, label)).join('');
  const assetsLink = document.querySelector('#assets-link');
  if (state.page === 'assets') assetsLink.setAttribute('aria-current', 'page');
  else assetsLink.removeAttribute('aria-current');
  breadcrumb.textContent = pages[state.page];
  shell.dataset.page = state.page;
  shell.classList.toggle('account-route-open', state.accountDetailOpen);
  const tabs = [['agent','助手'], ['accounts','账号'], ['projects','项目'], ['tasks','任务']];
  mobileNavigation.innerHTML = tabs.map(([key, label]) => navLink(key, label)).join('') + `<button id="open-more" aria-haspopup="dialog"${tabs.some(([key]) => key === state.page) ? '' : ' class="active"'}>${icon('more')}<span>更多</span></button>`;
}

function focusAccountRoute() {
  if (!narrowLayout?.matches) return;
  const target = state.accountDetailOpen ? main.querySelector('.account-route-heading h1') : main.querySelector('.account-page-heading h1');
  target?.setAttribute('tabindex', '-1');
  target?.focus({ preventScroll: true });
}

function selectAccount(id) {
  state.accountId = id;
  if (narrowLayout?.matches) {
    if (!state.accountDetailOpen) history.pushState({ accountFromList: true }, '', `#accounts/${encodeURIComponent(id)}`);
    navigate();
  } else {
    if (state.accountDetailOpen) history.replaceState(history.state, '', `#accounts/${encodeURIComponent(id)}`);
    updateAccounts();
  }
}

function returnToAccounts() {
  if (history.state?.accountFromList) history.back();
  else location.replace('#accounts');
}

function openMobileSheet(title, options) {
  moreDialog.innerHTML = `<div class="detail-title"><h2 id="mobile-more-title">${title}</h2><form method="dialog"><button class="icon-button" aria-label="关闭${title}" autofocus>${icon('close')}</button></form></div><div class="mobile-more-options">${options}</div>`;
  moreDialog.showModal();
}

document.querySelector('.topbar-actions').insertAdjacentHTML('afterbegin',
  `<a id="assets-link" class="tutorial-link" href="#assets">${icon('projects',17)}我的资产</a>`);

document.body.classList.add('workbench-ui');
breadcrumb.insertAdjacentHTML('beforebegin', `<button type="button" id="sidebar-toggle" class="icon-button" aria-controls="navigation">${icon('sidebar',21)}</button><a class="mobile-brand" href="#agent"><img src="${appPath}brand/biai-logo-64.png" srcset="${appPath}brand/biai-logo-128.png 2x" width="30" height="30" alt=""><span>BIAI Agent</span></a>`);
const sidebarToggle = document.querySelector('#sidebar-toggle');
function setSidebar(collapsed) {
  shell.classList.toggle('sidebar-collapsed', collapsed);
  sidebarToggle.setAttribute('aria-expanded', String(!collapsed));
  sidebarToggle.setAttribute('aria-label', collapsed ? '展开导航' : '收起导航');
  sidebarToggle.title = sidebarToggle.getAttribute('aria-label');
  sessionStorage.setItem(`${conversationKey}-nav-collapsed`, String(collapsed));
  resizeListPanels();
}
setSidebar(sessionStorage.getItem(`${conversationKey}-nav-collapsed`) === 'true');
sidebarToggle.addEventListener('click', () => setSidebar(!shell.classList.contains('sidebar-collapsed')));
mobileNavigation.hidden = false;
mobileNavigation.addEventListener('click', event => {
  if (!event.target.closest('#open-more')) return;
  const options = ['campaigns', 'creation', 'assets', 'automation', 'settings'];
  openMobileSheet('更多功能', `${options.map(key => `<a href="#${key}">${icon(key === 'assets' ? 'projects' : key)}${pages[key]}${icon('chevron',16)}</a>`).join('')}<a href="${appPath}tutorial.html" target="_blank" rel="noopener">${icon('info')}使用教程${icon('diagonal',16)}</a><button type="button" data-mobile-mode>${icon('refresh')}切换到${state.mode === 'mock' ? '真实模式' : '模拟模式'}</button><a href="https://www.biaibiai.com/" target="_blank" rel="noreferrer">${icon('link')}访问 Smart BIAI${icon('diagonal',16)}</a>${state.access?.required ? '<button type="button" data-mobile-logout>退出登录</button>' : ''}`);
});
moreDialog.addEventListener('click', event => {
  const control = event.target.closest('a, [data-mobile-logout], [data-mobile-mode], [data-account-shortcut]');
  if (!control) return;
  moreDialog.close();
  if (control.hasAttribute('data-mobile-logout')) document.querySelector('#logout').click();
  if (control.hasAttribute('data-mobile-mode')) {
    modeSelect.value = state.mode === 'mock' ? 'live' : 'mock';
    modeSelect.dispatchEvent(new Event('change'));
  }
  if (control.dataset.accountShortcut === 'profile') showAccountProfile(findAccount(state.accountId));
  if (control.dataset.accountShortcut === 'tags') document.querySelector('.account-tags-summary [data-tag-action=edit-account]')?.click();
});
narrowLayout?.addEventListener('change', () => { if (!narrowLayout.matches && moreDialog.open) moreDialog.close(); resizeListPanels(); });

function heading(title, subtitle) {
  return `<div class="page-title"><h1>${title}</h1><p>${subtitle}</p></div>`;
}

const prompts = [
  ['accounts', '查询社媒账号', '查询美国区的 TikTok 账号', '按地区或平台查找'],
  ['video', '生成 AI 视频', '生成一支 6 秒竖屏的陶瓷马克杯产品视频', '描述想要的镜头'],
  ['image', '生成 AI 图片', '生成一张简洁的陶瓷马克杯产品海报', '制作海报或参考图'],
  ['tasks', '安排作品发布', '生成一支 6 秒竖屏的陶瓷马克杯产品视频，明早 9 点发到品牌主号', '确认账号和时间'],
  ['projects', '管理项目资料', '帮我创建一个新的产品推广项目', '整理产品信息和素材'],
  ['campaigns', '制定推广计划', '请帮我根据项目资料制定一个推广计划', '按项目规划内容节奏']
];

function renderAgent() {
  main.innerHTML = `<section class="agent-page">
    <header class="agent-header">
      <div class="agent-intro" hidden><h1>开始一项社媒运营任务</h1><p>查询社媒账号、整理项目资料、制作内容或安排发布。</p></div>
      <div class="agent-actions"><label class="history-control">${icon('clock',20)}<select id="conversation-history" aria-label="历史对话"></select></label><button class="button quiet" data-action="new-chat" aria-label="新对话">${icon('plus', 19)}<span>新对话</span></button></div>
    </header>
    ${state.issues.ai ? `<div class="agent-issue" role="status">${esc(state.issues.ai)} <a href="#settings">连接设置</a></div>` : ''}
    <div class="chat-scroll" id="chat-scroll" aria-live="polite"></div>
    <div class="composer-wrap"><div id="attached"></div><p id="upload-status" class="field-note" role="status" hidden></p>
    <input type="file" id="attachment-files" accept=".jpg,.jpeg,.png,.webp,.avif,.mp4,.mov,.mp3,.wav,.docx,.pdf,.md,.markdown,.txt" multiple hidden>
    <form id="composer" class="composer">
      <textarea name="message" rows="2" maxlength="2000" aria-label="给 BIAI Agent 发消息" placeholder="描述任务，或添加图片、视频和文档…" aria-describedby="composer-tab-hint"></textarea>
      <div class="composer-actions"><button type="button" data-action="upload" class="attach" title="上传图片、视频、音频或项目文档" aria-label="添加文件">${icon('clip', 21)}<span>添加文件</span></button>
      <span id="composer-tab-hint" class="tab-hint">按 <kbd>Tab</kbd> 填入示例</span>
      <button class="send" aria-label="发送消息" title="发送消息"><span>发送</span>${icon('send', 18)}</button></div>
    </form><p class="compose-foot">${icon('info', 14)}${state.mode === 'live' ? '生成和发布需要分别确认。' : '模拟模式不会实际执行生成或发布。'}</p></div>
    <section class="agent-shortcuts" aria-labelledby="agent-shortcuts-title" hidden>
      <div class="agent-section-title"><h2 id="agent-shortcuts-title">常用任务</h2><small>选择任务，填入示例</small></div>
      <div class="prompt-grid">${prompts.map(([symbol, title, message, detail]) => `<button type="button" class="prompt" data-action="prompt" data-prompt-kind="${symbol}" data-message="${esc(message)}"><span class="prompt-icon">${icon(symbol,18)}</span><span><strong>${title}</strong><small>${detail}</small></span></button>`).join('')}</div>
    </section>
    <div class="agent-home-recent" data-recent-view="history" hidden>
      <div class="agent-section-title agent-recent-title" hidden><h2>继续上次工作</h2>${icon('clock', 16)}</div>
      <div class="agent-recent-tabs" role="group" aria-label="最近使用" hidden>
        <button type="button" data-action="agent-recent-tab" data-view="history" aria-pressed="true">历史对话</button>
        <button type="button" data-action="agent-recent-tab" data-view="videos" aria-pressed="false">最近视频</button>
      </div>
      <section class="agent-home-history" aria-labelledby="agent-history-title" hidden><div class="agent-section-title"><h2 id="agent-history-title">历史对话</h2>${icon('clock', 16)}</div><ul id="agent-history-list"></ul><details id="agent-history-more" hidden><summary>更多历史对话</summary><ul></ul></details></section>
      <section class="agent-home-videos" aria-labelledby="agent-videos-title" hidden><div class="agent-section-title"><h2 id="agent-videos-title">最近生成的视频</h2></div><ul id="agent-video-list"></ul></section>
    </div>
    <section class="agent-first-project" aria-labelledby="agent-first-project-title" hidden><span class="agent-first-project-icon" aria-hidden="true">${icon('projects', 22)}</span><div><h2 id="agent-first-project-title">创建第一个项目</h2><p>把产品资料和素材放进项目，之后可以用它们制作内容和制定推广计划。</p></div><button type="button" class="button" data-action="prompt" data-prompt-kind="projects" data-message="${esc(prompts.find(([kind]) => kind === 'projects')[2])}">${icon('plus', 16)}创建项目</button></section>
  </section>`;
  renderChat();
  renderAttached();
  renderConversationHistory();
}

function renderConversationHistory() {
  const control = document.querySelector('#conversation-history');
  if (!control) return;
  control.innerHTML = '<option value="" disabled>历史对话</option>' + state.history.map(item =>
    `<option value="${esc(item.id)}">${esc(item.title)} · ${dateFormat(item.updated)}</option>`).join('');
  control.value = state.conversation?.revision ? state.conversation.id : '';
  control.disabled = state.historyBusy || state.history.length === 0;
  renderAgentHome(control.closest('.agent-page'));
}

function renderAgentHome(page) {
  if (state.chat.length || !page) return;
  const { history, generations } = state;
  const recent = page.querySelector('.agent-home-recent');
  const historyPanel = page.querySelector('.agent-home-history');
  const videoPanel = page.querySelector('.agent-home-videos');
  const firstProject = page.querySelector('.agent-first-project');
  const noRecords = !history.length && !generations.length;
  page.classList.toggle('has-history', Boolean(history.length));
  page.classList.toggle('has-videos', Boolean(generations.length));
  recent.hidden = noRecords;
  historyPanel.hidden = !history.length;
  videoPanel.hidden = !generations.length;
  const hasBoth = Boolean(history.length && generations.length);
  recent.querySelector('.agent-recent-title').hidden = !hasBoth;
  recent.querySelector('.agent-recent-tabs').hidden = !hasBoth;
  const view = !history.length ? 'videos' : !generations.length ? 'history' : recent.dataset.recentView;
  selectAgentRecent(recent, view);

  const renderList = (list, markup) => {
    if (list.innerHTML !== markup) list.innerHTML = markup;
  };
  const historyRows = history.map(item => `<li><button type="button" data-action="resume-conversation" data-id="${esc(item.id)}"${state.historyBusy ? ' disabled' : ''}>${icon('agent', 17)}<span><strong>${esc(item.title)}</strong><small>${dateFormat(item.updated)}</small></span></button></li>`);
  renderList(historyPanel.querySelector('#agent-history-list'), historyRows.slice(0, 3).join(''));
  const more = historyPanel.querySelector('#agent-history-more');
  more.hidden = historyRows.length <= 3;
  renderList(more.querySelector('ul'), historyRows.slice(3).join(''));
  renderList(videoPanel.querySelector('ul'), generations.slice(0, 3).map(video => {
    const { prompt, duration, ratio } = video.parameters ?? {};
    const title = prompt?.trim() || '未命名视频';
    const meta = [Number.isFinite(duration) ? durationLabel(duration) : '', ratio].filter(Boolean).join(' · ');
    return `<li><button type="button" data-action="preview-video" data-id="${esc(video.id)}">${thumbnail(video.coverUrl)}<span class="agent-video-copy"><strong title="${esc(title)}">${esc(title)}</strong>${meta ? `<small>${esc(meta)}</small>` : ''}<span class="agent-video-action">${video.status === 'completed' && video.url ? `${icon('play', 14)}预览` : generationBadge(video)}</span></span></button></li>`;
  }).join(''));

  firstProject.hidden = !noRecords || page.dataset.projects !== 'empty';
  if (noRecords && !page.dataset.projects) {
    page.dataset.projects = 'loading';
    void request('projects').then(projects => {
      page.dataset.projects = Array.isArray(projects) && projects.length === 0 ? 'empty' : 'present';
      if (page.isConnected) renderAgentHome(page);
    }).catch(() => { page.dataset.projects = 'unavailable'; });
  }
}

function selectAgentRecent(recent, view) {
  recent.dataset.recentView = view;
  for (const button of recent.querySelectorAll('[data-action="agent-recent-tab"]')) {
    button.setAttribute('aria-pressed', String(button.dataset.view === view));
  }
}

function activateConversation(saved) {
  state.conversation = saved ? { id: saved.id, revision: saved.revision } : { id: crypto.randomUUID(), revision: 0 };
  const storedDrafts = new Map((saved?.drafts ?? []).map(draft => [draft.id, draft]));
  state.chat = (saved?.chat ?? []).map(entry => {
    if (entry.type === 'generation' && findVideo(entry.id)) return { ...entry, type: 'result', intent: storedDrafts.get(entry.id)?.intent };
    if (entry.type === 'image-generation' && findImage(entry.id)) return { ...entry, type: 'image-result' };
    if (entry.type === 'publication' && state.publications.some(item => item.id === entry.id)) return { ...entry, type: 'confirmed' };
    return entry;
  });
  const draftIds = new Set(state.chat.filter(entry => ['generation', 'image-generation', 'publication'].includes(entry.type)).map(entry => entry.id));
  state.drafts = new Map((saved?.drafts ?? []).filter(draft => draftIds.has(draft.id)).map(draft => [draft.id, draft]));
  state.attachments = [];
  sessionStorage.setItem(`${conversationKey}-conversation-${state.mode}`, saved?.id ?? '');
}

function flushConversation() {
  clearTimeout(conversationTimer);
  conversationSave = conversationSave.then(async () => {
    if (state.agentPending || !conversationDirty || !state.chat.length) return true;
    conversationDirty = false;
    const active = state.conversation;
    const mode = state.mode;
    const body = { revision: active.revision, chat: state.chat.map(entry => entry.type === 'confirmed' ? { type: entry.type, id: entry.id } : entry),
      drafts: [...state.drafts.values()] };
    try {
      let saved;
      try {
        saved = await request(`conversations/${active.id}`, body, mode);
      } catch (error) {
        if (error.status !== 409) throw error;
        saved = await request(`conversations/${crypto.randomUUID()}`, { ...body, revision: 0 }, mode);
        notify('这段对话在另一个页面有更新，当前内容已另存为一段对话。');
      }
      Object.assign(active, { id: saved.id, revision: saved.revision });
      sessionStorage.setItem(`${conversationKey}-conversation-${mode}`, saved.id);
      state.history = [saved, ...state.history.filter(item => item.id !== saved.id)];
      renderConversationHistory();
      return true;
    } catch (error) {
      conversationDirty = true;
      notify(`对话暂未保存。${error.message}`);
      return false;
    }
  });
  return conversationSave;
}

function saveChat(defer = false) {
  if (!state.conversation || !state.chat.length) return;
  conversationDirty = true;
  if (defer) {
    clearTimeout(conversationTimer);
    conversationTimer = setTimeout(() => void flushConversation(), 250);
  } else void flushConversation();
}

async function changeConversation(id) {
  if (state.historyBusy || state.intentBusy || state.formBusy || state.uploadBusy) {
    renderConversationHistory();
    notify('请等待当前操作完成后再切换对话。');
    return;
  }
  state.historyBusy = true;
  renderConversationHistory();
  try {
    if (!await flushConversation()) return;
    activateConversation(id ? await request(`conversations/${id}`) : null);
    if (location.hash.startsWith('#agent/') && location.hash !== `#agent/${id}`) history.replaceState(null, '', '#agent');
    if (state.page === 'agent') renderAgent();
  } catch (error) { notify(error.message); }
  finally {
    state.historyBusy = false;
    renderConversationHistory();
  }
  if (state.page === 'agent') main.querySelector(id ? '#conversation-history' : '#composer textarea')?.focus({ preventScroll: true });
}

function renderAttached() {
  const box = document.querySelector('#attached');
  if (box) box.innerHTML = attachmentList(state.attachments, true);
}

const videoAttachment = file => /\.(mp4|mov)$/i.test(file?.name ?? '');

function attachmentList(files, removable = false, allowPublish = removable) {
  if (!Array.isArray(files) || !files.length) return '';
  return `<div class="attachment-list">${files.map((file, index) => {
    const url = `${appPath}api/files/${encodeURIComponent(file.id)}`;
    const image = /\.(jpg|jpeg|png|webp|avif)$/i.test(file.name);
    const symbol = image ? 'image' : /\.(mp4|mov)$/i.test(file.name) ? 'video' : /\.(mp3|wav)$/i.test(file.name) ? 'audio' : 'link';
    return `<span class="attachment-chip"><a href="${url}" download><span class="attachment-thumb" aria-hidden="true">${icon(symbol, 18)}${image ? `<img src="${url}/preview" alt="" loading="lazy" decoding="async">` : ''}</span><span>${esc(file.name)}</span></a>${allowPublish && videoAttachment(file) ? `<button class="text-button" type="button" data-action="draft-attachment" data-id="${esc(file.id)}">准备发布</button>` : ''}${removable ? `<button class="icon-button" type="button" data-action="remove-file" data-index="${index}" aria-label="移除 ${esc(file.name)}">${icon('close', 13)}</button>` : ''}</span>`;
  }).join('')}</div>`;
}

function reportUpload(message) {
  const status = document.querySelector('#upload-status');
  if (!status) return;
  status.textContent = message;
  status.hidden = !message;
}

async function uploadAttachments(input) {
  const files = Array.from(input.files);
  input.value = '';
  if (!files.length || state.uploadBusy || state.historyBusy || state.intentBusy || state.formBusy) return;
  if (state.attachments.length + files.length > 9) { reportUpload('每条消息最多添加 9 个文件。'); return; }
  state.uploadBusy = true;
  const errors = [];
  try {
    for (const file of files) {
      reportUpload(`正在上传 ${file.name}…`);
      try {
        const kind=/\.(docx|pdf|md|markdown|txt)$/i.test(file.name)?'document':'media';
        const result=await uploadProjectFile(file,kind,'conversation',state.conversation?.id);
        if(!result?.id)return;
        state.attachments.push(result);
        renderAttached();
      } catch (error) { errors.push(`${file.name}：${error.message}`); }
    }
    reportUpload(errors.join(' '));
  } finally { state.uploadBusy = false; }
}

function chatForDisplay() {
  const result = [];
  let turn = [];
  const append = () => {
    const first = turn.findIndex(entry => ['generation', 'image-generation'].includes(entry.type));
    const notes = first < 0 ? [] : turn.slice(first + 1).filter(entry => entry.type === 'text' && entry.agent && !entry.accounts && !entry.targets);
    if (notes.length) result.push(...turn.slice(0, first), ...notes, ...turn.slice(first).filter(entry => !notes.includes(entry)));
    else result.push(...turn);
    turn = [];
  };
  for (const entry of state.chat) { if (entry.type === 'user') append(); turn.push(entry); }
  append();
  return result;
}

function renderChat() {
  const box = document.querySelector('#chat-scroll');
  if (!box) return;
  const page = box.closest('.agent-page');
  const emptyConversation = !state.chat.length;
  page.classList.toggle('empty-conversation', emptyConversation);
  page.querySelector('.agent-intro').hidden = !emptyConversation;
  page.querySelector('.agent-shortcuts').hidden = !emptyConversation;
  box.hidden = emptyConversation;
  if (!state.chat.length) {
    box.innerHTML = '';
    renderAgentHome(page);
    return;
  }
  page.querySelector('.agent-home-recent').hidden = true;
  page.querySelector('.agent-first-project').hidden = true;
  const latestAutomation = state.chat.findLast(item => ['draft','saved'].includes(item.automation?.kind));
  const latestContent=Object.fromEntries(['project','campaign'].map(entity=>[entity,state.chat.findLast(item=>item.operations?.entity===entity&&['draft','action','intake','saved'].includes(item.operations.kind))]));
  box.innerHTML = chatForDisplay().map(entry => {
    if (entry.type === 'user') return `<div class="message user"><div class="bubble">${esc(entry.text)}${attachmentList(entry.files, false, true)}</div><div class="avatar user-avatar">${icon('accounts', 17)}</div></div>`;
    if (entry.automation) {
      if (entry.automation.kind === 'draft' && latestAutomation !== entry) return '';
      return assistant(`<p>${esc(entry.text)}</p>${automationControls.renderAgentCard(entry.automation, state.chat.indexOf(entry), latestAutomation === entry)}`);
    }
    if(entry.operations){const active=latestContent[entry.operations.entity]===entry;if(!active&&['draft','action','intake'].includes(entry.operations.kind))return '';return assistant(`<p>${esc(entry.text)}</p>${contentControls.renderAgentCard(entry.operations,state.chat.indexOf(entry),active)}`);}
    if (entry.recordingCard) {
      const card = entry.recordingCard;
      const open = (id, title) => `<button class="button quiet" data-action="open-recording-agent" data-project="${esc(card.projectId)}" data-id="${esc(id)}">${esc(title)}</button>`;
      if (card.kind === 'list') return assistant(`<p>${esc(entry.text)}</p><div class="detail-actions">${card.batches.map(batch => open(batch.id, batch.fileName)).join('')}</div>`);
      if (state.chat.findLast(item => item.recordingCard?.kind === 'draft') !== entry) return '';
      const detail = [card.projectName, card.fileName, { auto: '跟随原片', 'zh-CN': '简体中文', en: '英语' }[card.language], card.goals].filter(Boolean).join(' · ');
      return assistant(`<p>${esc(entry.text)}</p><p class="field-note">${esc(detail)}</p>${card.confirmed ? open(card.id, '查看原片分析') : card.ready ? `<button class="button primary" data-action="confirm-recording-agent" data-id="${esc(card.id)}">确认分析源视频</button>` : ''}`);
    }
    if (entry.type === 'generation') return assistant(renderGenerationDraft(state.drafts.get(entry.id)));
    if (entry.type === 'result') return assistant(resultCard(entry.id, entry.intent));
    if (entry.type === 'image-generation') return assistant(renderImageDraft(state.drafts.get(entry.id)));
    if (entry.type === 'image-result') return assistant(imageResultCard(entry.id));
    if (entry.type === 'tasks') return assistant(`<p>最近的发布任务</p><div class="account-cards">${entry.ids.map(id => {
      const task = state.publications.find(item => item.id === id);
      return task ? `<a class="account-card" href="#tasks/${id}">${icon('tasks', 17)}<span><strong>${esc(task.title)}</strong><small>${esc(taskAccount(task)?.name)}</small></span>${publicationBadge(task.status)}${icon('arrow', 15)}</a>` : '';
    }).join('')}</div>`);
    if (entry.type === 'publication') return assistant(renderPublicationDraft(state.drafts.get(entry.id)));
    if (entry.type === 'confirmed') {
      const task = state.publications.find(item => item.id === entry.id);
      if (!task) return assistant('<p>这条发布任务暂不可查看。</p>');
      return assistant(`<div class="confirmed"><span class="confirmed-icon">${icon('check')}</span><div><strong>${task.planned ? '已确认排期' : '已确认发布'}</strong><p>${esc(task.title)} · ${esc(taskAccount(task)?.name)}${task.planned ? ` · ${dateFormat(task.planned, task.zone)} ${zoneLabels[task.zone] ?? esc(task.zone)}` : ''}</p></div><a class="button" href="#tasks/${task.id}">查看任务 ${icon('arrow', 15)}</a></div>`);
    }
    return assistant(`<p>${esc(entry.text)}</p>${entry.mediaChoice ? entry.mediaChoice.chosen ? `<p class="field-note">已选择生成${entry.mediaChoice.chosen === 'image' ? '图片' : '视频'}</p>` : `<div class="detail-actions"><button class="button" data-action="choose-media" data-id="${esc(entry.mediaChoice.id)}" data-media-type="image">${icon('image')} 生成图片</button><button class="button" data-action="choose-media" data-id="${esc(entry.mediaChoice.id)}" data-media-type="video">${icon('video')} 生成视频</button></div>` : ''}${renderAgentTargets(entry.targets)}${entry.accounts?.length ? accountCards(entry.accounts) : ''}${entry.videos ? recentVideos(true, entry.intent) : ''}${entry.images ? '<a class="text-button" href="#assets/image">查看图片生成任务</a>' : ''}`);
  }).join('') + (state.intentBusy ? assistant('<p class="muted">正在处理你的请求…</p>') : '');
  box.scrollTop = box.scrollHeight;
  if(state.agentPending)setAgentPending(true);
}

function assistant(content) {
  return `<div class="message assistant"><div class="avatar agent-avatar">${icon('agent', 18)}</div><div class="bubble">${content}</div></div>`;
}

function accountCards(accounts) {
  return `<div class="account-cards">${accounts.map(account => `<a class="account-card" href="#accounts/${esc(account.id)}">${accountAvatar(account)}<span><strong>${esc(account.name)}</strong><small>${esc(account.platform)} · ${esc(accountCountry(account).label)} · ID ${esc(account.id)}${account.followersCount == null ? '' : ` · 粉丝 ${formatMetric(account.followersCount)}`}</small><span class="account-tag-list">${accountTagControls.tagsFor(account).map(tag => `<span class="account-tag tag-${esc(tag.color)}">${esc(tag.name)}</span>`).join('')}</span></span>${badge(account.authorization, account.authorization === '已授权' ? 'green' : 'orange')}${icon('arrow', 15)}</a>`).join('')}</div>`;
}

function recentVideos(showMany = false, intent = {}) {
  const videos = state.generations.slice(0, showMany ? 5 : 2);
  if (!videos.length) return '';
  return `<div class="recent"><h3>最近生成</h3>${videos.map(video => `<button class="recent-item" data-action="open-video" data-id="${video.id}" data-intent="${esc(JSON.stringify(intent))}">${icon('video', 17)}<span>${esc(video.parameters.prompt.slice(0, 48))}</span>${generationBadge(video)}${icon('arrow', 15)}</button>`).join('')}</div>`;
}

function generationBadge(video) {
  const states = { queued: ['等待生成', 'purple'], submitting: ['正在发送', 'blue'], generating: ['生成中', 'blue'],
    completed: ['生成完成', 'green'], expired: ['素材已过期', 'red'], failed: ['生成失败', 'red'],
    review: ['生成服务正在检查', 'orange'], unknown: ['状态待确认', 'orange'] };
  return badge(...(states[video.status] ?? states.unknown));
}

function modelName(video) {
  return state.models.find(model => model.id === video.parameters.model)?.name ?? video.parameters.model;
}

function imageModelName(task) { return state.imageModels.find(model => model.id === task.parameters.model)?.name ?? task.parameters.model; }
function imageBadge(task) {
  const statuses = { queued: ['等待生成', 'purple'], submitting: ['正在发送', 'blue'], generating: ['生成中', 'blue'],
    completed: ['生成完成', 'green'], partial: ['部分完成', 'orange'], failed: ['生成失败', 'red'], expired: ['图片已过期', 'red'],
    unknown: ['受理结果查询中', 'orange'], review: ['等待服务确认', 'orange'] };
  return badge(...(statuses[task.status] || statuses.generating));
}
function imageFormData(form) {
  const values = new FormData(form);
  const draft = state.drafts.get(form.dataset.id);
  const model = state.imageModels.find(item => item.id === values.get('model'));
  const maskFileId = values.get('maskFileId') || null;
  return { model: values.get('model'), prompt: values.get('prompt'), n: Number(values.get('n')),
    ...(model?.spec === 'ratio' ? { ratio: values.get('ratio'), resolution: values.get('resolution') } : { size: values.get('size'), quality: values.get('quality') }),
    references: draft.links || [], fileIds: (draft.files || []).map(file => file.id).filter(id => id !== maskFileId), maskFileId };
}
function renderImageDraft(draft) {
  if (!draft) return '<p>这份图片草稿暂不可查看。</p>';
  const p = draft.parameters;
  const model = state.imageModels.find(item => item.id === p.model);
  if (!model) return '<p>当前生图模型不可用，请在连接设置检查生成服务。</p>';
  const options = (items, value) => items.map(item => `<option value="${esc(item)}"${selected(item, value)}>${esc(item)}</option>`).join('');
  const localOnly = state.mode === 'live' && draft.files?.length && !state.settings.storage?.ready;
  const specs = model.spec === 'size' ? `<label>图片尺寸<select name="size">${options(model.sizes, p.size)}</select></label><label>质量<select name="quality">${options(model.qualities, p.quality)}</select></label>` :
    `<label>画幅<select name="ratio">${options(model.ratios, p.ratio)}</select></label><label>清晰度<select name="resolution">${options(model.resolutions, p.resolution)}</select></label>`;
  const pngs = (draft.files || []).filter(file => /\.png$/i.test(file.name));
  return `<form class="inner-card image-generation-form" data-form="image-generation" data-id="${draft.id}">
    <div class="card-header"><span class="card-icon">${icon('image')}</span><div><h3>生成图片</h3><p>${state.mode === 'live' ? '先查看积分报价，再确认生成。' : '模拟生成会展示固定示例图片。'}</p></div></div>
    ${draft.notes?.length ? `<p class="field-note">${draft.notes.map(note=>esc(note)).join(' ')}</p>` : ''}
    <label>图片提示词<textarea name="prompt" rows="3" maxlength="${model.maxPrompt}" required>${esc(p.prompt)}</textarea></label>
    <div class="fields generation-fields"><label>生图模型<select name="model">${state.imageModels.map(item => `<option value="${esc(item.id)}"${selected(item.id, p.model)}>${esc(item.name)}</option>`).join('')}</select></label>
    ${specs}<label>生成张数<select name="n">${options(Array.from({ length: model.maxCount }, (_, index) => index + 1), p.n)}</select></label></div>
    ${attachmentList(draft.files)}
    ${pngs.length && model.mask ? `<label>蒙版（选填）<select name="maskFileId"><option value="">所有附件作为参考图</option>${pngs.map(file => `<option value="${file.id}"${selected(file.id, p.maskFileId)}>${esc(file.name)}</option>`).join('')}</select><span class="field-note">蒙版使用透明 PNG，需与第一张参考图同尺寸；透明区域为编辑区域。</span></label>` : ''}
    ${localOnly ? '<p class="field-note">请到连接设置配置本地文件服务器或 OSS，以便读取参考图片。</p>' : ''}
    <div class="card-actions"><span class="quote">${draft.credits == null ? '尚未报价' : `<strong>${esc(draft.credits)}</strong> ${state.mode === 'live' ? '积分上限' : '模拟积分'}`}</span>
    <button type="submit" class="button${draft.credits == null ? '' : ' primary'}"${localOnly ? ' disabled' : ''}>${draft.credits == null ? '获取报价' : '确认生成图片'}</button></div>
    <p class="form-error" role="alert" hidden></p></form>`;
}
function imageResultCard(id) {
  const task = findImage(id);
  if (!task) return '<p>正在读取图片结果…</p>';
  const active = ['queued', 'submitting', 'generating', 'unknown', 'review'].includes(task.status);
  const results = task.results.map((item, index) => ({ item, index })).filter(({ item }) => !active || item.url || ['failed', 'expired'].includes(item.status));
  return `<div class="inner-card image-result-card" data-image-result="${id}"><div class="card-header"><span class="card-icon">${icon('image')}</span><div><h3>图片生成结果</h3><p>${esc(imageModelName(task))} · ${task.parameters.n} 张</p></div>${imageBadge(task)}</div>
    <p class="field-note">${esc(task.parameters.prompt.slice(0, 180))}</p>
    ${active ? '<div class="progress" role="status" aria-label="图片生成处理中"><i></i></div>' : ''}
    ${results.length ? `<div class="image-results">${results.map(({ item, index }) => `<div class="image-result-item">${item.url ? `<button type="button" class="image-preview-button" data-action="preview-image" data-id="${id}" data-index="${index}" aria-label="预览第 ${index + 1} 张图片"><img src="${esc(item.url)}" alt="${esc(task.parameters.prompt.slice(0, 100))}" loading="lazy"></button>` : `<div class="image-placeholder">${icon('image', 26)}<span>${item.status === 'failed' || task.status === 'failed' ? '这张图片未完成' : item.status === 'expired' ? '图片已过期' : '暂无可用链接'}</span></div>`}
    <small>第 ${index + 1} 张${task.mode === 'mock' ? ' · 示例图片' : item.width && item.height ? ` · ${item.width} × ${item.height}` : ''}</small>
    ${item.error && item.error !== task.error ? generationError(item.error) : ''}
    ${item.url ? `<button class="text-button" type="button" data-action="preview-image" data-id="${id}" data-index="${index}">查看大图</button>` : ''}</div>`).join('')}</div>` : ''}
    ${generationError(task.error)}
    ${task.mode === 'live' ? `<div class="card-actions"><span class="muted">${task.chargedCredits ? `已结算 ${esc(task.chargedCredits)} 积分` : ''}${task.refundedCredits ? ` · 已退回 ${esc(task.refundedCredits)} 积分` : ''}</span>${['completed', 'partial', 'expired'].includes(task.status) || task.status === 'failed' && task.sourceTaskId ? `<button class="button" data-action="refresh-image" data-id="${id}">${task.status === 'failed' ? '刷新状态' : '刷新图片链接'}</button>` : ''}</div>` : ''}${agentRetryButton('image',id,task.status)}</div>`;
}

function renderImageDialog(id, index) {
  const task = findImage(id);
  const item = task?.results[index];
  if (!item?.url) { notify('当前没有可用的图片链接，请先刷新。'); return; }
  imageDialog.innerHTML = `<div class="detail-title"><h2 id="image-dialog-title">图片预览</h2><form method="dialog"><button class="icon-button" aria-label="关闭图片预览" autofocus>${icon('close')}</button></form></div>
    <p class="field-note">${esc(imageModelName(task))} · 第 ${index + 1} 张${task.mode === 'mock' ? ' · 示例图片' : ''}</p>
    <img class="image-full-preview" src="${esc(item.url)}" alt="${esc(task.parameters.prompt.slice(0, 160))}">
    <div class="card-actions"><a class="button" href="${esc(item.url)}" target="_blank" rel="noreferrer">打开原图 ↗</a></div>`;
  imageDialog.showModal();
}

function videoPreview(video, label = video.mode === 'mock' ? '示例视频' : 'Smart BIAI 生成视频') {
  return `<div class="media-preview"><video controls playsinline preload="metadata" src="${esc(video.url)}"${video.coverUrl ? ` poster="${esc(video.coverUrl)}"` : ''} aria-label="视频预览"></video><div class="media-meta"><span>${esc(label)}</span><a href="${esc(video.url)}" rel="noreferrer" target="_blank">打开视频 ↗</a></div><p class="form-error" data-media-error hidden>浏览器未能加载视频，请检查网络或刷新源链接。</p></div>`;
}

function platformIcon(platform) {
  const symbols = { TikTok: '♪', Facebook: 'f', YouTube: '▶', Instagram: '◎' };
  const known = Object.hasOwn(symbols, platform);
  return `<span aria-hidden="true" class="platform ${known ? platform.toLowerCase() : ''}">${known ? symbols[platform] : '•'}</span>`;
}

function renderGenerationDraft(draft) {
  if (!draft) return '<p>这份生成草稿暂不可查看。</p>';
  const { id, parameters: p, credits } = draft;
  const model = state.models.find(item => item.id === p.model);
  if (!model) return `<p>草稿已保存。当前无法使用这个视频模型，请在<a href="#settings">连接设置</a>检查视频服务。</p><p>${esc(p.prompt)}</p>`;
  const hasFiles = state.mode === 'live' && draft.files?.length > 0;
  const storage = state.settings.storage;
  const localOnly = hasFiles && !storage?.ready;
  return `<form class="inner-card generation-form" data-form="generation" data-id="${id}">
    <div class="card-header"><span class="card-icon">${icon('video')}</span><div><h3>生成视频</h3><p>${state.mode === 'live' ? '先查看积分报价，再确认生成。' : '选好视频设置后，可查看模拟报价。'}</p></div></div>
    ${draft.notes?.length ? `<p class="field-note">${draft.notes.map(note=>esc(note)).join(' ')}</p>` : ''}
    <label>视频提示词<textarea name="prompt" rows="2" required maxlength="${model.maxPrompt || 20000}">${esc(p.prompt)}</textarea></label>
    <div class="fields generation-fields"><label>模型<select name="model">${state.models.map(item => `<option value="${item.id}"${selected(item.id, p.model)}>${item.name}</option>`).join('')}</select></label>
      <label>画幅<select name="ratio">${model.ratios.map(ratio => `<option${selected(ratio, p.ratio)}>${ratio}</option>`).join('')}</select></label>
      <label>清晰度<select name="resolution">${model.resolutions.map(value => `<option${selected(value, p.resolution)}>${value}</option>`).join('')}</select></label>
      <label>时长<select name="duration">${(model.autoDuration ? [-1] : []).concat(model.durations?.length ? model.durations : Array.from({ length: model.max - model.min + 1 }, (_, index) => model.min + index)).map(value => `<option value="${value}"${selected(value, p.duration)}>${durationLabel(value)}</option>`).join('')}</select></label></div>
    <label class="check-field"${model.audio === false ? ' hidden' : ''}><input type="checkbox" name="audio"${p.audio ? ' checked' : ''}> 生成声音</label>
    ${draft.links.length ? `<p class="field-note">参考链接 ${draft.links.length} 条${state.mode === 'mock' ? '（模拟生成）' : ''}</p>` : ''}
    ${attachmentList(draft.files)}
    ${hasFiles ? `<p class="field-note">${localOnly ? '请到连接设置配置本地文件服务器或 OSS，Smart BIAI 才能读取附件。' : storage.provider === 'oss' ? '报价前会把选中的素材上传到 OSS，并提供限时下载链接。' : '报价前会给选中的素材生成限时公网链接。'}</p><button type="button" class="text-button" data-action="without-files">移除参考文件，继续生成</button>` : ''}
    <div class="card-actions"><span class="quote">${credits != null ? `<strong>${esc(credits)}</strong> ${state.mode === 'live' ? '积分上限' : '模拟积分'}` : '尚未报价'}</span>
      <button type="submit" class="button ${credits == null ? '' : 'primary'}"${localOnly ? ' disabled' : ''}>${credits == null ? hasFiles ? '准备素材并报价' : '获取报价' : '确认生成'}</button></div>
    <p class="form-error" role="alert" hidden></p>
  </form>`;
}

function resultCard(id, intent = {}) {
  const video = findVideo(id);
  if (!video) return `<p>正在读取视频结果…</p>`;
  return `<div class="inner-card result-card" data-result="${id}"><div class="card-header"><span class="card-icon">${icon('video')}</span><div><h3>生成结果</h3><p>${esc(video.parameters.prompt.slice(0, 78))}</p></div>${generationBadge(video)}</div>
    ${video.url ? videoPreview(video) : ['generating', 'queued', 'submitting'].includes(video.status) ? '<div class="progress"><i></i></div>' : ''}
    ${generationError(video.error)}
    ${video.mode === 'live' && video.status === 'failed' && video.sourceTaskId ? `<div class="card-actions"><button class="button" data-action="refresh-video" data-id="${id}">刷新状态</button></div>` : ''}
    ${video.status === 'completed' ? `<div class="card-actions"><span class="muted">视频可用至 ${dateFormat(video.expiresAt)}</span>${state.mode === 'live' ? `<button class="button" data-action="refresh-video" data-id="${id}">刷新链接</button>` : ''}<button class="button primary" data-action="draft-publish" data-id="${id}">${intent.publish ? '继续准备发布' : '准备发布'} ${icon('arrow', 15)}</button></div>` : ''}${agentRetryButton('video',id,video.status)}</div>`;
}

function renderPublicationDraft(draft) {
  if (!draft) return '<p>这份发布草稿暂不可查看。</p>';
  const video = findVideo(draft.generationId);
  const account = findAccount(draft.accountId);
  const live = state.mode === 'live';
  const attachment = draft.attachment;
  const ossReady = state.settings.storage?.provider === 'oss' && state.settings.storage.ready;
  const publishableAccounts = state.accounts.filter(mayPublish);
  const cover = draft.recording ? draft.recordingCover ? recordingMediaUrl(draft.recording, 'cover') : '' : video?.coverUrl;
  return `<form class="inner-card publish-form" data-id="${draft.id}" data-form="publication">
    <div class="card-header"><span class="card-icon">${icon('tasks')}</span><div><h3>发布确认</h3><p>检查发布账号、标题和时间。</p></div>${badge(live ? '将发布到所选账号' : '待确认', live ? 'orange' : 'purple')}</div>
    <div class="draft-media">${thumbnail(cover)}<span><strong>${attachment ? esc(attachment.name) : draft.recording ? '已审核成片' : '已选生成视频'}</strong><small>${attachment ? '对话视频附件' : draft.recording ? `第 ${draft.recording.revision} 版` : `视频可用至 ${dateFormat(video?.expiresAt, draft.zone)}`}</small></span>${attachment ? `<button type="button" class="text-button" data-action="preview-upload" data-id="${esc(attachment.id)}">预览视频</button>` : ''}</div>
    ${attachment && live ? `<p class="field-note">${ossReady ? '确认后先将视频上传到 OSS，再创建发布任务。' : '请先在<a href="#settings">连接设置</a>中配置阿里云 OSS。'}</p>` : ''}
    <label>目标账号<select name="accountId" required><option value="">请选择目标账号</option>${publishableAccounts.map(item => `<option value="${item.id}"${selected(item.id, draft.accountId)}>${esc(item.platform)} · ${esc(item.name)} · ${esc(accountCountry(item).label)}${accountTagControls.tagsFor(item).length ? ' · ' + esc(accountTagControls.tagsFor(item).map(tag => tag.name).join(' / ')) : ''}</option>`).join('')}</select></label>
    ${live && !publishableAccounts.length ? '<p class="field-note">请到<a href="#accounts">社媒账号</a>同步账号并确认授权状态。</p>' : ''}
    <label><span class="field-heading">发布标题 ${draft.recording ? '' : '<button class="text-button" type="button" data-action="fill-title">AI 补齐</button>'}</span><input name="title" maxlength="100" required placeholder="输入发布标题" value="${esc(draft.title)}"></label>
    <label data-description${account?.platform === 'YouTube' ? '' : ' hidden'}>视频描述<textarea name="description" rows="2" maxlength="1000" placeholder="可选">${esc(draft.description)}</textarea></label>
    <p class="field-note">封面 · ${cover ? (draft.recording ? '使用该版本成片的封面' : '使用生成服务返回的封面') : '无封面时留空'}</p>
    <label class="check-field"><input type="checkbox" name="ai"${draft.ai ? ' checked' : ''}> AI 生成内容</label>
    <fieldset class="mode" aria-label="发布方式"><label><input type="radio" name="mode" value="now"${draft.mode === 'now' ? ' checked' : ''}> 立即发布</label><label><input type="radio" name="mode" value="scheduled"${draft.mode === 'scheduled' ? ' checked' : ''}> 定时发布</label></fieldset>
    <div class="fields schedule-fields" data-schedule${draft.mode === 'scheduled' ? '' : ' hidden'}><label>预约时间<input type="datetime-local" name="planned" value="${esc(draft.planned)}"></label><label>时区<select name="zone">${zoneOptions(draft.zone)}</select></label></div>
    <p class="field-note" data-schedule-note${draft.mode === 'scheduled' ? '' : ' hidden'}>请保持工作台运行。到预约时间后，工作台会开始发布。</p>
    <div class="card-actions"><button class="button primary" data-confirm>${draft.mode === 'scheduled' ? '确认排期' : '确认发布'}</button></div>
    <p class="form-error" role="alert" hidden></p>
  </form>`;
}

function thumbnail(url) {
  return `<span class="thumbnail">${icon('video', 21)}${url ? `<img src="${esc(url)}" alt="" loading="lazy">` : ''}</span>`;
}

const listBatchSize = 20;
const workMetrics = {
  views: '播放', likes: '点赞', comments: '评论', shares: '分享', reach: '展示', favorites: '收藏',
  newFollowers: '新增粉丝', profileViews: '主页访问', websiteClicks: '网站点击', appDownloadClicks: '应用下载',
  fullVideoWatchedRate: '完播率', totalTimeWatched: '总播放时长', averageTimeWatched: '平均播放时长'
};
const workMetricIcons = { views: 'play', likes: 'heart', comments: 'comment', shares: 'share', favorites: 'bookmark' };
const metricNumber = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
const metricPercent = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 2 });

function formatMetric(value, key) {
  if (value == null) return '—';
  if (key === 'fullVideoWatchedRate') return metricPercent.format(value);
  const number = metricNumber.format(typeof value === 'string' ? BigInt(value) : value);
  return key === 'totalTimeWatched' || key === 'averageTimeWatched' ? `${number} 秒` : number;
}

function accountDate(timestamp) {
  return timestamp ? new Intl.DateTimeFormat('zh-CN', { timeZone: defaultZone(), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(timestamp) : '—';
}

function accountAvatar(account) {
  return account.profileImage ? `<span class="account-avatar">${platformIcon(account.platform)}<img src="${esc(account.profileImage)}" alt="" loading="lazy" referrerpolicy="no-referrer"></span>` : platformIcon(account.platform);
}

function matchingAccounts() {
  return state.accounts.filter(account => accountTagControls.matches(account, state.accountSearch.trim()));
}

const accountWorkTabs = { all: '全部', workspace: '工作台发布', other: '其他来源' };

function resetAccountWorkPage(accountId) {
  state.accountWorkPage = accountId ? {
    accountId, mode: state.mode, source: state.workTab, order: state.workOrder,
    list: [], nextPage: 1, total: 0, hasMore: true
  } : null;
}

function workKey(item) { return item.key || item.id; }

function workDate(item) {
  if (item.publishTime) return accountDate(item.publishTime);
  return item.completedAt ? '发布完成于 ' + accountDate(item.completedAt) : '发布时间待同步';
}

function batchFooter(count, total, target) {
  return `<div class="list-progress"><span role="status">${count < total ? `已显示 ${count} / ${total} 条` : `已显示全部 ${total} 条`}</span>${count < total ? `<button type="button" class="text-button" data-action="${target === 'tasks' ? 'load-task-list' : 'load-account-list'}" data-list="${target}">加载更多</button>` : ''}</div>`;
}

function resizeListPanels() {
  const page = document.querySelector('.accounts-page, .tasks-page');
  if (page) {
    const mobileNav = narrowLayout?.matches && !state.accountDetailOpen ? mobileNavigation.offsetHeight : 0;
    const height = window.innerHeight - main.getBoundingClientRect().top - window.scrollY - mobileNav;
    page.style.height = `${Math.max(0, height)}px`;
    fillListPanel('account-table', 'accounts');
    fillListPanel('task-table', 'tasks');
  }
}

function fillListPanel(id, list) {
  requestAnimationFrame(() => {
    const container = document.getElementById(id);
    if (container?.clientHeight > 0 && container.scrollHeight <= container.clientHeight) {
      if (list === 'tasks') loadTaskBatch();
      else loadAccountBatch(list);
    }
  });
}

function renderAccounts() {
  state.accountRows = listBatchSize;
  state.workTab = 'all';
  state.workOrder = 'newest';
  state.accountWorkPage = null;
  main.innerHTML = `<section class="page accounts-page">
    <div class="account-route-heading"><button type="button" class="icon-button" data-action="back-accounts" aria-label="返回社媒账号">${icon('back',24)}</button><h1>账号详情</h1><button type="button" class="icon-button" data-action="account-more" aria-label="更多账号操作" aria-haspopup="dialog">${icon('dots',21)}</button></div>
    <div class="account-page-heading"><h1>社媒账号 <span id="account-total"></span></h1><div class="account-page-actions"><button type="button" class="button" data-tag-action="manage" aria-label="管理标签">${icon('tag',18)}<span>管理标签</span></button><button type="button" class="button primary" data-action="sync-accounts">${icon('refresh',18)}<span>同步账号</span></button></div></div>
    <p id="account-issue" class="page-issue"${state.issues.social ? '' : ' hidden'}></p>
    <p id="account-sync-status" class="field-note account-sync-status" aria-live="polite" hidden></p>
    <div class="account-layout"><div class="panel account-panel${state.accountBatch ? ' batch-selecting' : ''}"><div class="toolbar"><label class="search">${icon('search', 18)}<input id="account-search" aria-label="搜索账号" placeholder="搜索账号、别名或 ID" value="${esc(state.accountSearch)}"></label>
      <div class="account-filter-line"><div id="account-filter-controls" class="account-filter-controls">${accountTagControls.filtersHTML()}</div><button type="button" class="text-button mobile-batch" data-action="account-batch" aria-pressed="${state.accountBatch}">${state.accountBatch ? '完成' : '批量选择'}</button></div></div>${accountTagControls.batchHTML()}<div id="account-table" class="account-scroll" tabindex="0" role="region" aria-label="社媒账号列表"></div></div><aside id="account-detail" class="panel account-detail"></aside></div>
  </section>`;
  const selectedIndex = matchingAccounts().findIndex(account => account.id === state.accountId);
  if (selectedIndex >= listBatchSize) state.accountRows = Math.ceil((selectedIndex + 1) / listBatchSize) * listBatchSize;
  renderAccountIssue();
  updateAccounts();
  resizeListPanels();
  if (state.accountDetailOpen) focusAccountRoute();
}

function updateAccounts({ reset = false } = {}) {
  if (reset) { state.accountRows = listBatchSize; state.accountId = ''; accountTagControls.clearSelection(); }
  const list = matchingAccounts();
  const routeId = state.accountDetailOpen ? location.hash.slice(1).split('/')[1] : '';
  const account = list.find(item => item.id === (routeId || state.accountId)) ?? (routeId && narrowLayout?.matches ? null : list[0]);
  state.accountId = account?.id ?? '';
  renderAccountRows(list, reset);
  const current = state.accountWorkPage;
  const newView = current?.accountId !== state.accountId || current?.source !== state.workTab || current?.order !== state.workOrder;
  const scrollTop = newView ? 0 : document.querySelector('#account-works')?.scrollTop || 0;
  if (newView) resetAccountWorkPage(state.accountId);
  const detail = document.querySelector('#account-detail');
  if (!account) { detail.innerHTML = routeId ? empty('暂无账号资料', '返回列表后可以重新选择账号。') : empty('选择社媒账号', '点击左侧账号查看资料和作品。'); return; }
  detail.innerHTML = `<div class="account-overview"><div class="account-summary">${accountAvatar(account)}<div class="account-summary-text"><div class="account-summary-name"><h2>${esc(account.name)}</h2>${badge(account.authorization, account.authorization === '已授权' ? 'green' : 'orange')}</div><p>${[account.alias, account.platform, accountCountry(account).label].filter(Boolean).map(esc).join(' · ')}</p></div><button type="button" class="button account-profile-action" data-action="account-profile">账号资料 ${icon('diagonal',15)}</button><button type="button" class="button" data-content-action="positioning" data-id="${esc(account.id)}">运营定位</button></div>
    <div class="account-overview-meta"><span class="account-follower-count">粉丝 <strong>${formatMetric(account.followersCount)}</strong></span><div class="account-tags-summary">${accountTagControls.detailHTML(account, { showProperties: false })}</div></div></div>
    <div class="account-work-toolbar">
      <div class="account-work-tabs" role="group" aria-label="作品来源">${Object.entries(accountWorkTabs).map(([key,label]) =>
        `<button type="button" class="button" data-action="account-work-tab" data-tab="${key}" aria-pressed="${state.workTab === key}">${label}</button>`).join('')}</div>
      <div class="account-work-controls"><select id="account-work-order" aria-label="作品排序">
        ${[['newest','最新发布'],['views','播放量从高到低'],['oldest','最早发布']].map(([key,label]) =>
          `<option value="${key}"${state.workOrder === key ? ' selected' : ''}>${label}</option>`).join('')}</select>
        <button id="sync-works" type="button" class="text-button" data-action="sync-works">同步作品</button></div>
    </div>
    <p id="account-work-status" class="field-note account-work-status" aria-live="polite"></p>
    <div id="account-works" class="works account-scroll" tabindex="0" role="region" aria-label="账号作品列表"></div>`;
  renderAccountWorks();
  document.querySelector('#account-works').scrollTop = scrollTop;
  if (state.accountWorkPage?.nextPage === 1 && !state.accountWorkPage.error) void loadAccountWorks();
}

function renderAccountRows(list = matchingAccounts(), reset = false) {
  const container = document.querySelector('#account-table');
  const scrollTop = reset ? 0 : container.scrollTop;
  const visible = list.slice(0, state.accountRows);
  document.querySelector('#account-total').textContent = String(list.length);
  container.innerHTML = list.length ? `<table class="account-table"><thead><tr><th class="account-select-cell"><input type="checkbox" data-select-accounts aria-label="选择已加载账号"></th><th>账号</th><th>平台</th><th>国家</th><th>粉丝</th><th>标签</th><th>授权状态</th></tr></thead><tbody>${visible.map(item => {
    const country = esc(accountCountry(item).label);
    const platform = esc(item.platform);
    const tags = accountTagControls.badges(item);
    const firstTag = accountTagControls.tagsFor(item)[0];
    const mobileTag = firstTag ? `<span class="account-tag mobile-row-tag tag-${esc(firstTag.color)}">${esc(firstTag.name)}</span>` : '';
    return `<tr${item.id === state.accountId ? ' class="selected-row"' : ''}><td class="account-select-cell">${accountTagControls.selectionHTML(item.id)}</td><td class="account-name-cell"><button class="row-link" data-action="account" data-id="${esc(item.id)}">${accountAvatar(item)}<span class="account-row-name"><span class="account-row-title"><strong>${esc(item.name)}</strong>${mobileTag}</span><small class="account-row-alias">${esc(item.alias)}</small><small class="mobile-account-context">${platformIcon(item.platform)}${platform} · ${country}</small></span></button></td><td class="account-platform-cell">${platformIcon(item.platform)} <span data-account-platform>${platform}</span></td><td data-account-country>${country}</td><td class="account-followers-cell"><strong>${formatMetric(item.followersCount)}</strong><span class="mobile-follower-label"> 粉丝</span></td><td class="account-tags-cell">${tags}</td><td class="account-auth-cell">${badge(item.authorization, item.authorization === '已授权' ? 'green' : 'orange')}</td></tr>`;
  }).join('')}</tbody></table>${batchFooter(visible.length, list.length, 'accounts')}` : empty('没有匹配的账号', '试试其他国家、平台、标签、名称或 ID。');
  accountTagControls.syncDOM(visible);
  container.scrollTop = scrollTop;
  fillListPanel('account-table', 'accounts');
}

function renderAccountWorks() {
  const container = document.querySelector('#account-works');
  const page = state.accountWorkPage;
  if (!container || !page) return;
  const scrollTop = container.scrollTop;
  const { list, total, error, busy, hasMore, nextPage, sync, source } = page;
  const syncing = sync?.syncing || page.refreshing;
  const syncButton = document.querySelector('#sync-works');
  syncButton.disabled = Boolean(syncing || busy && !page.quiet);
  syncButton.innerHTML = `${icon('refresh', 16)}<span>${syncing ? '同步中…' : '同步作品'}</span>`;
  document.querySelector('#account-work-status').textContent = state.mode === 'mock' ? '示例数据' : [
    sync?.syncedAt ? `最近同步 ${accountDate(sync.syncedAt)}` : syncing ? '' : '等待首次同步',
    syncing ? '正在同步' : sync?.error ? `同步失败 · ${sync.error}` : ''
  ].filter(Boolean).join(' · ');
  const rows = list.map(item => `<article class="account-work-item work-row history-work-row">
    ${thumbnail(item.thumbnailUrl)}<span class="work-row-content">
      <button type="button" class="work-detail-trigger" data-action="work-data" data-id="${esc(workKey(item))}" aria-label="作品详情：${esc(item.title || '未命名作品')}"><strong title="${esc(item.title)}">${esc(item.title || '未命名作品')}</strong></button>
      <span class="work-row-meta"><small>${esc(workDate(item))}</small>
        ${item.publicationId ? `<a href="#tasks/${encodeURIComponent(item.publicationId)}" class="text-button work-task-link">查看任务详情</a>` : ''}</span>
      <span class="work-metrics">${['views','likes','comments','shares'].map(key => `<span title="${workMetrics[key]}">${icon(workMetricIcons[key],16)}<span class="sr-only">${workMetrics[key]}</span><b>${formatMetric(item.metrics?.[key],key)}</b></span>`).join('')}</span>
    </span>${icon('chevron',17)}
  </article>`).join('');
  const emptyTitles = { all:'暂无已发布作品', workspace:'暂无工作台发布作品', other:'暂无其他来源作品' };
  const emptyState = state.mode === 'live' && source !== 'workspace' && !sync?.syncedAt
    ? syncing ? empty('正在同步作品','同步完成后将在这里显示。','video') : empty('等待同步作品','可点击「同步作品」优先读取此账号。','video')
    : empty(emptyTitles[source], '发布成功或同步完成后，作品会在这里显示。', 'video');
  const footer = error ? `<div class="list-progress"><span role="alert">${esc(error)}</span><button type="button" class="text-button" data-action="retry-works">重试</button></div>`
    : busy && !page.quiet || nextPage === 1 ? '<p class="loading" role="status">正在读取作品…</p>'
    : list.length || hasMore ? batchFooter(list.length,total,'works') : emptyState;
  container.innerHTML = rows + footer;
  container.scrollTop = scrollTop;
}

async function loadAccountWorks({ refresh = false, quiet = false } = {}) {
  const page = state.accountWorkPage;
  if (!page || (!refresh && !quiet && !page.hasMore)) return;
  if (page.busy) {
    if (refresh) page.refreshAfterRead = true;
    else if (quiet && !page.quiet) page.readAfterPage = true;
    return;
  }
  page.busy = true;
  page.quiet = quiet;
  page.refreshing = refresh;
  if (!quiet) page.error = '';
  let pageNo = refresh || quiet ? 1 : page.nextPage;
  const visible = () => state.page === 'accounts' && state.accountWorkPage === page;
  let redraw = !quiet;
  if (visible() && redraw) renderAccountWorks();
  const revision = result => result.revision ?? result.sync?.syncedAt ?? null;
  try {
    const route = `accounts/${encodeURIComponent(page.accountId)}/works`;
    const read = number => {
      const query = new URLSearchParams({pageNo: String(number)});
      if (page.source !== 'all') query.set('source', page.source);
      if (page.order !== 'newest') query.set('order', page.order);
      return request(`${route}?${query}`, undefined, page.mode);
    };
    let result = refresh && page.mode === 'live'
      ? await request(`${route}/sync`, {source: page.source, order: page.order}, page.mode) : await read(pageNo);
    if (!visible()) return;
    if (refresh && result.sync?.syncing) nextSocialRead = 0;
    if (pageNo > 1 && revision(result) !== page.revision) {
      pageNo = 1;
      result = await read(pageNo);
      if (!visible()) return;
    }
    const current = revision(result);
    if ((refresh || quiet) && page.nextPage > 1 && !page.error && current !== null && current === page.revision) {
      redraw = redraw || JSON.stringify(page.sync) !== JSON.stringify(result.sync);
      page.sync = result.sync;
      return;
    }
    const works = new Map((pageNo === 1 ? [] : page.list).map(item => [workKey(item), item]));
    for (const item of result.list) works.set(workKey(item), item);
    Object.assign(page, { list: [...works.values()], total: result.total, hasMore: result.hasMore, nextPage: pageNo + 1,
      revision: current, sync: result.sync, error: '' });
    redraw = true;
    if (pageNo === 1) document.querySelector('#account-works').scrollTop = 0;
  } catch (error) {
    if (!quiet) { page.error = error.message; page.retryRefresh = refresh; }
  } finally {
    page.busy = false;
    page.refreshing = false;
    if (visible()) {
      if (redraw) renderAccountWorks();
      if (page.refreshAfterRead) {
        page.refreshAfterRead = false;
        page.readAfterPage = false;
        void loadAccountWorks({ refresh: true });
      } else if (page.readAfterPage) {
        page.readAfterPage = false;
        void loadAccountWorks({ quiet: true });
      }
    }
  }
}

function renderAccountIssue() {
  const issue = document.querySelector('#account-issue');
  issue.hidden = !state.issues.social;
  issue.innerHTML = state.issues.social ? `${esc(state.issues.social)} <a href="#settings">连接设置</a>` : '';
  const sync = state.socialSync;
  const status = document.querySelector('#account-sync-status');
  status.hidden = state.mode !== 'live' || !sync;
  status.textContent = [sync?.syncing ? '正在同步账号' : '', sync?.syncedAt ? `账号最近同步 ${accountDate(sync.syncedAt)}` : sync?.syncing ? '' : '等待首次同步'].filter(Boolean).join(' · ');
  const button = document.querySelector('[data-action="sync-accounts"]');
  button.disabled = Boolean(state.accountSync || sync?.syncing);
  button.querySelector('span').textContent = button.disabled ? '同步中…' : '同步账号';
}

async function syncAccounts(manual = true) {
  if (state.accountSync) return;
  const mode = state.mode, originalSettings = state.settings.social;
  const readVersion = ++socialReadVersion;
  const pending = {};
  if (manual) { state.accountSync = pending; renderAccountIssue(); }
  try {
    const result = manual && mode === 'live' ? await request('accounts/sync', {}, mode) : await request('accounts', undefined, mode);
    if (state.mode !== mode || state.settings.social !== originalSettings || readVersion !== socialReadVersion) return;
    const changed = mode === 'mock' || state.socialSync?.syncedAt !== result.sync?.syncedAt;
    if (changed) state.accounts = result.accounts;
    state.socialSync = result.sync ?? null;
    if (manual && result.sync?.syncing) nextSocialRead = 0;
    state.issues.social = result.issue || result.sync?.error || '';
    if (state.page === 'accounts') {
      renderAccountIssue();
      if (changed) {
        document.querySelector('#account-filter-controls').innerHTML = accountTagControls.filtersHTML();
        updateAccounts();
      }
      if (manual) notify(result.sync?.syncing ? '已开始同步账号。' : result.issue || '账号资料已更新。');
    }
  } catch (error) {
    if (manual && state.accountSync === pending && state.page === 'accounts') notify(error.message);
  } finally {
    if (state.accountSync === pending) {
      state.accountSync = null;
      if (state.page === 'accounts') renderAccountIssue();
    }
  }
}

function loadAccountBatch(target) {
  if (state.page !== 'accounts') return;
  if (target === 'accounts' && state.accountRows < matchingAccounts().length) {
    state.accountRows += listBatchSize;
    renderAccountRows();
  } else if (target === 'works' && !state.accountWorkPage?.error) void loadAccountWorks();
}

function openAccountData(kind, title, content) {
  accountDataDialog.dataset.kind = kind;
  accountDataDialog.innerHTML = `<div class="account-dialog-header"><h2 id="account-data-title">${esc(title)}</h2><form method="dialog"><button class="icon-button" aria-label="关闭详情" autofocus><span class="dialog-close-icon">${icon('close',24)}</span><span class="dialog-back-icon">${icon('back',24)}</span></button></form></div>${content}`;
  accountDataDialog.showModal();
}

function showAccountProfile(account) {
  if (!account) return;
  const genders = new Map([['female', '女性'], ['male', '男性'], ['unknown', '未知']]);
  const countries = [...account.followerDetail?.audienceCountry ?? []].sort((a, b) => b.percentage - a.percentage);
  const gender = [...account.followerDetail?.audienceGender ?? []].sort((a, b) => b.percentage - a.percentage);
  const fields = [
    ['平台', `${platformIcon(account.platform)} ${esc(account.platform)}`], ['国家或地区', esc(accountCountry(account).label)],
    ['账号 ID', `${esc(account.id)} <button type="button" class="icon-button copy-account" data-copy-account="${esc(account.id)}" aria-label="复制账号 ID" title="复制账号 ID">${icon('copy',17)}</button>`],
    ['别名', esc(account.alias)], ['创建时间', accountDate(account.createTime)], ['服务到期', esc(account.expiry)]
  ];
  openAccountData('profile', '账号资料', `<div class="profile-hero">${accountAvatar(account)}<div class="profile-identity"><div class="account-summary-name"><h3>${esc(account.name)}</h3>${badge(account.authorization, account.authorization === '已授权' ? 'green' : 'orange')}</div>${account.alias ? `<p>${esc(account.alias)}</p>` : ''}</div><dl class="profile-followers"><dt>粉丝数</dt><dd>${formatMetric(account.followersCount)}</dd></dl></div>
    <dl class="profile-fields">${fields.map(([name, value]) => `<div><dt>${name}</dt><dd>${value || '—'}</dd></div>`).join('')}</dl><h3 class="audience-heading">粉丝画像</h3>
    <div class="audience-grid">
      <section class="audience-panel"><h4>${icon('globe',21)}国家或地区</h4>${countries.length ? `<ul>${countries.map(item => {
        const { value, label } = accountCountry(item);
        const flag = /^[A-Z]{2}$/.test(value) ? String.fromCodePoint(...Array.from(value, character => character.charCodeAt(0) + 127397)) : '';
        return `<li>${flag ? `<span class="country-flag" aria-hidden="true">${flag}</span>` : ''}<span>${esc(label.replace(/（[A-Z]{2}）$/, ''))}</span><strong>${metricPercent.format(item.percentage)}</strong></li>`;
      }).join('')}</ul>` : '<p class="field-note">暂无国家或地区分布</p>'}</section>
      <section class="audience-panel"><h4>${icon('accounts',21)}性别分布</h4>${gender.length ? `<ul class="gender-list">${gender.map(item => `<li data-gender="${esc(item.gender.toLowerCase())}"><span class="gender-icon">${icon('accounts',22)}</span><span>${esc(genders.get(item.gender.toLowerCase()) ?? item.gender)}<strong>${metricPercent.format(item.percentage)}</strong></span></li>`).join('')}</ul>` : '<p class="field-note">暂无性别分布</p>'}</section>
    </div>`);
}

function showWorkData(work) {
  if (!work) return;
  const account = findAccount(work.accountId || state.accountId);
  const preview = work.videoUrl ? `<video controls playsinline preload="metadata" src="${esc(work.videoUrl)}"${work.thumbnailUrl ? ` poster="${esc(work.thumbnailUrl)}"` : ''} aria-label="视频预览"></video><p class="form-error" data-media-error hidden>浏览器未能加载视频，请检查网络后重试。</p>` : `${thumbnail(work.thumbnailUrl)}<p class="field-note">暂无可播放的视频地址。</p>`;
  const taskLink = work.publicationId ? `<a class="text-button" href="#tasks/${encodeURIComponent(work.publicationId)}" data-work-task>查看任务详情</a>` : '';
  const platformLink = work.socialUrl ? `<a class="text-button work-platform-link" href="${esc(work.socialUrl)}" rel="noopener noreferrer" target="_blank">${account?.platform ? `在 ${esc(account.platform)} 查看` : '查看平台作品'} ${icon('diagonal',14)}</a>` : '';
  const metrics = (keys, group, symbols = false) => `<dl class="work-stat-group ${group}">${keys.map(key => `<div><dt>${symbols ? icon(workMetricIcons[key], 17) : ''}${key === 'views' ? '播放量' : workMetrics[key]}</dt><dd>${formatMetric(work.metrics?.[key], key)}</dd></div>`).join('')}</dl>`;
  openAccountData('work', '作品详情', `<div class="work-detail-layout"><div class="work-preview">${preview}</div><div class="work-detail-content">
    <h4 class="work-detail-title">${esc(work.title || '未命名作品')}</h4><div class="work-detail-meta">${account ? `<span>${platformIcon(account.platform)} ${esc(account.name)}</span>` : ''}<span>${esc(workDate(work))}${work.ai === true ? ' · AI 生成' : ''}</span>${platformLink}${taskLink}</div>
    ${work.description ? `<p class="work-description">${esc(work.description)}</p>` : ''}
    ${metrics(['views', 'fullVideoWatchedRate', 'averageTimeWatched'], 'work-stat-primary')}
    <section><h4>互动数据</h4>${metrics(['likes','comments','shares','favorites'], 'work-stat-engagement', true)}</section>
    <section><h4>流量与转化</h4>${metrics(['reach','profileViews','newFollowers','websiteClicks','appDownloadClicks','totalTimeWatched'], 'work-stat-traffic')}</section>
    </div></div><p class="work-stat-note">${state.mode === 'mock' ? '示例数据' : 'Smart BIAI 最近一次可用统计'} · — 表示暂无数据</p>`);
}

function empty(title, detail, symbol = 'search') {
  return `<div class="empty"><span class="card-icon">${icon(symbol, 22)}</span><strong>${title}</strong><p>${detail}</p></div>`;
}

const tabs = { all: '全部', awaiting_review: '待审核', scheduled: '已排期', publishing: '发布中', completed: '已完成', failed: '发布失败' };
const assetTabs = { files: '上传文件', generation: '视频生成任务', image: '图片生成任务' };
const fileSources = { conversation: '智能助手附件', 'project-document': '项目资料文档', 'project-reference': '项目参考素材',
  'project-recording': '项目源视频', 'creation-recording': '内容制作原片', 'campaign-cover': '推广计划封面',
  'automation-cover': '任务审核封面', legacy: '历史上传' };
const fileTypes = { image: '图片', video: '视频', document: '文档', audio: '音频' };
const assetSymbols = { files: 'file', generation: 'video', image: 'image' };
const assetFilters = {
  files: { q: '', type: '', source: '', scroll: 0 },
  generation: { q: '', status: '', scroll: 0, limit: listBatchSize },
  image: { q: '', status: '', scroll: 0, limit: listBatchSize }
};
const assetStatuses = { active: '处理中', completed: '已完成', partial: '部分完成', failed: '生成失败', expired: '已过期' };
const activeAssetStatuses = ['queued', 'submitting', 'generating', 'review', 'unknown'];
let filePage;

function assetNav() {
  return Object.entries(assetTabs).map(([key, label]) => `<a href="#assets/${key}"${key === state.assetTab ? ' aria-current="page"' : ''}>${icon(assetSymbols[key], 17)}<span>${label}</span></a>`).join('');
}

function renderAssets(id) {
  const previous = main.querySelector('[data-asset-view]');
  if (previous) assetFilters[previous.dataset.assetView].scroll = previous.querySelector('#asset-list').scrollTop;
  const kind = state.assetTab;
  const filters = assetFilters[kind];
  const files = kind === 'files';
  const keyword = files ? '搜索文件名' : '搜索提示词或模型';
  const options = (values, current) => Object.entries(values).map(([value, label]) => `<option value="${value}"${selected(value, current)}>${label}</option>`).join('');
  main.innerHTML = `<section class="page tasks-page assets-page" data-asset-view="${kind}">${heading('我的资产', '')}
    <nav class="asset-tabs" aria-label="资产类型">${assetNav()}</nav>
    <div class="panel asset-panel"><div class="asset-filters"><label class="search">${icon('search', 18)}<input id="asset-search" data-asset-filter="q" type="search" maxlength="200" aria-label="${keyword}" placeholder="${keyword}" value="${esc(filters.q)}"></label>
      ${files ? `<select data-asset-filter="type" aria-label="文件类型"><option value="">全部类型</option>${options(fileTypes, filters.type)}</select>
        <select data-asset-filter="source" aria-label="上传来源"><option value="">全部来源</option>${options(fileSources, filters.source)}</select>`
        : `<select data-asset-filter="status" aria-label="任务状态"><option value="">全部状态</option>${options(kind === 'image' ? assetStatuses : Object.fromEntries(Object.entries(assetStatuses).filter(([key]) => key !== 'partial')), filters.status)}</select>`}</div>
    <div id="asset-list" class="record-scroll asset-list" tabindex="0" role="region" aria-label="${assetTabs[kind]}列表"></div></div></section>`;
  if (files) {
    if (filePage) renderAssetFiles();
    else void loadAssetFiles(true);
  } else renderAssetJobs();
  main.querySelector('#asset-list').scrollTop = filters.scroll;
  resizeListPanels();
  if (!files && id) showAssetJob(kind, id);
}

function fileAddress(id, preview = false) {
  return `${appPath}api/files/${encodeURIComponent(id)}${preview ? '/preview' : ''}`;
}

function fileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

async function loadAssetFiles(reset = false) {
  const table = main.querySelector('[data-asset-view="files"] #asset-list');
  if (!table) return;
  if (reset) {
    const { q, type, source } = assetFilters.files;
    filePage = { items: [], offset: 0, query: new URLSearchParams({ q, type, source }), busy: false, error: '' };
    table.scrollTop = 0;
  }
  const page = filePage;
  if (!page || page.busy || page.offset === null) return;
  page.busy = true;
  page.error = '';
  page.query.set('offset', page.offset);
  renderAssetFiles();
  try {
    const result = await request(`assets/files?${page.query}`);
    page.items.push(...result.items);
    page.offset = result.nextOffset;
  } catch (error) {
    page.error = error.message;
  } finally {
    page.busy = false;
    if (filePage === page) renderAssetFiles();
  }
}

function assetRow({ id, kind, title, cover, symbol, secondary, tertiary, extra, date }) {
  return `<li class="asset-row"><div class="asset-identity"><span class="asset-thumbnail">${icon(symbol, 22)}${cover ? `<img src="${esc(cover)}" alt="" loading="lazy">` : ''}</span>
    <strong title="${esc(title)}">${esc(title)}</strong></div><div class="asset-secondary"><span>${esc(secondary)}</span>${tertiary ? `<small>${esc(tertiary)}</small>` : ''}</div>
    <div class="asset-state">${extra}</div><time class="asset-date">${esc(date)}</time><button type="button" class="asset-entry" data-action="${kind === 'files' ? 'asset-file' : 'asset-task'}" data-id="${esc(id)}" aria-haspopup="dialog">详情${icon('chevron', 14)}</button></li>`;
}

function renderAssetRows(list, rows, columns, footer = '') {
  const scroll = list.scrollTop;
  const active = document.activeElement;
  const focused = list.contains(active) && active.dataset.action ? { action: active.dataset.action, id: active.dataset.id } : null;
  list.innerHTML = rows.length ? `<div class="asset-columns" aria-hidden="true">${columns.map(label => `<span>${label}</span>`).join('')}</div><ul class="asset-rows" role="list">${rows.join('')}</ul>${footer}` : footer;
  list.scrollTop = scroll;
  if (focused) ([...list.querySelectorAll('button[data-action]')].find(button => button.dataset.action === focused.action && button.dataset.id === focused.id) || list).focus({ preventScroll: true });
}

function renderAssetFiles() {
  const list = main.querySelector('[data-asset-view="files"] #asset-list');
  if (!list || !filePage) return;
  const { items, offset, error, busy } = filePage;
  const rows = items.map(file => assetRow({ id: file.id, kind: 'files', title: file.name, symbol: file.type === 'document' ? 'file' : file.type,
    cover: file.type === 'image' ? fileAddress(file.id, true) : '', secondary: fileSources[file.source] ?? fileSources.legacy,
    tertiary: fileTypes[file.type], extra: `<span class="asset-size">${fileSize(file.size)}</span>`, date: file.created ? dateFormat(file.created) : '—' }));
  const footer = error ? `<div class="list-progress"><span role="alert">${esc(error)}</span><button type="button" class="text-button" data-action="asset-more">重试</button></div>`
    : busy && !rows.length ? '<p class="asset-loading" role="status">正在读取上传文件…</p>'
    : !rows.length ? empty('没有匹配的上传文件', '可以调整筛选，或从智能助手和项目添加文件。', 'file')
    : `<div class="list-progress"><span role="status">已显示 ${rows.length} 条</span>${offset !== null ? `<button type="button" class="text-button" data-action="asset-more"${busy ? ' disabled' : ''}>${busy ? '正在加载' : '加载更多'}</button>` : ''}</div>`;
  renderAssetRows(list, rows, ['文件', '来源 / 类型', '大小', '上传时间', '操作'], footer);
}

function renderAssetJobs() {
  const list = main.querySelector('#asset-list');
  if (!list || state.assetTab === 'files') return;
  const kind = state.assetTab;
  const image = kind === 'image';
  const { q, status, limit } = assetFilters[kind];
  const needle = q.trim().toLowerCase();
  const records = (image ? state.images : state.generations).filter(job =>
    (!status || (status === 'active' ? activeAssetStatuses.includes(job.status) : job.status === status)) &&
    `${job.parameters.prompt} ${image ? imageModelName(job) : modelName(job)}`.toLowerCase().includes(needle));
  const rows = records.slice(0, limit).map(job => assetRow({ id: job.id, kind, symbol: assetSymbols[kind], title: job.parameters.prompt,
    cover: image ? job.results.find(item => item.url)?.url : job.url ? job.coverUrl : '',
    secondary: image ? imageModelName(job) : modelName(job), tertiary: image ? `${job.parameters.n} 张` : durationLabel(job.parameters.duration),
    extra: (image ? imageBadge(job) : generationBadge(job)) + generationError(job.error || (image ? job.results.find(item => item.error)?.error : ''), true), date: dateFormat(job.created) }));
  const footer = rows.length ? `<div class="list-progress"><span role="status">已显示 ${rows.length} / ${records.length} 条</span>${rows.length < records.length ? '<button type="button" class="text-button" data-action="asset-more">加载更多</button>' : ''}</div>`
    : empty(q || status ? '没有匹配的任务' : `还没有${image ? '图片' : '视频'}生成任务`, q || status ? '可以清空关键词或更改任务状态。' : '在智能助手发起生成后，任务会显示在这里。', assetSymbols[kind]);
  renderAssetRows(list, rows, ['任务', '生成模型', '状态', '创建时间', '操作'], footer);
}

function loadMoreAssets() {
  if (state.assetTab === 'files') return loadAssetFiles();
  const list = main.querySelector('#asset-list');
  if (!list?.querySelector('[data-action="asset-more"]')) return;
  assetFilters[state.assetTab].limit += listBatchSize;
  renderAssetJobs();
}

function showUploadedFile(file, fromAssets = false) {
  const type = file.type ?? (videoAttachment(file) ? 'video' : 'document');
  const url = esc(fileAddress(file.id, true));
  const media = type === 'image' ? `<img class="image-full-preview" src="${url}" alt="${esc(file.name)}">`
    : type === 'video' ? `<video src="${url}" controls playsinline preload="metadata"></video>`
    : type === 'audio' ? `<audio src="${url}" controls preload="metadata"></audio>` : '<p class="field-note">下载文件后可查看文档内容。</p>';
  const routes = { conversation: 'agent', project: 'projects', creation: 'creation', campaign: 'campaigns', automation: 'automation',
    tasks: 'tasks', videos: 'assets/generation', images: 'assets/image' };
  const labels = { conversation: '历史对话', project: '项目', creation: '素材成片批次', campaign: '推广计划', automation: '任务执行',
    tasks: '发布任务', videos: '视频生成任务', images: '图片生成任务' };
  const links = (file.relations ?? []).map(item => {
    const id = encodeURIComponent(item.id);
    const path = item.kind === 'creation' ? `${routes.creation}/${encodeURIComponent(item.projectId)}/${id}`
      : item.kind === 'automation' ? `${routes.automation}/${encodeURIComponent(item.ruleId)}/${id}` : `${routes[item.kind]}/${id}`;
    return `<li><a class="text-button" href="#${path}">${labels[item.kind]} · ${esc(item.title || '查看记录')}</a></li>`;
  });
  const meta = [fileTypes[type], file.size ? fileSize(file.size) : '', file.source ? fileSources[file.source] : '', file.created ? dateFormat(file.created) : ''].filter(Boolean);
  const body = `${file.available === false ? '<p class="form-error">找不到原始文件。</p>' : `<div class="media-preview">${media}<p class="form-error" data-media-error hidden>浏览器未能预览此文件，请下载后查看。</p></div><a class="button" href="${esc(fileAddress(file.id))}" download>下载文件</a>`}
    ${file.relations ? `<section class="asset-relations"><h3>关联记录</h3>${links.length ? `<ul>${links.join('')}</ul>` : '<p class="field-note">当前模式暂无关联记录。</p>'}</section>` : ''}`;
  if (fromAssets) {
    openAssetFrame('files', file.id, file.name, `<p class="asset-detail-meta">${esc(meta.join(' · '))}</p>${body}`);
    return;
  }
  fileDialog.innerHTML = `<div class="detail-title"><h2 id="file-dialog-title">${esc(file.name)}</h2><form method="dialog"><button class="icon-button" aria-label="关闭文件详情" autofocus>${icon('close')}</button></form></div><p class="field-note">${esc(meta.join(' · '))}</p>${body}`;
  if (!fileDialog.open) fileDialog.showModal();
}

function openAssetFrame(kind, id, title, body) {
  const scroll = assetDialog.querySelector('.asset-detail-body')?.scrollTop || 0;
  Object.assign(assetDialog.dataset, { kind, id });
  assetDialog.innerHTML = `<header class="asset-detail-head"><h2 id="asset-detail-title">${esc(title)}</h2><form method="dialog"><button class="icon-button" aria-label="关闭详情" autofocus>${icon('close')}</button></form></header><div class="asset-detail-body">${body}<p class="form-error" data-asset-error role="alert" hidden></p></div>`;
  assetDialog.querySelector('.asset-detail-body').scrollTop = scroll;
  if (!assetDialog.open) assetDialog.showModal();
}

function showAssetJob(kind, id) {
  const image = kind === 'image';
  const job = image ? findImage(id) : findVideo(id);
  const title = image ? '图片生成任务详情' : '视频生成任务详情';
  if (!job) { openAssetFrame(kind, id, title, '<p class="empty-note">当前模式下找不到这项任务。</p>'); return; }
  const processing = activeAssetStatuses.includes(job.status);
  const error = job.error || (image ? job.results.find(item => item.error)?.error : '');
  const hasPreview = image ? job.results.some(item => item.url) : Boolean(job.url);
  const results = hasPreview && (image ? `<div class="asset-image-results">${job.results.map((item, index) => item.url ? `<div>
    <button type="button" class="image-preview-button" data-asset-preview="${index}" aria-label="预览第 ${index + 1} 张图片"><img src="${esc(item.url)}" alt="第 ${index + 1} 张生成图片" loading="lazy"></button>
    <small>第 ${index + 1} 张</small></div>` : '').join('')}</div>` : videoPreview(job));
  const imageIssues = image ? job.results.map((item, index) => ['failed', 'expired'].includes(item.status)
    ? `<li>第 ${index + 1} 张 · ${item.status === 'failed' ? '生成失败' : '已过期'}${item.error && item.error !== error ? `<p class="asset-error">${esc(item.error)}</p>` : ''}</li>` : '').filter(Boolean) : [];
  const status = image ? imageBadge(job) : generationBadge(job);
  const meta = [image ? imageModelName(job) : modelName(job), image ? `${job.parameters.n} 张` : durationLabel(job.parameters.duration), dateFormat(job.created)];
  const canRefresh = job.mode === 'live' && (['completed', 'partial'].includes(job.status) || job.status === 'failed' && job.sourceTaskId || image && job.status === 'expired');
  openAssetFrame(kind, id, title, `<div class="asset-detail-summary">${status}<p class="asset-detail-meta">${esc(meta.join(' · '))}</p></div>
    ${processing ? '<div class="progress" role="status" aria-label="生成处理中"><i></i></div>' : ''}
    ${results || ''}${error || imageIssues.length ? `<div class="asset-error-block"><h3>${['failed', 'partial'].includes(job.status) ? '失败原因' : '任务提示'}</h3>${error ? `<p>${esc(error)}</p>` : ''}${imageIssues.length ? `<ul>${imageIssues.join('')}</ul>` : ''}</div>` : !hasPreview && !processing ? `<p class="empty-note">${job.status === 'expired' ? '素材已过期。' : '暂无可预览的结果。'}</p>` : ''}
    ${image && (job.chargedCredits || job.refundedCredits) ? `<p class="asset-detail-meta">${[job.chargedCredits && `已结算 ${job.chargedCredits} 积分`, job.refundedCredits && `已退回 ${job.refundedCredits} 积分`].filter(Boolean).map(esc).join(' · ')}</p>` : ''}
    <details class="asset-prompt"><summary>生成提示词</summary><p>${esc(job.parameters.prompt)}</p></details>
    ${canRefresh ? `<button type="button" class="button" data-asset-refresh>${job.status === 'failed' ? '刷新状态' : '刷新链接'}</button>` : ''}`);
}

function taskRecords() {
  return state.publications.filter(item => (state.taskTab === 'all' || item.status === state.taskTab || state.taskTab === 'publishing' && ['queued', 'queued_upstream', 'submitting'].includes(item.status)) &&
    (!state.taskAccount || item.accountId === state.taskAccount) && item.title.toLowerCase().includes(state.taskSearch.trim().toLowerCase()));
}

function renderTasks() {
  const tabScroll = document.querySelector('.task-panel > .tabs')?.scrollLeft || 0;
  state.taskRows = listBatchSize;
  const selectedIndex = taskRecords().findIndex(item => item.id === state.taskId);
  if (selectedIndex >= listBatchSize) state.taskRows = Math.ceil((selectedIndex + 1) / listBatchSize) * listBatchSize;
  main.innerHTML = `<section class="page tasks-page">
    ${heading('发布任务', '查看预约时间和发布结果。')}
    <div class="tasks-layout"><div class="panel task-panel"><div class="tabs" aria-label="筛选任务">${Object.entries(tabs).map(([key, label]) => `<button data-action="task-tab" data-tab="${key}" aria-pressed="${key === state.taskTab}">${label}</button>`).join('')}</div>
    <div class="toolbar"><label class="search">${icon('search', 17)}<input id="task-search" aria-label="搜索作品标题" placeholder="搜索作品标题" value="${esc(state.taskSearch)}"></label>
    <select id="task-account" aria-label="筛选目标账号"><option value="">全部账号</option>${state.accounts.map(item => `<option value="${item.id}"${selected(item.id, state.taskAccount)}>${esc(item.name)}</option>`).join('')}</select></div><div id="task-table" class="record-scroll" tabindex="0" role="region" aria-label="任务列表"></div></div><aside id="task-detail" class="panel task-detail" tabindex="0" aria-label="任务详情" hidden></aside></div>
  </section>`;
  document.querySelector('.task-panel > .tabs').scrollLeft = tabScroll;
  document.querySelector('.task-panel > .tabs [aria-pressed="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  updateTasks();
  resizeListPanels();
}

function renderTaskTable(content, count, total, reset) {
  const table = document.querySelector('#task-table');
  const scrollTop = reset ? 0 : table.scrollTop;
  table.setAttribute('aria-label', '发布任务列表');
  table.innerHTML = content + (total ? batchFooter(count, total, 'tasks') : '');
  table.scrollTop = scrollTop;
  fillListPanel('task-table', 'tasks');
}

function loadTaskBatch() {
  if (state.page !== 'tasks' || state.taskRows >= taskRecords().length) return;
  state.taskRows += listBatchSize;
  updateTasks();
}

function updateTasks({ reset = false } = {}) {
  const detail = document.querySelector('#task-detail');
  if (!detail) return;
  if (reset) { state.taskRows = listBatchSize; state.taskId = ''; }
  const rows = taskRecords();
  const visible = rows.slice(0, state.taskRows);
  renderTaskTable(rows.length ? `<table><thead><tr><th>作品</th><th>目标账号</th><th>预约时间</th><th>状态</th><th>操作</th></tr></thead><tbody>${visible.map(item => {
    const account = taskAccount(item);
    return `<tr${state.taskId === item.id ? ' class="selected-row"' : ''}><td><div class="task-work">${thumbnail(item.coverUrl || findVideo(item.generationId)?.coverUrl)}<strong>${esc(item.title)}</strong></div></td><td>${platformIcon(account?.platform)} ${esc(account?.name ?? item.accountId)}</td><td>${item.planned ? `${dateFormat(item.planned, item.zone)}<small>${zoneLabels[item.zone] || esc(item.zone)}</small>` : '立即'}</td><td>${publicationBadge(item.status)}</td><td><div class="task-row-actions"><button class="text-button" data-action="task" data-id="${esc(item.id)}">详情</button>${item.canRepublish ? retryPublicationButton(item, 'text-button') : ''}</div></td></tr>`;
  }).join('')}</tbody></table>` : empty('没有符合条件的发布任务', '确认发布后，可以在这里查看进度。', 'tasks'), visible.length, rows.length, reset);
  const active = rows.find(item => item.id === state.taskId);
  const detailScroll = !detail.hidden && detail.dataset.taskId === active?.id ? detail.scrollTop : 0;
  detail.hidden = !active;
  if (active) { detail.innerHTML = renderTaskDetail(active); detail.dataset.taskId = active.id; detail.scrollTop = detailScroll; }
}

function renderTaskDetail(item) {
  const account = taskAccount(item);
  const video = findVideo(item.generationId);
  const events = [
    ['创建发布任务', item.created],
    [item.planned ? '预约时间' : '等待发布', item.planned],
    ...(item.submitted ? [[item.mode === 'live' ? '已发送给 Smart BIAI' : '模拟发布已开始', item.submitted]] : []),
    ...(['completed', 'missed', 'expired', 'canceled', 'failed', 'rejected','superseded'].includes(item.status) ? [[pubStatuses[item.status][0], item.updated]] : [])
  ];
  return `<div class="detail-title"><h2>任务详情</h2><button class="icon-button" data-action="close-task" aria-label="关闭任务详情">${icon('close', 19)}</button></div>
    <div class="task-work detail-work">${thumbnail(item.coverUrl || video?.coverUrl)}<strong>${esc(item.title)}</strong></div>
    <dl class="details"><div><dt>目标账号</dt><dd>${esc(account?.platform)} · ${esc(account?.name ?? item.accountId)}</dd></div><div><dt>状态</dt><dd>${publicationBadge(item.status)}</dd></div><div><dt>发布时间</dt><dd>${item.planned ? `${dateFormat(item.planned, item.zone)} · ${esc(zoneLabels[item.zone] || item.zone)}` : '立即发布'}</dd></div><div><dt>更新时间</dt><dd>${dateFormat(item.updated, item.zone)}</dd></div>${item.sourceTaskId ? `<div><dt>Smart BIAI 任务编号</dt><dd class="break">${esc(item.sourceTaskId)}</dd></div>` : ''}${item.materialId ? `<div><dt>视频编号</dt><dd class="break">${esc(item.materialId)}</dd></div>` : ''}</dl>
    ${item.error ? `<p class="form-error">${esc(item.error)}</p>` : ''}
    ${item.reviewNote?`<p class="field-note">审核意见 · ${esc(item.reviewNote)}</p>`:''}
    <h3 class="timeline-title">进度记录</h3><ol class="timeline">${events.map(([label, time]) => `<li><strong>${label}</strong><small>${time ? dateFormat(time, item.zone) : '待处理'}</small></li>`).join('')}</ol>
    <div class="detail-actions">${item.attachment ? `<button type="button" class="text-button" data-action="preview-upload" data-id="${esc(item.attachment.id)}">查看上传原片</button>` : item.recording ? `<a class="text-button" href="${esc(recordingMediaUrl(item.recording, 'video'))}" target="_blank" rel="noreferrer">查看已确认的成片 ↗</a>` : video?.url ? `<a class="text-button" href="${esc(video.url)}" target="_blank" rel="noreferrer">打开源视频 ↗</a>` : ''}
    ${item.canRepublish ? retryPublicationButton(item, 'button primary') : ''}
    ${item.retryId && state.publications.some(task => task.id === item.retryId) ? `<a class="text-button" href="#tasks/${encodeURIComponent(item.retryId)}">查看重新发布任务</a>` : ''}
    ${item.retryOf ? `<a class="text-button" href="#tasks/${encodeURIComponent(item.retryOf)}">查看原失败任务</a>` : ''}
    ${item.status === 'awaiting_review' && item.automationRunId ? `<button type="button" class="button primary" data-automation-action="review" data-id="${esc(item.automationRunId)}">审核排期</button>` : ''}
    ${['scheduled', 'awaiting_review'].includes(item.status) ? `<button class="button danger" data-action="cancel" data-id="${esc(item.id)}">取消排期</button>` : ''}</div>`;
}

function retryPublicationButton(item, classes) {
  return `<button type="button" class="${classes}" data-action="retry-publication" data-id="${esc(item.id)}">重新发布</button>`;
}

function openPublicationRetry(item) {
  if (!item?.canRepublish) return;
  const account = taskAccount(item);
  const zone = item.zone || defaultZone();
  const zones = (Object.hasOwn(zoneLabels, zone) ? '' : `<option value="${esc(zone)}" selected>${esc(zone)}</option>`) + zoneOptions(zone);
  publicationRetryDialog.innerHTML = `<div class="detail-title"><h2 id="publication-retry-title">重新发布</h2><form method="dialog"><button class="icon-button" aria-label="关闭重新发布">${icon('close')}</button></form></div>
    <p class="field-note">沿用原任务的目标账号、视频和文案，确认后创建新的发布任务。</p>
    <dl class="details"><div><dt>作品</dt><dd>${esc(item.title)}</dd></div><div><dt>目标账号</dt><dd>${esc(account?.platform)} ${esc(account?.name ?? item.accountId)}</dd></div></dl>
    <form data-publication-retry="${esc(item.id)}">
      <fieldset class="mode" aria-label="发布方式"><label><input type="radio" name="mode" value="now" checked autofocus> 立即发布</label><label><input type="radio" name="mode" value="scheduled"> 指定时间发布</label></fieldset>
      <div class="fields schedule-fields" data-retry-schedule hidden><label>发布时间<input type="datetime-local" name="planned" min="${dateInput(Date.now() + 60_000, zone)}"></label><label>时区<select name="zone">${zones}</select></label></div>
      <p class="form-error" role="alert" hidden></p>
      <div class="card-actions"><button type="submit" class="button primary">确认重新发布</button></div>
    </form>`;
  publicationRetryDialog.showModal();
}

publicationRetryDialog.addEventListener('change', event => {
  const form = event.target.form;
  if (!form?.dataset.publicationRetry) return;
  if (event.target.name === 'zone') form.elements.planned.min = dateInput(Date.now() + 60_000, form.elements.zone.value);
  if (event.target.name !== 'mode') return;
  const scheduled = form.elements.mode.value === 'scheduled';
  form.querySelector('[data-retry-schedule]').hidden = !scheduled;
  form.elements.planned.required = scheduled;
  form.querySelector('button[type="submit"]').textContent = scheduled ? '确认重新排期' : '确认重新发布';
});

publicationRetryDialog.addEventListener('submit', async event => {
  const form = event.target;
  const id = form.dataset.publicationRetry;
  if (!id) {
    if (publicationRetryDialog.dataset.pending) event.preventDefault();
    return;
  }
  event.preventDefault();
  if (publicationRetryDialog.dataset.pending || !form.reportValidity()) return;
  const zone = form.elements.zone.value;
  const button = form.querySelector('button[type="submit"]');
  publicationRetryDialog.dataset.pending = 'true';
  state.formBusy++;
  button.disabled = true;
  setFormError(form);
  try {
    const planned = form.elements.mode.value === 'scheduled' ? toTimestamp(form.elements.planned.value, zone) : null;
    if (planned !== null && planned <= Date.now()) throw Error('请选择晚于现在的发布时间。');
    const task = await request(`publications/${encodeURIComponent(id)}/retry`, { planned, zone });
    const previous = state.publications.find(item => item.id === id);
    if (previous) Object.assign(previous, { canRetry: false, canRepublish: false, retryId: task.id });
    upsert(state.publications, task);
    publicationRetryDialog.close();
    location.hash = '#tasks/' + encodeURIComponent(task.id);
    notify(planned === null ? '已重新安排立即发布。' : '已重新安排定时发布。');
  } catch (error) { setFormError(form, error.message); }
  finally {
    delete publicationRetryDialog.dataset.pending;
    state.formBusy--;
    button.disabled = false;
  }
});
publicationRetryDialog.addEventListener('cancel', event => {
  if (publicationRetryDialog.dataset.pending) event.preventDefault();
});

function settingsCard(name, symbol, title, detail, fields, extra = '') {
  const config = state.settings[name] || {};
  const problem = state.issues[name];
  return `<form class="panel settings-card" data-form="settings" data-name="${name}"><span class="card-icon">${icon(symbol, 22)}</span><h2>${title}</h2><p>${detail}</p>${fields}
    ${['ai', 'tts'].includes(name) ? '' : '<a class="text-button official" href="https://www.biaibiai.com/" target="_blank" rel="noreferrer">去 Smart BIAI 获取连接信息 ↗</a>'}
    ${extra}
    ${problem ? `<p class="field-note">${esc(problem)}</p>` : ''}
    <p class="form-error" role="alert" hidden></p><div class="settings-actions">${config.ready ? badge(config.source === 'env' ? '已从本地文件或环境读取' : '已保存', 'purple') : badge('还未设置')}<button class="button" type="submit">保存</button></div>
    ${config.hasSavedSecret ? '<button class="text-button clear-secret" type="button" data-action="clear-secret">清除已保存密钥</button>' : ''}</form>`;
}

function secret(name, hasSecret, label) {
  return `<label>${label}<input type="password" name="${name}" maxlength="4096" autocomplete="new-password" placeholder="${hasSecret ? '留空可保留当前密钥' : '输入密钥'}"></label>`;
}

function renderStorageSettings(config) {
  const local = config.provider === 'local';
  const field = (name, label, placeholder) => `<label>${label}<input name="${name}" value="${esc(config[name])}" placeholder="${placeholder}"></label>`;
  const localFields = `${field('publicOrigin', '公网 HTTPS 域名', 'https://media.example.com')}${field('localDirectory', '服务器附件目录', '留空使用默认目录')}`;
  const ossFields = `${field('bucket', 'Bucket', '填写 Bucket 名称')}${field('region', '地域', '例如 cn-hangzhou')}${field('endpoint', 'Endpoint（选填）', '留空按地域确定')}${field('customDomain', '下载自定义域名（选填）', '留空用 OSS 公网域名')}${field('prefix', '对象目录（选填）', 'biai-agent/references')}${secret('accessKeyId', config.hasAccessKeyId, 'AccessKey ID')}${secret('accessKeySecret', config.hasSecret, 'AccessKey Secret')}`;
  return `<form class="panel settings-card storage-settings" data-form="settings" data-name="storage">
    <span class="card-icon">${icon('link', 22)}</span><h2>参考素材文件服务</h2><p>让 Smart BIAI 能读取你从对话上传的参考素材。</p>
    <fieldset class="mode" aria-label="文件服务"><label><input type="radio" name="provider" value="local"${local ? ' checked' : ''}> 本地文件服务器</label><label><input type="radio" name="provider" value="oss"${local ? '' : ' checked'}> 阿里云 OSS</label></fieldset>
    <fieldset class="storage-fields" data-storage="local"${local ? '' : ' hidden disabled'}>${localFields}<p class="field-note">需要将域名的 /media/ 转发到工作台。更换附件目录只影响新上传的文件。</p></fieldset>
    <fieldset class="storage-fields" data-storage="oss"${local ? ' hidden disabled' : ''}>${ossFields}<p class="field-note">可读取配置文件中的 OSS 信息，密钥留空保留当前值。</p></fieldset>
    <p class="form-error" role="alert" hidden></p><div class="settings-actions">${badge(config.ready ? '已填写' : '还未设置', config.ready ? 'purple' : 'gray')}<button type="submit" class="button">保存</button></div>
  </form>`;
}

function renderSettings() {
  const { social, video, ai, storage, tts = {} } = state.settings;
  const provider = ai.provider || 'deepseek';
  main.innerHTML = `<section class="page">${heading('连接设置', '连接 Smart BIAI，并选择 Agent 使用的 AI 服务。')}
    <div class="settings-grid">
    ${settingsCard('social', 'accounts', 'Smart BIAI 社媒', '查看已连接的社媒账号并发布视频。', `<label>App ID<input name="appId" required maxlength="160" value="${esc(social.appId)}" placeholder="输入 Smart BIAI App ID"></label>${secret('accessToken', social.hasSecret, 'Access Token')}`)}
    ${settingsCard('video', 'image', 'Smart BIAI 图片与视频生成', '使用同一应用密钥，读取已开通的生图和视频模型。', secret('apiKey', video.hasSecret, 'API Key'))}
    ${settingsCard('ai', 'agent', '对话 AI', '选择帮你理解指令和撰写文案的 AI。', `<fieldset class="mode" aria-label="对话模型服务"><label><input type="radio" name="provider" value="deepseek"${provider === 'deepseek' ? ' checked' : ''}> DeepSeek</label><label><input type="radio" name="provider" value="doubao"${provider === 'doubao' ? ' checked' : ''}> 豆包</label></fieldset><label>模型 ID<input name="model" required maxlength="160" value="${esc(ai.model)}" placeholder="填入账号已开通的模型 ID"></label>${secret('apiKey', ai.hasSecret, 'API Key')}`)}
    ${settingsCard('tts', 'agent', '豆包语音 2.0', '为素材成片配音。', secret('apiKey', tts.hasSecret, '语音 API Key'),
      `<div class="settings-actions"><button class="button" type="button" data-action="sync-tts-voices">同步音色</button><p class="field-note" data-tts-voice-status role="status">${esc(ttsCatalogText(tts.catalog))}</p></div><p class="field-note">同步豆包官方公开目录。通过当前密钥试听或合成成功后，音色会标记为已验证。</p>`)}
    </div>${renderStorageSettings(storage)}<form class="panel timezone-card" data-form="settings" data-name="preferences"><div><h2>默认时区</h2><p>新建预约时会默认使用这个时区。</p></div><label class="sr-only" for="zone-setting">默认时区</label><select id="zone-setting" name="zone">${zoneOptions(defaultZone())}</select><button class="button" type="submit">保存</button><p class="form-error" role="alert" hidden></p></form>
  </section>`;
}

function ttsCatalogText(catalog) {
  if (!catalog) return '待同步音色目录';
  const source = catalog.synced ? `上次同步 ${dateFormat(catalog.synced)}` : '内置候选';
  return `${source} · ${catalog.total} 个音色 · ${catalog.verified} 个已验证`;
}

function textEntry(text, details = {}) { state.chat.push({ type: 'text', text, ...details }); }

function semanticAgent() { return state.agent?.enabled && state.agent.semantic !== false; }

function agentRetryButton(kind, id, status) {
  return ['completed','partial','failed','expired'].includes(status) ? `<div class="detail-actions agent-result-actions"><button class="button quiet" data-action="agent-adjust" data-kind="${kind}" data-id="${esc(id)}">调整参数</button></div>` : '';
}

function renderAgentTargets(targets) {
  return Array.isArray(targets) ? `<div class="recent">${targets.map(item=>`<button type="button" class="recent-item" data-action="agent-show" data-kind="${esc(item.kind)}" data-id="${esc(item.id)}"><span>${esc(item.label || item.id)}</span>${icon('arrow',15)}</button>`).join('')}</div>` : '';
}

async function applyAgentResponse(response) {
  if(response.protocol!=='agent.v1'||!response.conversation)throw new Error('工作台版本不一致，请刷新页面后重试。');
  for(const name of ['images','generations','publications','accounts'])for(const item of response.updates?.[name]||[])upsert(state[name],item);
  for(const name of ['models','imageModels'])if(Array.isArray(response.updates?.[name]))state[name]=response.updates[name];
  clearTimeout(conversationTimer);conversationDirty=false;
  activateConversation(response.conversation);
  const {id,title,revision,updated}=response.conversation;
  state.history=[{id,title,revision,updated},...state.history.filter(item=>item.id!==id)];
  renderConversationHistory();
}

async function confirmAutomationDraft(index, control) {
  const card = state.chat[index]?.automation;
  if (card?.kind !== 'draft' || !card.ready || state.formBusy || state.intentBusy || !state.conversation) return;
  state.formBusy++;
  control.disabled = true;
  try {
    if (!await flushConversation()) return;
    const { id, revision } = state.conversation;
    const result = await request('automation/confirm-draft', { conversationId: id, revision, id: card.id, version: card.version });
    await applyAgentResponse({ protocol: 'agent.v1', conversation: result.conversation });
    renderChat();
  } catch (error) {
    if (error.status === 409) {
      try {
        const conversation = await request(`conversations/${state.conversation.id}`);
        await applyAgentResponse({ protocol: 'agent.v1', conversation });
        renderChat();
      } catch { /* Retain the current card when reconnecting fails. */ }
    }
    notify(error.message);
  } finally {
    state.formBusy--;
    control.disabled = false;
  }
}

async function confirmContentDraft(index,control) {
  const card=state.chat[index]?.operations;
  if(!card||!['draft','action','intake'].includes(card.kind)||!card.ready||state.formBusy||state.intentBusy||!state.conversation)return;
  const fields=card.kind==='intake'?Object.fromEntries([...control.closest('[data-agent-intake]').querySelectorAll('[data-agent-intake-field]')]
    .filter(field=>field.querySelector('input').checked).map(field=>[field.dataset.agentIntakeField,field.querySelector('textarea').value])):undefined;
  if(card.kind==='intake'&&!card.projectId&&!fields.name?.trim()){notify('请填写并勾选项目名称。');return;}
  state.formBusy++;control.disabled=true;
  try {
    if(!await flushConversation())return;
    const {id,revision}=state.conversation;
    const result=await request('content/confirm',{conversationId:id,revision,id:card.id,version:card.version,entity:card.entity,confirmedFields:fields});
    await applyAgentResponse({protocol:'agent.v1',conversation:result.conversation});renderChat();
  }catch(error){
    if(error.status===409){try{await applyAgentResponse({protocol:'agent.v1',conversation:await request(`conversations/${state.conversation.id}`)});renderChat();}catch{/* Keep the current draft. */}}
    notify(error.message);
  }finally{state.formBusy--;control.disabled=false;}
}

async function sendMessage(message, { mediaType, referenceFiles, understood, choice, command } = {}) {
  const value = message.trim();
  if ((!value && !state.attachments.length) || state.intentBusy || state.historyBusy || state.uploadBusy || state.formBusy) return;
  if (!command && state.mode === 'mock' && state.agent?.enabled) {
    if (/^(查看|查询|列出|管理)(我的|全部)?自动化任务[。！？]?$/.test(value)) command = { tool: 'list_automations', arguments: {} };
    if (/^(创建|新建)(一个)?自动化任务[。！？]?$/.test(value)) command = { tool: 'prepare_automation', arguments: { action: 'create' } };
  }
  if (!semanticAgent() && !command && referenceFiles === undefined && !state.attachments.length && /^(?:生成)?(?:图片|图像|视频)$/.test(value)) {
    const pending = state.chat.at(-1);
    if (pending?.mediaChoice && !pending.mediaChoice.chosen) {
      state.chat.push({ type: 'user', text: value });
      return sendMessage(pending.mediaChoice.message, { mediaType: /视频/.test(value) ? 'video' : 'image', referenceFiles: pending.files || [], understood: pending.mediaChoice.intent, choice: pending });
    }
  }
  const chat = state.chat;
  const history = chat.filter(entry => entry.type === 'user').slice(-5).map(entry => entry.text);
  const files = referenceFiles ?? state.attachments.splice(0);
  if (!choice) chat.push({ type: 'user', text: value, ...(files.length ? { files } : {}) });
  if (!value) textEntry('文件已保存到工作台。');
  saveChat();
  state.intentBusy = Boolean(value);
  renderAttached();
  renderChat();
  if (!value) return;
  let agentApplied=false;
  try {
    if ((semanticAgent() || command) && !understood) {
      if(!await flushConversation())throw new Error('本条消息尚未保存，请稍后重试。');
      const conversationId=state.conversation.id;
      setAgentPending(true);
      try {
        const response=await request('agent',{protocol:'agent.v1',turnId:crypto.randomUUID(),conversationId,revision:state.conversation.revision,message:value,fileIds:files.map(file=>file.id),...(command?{command}:{})});
        await applyAgentResponse(response);
        agentApplied=true;
      } catch(error) {
        if(error.status===409){
          await applyAgentResponse({protocol:'agent.v1',conversation:await request(`conversations/${conversationId}`)});
          textEntry(`${error.message} 请基于最新记录重新发送要求。`);
        }
        throw error;
      }
      return;
    }
    if(files.some(file=>/\.(docx|pdf|md|markdown|txt)$/i.test(file.name))){
      textEntry('文档已保存。可在「项目管理」导入，或配置对话 AI 后在这里整理。');
      return;
    }
    const intent = normalizeGenerationIntent(value, understood ?? await request('agent', { message: value, history, fileIds: files.map(file => file.id) }), { mediaType });
    if (state.chat !== chat) return;
    if (intent.needsMediaChoice) {
      textEntry('这次先生成图片还是视频？请选择，也可以直接回复“图片”或“视频”。原始描述和参考附件会保留。', {
        mediaChoice: { id: crypto.randomUUID(), message: value, intent }, files
      });
      return;
    }
    intent.zone = suggestedZone(value);
    intent.planned = scheduleSuggestion(value, intent.zone);
    if (intent.publish && (intent.planned || /定时|排期|预约|明早|明天|后天|(?:本|下)周/.test(value))) intent.requiresSchedule = true;
    if (intent.accounts?.length && state.mode === 'live') for (const account of intent.accounts) upsert(state.accounts, account);
    if (intent.accountError) textEntry(intent.accountError);
    if (intent.query && !intent.accountError) textEntry(intent.accounts.length ? `找到 ${intent.accounts.length} 个匹配账号。${intent.limited ? '已查前 500 个账号，可用账号 ID 缩小范围。' : ''}` : '没有找到匹配账号，可以换一个平台或名称。', { accounts: intent.accounts });
    if (intent.generateImage) {
      const id = crypto.randomUUID();
      const model = chooseModel(state.imageModels, intent.model);
      if (!model) { textEntry(state.issues.image || '当前没有可用的生图模型，请检查连接设置。'); return; }
      if (files.some(file => !/\.(png|jpg|jpeg|webp|avif)$/i.test(file.name))) { textEntry('生图参考素材请使用 PNG、JPEG、WebP 或 AVIF 图片。'); return; }
      state.drafts.set(id, { id, kind: 'image', parameters: { model: model.id, prompt: intent.prompt || value, n: intent.n || 1,
        ...(model.spec === 'size' ? { size: model.sizes[0], quality: model.qualities[0] } : { ratio: model.ratios.includes(intent.ratio) ? intent.ratio : model.ratios[0], resolution: model.resolutions[0] }) },
        links: [], files, intent });
      textEntry(intent.message || '已准备创作参数，请检查提示词、模型和附件，再获取报价并确认生成。');
      chat.push({ type: 'image-generation', id });
    }
    if (intent.generate) {
      const id = crypto.randomUUID();
      const model = chooseModel(state.models, intent.model, 'smartbiai-sd-2-0-mini-260619');
      if (!model) { textEntry(state.issues.video || '当前没有可用的视频模型，请检查连接设置。'); return; }
      const prompt = intent.prompt || value.split(/[，,。；;]\s*(?=明|今|后|下周|发|定时|排期)/)[0];
      const ratio = model.ratios.includes(intent.ratio) ? intent.ratio : model.ratios.includes('9:16') ? '9:16' : model.ratios[0];
      const seconds = Math.max(model.min, Math.min(model.max, intent.duration ?? 6));
      const duration = intent.duration === -1 && model.autoDuration ? -1 : model.durations?.length && !model.durations.includes(seconds) ? model.durations[0] : seconds;
      const resolution = model.resolutions.includes('720p') ? '720p' : model.resolutions[0];
      state.drafts.set(id, { id, parameters: { prompt, model: model.id, ratio, resolution, duration, audio: false }, links: [], files, intent });
      textEntry(intent.message || '已准备创作参数，请检查提示词、模型和附件，再获取报价并确认生成。');
      chat.push({ type: 'generation', id });
    } else if (intent.imageQuery) {
      state.images = await request('images');
      textEntry(state.images.length ? `已有 ${state.images.length} 组图片生成任务。` : '还没有图片生成任务，可以描述你想创作的产品图、海报或封面。', { images: Boolean(state.images.length) });
    } else if (intent.taskQuery) {
      const tasks = await request('publications');
      if (state.chat !== chat) return;
      state.publications = tasks;
      const matching = tasks.filter(task => !intent.targetId || task.accountId === intent.targetId).slice(0, 5);
      if (matching.length) chat.push({ type: 'tasks', ids: matching.map(task => task.id) });
      else textEntry('还没有匹配的发布任务。');
    } else if (intent.publish) {
      const videos = files.filter(videoAttachment);
      if (videos.length === 1) draftAttachmentPublication(videos[0], intent);
      else if (videos.length) textEntry('当前有多个视频附件，请在要发布的附件旁点击「准备发布」。');
      else if (state.generations.length) textEntry('选一个已生成的视频，我会准备发布草稿。', { videos: true, intent });
      else textEntry('先添加视频附件，或生成一条视频，再准备发布。');
    } else if (!intent.query && !intent.generateImage) {
      textEntry(intent.message || '试试「查询 TikTok 账号」、「生成一张产品海报」、「生成一支竖屏产品视频」或「把视频发到品牌主号」。');
    }
    if (choice && (intent.generate || intent.generateImage)) choice.mediaChoice.chosen = mediaType;
  } catch (error) {
    if (state.chat === chat) textEntry(error.message);
  } finally {
    setAgentPending(false);
    state.intentBusy = false;
    if(!agentApplied)saveChat();
    renderChat();
  }
}

function offerVideo(id, intent = {}) {
  state.chat.push({ type: 'result', id, intent });
  saveChat();
  if (state.page !== 'agent') location.hash = '#agent';
  else renderChat();
}

function draftPublication(id, intent) {
  const video = findVideo(id);
  if (video?.status !== 'completed') { notify('请使用已生成且未过期的素材。'); return; }
  if (state.mode === 'live' && !state.accounts.some(mayPublish)) { notify(state.issues.social || '当前没有可用的目标账号。'); return; }
  const key = crypto.randomUUID();
  const zone = intent.zone ?? defaultZone();
  state.drafts.set(key, {
    id: key, generationId: id, accountId: intent.targetId ?? '', title: intent.title ?? '', description: intent.description ?? '',
    ai: true, mode: intent.requiresSchedule ? 'scheduled' : 'now',
    zone, planned: intent.planned ?? ''
  });
  state.chat.push({ type: 'publication', id: key });
  saveChat();
  renderChat();
}

function draftAttachmentPublication(file, intent = {}) {
  if (!videoAttachment(file)) return;
  const prior = [...state.drafts.values()].find(draft => draft.attachment?.id === file.id);
  if (prior) {
    main.querySelector(`[data-form="publication"][data-id="${prior.id}"]`)?.scrollIntoView?.({ block: 'nearest' });
    return;
  }
  const pending = state.attachments.findIndex(item => item.id === file.id);
  if (pending >= 0) {
    state.attachments.splice(pending, 1);
    state.chat.push({ type: 'user', text: '准备发布上传的视频', files: [file] });
    renderAttached();
  }
  const id = crypto.randomUUID();
  state.drafts.set(id, { id, attachment: file, accountId: intent.targetId ?? '', title: intent.title ?? file.name.replace(/\.[^.]+$/, '').slice(0, 100),
    description: intent.description ?? '', ai: false, mode: intent.requiresSchedule ? 'scheduled' : 'now',
    zone: intent.zone ?? defaultZone(), planned: intent.planned ?? '' });
  state.chat.push({ type: 'publication', id });
  saveChat();
  renderChat();
}

function recordingMediaUrl(recording, type) {
  return `${appPath}api/recordings/${encodeURIComponent(recording.batchId)}/${encodeURIComponent(recording.purpose)}/${type}?mode=${encodeURIComponent(state.mode)}&v=${recording.revision}`;
}

function draftRecordingPublication(recording, result) {
  if (state.mode === 'live' && !state.accounts.some(mayPublish)) { notify(state.issues.social || '当前没有可用的目标账号。'); return false; }
  const id = crypto.randomUUID();
  state.drafts.set(id, { id, recording, recordingCover: result.exports?.includes('cover') ?? false,
    title: result.title, description: [result.description, result.cta].filter(Boolean).join('\n\n'),
    ai: Boolean(result.voiced), mode: 'now', zone: defaultZone(), planned: '', accountId: '' });
  state.chat.push({ type: 'publication', id });
  saveChat();
  location.hash = '#agent';
  renderChat();
}

function upsert(list, entry) {
  const index = list.findIndex(item => item.id === entry.id);
  if (index === -1) list.unshift(entry);
  else list[index] = entry;
}

function generationFormData(form) {
  const values = new FormData(form);
  const draft = state.drafts.get(form.dataset.id);
  return { prompt: values.get('prompt'), model: values.get('model'), ratio: values.get('ratio'),
    resolution: values.get('resolution'), duration: Number(values.get('duration')), audio: values.has('audio'),
    references: draft.links || [], fileIds: (draft.files ?? []).map(file => file.id) };
}

function changeDraft(form, target) {
  const draft = state.drafts.get(form.dataset.id);
  if (!draft) return;
  if (form.dataset.form === 'image-generation') {
    const previous = draft.parameters;
    draft.parameters = imageFormData(form);
    if (target.name === 'model') {
      const model = state.imageModels.find(item => item.id === target.value);
      const p = draft.parameters;
      if (model.spec === 'size') { p.size = model.sizes.includes(previous.size) ? previous.size : model.sizes[0]; p.quality = model.qualities.includes(previous.quality) ? previous.quality : model.qualities[0]; delete p.ratio; delete p.resolution; }
      else { p.ratio = model.ratios.includes(previous.ratio) ? previous.ratio : model.ratios[0]; p.resolution = model.resolutions.includes(previous.resolution) ? previous.resolution : model.resolutions[0]; delete p.size; delete p.quality; }
      if (!model.mask) p.maskFileId = null;
    }
    draft.credits = null;
    if (target.name === 'model') {
      form.outerHTML = renderImageDraft(draft);
      document.querySelector(`[data-id="${draft.id}"] [name="model"]`)?.focus();
    } else {
      form.querySelector('.quote').textContent = '尚未报价';
      const button = form.querySelector('button[type="submit"]');
      button.textContent = '获取报价'; button.classList.remove('primary');
    }
  } else if (form.dataset.form === 'generation') {
    draft.parameters = generationFormData(form);
    draft.credits = null;
    form.querySelector('.quote').textContent = '尚未报价';
    const button = form.querySelector('button[type="submit"]');
    button.classList.remove('primary');
    button.textContent = state.mode === 'live' && draft.files?.length ? '准备素材并报价' : '获取报价';
    if (target.name === 'model') {
      const model = state.models.find(item => item.id === target.value);
      const { parameters } = draft;
      if (!model.ratios.includes(parameters.ratio)) parameters.ratio = model.ratios[0];
      if (!model.resolutions.includes(parameters.resolution)) parameters.resolution = model.resolutions[0];
      if (parameters.duration !== -1 || !model.autoDuration) {
        parameters.duration = Math.max(model.min, Math.min(model.max, parameters.duration || model.min));
        if (model.durations?.length && !model.durations.includes(parameters.duration)) parameters.duration = model.durations[0];
      }
      if (model.audio === false) parameters.audio = false;
      form.outerHTML = renderGenerationDraft(draft);
      document.querySelector(`[data-id="${draft.id}"] [name="model"]`)?.focus();
    }
  } else {
    const values = new FormData(form);
    Object.assign(draft, Object.fromEntries(values), { ai: values.has('ai') });
    form.querySelector('[data-description]').hidden = findAccount(draft.accountId)?.platform !== 'YouTube';
    const scheduled = draft.mode === 'scheduled';
    form.querySelector('[data-schedule]').hidden = !scheduled;
    form.querySelector('[data-schedule-note]').hidden = !scheduled;
    form.querySelector('[data-confirm]').textContent = scheduled ? '确认排期' : '确认发布';
  }
  saveChat(true);
}

function setFormError(form, message = '') {
  const field = form.querySelector('.form-error');
  const generation = ['generation', 'image-generation'].includes(form.dataset.form);
  if (generation) field.innerHTML = message ? errorContent(message) : '';
  else field.textContent = message;
  field.classList.toggle('generation-error', generation && Boolean(message));
  field.hidden = !message;
}

async function submitForm(form, clearSecret = false) {
  if (form.dataset.pending || state.historyBusy || state.agentPending) return;
  if (['generation', 'image-generation'].includes(form.dataset.form) && state.mode === 'live' && state.drafts.get(form.dataset.id)?.files?.length && !state.settings.storage?.ready) return;
  form.dataset.pending = 'true';
  state.formBusy += 1;
  const button = form.querySelector('button[type="submit"], [data-confirm]');
  const controls = Array.from(form.elements).filter(control => !control.disabled && control !== button);
  const values = Object.fromEntries(new FormData(form));
  const kind = form.dataset.form;
  const draft = state.drafts.get(form.dataset.id);
  const uploadingPublication = kind === 'publication' && draft?.attachment && state.mode === 'live';
  const confirmLabel = uploadingPublication ? button.textContent : '';
  const parameters = kind === 'generation' ? generationFormData(form) : kind === 'image-generation' ? imageFormData(form) : null;
  setFormError(form);
  button.disabled = true;
  if (uploadingPublication) button.textContent = '正在上传视频并创建任务…';
  controls.forEach(control => { control.disabled = true; });
  try {
    if (kind === 'image-generation') {
      if (draft.credits == null) {
        Object.assign(draft, await request('images/quote', { ...parameters, id: draft.id }));
        form.outerHTML = renderImageDraft(draft);
      } else {
        const image = await request('images', { ...parameters, id: draft.id, credits: draft.credits });
        upsert(state.images, image);
        generationPolls.set(`${state.mode}:image`, Date.now());
        const index = state.chat.findIndex(entry => entry.id === draft.id && entry.type === 'image-generation');
        if (index >= 0) state.chat[index] = { type: 'image-result', id: image.id };
        state.drafts.delete(draft.id);
        renderChat();
      }
      saveChat();
    } else if (kind === 'generation') {
      if (draft.credits == null) {
        const quoted = await request('quote', { ...parameters, id: draft.id });
        Object.assign(draft, quoted);
        form.outerHTML = renderGenerationDraft(draft);
      } else {
        const video = await request('generations', { ...parameters, id: draft.id, credits: draft.credits });
        upsert(state.generations, video);
        generationPolls.set(`${state.mode}:video`, Date.now());
        const index = state.chat.findIndex(entry => entry.id === draft.id && entry.type === 'generation');
        if (index >= 0) state.chat[index] = { type: 'result', id: video.id, intent: draft.intent };
        state.drafts.delete(draft.id);
        renderChat();
      }
      saveChat();
    } else if (kind === 'publication') {
      const zone = values.zone;
      const planned = values.mode === 'scheduled' ? toTimestamp(values.planned, zone) : null;
      const task = await request('publications', { ...values, id: draft.id, generationId: draft.generationId, recording: draft.recording, videoFileId: draft.attachment?.id, zone, planned, ai: Boolean(values.ai) });
      upsert(state.publications, task);
      const index = state.chat.findIndex(entry => entry.id === draft.id && entry.type === 'publication');
      if (index >= 0) state.chat[index] = { id: task.id, type: 'confirmed' };
      state.drafts.delete(draft.id);
      saveChat();
      renderChat();
      notify(planned ? '已保存发布排期。' : '已安排立即发布，可在发布任务中查看进度。');
    } else {
      const name = form.dataset.name;
      state.settings[name] = await request(`settings/${name}`, { ...values, clearSecret });
      if (name === 'social') { state.accountSync = null; state.accountWorkPage = null; state.socialSync = null; }
      if (state.mode === 'live' && !['preferences', 'storage', 'tts'].includes(name)) {
        const updated = await request('bootstrap');
        Object.assign(state, updated);
        accountTagControls.setData(updated.accountTags);
      }
      if (state.page === 'settings') {
        const other = Array.from(main.querySelectorAll('[data-form="settings"]')).filter(item => item !== form)
          .map(item => [item.dataset.name, item]);
        renderSettings();
        for (const [key, item] of other) main.querySelector(`[data-name="${key}"]`)?.replaceWith(item);
      }
      notify(clearSecret ? '已清除保存的密钥。' : '设置已保存。');
    }
  } catch (error) {
    if (kind === 'image-generation' && error.status === 409 && /报价/.test(error.message)) {
      draft.credits = null; form.querySelector('.quote').textContent = '尚未报价'; button.textContent = '获取报价'; button.classList.remove('primary'); saveChat();
    }
    if (kind === 'generation' && state.mode === 'live' && error.status === 409 && /报价/.test(error.message)) {
      draft.credits = null;
      form.querySelector('.quote').textContent = '尚未报价';
      button.textContent = draft.files?.length ? '准备素材并报价' : '获取报价';
      button.classList.remove('primary');
      saveChat();
    }
    setFormError(form, error.message);
  } finally {
    state.formBusy -= 1;
    delete form.dataset.pending;
    button.disabled = false;
    if (uploadingPublication) button.textContent = confirmLabel;
    controls.forEach(control => { control.disabled = false; });
  }
}

main.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  if (form.id === 'composer') {
    const field = form.elements.message;
    const value = field.value.trim();
    if ((!value && !state.attachments.length) || state.intentBusy || state.historyBusy || state.uploadBusy || state.formBusy) return;
    const kind = prompts.find(([, , example]) => example === value)?.[0];
    const command = state.mode === 'mock' && (kind === 'projects' || kind === 'campaigns')
      ? { tool: kind === 'projects' ? 'prepare_project' : 'prepare_campaign', arguments: { action: 'create' } }
      : undefined;
    field.value = '';
    void sendMessage(value, { command });
    return;
  }
  if (form.dataset.form) void submitForm(form);
});

main.addEventListener('keydown', event => {
  const input = event.target;
  if (input.form?.id !== 'composer' || input.name !== 'message' || event.isComposing || event.keyCode === 229) return;
  if (event.key === 'Tab' && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey && !input.value) {
    event.preventDefault();
    input.value = prompts[0][2];
    input.setSelectionRange(input.value.length, input.value.length);
  }
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    input.form.requestSubmit();
  }
});

function handleMediaError(event) {
  if (event.target instanceof HTMLVideoElement || event.target.closest?.('.asset-file-dialog .media-preview') && event.target.matches('img, audio')) {
    const hint = event.target.parentElement.querySelector('[data-media-error]');
    if (hint) hint.hidden = false;
  } else if (event.target instanceof HTMLImageElement && event.target.closest('.thumbnail, .asset-thumbnail, .attachment-thumb, .account-avatar')) {
    event.target.hidden = true;
  }
}
main.addEventListener('error', handleMediaError, true);
videoDialog.addEventListener('error', handleMediaError, true);
fileDialog.addEventListener('error', handleMediaError, true);
assetDialog.addEventListener('error', handleMediaError, true);
assetDialog.addEventListener('close', () => {
  if (assetDialog.open) return;
  const { id, kind } = assetDialog.dataset;
  assetDialog.replaceChildren();
  delete assetDialog.dataset.id;
  delete assetDialog.dataset.kind;
  if (state.page !== 'assets' || kind !== state.assetTab) return;
  const list = main.querySelector('#asset-list');
  ([...(list?.querySelectorAll('.asset-entry') ?? [])].find(button => button.dataset.id === id) || list)?.focus({ preventScroll: true });
});
assetDialog.addEventListener('click', async event => {
  const link = event.target.closest('a[href^="#"]');
  if (link) {
    event.preventDefault();
    assetDialog.close();
    if (location.hash === link.hash) navigate();
    else location.hash = link.hash;
    return;
  }
  const { id, kind } = assetDialog.dataset;
  const preview = event.target.closest('[data-asset-preview]');
  if (preview) { renderImageDialog(id, Number(preview.dataset.assetPreview)); return; }
  const refresh = event.target.closest('[data-asset-refresh]');
  if (!refresh || refresh.disabled) return;
  const image = kind === 'image';
  const mode = state.mode;
  const isCurrent = () => assetDialog.open && assetDialog.dataset.id === id && assetDialog.dataset.kind === kind && state.mode === mode;
  refresh.disabled = true;
  const notice = assetDialog.querySelector('[data-asset-error]');
  notice.hidden = true;
  try {
    const task = await request(`${image ? 'images' : 'generations'}/${encodeURIComponent(id)}/refresh`, {}, mode);
    if (mode !== state.mode) return;
    upsert(image ? state.images : state.generations, task);
    if (state.page === 'assets') renderAssetJobs();
    if (isCurrent()) {
      showAssetJob(kind, id);
      (assetDialog.querySelector('[data-asset-refresh]') || assetDialog.querySelector('[autofocus]'))?.focus({ preventScroll: true });
    }
  } catch (error) {
    if (isCurrent()) { notice.textContent = error.message; notice.hidden = false; }
  } finally { refresh.disabled = false; }
});
fileDialog.addEventListener('close', () => { fileDialog.innerHTML = ''; });
fileDialog.addEventListener('click', event => {
  const link = event.target.closest('a[href^="#"]');
  if (!link) return;
  event.preventDefault();
  fileDialog.close();
  if (location.hash === link.hash) navigate();
  else location.hash = link.hash;
});
accountDataDialog?.addEventListener('error', handleMediaError, true);
accountDataDialog?.addEventListener('close', () => { accountDataDialog.innerHTML = ''; });
accountDataDialog?.addEventListener('click', async event => {
  if (event.target.closest('[data-work-task]')) { accountDataDialog.close(); return; }
  const button = event.target.closest('[data-copy-account]');
  if (button) {
    try {
      await navigator.clipboard.writeText(button.dataset.copyAccount);
      button.innerHTML = icon('check',17);
      button.setAttribute('aria-label', '账号 ID 已复制');
      button.title = '已复制';
    } catch {
      button.title = '复制失败，请选中账号 ID 手动复制';
      button.setAttribute('aria-label', button.title);
    }
  } else if (event.target === accountDataDialog) {
    const { top, bottom, left, right } = accountDataDialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) accountDataDialog.close();
  }
});

function renderVideoDialog(video) {
  const activeUrl = videoDialog.querySelector('video')?.getAttribute('src');
  if (activeUrl && activeUrl === video.url) return;
  videoDialog.innerHTML = `<div class="detail-title"><h2 id="video-dialog-title">视频预览</h2><form method="dialog"><button class="icon-button" aria-label="关闭视频预览" autofocus>${icon('close')}</button></form></div>
    <div class="video-dialog-info"><span>${esc(modelName(video))} · ${durationLabel(video.parameters.duration)}</span>${generationBadge(video)}</div>
    ${video.url ? videoPreview(video) : video.error ? generationError(video.error) : `<p class="empty-note">${video.status === 'completed' ? '视频链接已失效，请刷新链接。' : '当前暂无可播放的视频。'}</p>`}
    ${video.mode === 'live' && (video.status === 'completed' || video.status === 'failed' && video.sourceTaskId) ? `<button type="button" class="button" data-refresh-preview>${video.status === 'failed' ? '刷新状态' : '刷新链接'}</button>` : ''}`;
}

async function refreshDialogVideo() {
  const id = videoDialog.dataset.videoId;
  const mode = state.mode;
  const button = videoDialog.querySelector('[data-refresh-preview]');
  if (!button || button.disabled) return;
  button.disabled = true;
  try {
    const video = await request(`generations/${id}/refresh`, {}, mode);
    if (state.mode !== mode) return;
    upsert(state.generations, video);
    if (videoDialog.open && videoDialog.dataset.videoId === id) renderVideoDialog(video);
  } catch (error) { notify(error.message); }
  finally { button.disabled = false; }
}

videoDialog.addEventListener('click', event => {
  if (event.target.closest('[data-refresh-preview]')) void refreshDialogVideo();
});
videoDialog.addEventListener('close', () => {
  if (videoDialog.open) return;
  videoDialog.replaceChildren();
  delete videoDialog.dataset.videoId;
});
imageDialog.addEventListener('close', () => { if (!imageDialog.open) imageDialog.replaceChildren(); });

function changeAssetFilter(control) {
  const key = control.dataset.assetFilter;
  if (!key) return;
  const kind = state.assetTab;
  const filters = assetFilters[kind];
  if (filters[key] === control.value) return;
  filters[key] = control.value;
  filters.scroll = 0;
  if (kind === 'files') void loadAssetFiles(true);
  else {
    filters.limit = listBatchSize;
    main.querySelector('#asset-list').scrollTop = 0;
    renderAssetJobs();
  }
}

main.addEventListener('input', event => {
  const { target } = event;
  if (target.id === 'account-search') { state.accountSearch = target.value; updateAccounts({ reset: true }); }
  if (target.id === 'task-search') { state.taskSearch = target.value; updateTasks({ reset: true }); }
  if (target.id === 'asset-search') changeAssetFilter(target);
  if (target.form?.dataset.id && target.tagName !== 'SELECT' && !['checkbox', 'radio'].includes(target.type)) changeDraft(target.form, target);
});

main.addEventListener('change', event => {
  const { target } = event;
  if (target.id === 'account-work-order' && target.value !== state.workOrder) {
    state.workOrder = target.value;
    updateAccounts();
    document.querySelector('#account-work-order')?.focus();
  }
  if (target.id === 'attachment-files') void uploadAttachments(target);
  if (target.id === 'conversation-history' && target.value) void changeConversation(target.value);
  if (target.id === 'task-account') { state.taskAccount = target.value; updateTasks({ reset: true }); }
  if (target.matches('select[data-asset-filter]')) changeAssetFilter(target);
  if (target.form?.dataset.id) changeDraft(target.form, target);
  if (target.name === 'provider') {
    if (target.form.dataset.name === 'storage') {
      for (const fields of target.form.querySelectorAll('[data-storage]')) fields.hidden = fields.disabled = fields.dataset.storage !== target.value;
      return;
    }
    target.form.elements.model.value = target.value === state.settings.ai.provider ? state.settings.ai.model || '' : '';
    target.form.elements.apiKey.value = '';
    target.form.elements.apiKey.placeholder = target.value === state.settings.ai.provider && state.settings.ai.hasSecret ? '留空可保留当前密钥' : '输入密钥';
  }
});

main.addEventListener('scroll', event => {
  const target = event.target;
  if (target.id === 'task-table' && target.clientHeight > 0 && target.scrollHeight - target.clientHeight - target.scrollTop <= 24) loadTaskBatch();
  if (target.id === 'asset-list') {
    assetFilters[state.assetTab].scroll = target.scrollTop;
    if (target.clientHeight > 0 && target.scrollHeight - target.clientHeight - target.scrollTop <= 24 && !(state.assetTab === 'files' && filePage?.error)) void loadMoreAssets();
  }
  const list = target.id === 'account-table' ? 'accounts' : target.id === 'account-works' ? 'works' : '';
  if (list && target.clientHeight > 0 && target.scrollHeight - target.clientHeight - target.scrollTop <= 24) loadAccountBatch(list);
}, true);
window.addEventListener('resize', resizeListPanels);

main.addEventListener('click', async event => {
  const control = event.target.closest('[data-action]');
  if (!control || state.historyBusy) return;
  const { action, id } = control.dataset;
  switch (action) {
    case 'content-confirm': void confirmContentDraft(Number(id),control); break;
    case 'open-recording-agent': void contentControls.openRecording(control.dataset.project, id).catch(error => notify(error.message)); break;
    case 'confirm-recording-agent': {
      const conversationId = state.conversation?.id;
      const mode = state.mode;
      if (!conversationId || state.intentBusy || control.disabled) break;
      control.disabled = true;
      try {
        const batch = await request('recordings/from-conversation', { conversationId, id }, mode);
        if (state.conversation?.id !== conversationId || state.mode !== mode) break;
        const entry = state.chat.find(item => item.recordingCard?.id === id);
        if (entry) { entry.recordingCard.confirmed = true; saveChat(); renderChat(); }
        await contentControls.openRecording(batch.projectId, batch.id);
      } catch (error) { notify(error.message); }
      finally { control.disabled = false; }
      break;
    }
    case 'automation-confirm-draft': void confirmAutomationDraft(Number(id), control); break;
    case 'agent-adjust': void sendMessage('调整这条创作的参数',{command:{tool:'prepare_generation',arguments:{kind:control.dataset.kind,source:{kind:control.dataset.kind,id},changes:{}}}}); break;
    case 'agent-show': void sendMessage('查看这条记录',{command:{tool:'get_task',arguments:{target:{kind:control.dataset.kind,id},refresh:true,show:true}}}); break;
    case 'load-account-list': loadAccountBatch(control.dataset.list); break;
    case 'sync-accounts': void syncAccounts(); break;
    case 'sync-works': void loadAccountWorks({ refresh: true }); break;
    case 'retry-works': void loadAccountWorks({ refresh: state.accountWorkPage?.retryRefresh }); break;
    case 'account-work-tab':
      if (state.workTab !== control.dataset.tab) {
        state.workTab = control.dataset.tab;
        updateAccounts();
        document.querySelector(`[data-action="account-work-tab"][aria-pressed="true"]`)?.focus();
      }
      break;
    case 'account-profile': showAccountProfile(findAccount(state.accountId)); break;
    case 'account-more':
      if (findAccount(state.accountId)) openMobileSheet('账号操作', `<button type="button" data-account-shortcut="profile">${icon('accounts')}账号资料</button><button type="button" data-account-shortcut="tags">${icon('tag')}编辑标签</button>`);
      break;
    case 'work-data': showWorkData(state.accountWorkPage?.list.find(item => workKey(item) === id)); break;
    case 'load-task-list': loadTaskBatch(); break;
    case 'asset-more': void loadMoreAssets(); break;
    case 'asset-task': showAssetJob(state.assetTab, id); break;
    case 'asset-file': {
      const mode = state.mode;
      control.disabled = true;
      try {
        const file = await request(`assets/files/${encodeURIComponent(id)}`);
        if (control.isConnected && state.mode === mode) showUploadedFile(file, true);
      } catch (error) { notify(error.message); }
      finally { control.disabled = false; }
      break;
    }
    case 'preview-upload': {
      const file = [...state.drafts.values()].find(item => item.attachment?.id === id)?.attachment ??
        state.publications.find(item => item.attachment?.id === id)?.attachment;
      if (file) showUploadedFile(file);
      break;
    }
    case 'prompt': {
      const field = main.querySelector('#composer textarea');
      if (field) {
        field.value = control.dataset.message;
        field.focus();
        field.setSelectionRange(field.value.length, field.value.length);
      }
      break;
    }
    case 'agent-recent-tab': selectAgentRecent(control.closest('.agent-home-recent'), control.dataset.view); break;
    case 'resume-conversation': void changeConversation(id); break;
    case 'choose-media': {
      const entry = state.chat.find(item => item.mediaChoice?.id === id && !item.mediaChoice.chosen);
      if (entry && ['image', 'video'].includes(control.dataset.mediaType)) void sendMessage(entry.mediaChoice.message, {
        mediaType: control.dataset.mediaType, referenceFiles: entry.files || [], understood: entry.mediaChoice.intent, choice: entry
      });
      break;
    }
    case 'new-chat': void changeConversation(); break;
    case 'upload': if (!state.uploadBusy) document.querySelector('#attachment-files').click(); break;
    case 'remove-file': state.attachments.splice(Number(control.dataset.index), 1); renderAttached(); break;
    case 'draft-attachment': {
      if (state.intentBusy || state.formBusy || state.uploadBusy) break;
      const file = state.attachments.find(item => item.id === id) ?? state.chat.flatMap(entry => entry.files ?? []).find(item => item.id === id);
      draftAttachmentPublication(file);
      break;
    }
    case 'without-files': {
      const draft = state.drafts.get(control.form.dataset.id);
      draft.files = [];
      draft.credits = null;
      control.form.outerHTML = renderGenerationDraft(draft);
      saveChat();
      break;
    }
    case 'open-video': offerVideo(id, JSON.parse(control.dataset.intent || '{}')); break;
    case 'preview-image': renderImageDialog(id, Number(control.dataset.index)); break;
    case 'refresh-image': {
      control.disabled = true;
      const mode = state.mode;
      try {
        const task = await request(`images/${id}/refresh`, {}, mode);
        if (state.mode !== mode) break;
        upsert(state.images, task);
        for (const card of main.querySelectorAll(`[data-image-result="${id}"]`)) card.outerHTML = imageResultCard(id);
      } catch (error) { notify(error.message); }
      finally { control.disabled = false; }
      break;
    }
    case 'preview-video': {
      const video = findVideo(id);
      if (!video) break;
      videoDialog.dataset.videoId = id;
      renderVideoDialog(video);
      videoDialog.showModal();
      if (!video.url) void refreshDialogVideo();
      break;
    }
    case 'refresh-video': {
      control.disabled = true;
      const mode = state.mode;
      try {
        const video = await request(`generations/${id}/refresh`, {}, mode);
        if (state.mode !== mode) break;
        upsert(state.generations, video);
        renderChat();
      } catch (error) { notify(error.message); }
      finally { control.disabled = false; }
      break;
    }
    case 'draft-publish': {
      const mode = state.mode;
      if (mode === 'live' && !findVideo(id)?.url) {
        control.disabled = true;
        try {
          const refreshed = await request(`generations/${id}/refresh`, {}, mode);
          if (state.mode !== mode) break;
          upsert(state.generations, refreshed);
          if (!refreshed.url) { notify('尚未获得可用的视频链接。'); break; }
        } catch (error) { notify(error.message); break; }
        finally { control.disabled = false; }
      }
      draftPublication(id, state.chat.findLast(item => item.type === 'result' && item.id === id)?.intent ?? {});
      break;
    }
    case 'fill-title': {
      const form = control.form;
      const draft = state.drafts.get(form.dataset.id);
      const video = findVideo(draft.generationId);
      if (state.mode === 'live') {
        control.disabled = true;
        setFormError(form);
        try {
          const suggestion = await request('copywriting', { generationId: draft.generationId, videoFileId: draft.attachment?.id });
          if (!form.isConnected) break;
          if (suggestion.title) form.elements.title.value = suggestion.title;
          if (suggestion.description && !form.elements.description.value) form.elements.description.value = suggestion.description;
        } catch (error) { setFormError(form, error.message); }
        finally { control.disabled = false; }
      } else {
        const prompt = video?.parameters.prompt ?? draft.attachment?.name.replace(/\.[^.]+$/, '') ?? '';
        const subject = prompt.match(/陶瓷马克杯|[「“]([^」”]+)[」”]/)?.[0]?.replace(/[「“」”]/g, '');
        form.elements.title.value = draft.attachment ? prompt.slice(0, 100) : subject ? `新品上架｜${subject}使用场景` : `新品上架｜${prompt.replace(/^生成|^制作/, '').trim().slice(0, 32)}`;
        if (findAccount(form.elements.accountId.value)?.platform === 'YouTube' && !form.elements.description.value) {
          form.elements.description.value = `通过这支短片了解${subject || '产品'}，欢迎留言交流。`;
        }
      }
      changeDraft(form, form.elements.title);
      break;
    }
    case 'account': selectAccount(id); break;
    case 'back-accounts': returnToAccounts(); break;
    case 'account-batch':
      state.accountBatch = !state.accountBatch;
      if (!state.accountBatch) accountTagControls.clearSelection();
      control.closest('.account-panel').classList.toggle('batch-selecting', state.accountBatch);
      control.setAttribute('aria-pressed', String(state.accountBatch));
      control.textContent = state.accountBatch ? '完成' : '批量选择';
      renderAccountRows();
      break;
    case 'task-tab': state.taskTab = control.dataset.tab; state.taskId = ''; renderTasks(); break;
    case 'task': state.taskId = id; updateTasks(); break;
    case 'close-task': state.taskId = ''; updateTasks(); break;
    case 'retry-publication': openPublicationRetry(state.publications.find(item => item.id === id)); break;
    case 'cancel':
      if (!window.confirm('取消这条发布排期？')) break;
      control.disabled = true;
      try {
        upsert(state.publications, await request(`publications/${id}/cancel`, {}));
        updateTasks();
        notify('已取消排期。');
      } catch (error) { notify(error.message); control.disabled = false; }
      break;
    case 'sync-tts-voices': {
      control.disabled = true;
      const status = control.form.querySelector('[data-tts-voice-status]');
      status.textContent = '正在同步音色…';
      try {
        state.settings.tts = await request('settings/tts/voices/sync', {});
        status.textContent = ttsCatalogText(state.settings.tts.catalog);
      } catch (error) { status.textContent = error.message; }
      finally { control.disabled = false; }
      break;
    }
    case 'clear-secret':
      if (window.confirm('清除此服务保存的密钥？')) void submitForm(control.form, true);
      break;
  }
});

async function sync({ poll = false } = {}) {
  const mode = state.mode;
  const now = Date.now();
  const readVideo = !poll || now - (generationPolls.get(`${mode}:video`) ?? -Infinity) >= 15000;
  const readImage = !poll || now - (generationPolls.get(`${mode}:image`) ?? -Infinity) >= 10000;
  if (readVideo) generationPolls.set(`${mode}:video`, now);
  if (readImage) generationPolls.set(`${mode}:image`, now);
  const [nextVideos, publications, nextImages] = await Promise.all([
    readVideo ? request('generations', undefined, mode) : null, request('publications', undefined, mode),
    readImage ? request('images', undefined, mode) : null
  ]);
  if (mode !== state.mode) return;
  const generations = nextVideos ?? state.generations;
  const images = nextImages ?? state.images;
  const videoChanges = generations.filter(next => {
    const prior = findVideo(next.id);
    return !prior || prior.status !== next.status || prior.url !== next.url || prior.coverUrl !== next.coverUrl || prior.error !== next.error;
  });
  const tasksChanged = JSON.stringify(publications) !== JSON.stringify(state.publications);
  const imageChanges = images.filter(next => JSON.stringify(next) !== JSON.stringify(findImage(next.id)));
  state.generations = generations;
  state.publications = publications;
  state.images = images;
  if (videoDialog.open) {
    const preview = videoChanges.find(video => video.id === videoDialog.dataset.videoId);
    if (preview) renderVideoDialog(preview);
  }
  if (state.page === 'tasks' && tasksChanged) updateTasks();
  if (state.page === 'assets') {
    const changes = state.assetTab === 'generation' ? videoChanges : state.assetTab === 'image' ? imageChanges : [];
    if (changes.length) renderAssetJobs();
    if (assetDialog.open && changes.some(job => job.id === assetDialog.dataset.id)) showAssetJob(state.assetTab, assetDialog.dataset.id);
  }
  if (state.page === 'accounts' && tasksChanged) void loadAccountWorks({ quiet: true });
  if (state.page === 'agent' && !state.chat.length && nextVideos) renderAgentHome(main.querySelector('.agent-page'));
  if (state.page === 'agent' && state.chat.length && videoChanges.length) {
    for (const video of videoChanges) {
      const entries = state.chat.filter(entry => entry.type === 'result' && entry.id === video.id);
      const cards = main.querySelectorAll(`[data-result="${video.id}"]`);
      cards.forEach((card, index) => { card.outerHTML = resultCard(video.id, entries[index]?.intent); });
      if (cards.length) document.querySelector('#chat-scroll')?.scrollTo(0, document.querySelector('#chat-scroll').scrollHeight);
    }
  }
  if (state.page === 'agent' && imageChanges.length) {
    for (const task of imageChanges) for (const card of main.querySelectorAll(`[data-image-result="${task.id}"]`)) card.outerHTML = imageResultCard(task.id);
  }
  if (errorTrigger && !errorTrigger.isConnected) hideErrorDetails();
}

window.addEventListener('hashchange', navigate);
async function loadMode() {
  automationControls.close();
  contentControls.close();
  if (imageDialog.open) imageDialog.close();
  if (videoDialog.open) videoDialog.close();
  if (fileDialog.open) fileDialog.close();
  if (assetDialog.open) assetDialog.close();
  filePage = null;
  if (publicationRetryDialog.open) publicationRetryDialog.close();
  if (accountDataDialog?.open) accountDataDialog.close();
  modeSelect.disabled = true;
  modeSelect.value = state.mode;
  modeSelect.dataset.live = String(state.mode === 'live');
  state.loaded = false;
  navigate();
  main.innerHTML = '<p class="loading">正在打开工作台…</p>';
  try {
    const [boot, conversations] = await Promise.all([request('bootstrap'), request('conversations'), sync()]);
    Object.assign(state, boot);
    accountTagControls.setData(boot.accountTags);
    const logout = document.querySelector('#logout');
    if (logout) { logout.hidden = !boot.access?.required; logout.title = boot.access?.username ? `当前账号：${boot.access.username}` : ''; }
    state.history = conversations;
    const remembered = sessionStorage.getItem(`${conversationKey}-conversation-${state.mode}`);
    const active = remembered === null ? conversations[0] : conversations.find(item => item.id === remembered);
    activateConversation(active ? await request(`conversations/${active.id}`) : null);
    state.loaded = true;
    navigate();
  } catch (error) {
    main.innerHTML = `<section class="page">${empty('工作台连接失败', `${esc(error.message)} 请确认工作台服务已启动，再刷新页面。`)}</section>`;
  } finally { modeSelect.disabled = false; }
}

modeSelect.addEventListener('change', async () => {
  const nextMode = modeSelect.value;
  if (state.intentBusy || state.formBusy || state.historyBusy || state.uploadBusy || accountTagControls.isBusy() || automationControls.isBusy() || contentControls.isBusy()) {
    modeSelect.value = state.mode;
    notify('请等待当前请求完成后再切换。');
    return;
  }
  state.historyBusy = true;
  if (!await flushConversation()) {
    modeSelect.value = state.mode;
    state.historyBusy = false;
    return;
  }
  state.mode = nextMode;
  Object.assign(state, { accountWorkPage: null, workTab: 'all', workOrder: 'newest', accountSync: null, socialSync: null, accountBatch: false });
  sessionStorage.setItem(`${conversationKey}-mode`, state.mode);
  Object.assign(state, { chat: [], drafts: new Map(), history: [], conversation: null, generations: [], images: [], models: [], imageModels: [], publications: [], accounts: [], attachments: [], accountId: '', accountFilter: '', accountSearch: '', accountCountry: '', accountRows: 20, taskId: '', taskTab: 'all', taskSearch: '', taskAccount: '', taskRows: 20 });
  await loadMode();
  state.historyBusy = false;
  renderConversationHistory();
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && conversationDirty) void flushConversation();
});

document.querySelector('#logout')?.addEventListener('click', async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    await flushConversation();
    const response = await fetch(`${appPath}auth/logout`, { method: 'POST' });
    if (!response.ok) throw new Error('暂时无法退出，请稍后重试。');
    location.replace(`${appPath}login`);
  } catch (error) { notify(error.message); button.disabled = false; }
});
window.addEventListener('pageshow', event => { if (event.persisted) void request('bootstrap').catch(() => {}); });

await loadMode();
let lastContentRefresh=0;
const poll = async () => {
  if (state.loaded && state.page === 'automation') void automationControls.refresh();
  if(state.loaded&&state.page==='campaigns'&&Date.now()-lastContentRefresh>=10000){lastContentRefresh=Date.now();void contentControls.refresh();}
  if (state.loaded && state.mode === 'live' && Date.now() >= nextSocialRead) {
    const browsingWorks = state.page === 'accounts' && state.accountWorkPage;
    nextSocialRead = Date.now() + (state.socialSync?.syncing || browsingWorks && !browsingWorks.sync?.syncedAt && !browsingWorks.sync?.error || browsingWorks?.sync?.syncing ? 5000 : 15000);
    void syncAccounts(false);
    if (browsingWorks) void loadAccountWorks({ quiet: true });
  }
  if (state.loaded) try { await sync({ poll: true }); } catch { /* The next poll will reconnect to the local server. */ }
  setTimeout(poll, 1000);
};
setTimeout(poll, 1000);
