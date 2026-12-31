import { createServer } from 'node:http';
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { open, rename, unlink, stat } from 'node:fs/promises';
import { basename, extname, isAbsolute, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { parseEnv } from 'node:util';
import { accounts, generationResult, interpret, models, imageModels, mockAccountWorks } from './mock.mjs';
import { socialClient, understand, videoClient, imageClient, planAgent, suggestContentPlan, composeContent, composeCampaignCopy, summarizeProjectSources, planRecording, planRecordingDrafts } from './integrations.mjs';
import { runConversationAgent, agentProtocol } from './agent.mjs';
import { mockAgentPlanner } from './agent-mock.mjs';
import { videoParameters, validateVideoReferences, mockVideoCredits } from './generation-models.js';
import { createImageJobs } from './image-jobs.mjs';
import { createLiveJobs, migrateLive } from './live-jobs.mjs';
import { webAccess } from './web-access.mjs';
import { createWebSessions } from './web-sessions.mjs';
import { accountTagScope, createAccountTags } from './account-tags.mjs';
import { createSocialData } from './social-data.mjs';
import { accountWorksPage, workOrders, workSources } from './account-works.mjs';
import { createAutomation, wallTime } from './automation.mjs';
import { automationDraftChanges, collectAutomationDraft } from './automation-draft.mjs';
import { createContentOperations, planPatch } from './content-operations.mjs';
import { distributionFields, platformCopy } from './campaign-production.mjs';
import { createCampaignUsage } from './campaign-usage.mjs';
import { createProjectIntake, projectTemplates } from './project-intake.mjs';
import { projectDocumentLimit, projectDocumentTypes } from './project-sources.mjs';
import { createRecordingJobs } from './recording-jobs.mjs';
import { createVoiceCatalog, validSpeaker } from './voice-catalog.mjs';
import { doubaoNarration, recordingVoiceStyle } from './doubao-tts.mjs';
import { analyzeRecording, planRecordingLocally, planDraftsLocally, recordingDraftInstructions } from './recording-analysis.mjs';
import { validateAccountFilters } from './web/account-properties.js';
import { avifReference, httpsOrigin, isAvif, mediaTypes, normalizeOssRegion, ossEndpoint, ossReferenceLinks, signedLocalMedia, signedMediaPath, storagePrefix, verifyLocalMedia } from './media-storage.mjs';
import { createUploadAssets } from './upload-assets.mjs';

const access = webAccess(process.env);
const appVersion = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;
const directory = resolve(process.env.BIAI_DATA_DIR || fileURLToPath(new URL('./.data/', import.meta.url)));
const filesDirectory = resolve(directory, 'uploads');
mkdirSync(directory, { recursive: true });
const database = new DatabaseSync(resolve(directory, 'workbench.sqlite'));
const sessions = createWebSessions(database, access);
const operator=()=>access.requireAuth?access.username:'本地工作台';
database.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS generation (
    id TEXT PRIMARY KEY, parameters TEXT NOT NULL, credits INTEGER NOT NULL, created INTEGER NOT NULL,
    source_id TEXT, url TEXT, cover TEXT, expires INTEGER
  );
  CREATE TABLE IF NOT EXISTS publication (
    id TEXT PRIMARY KEY, generation_id TEXT REFERENCES generation(id), account TEXT NOT NULL,
    title TEXT NOT NULL, description TEXT NOT NULL, cover TEXT, ai INTEGER NOT NULL,
    planned INTEGER, zone TEXT NOT NULL, status TEXT NOT NULL, created INTEGER NOT NULL,
    submitted INTEGER, updated INTEGER NOT NULL, source_id TEXT, material_id TEXT
  );
  CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS conversation (
    mode TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL,
    revision INTEGER NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (mode, id)
  );
  CREATE INDEX IF NOT EXISTS idx_conversation_updated ON conversation(mode, updated DESC);
  CREATE TABLE IF NOT EXISTS uploaded_file (id TEXT PRIMARY KEY, name TEXT NOT NULL, size INTEGER NOT NULL);
`);
migrateLive(database);
database.exec('CREATE INDEX IF NOT EXISTS idx_publication_account_works ON publication(mode,social_workspace,account,status)');
const campaignUsage=createCampaignUsage(database,{rates:()=>{
  try{return JSON.parse(process.env.BIAI_CAMPAIGN_COST_RATES||'{}');}catch{return {};}
}});
database.exec(`CREATE TABLE IF NOT EXISTS agent_turn (
  id TEXT PRIMARY KEY, mode TEXT NOT NULL, conversation_id TEXT NOT NULL,
  fingerprint TEXT NOT NULL, data TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_agent_turn_conversation ON agent_turn(mode, conversation_id, created DESC);
CREATE TABLE IF NOT EXISTS agent_lineage (
  mode TEXT NOT NULL, id TEXT NOT NULL, conversation_id TEXT NOT NULL, source TEXT, created INTEGER NOT NULL,
  PRIMARY KEY(mode,id)
);`);
if (!database.prepare('PRAGMA table_info(uploaded_file)').all().some(column => column.name === 'folder')) {
  database.exec('ALTER TABLE uploaded_file ADD COLUMN folder TEXT');
}
for (const table of ['uploaded_file','generation','publication']) if (!database.prepare(`PRAGMA table_info(${table})`).all().some(column=>column.name==='workspace_id')) {
  database.exec(`ALTER TABLE ${table} ADD COLUMN workspace_id TEXT NOT NULL DEFAULT 'default'`);
}
const uploadAssets = createUploadAssets(database);

const getGeneration = database.prepare('SELECT * FROM generation WHERE id = ?');
const getPublication = database.prepare('SELECT * FROM publication WHERE id = ?');
const getSetting = database.prepare('SELECT value FROM settings WHERE name = ?');
const saveSetting = database.prepare('INSERT OR REPLACE INTO settings (name, value) VALUES (?, ?)');
const generationDelay = 1800;
const publishDelay = 3800;
const lateWindow = 15 * 60 * 1000;
const accountTags = createAccountTags(database);
const socialSyncMinutes = Number(process.env.BIAI_SOCIAL_SYNC_MINUTES || 360);
if (!Number.isInteger(socialSyncMinutes) || socialSyncMinutes < 1 || socialSyncMinutes > 10080) {
  throw new Error('BIAI_SOCIAL_SYNC_MINUTES must be an integer from 1 to 10080');
}
const socialData = createSocialData(database, { connection: socialConnection, client: socialClient, interval: socialSyncMinutes * 60_000 });
let publicationScopeChecked;

function socialConnection() {
  const config = configuration('social');
  if (!config.ready) return null;
  const workspace = accountTagScope('live', config.appId);
  if (publicationScopeChecked !== config.scope) {
    database.prepare("UPDATE publication SET social_workspace=? WHERE mode='live' AND social_workspace IS NULL AND scope=?")
      .run(workspace, config.scope);
    publicationScopeChecked = config.scope;
  }
  return { ...config, workspace };
}

function socialAccounts(mode, refresh = false) {
  if (mode === 'mock') return { accounts: accountTags.enrich(tagScope(mode), accounts) };
  const config = socialConnection();
  if (!config) return { accounts: [], issue: '请在连接设置填写社媒 App ID 和 Access Token。' };
  const catalog = socialData.accounts(config, refresh);
  return { ...catalog, accounts: accountTags.enrich(config.workspace, catalog.accounts) };
}

function socialWorks(mode, id, pageNo, { refresh = false, source = 'all', order = 'newest' } = {}) {
  if (!workSources.includes(source) || !workOrders.includes(order)) fail(400, '作品来源或排序无效。');
  const config = mode === 'live' ? socialConnection() : null;
  if (mode === 'live' && !config) fail(422, '请在连接设置填写社媒 App ID 和 Access Token。');
  const snapshot = config && socialData.snapshotWorks(config, id, refresh);
  const rows = config
    ? database.prepare(`SELECT * FROM publication WHERE mode='live' AND (social_workspace=? OR social_workspace IS NULL) AND account=?
        AND status IN ('completed','queued_upstream','submitting','publishing','unknown')`).all(config.workspace,id)
    : database.prepare("SELECT * FROM publication WHERE mode='mock' AND social_workspace IS NULL AND account=? AND status='completed'").all(id);
  const reportedClients = new Set(snapshot?.synced.map(work => work.clientTaskId));
  const publications = rows.filter(row => !config || row.social_workspace || reportedClients.has(row.id)).map(row => {
    // A legacy task from an unknown connection needs its client ID confirmed by this account's sync.
    const item = { ...publicationView(row), linkOnly: Boolean(config && !row.social_workspace) };
    if (item.status !== 'completed') return item;
    const recording = item.recording;
    const generation = item.generationId ? getGeneration.get(item.generationId) : null;
    const videoUrl = item.attachment ? `${access.basePath}/api/files/${item.attachment.id}/preview` : recording
      ? `${access.basePath}/api/recordings/${recording.batchId}/${recording.purpose}/video?mode=${mode}&v=${recording.revision}`
      : generation?.mode === mode ? generationView(generation, mode).url : null;
    return { ...item, videoUrl };
  });
  const options = { publications, source, order };
  return snapshot ? accountWorksPage({ ...snapshot, pageNo, ...options }) : mockAccountWorks(id, pageNo, options);
}

function tagScope(mode) { return accountTagScope(mode, mode === 'live' ? configuration('social').appId : ''); }
function tagWriteScope(mode, body) {
  const scope = tagScope(mode);
  if (body.scope !== scope) fail(409, '账号连接或运行模式已变化，请刷新后再维护标签。');
  return scope;
}
async function queryAccounts(mode, filters = {}) {
  validateAccountFilters(filters);
  const config = mode === 'live' ? configuration('social') : null;
  const scope = accountTagScope(mode, config?.appId || '');
  const platform = filters.platforms?.length === 1 ? filters.platforms[0] : filters.platform;
  const result = mode === 'live' ? await socialClient(config).accounts({ id: filters.id, platform }) : { accounts, limited: false };
  return { ...result, accounts: accountTags.filter(scope, result.accounts, filters) };
}

function advanceJobs(now = Date.now()) {
  const ready = database.prepare("SELECT id FROM generation WHERE mode = 'mock' AND source_id IS NULL AND created <= ?").all(now - generationDelay);
  for (const { id } of ready) {
    const result = generationResult(id, now);
    database.prepare('UPDATE generation SET source_id = ?, url = ?, cover = ?, expires = ? WHERE id = ? AND source_id IS NULL')
      .run(result.sourceTaskId, result.url, result.coverUrl, result.expiresAt, id);
  }

  database.prepare("UPDATE publication SET status = 'missed', updated = ? WHERE status = 'scheduled' AND payload IS NULL AND planned < ?")
    .run(now, now - lateWindow);
  const due = database.prepare(`SELECT p.id, p.generation_id, p.recording_source, g.expires FROM publication p LEFT JOIN generation g ON p.generation_id = g.id
    WHERE p.mode = 'mock' AND (p.status = 'queued' OR (p.status = 'scheduled' AND p.planned <= ?))`).all(now);
  for (const row of due) {
    if (row.recording_source) {
      try { checkPublicationRecording('mock', JSON.parse(row.recording_source)); }
      catch (error) {
        database.prepare("UPDATE publication SET status='failed', error=?, updated=? WHERE id=?").run(error.message, now, row.id);
        continue;
      }
    } else if (row.expires !== null && row.expires <= now) {
      database.prepare("UPDATE publication SET status = 'expired', updated = ? WHERE id = ? AND status IN ('queued', 'scheduled')").run(now, row.id);
      continue;
    }
    database.prepare(`UPDATE publication SET status = 'publishing', submitted = ?, updated = ?, source_id = ?, material_id = ?
      WHERE id = ? AND status IN ('queued', 'scheduled')`)
      .run(now, now, `mock-pub-${row.id}`, `mock-video-${row.generation_id || row.id}`, row.id);
  }
  const published=database.prepare("UPDATE publication SET status = 'completed', updated = ? WHERE mode = 'mock' AND status = 'publishing' AND submitted <= ? RETURNING id")
    .all(now, now - publishDelay);
  for(const {id} of published)campaignUsage.publicationResult('mock',id,'completed');
}

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

async function readBody(request, limit = 100_000) {
  if (!request.headers['content-type']?.startsWith('application/json')) fail(415, '请输入 JSON 数据。');
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > limit) fail(413, '输入内容过长。');
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { fail(400, '输入格式有误。'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, '输入格式有误。');
  return body;
}

function validateText(value, max, label, required = true) {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) fail(400, `请检查${label}。`);
  return value.trim();
}

function validId(id) {
  if (typeof id !== 'string' || !/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)) fail(400, '请求编号无效。');
  return id;
}

const uploadLimit = 100 * 1024 * 1024;

async function uploadFile(request, projectDocument = false) {
  if (request.headers['content-type'] !== 'application/octet-stream') fail(415, '无法读取这个文件，请重新选择。');
  const length = Number(request.headers['content-length']);
  if (!Number.isSafeInteger(length) || length <= 0) fail(400, '请选择非空文件。');
  if (length > (projectDocument ? projectDocumentLimit : uploadLimit)) fail(413, projectDocument ? '单份项目文档最多 12 MB。' : '单个文件最多 100 MB。');
  let name;
  try {
    name = decodeURIComponent(request.headers['x-file-name'] || '').split(/[\\/]/).at(-1).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  } catch { fail(400, '文件名无法读取。'); }
  const extension=extname(name).toLowerCase();
  const allowed=projectDocument?projectDocumentTypes.has(extension):Object.hasOwn(mediaTypes,extension);
  if (!name || name.length > 255 || !allowed) {
    fail(400,projectDocument?'请选择 Word（.docx）、PDF、Markdown 或 TXT 文件。':'请选择 JPG、PNG、WebP、AVIF、MP4、MOV、MP3 或 WAV 文件。');
  }
  const settings = projectDocument?null:storageConfiguration();
  const folder = projectDocument?resolve(directory,'project-documents'):settings.provider === 'local' ? settings.localDirectory : filesDirectory;
  if (!isAbsolute(folder)) fail(422, '请在连接设置指定服务器上的绝对附件目录。');
  mkdirSync(folder, { recursive: true });
  const id = randomUUID();
  const path = resolve(folder, id);
  const temporary = `${path}.part`;
  try {
    await pipeline(request, createWriteStream(temporary, { flags: 'wx', mode: 0o600 }));
    if ((await stat(temporary)).size !== length) fail(400, '文件上传不完整，请重试。');
    if (extension === '.avif') await previewImageType(temporary, name);
    await rename(temporary, path);
    uploadAssets.add({ id, name, size: length, folder: folder === filesDirectory ? null : folder, headers: request.headers });
  } catch (error) {
    await Promise.allSettled([unlink(temporary), unlink(path)]);
    throw error;
  }
  return { id, name, size: length };
}

async function previewImageType(path, name) {
  const ext = extname(name).toLowerCase();
  const file = await open(path, 'r');
  let header;
  try {
    const buffer = Buffer.alloc(ext === '.avif' ? 4096 : 12);
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
    header = buffer.subarray(0, bytesRead);
  } finally { await file.close(); }
  if (ext === '.png' && header.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (['.jpg', '.jpeg'].includes(ext) && header.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'image/jpeg';
  if (ext === '.webp' && header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (ext === '.avif' && isAvif(header)) return 'image/avif';
  fail(415, '这个文件无法预览。');
}

async function getUpload(id) {
  const file = database.prepare('SELECT id, name, size, folder FROM uploaded_file WHERE id = ?').get(validId(id));
  const path = resolve(file?.folder ?? filesDirectory, id);
  const info = file && await stat(path).catch(() => null);
  if (!info?.isFile() || info.size !== file.size) fail(404, '找不到完整的附件文件。');
  return { id: file.id, name: file.name, size: file.size, path };
}

async function sendUploadedFile(id, request, response, preview) {
  const file = await getUpload(id);
  if (preview) {
    const extension = extname(file.name).toLowerCase();
    const media = mediaTypes[extension];
    if (!media) fail(415, '这个文件无法预览。');
    const mime = media[0] === 'image' ? await previewImageType(file.path, file.name) : media[1];
    response.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    return sendMediaFile(request, response, { ...file, mime }, extension, 'inline');
  }
  const filename = encodeURIComponent(file.name).replace(/['()*]/g, character => `%${character.charCodeAt(0).toString(16)}`);
  response.setHeader('Content-Type', 'application/octet-stream');
  response.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}`);
  response.setHeader('Content-Length', file.size);
  if (request.method === 'HEAD') response.end();
  else await pipeline(createReadStream(file.path), response);
}

async function sendSharedMedia(request, response, url, match) {
  if (!verifyLocalMedia(url, directory)) fail(403, '素材链接无效或已过期。');
  const file = await getUpload(match[1]);
  const extension = extname(file.name).toLowerCase();
  if (extension === '.avif' && match[2] === '.png') return sendMediaFile(request, response, await avifReference(file), '.png');
  if (extension !== match[2] || !Object.hasOwn(mediaTypes, extension)) fail(404, '找不到这个素材。');
  return sendMediaFile(request, response, file, extension);
}

async function sendMediaFile(request, response, file, extension, disposition = 'attachment') {
  let start = 0;
  let end = file.size - 1;
  if (request.headers.range) {
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range);
    if (range?.[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(end, Number(range[2]));
    } else if (range?.[2]) start = Math.max(0, file.size - Number(range[2]));
    if (!range || !range[1] && !range[2] || !Number.isSafeInteger(start) || start > end) {
      response.setHeader('Content-Range', `bytes */${file.size}`);
      fail(416, '请求的文件范围无效。');
    }
    response.statusCode = 206;
    response.setHeader('Content-Range', `bytes ${start}-${end}/${file.size}`);
  }
  response.setHeader('Cache-Control', 'private, no-store');
  response.setHeader('Content-Type', file.mime ?? mediaTypes[extension][1]);
  response.setHeader('Content-Disposition', disposition);
  response.setHeader('Accept-Ranges', 'bytes');
  response.setHeader('Content-Length', end - start + 1);
  if (request.method === 'HEAD') response.end();
  else await pipeline(createReadStream(file.path, { start, end }), response);
}

function generationView(row, mode) {
  if (!row || row.mode !== mode) fail(404, '未找到这项生成任务。');
  const now = Date.now();
  const expired = row.expires !== null && row.expires <= now;
  const linkExpired = row.link_expires !== null && row.link_expires <= now;
  const sample = row.mode === 'mock' && row.source_id ? generationResult(row.id, row.created) : null;
  return {
    id: row.id, parameters: JSON.parse(row.parameters), credits: row.credits, created: row.created,
    status: expired ? 'expired' : row.mode === 'live' ? row.state : row.source_id ? 'completed' : 'generating', sourceTaskId: row.source_id,
    url: expired || linkExpired ? null : sample?.url ?? row.url, coverUrl: expired || linkExpired ? null : sample?.coverUrl ?? row.cover,
    expiresAt: row.expires, error: row.error, mode: row.mode
  };
}

function publicationView(row) {
  if (!row) fail(404, '未找到这项发布任务。');
  const awaitingReview = row.status === 'awaiting_review';
  const retryId = ['failed', 'missed'].includes(row.status) ? publicationRetryId(row) : null;
  const recording = JSON.parse(row.recording_source ?? 'null');
  const attachment = row.video_file_id ? database.prepare('SELECT id,name,size FROM uploaded_file WHERE id=?').get(row.video_file_id) : null;
  const localCover = recording?.cover ? `${access.basePath}/api/recordings/${recording.batchId}/${recording.purpose}/cover?mode=${row.mode}&v=${recording.revision}` : null;
  const distribution=JSON.parse(row.distribution_options??'null');
  const video=!recording&&row.mode==='live'&&row.generation_id?getGeneration.get(row.generation_id):null;
  const defaultCover=attachment?null:recording?localCover:row.mode==='mock'?generationResult(row.generation_id,row.created).coverUrl:
    video?.mode===row.mode?generationView(video,row.mode).coverUrl:row.cover;
  const coverUrl=distribution?.coverMode==='custom'?access.basePath+'/api/files/'+distribution.coverFileId+'/preview':
    distribution?.coverMode==='none'?null:defaultCover;
  return {
    id: row.id, generationId: row.generation_id, ...(recording ? { recording } : {}), ...(attachment ? {attachment} : {}), accountId: row.account, title: row.title,
    description: row.description, coverUrl, ai: Boolean(row.ai), planned: row.planned,reviewNote:row.review_note,
    canRevise:row.status==='scheduled'&&!row.payload&&!row.source_id&&row.submitted===null,
    canRetry: !retryId && (canRepublish(row) || row.status === 'missed' && !row.payload && !row.source_id && row.submitted === null),
    canRepublish: !retryId && canRepublish(row), retryId, retryOf: row.retry_of ?? null,
    zone: row.zone, status: row.status, created: row.created, submitted: row.submitted, updated: row.updated,
    sourceTaskId: row.source_id, materialId: row.material_id, error: row.error, mode: row.mode,
    account: row.account_snapshot ? JSON.parse(row.account_snapshot) : null,
    ...(awaitingReview ? {
      automationRunId: database.prepare('SELECT id FROM automation_run WHERE publication_id=? AND mode=?').get(row.id, row.mode)?.id
    } : {})
  };
}

function canRepublish(row) {
  return row.status === 'failed' && !row.payload && (!row.source_id || row.upstream_status === '40');
}

function publicationRetryId(row) {
  return database.prepare('SELECT id FROM publication WHERE retry_of=?').get(row.id)?.id ??
    database.prepare(`SELECT publication_id FROM automation_run WHERE mode=? AND EXISTS (
      SELECT 1 FROM json_each(spec,'$.previousPublications') WHERE value=?
    ) ORDER BY updated DESC LIMIT 1`).get(row.mode, row.id)?.publication_id ?? null;
}

function reusableAttachmentMaterial(row) {
  // A retry of a failed retry prepares the original file again in case the stored upstream material is unavailable.
  return row?.source_id && row.upstream_status === '40' && !row.retry_of && /^[1-9]\d{0,18}$/.test(row.material_id ?? '')
    ? row.material_id : null;
}

async function retryPublication(id, mode, body) {
  const original = getPublication.get(id);
  if (!original || original.mode !== mode) fail(404, '未找到这项发布任务。');
  if (!canRepublish(original)) fail(409, '只有明确发布失败的任务可以重新发布。');
  if (mode === 'live') {
    const connection = socialConnection();
    if (!connection || (original.social_workspace ? connection.workspace !== original.social_workspace : connection.scope !== original.scope)) {
      fail(409, '请切回原任务的社媒应用，再重新发布。');
    }
  }
  const planned = body.planned ?? null;
  const zone = timezone(body.zone ?? original.zone);
  const existingRetry = () => {
    const retryId = publicationRetryId(original);
    if (!retryId) return null;
    const retry = getPublication.get(retryId);
    if (retry?.retry_of === id && retry.planned === planned && retry.zone === zone) return publicationView(retry);
    fail(409, '这项任务已经有重新发布记录，请刷新发布任务。');
  };
  const existing = existingRetry();
  if (existing) return existing;
  const recording = JSON.parse(original.recording_source ?? 'null');
  const distribution = JSON.parse(original.distribution_options ?? 'null');
  try {
    return await createPublication({
      ...distribution, id: randomUUID(), generationId: original.generation_id, videoFileId: original.video_file_id, recording,
      accountId: original.account, title: original.title, description: original.description, ai: Boolean(original.ai), planned, zone
    }, mode, { retryFrom: id, campaignSource: Boolean(recording?.campaign),
      recordingApprovalRequired: Boolean(recording?.approvalRequired), campaignDistribution: Boolean(distribution) });
  } catch (error) {
    if (error.status === 409) {
      const retry = existingRetry();
      if (retry) return retry;
    }
    throw error;
  }
}

function recordingReference(value) {
  if (!value || !Number.isSafeInteger(value.revision) || value.revision < 1 ||
      typeof value.purpose !== 'string' || !/^(?:introduction|tutorial|review|[a-f\d-]{36})$/.test(value.purpose)) fail(400, '请选择有效的成片版本。');
  return { batchId: validId(value.batchId), purpose: value.purpose, revision: value.revision };
}

function generationParameters(body, catalog) {
  return videoParameters(body, catalog, true);
}

function mockCredits(body) { return mockVideoCredits(body); }

function timezone(value) {
  const zone = validateText(value, 80, '时区');
  try { return new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone; }
  catch { fail(400, '请选择有效的时区。'); }
}

function checkPublicationRecording(mode, reference) {
  return reference.campaign && !reference.approvalRequired ? recordingJobs.completed(mode, reference) : recordingJobs.approved(mode, reference);
}

async function createPublication(body, mode, { beforeInsert, awaitingReview = false, campaignSource = false, campaignDistribution=false, recordingApprovalRequired = false, retryFrom = null } = {}) {
  const id = validId(body.id);
  if ([body.recording, body.generationId, body.videoFileId].filter(Boolean).length !== 1 ||
      awaitingReview && !campaignSource && (body.recording || body.videoFileId)) fail(400, '请选择单个视频来源。');
  const recording = body.recording ? recordingReference(body.recording) : null;
  const videoFileId = body.videoFileId ? validId(body.videoFileId) : null;
  const materialId = mode === 'live' && videoFileId && retryFrom ? reusableAttachmentMaterial(getPublication.get(retryFrom)) : null;
  const generationId = body.generationId ? validId(body.generationId) : null;
  const generation = generationId ? getGeneration.get(generationId) : null;
  if (generationId && (!generation?.source_id || generation.mode !== mode)) fail(409, '请先选择当前模式中已完成的视频。');
  if (typeof body.accountId !== 'string' || !/^[1-9]\d{0,18}$/.test(body.accountId)) fail(400, '请选择目标账号。');
  let existing = getPublication.get(id);
  const live = mode === 'live';
  const connection = live ? configuration('social') : {};
  const sameRecording = row => {
    const source = JSON.parse(row.recording_source ?? 'null');
    return recording ? source?.batchId === recording.batchId && source.purpose === recording.purpose && source.revision === recording.revision &&
      Boolean(source.campaign) === campaignSource && Boolean(source.approvalRequired) === recordingApprovalRequired : !source;
  };
  const sameSource = row => row.generation_id === generationId && row.video_file_id === videoFileId && sameRecording(row);
  if (existing && (existing.mode !== mode || !sameSource(existing) || existing.account !== body.accountId ||
      live && existing.scope !== connection.scope)) fail(409, '该任务编号已用于另一份发布草稿。');
  if (live && generation && generation.scope !== configuration('video').scope) fail(409, '视频密钥已更换，请改回生成这条视频时用的密钥。');
  const account = live ? existing ? JSON.parse(existing.account_snapshot) : (await socialClient(connection).accounts({ id: body.accountId })).accounts[0] :
    accounts.find(item => item.id === body.accountId && item.authStatus === 20);
  if (!account || live && !existing && !account.canPublish) fail(400, '请选择仍在有效期内的已授权账号。');
  existing = getPublication.get(id);
  const distribution=campaignDistribution?distributionFields(body):null;
  const rawCopy={title:validateText(body.title,100,'发布标题'),description:validateText(body.description??'',1000,'视频描述',false)};
  const {title,description}=platformCopy(account.platform,{...rawCopy,topics:distribution?.topics});
  validateDistributionCover(distribution,mode);
  const storedDistribution=distribution?JSON.stringify(distribution):null;
  const zone = timezone(body.zone);
  const now = Date.now();
  const planned = body.planned ?? null;
  const cover = existing?.cover ?? (live ? null : generation?.cover ?? null);
  if (typeof body.ai !== 'boolean') fail(400, '请选择 AI 生成标记。');
  const ai = Number(body.ai);
  if (existing) {
    if (existing.mode !== mode || !sameSource(existing) || existing.account !== body.accountId ||
        live && existing.scope !== connection.scope || existing.title !== title ||
        existing.description !== description || existing.cover !== cover || existing.ai !== ai || existing.zone !== zone ||
        existing.planned !== planned||existing.distribution_options!==storedDistribution) fail(409, '该任务编号已用于另一份发布草稿。');
    return publicationView(existing);
  }
  if (awaitingReview && planned === null || planned !== null && (!Number.isSafeInteger(planned) || !awaitingReview && planned <= now)) fail(400, '请选择有效的预约时间。');
  if (generation && (live && generation.state !== 'completed' || generation.expires !== null && generation.expires <= Math.max(planned ?? now, now))) {
    fail(400, '这个视频在所选时间无法使用，请调整预约时间或更换视频。');
  }
  if (recording) {
    if (live) recordingStorage();
    await recordingJobs.artifact(mode, recording.batchId, recording.purpose, recording.revision);
    const ready = campaignSource ? checkPublicationRecording(mode,{...recording,campaign:true,approvalRequired:recordingApprovalRequired}) :
      recordingJobs.approved(mode, recording, true);
    if (campaignSource) {
      recording.campaign = true;
      recording.approvalRequired = recordingApprovalRequired;
    }
    recording.cover = ready.exports?.includes('cover') ?? false;
  }
  if (videoFileId && !materialId) {
    if (live && !retryFrom) await attachmentPublicationMedia(videoFileId);
    else {
      if (live) attachmentPublicationStorage();
      await publicationVideoFile(videoFileId);
    }
    if (planned !== null && planned <= Date.now()) fail(400, '预约时间已到，请重新选择发布时间。');
  }
  if ((recording || videoFileId) && getPublication.get(id)) {
    return createPublication(body,mode,{beforeInsert,awaitingReview,campaignSource,campaignDistribution,recordingApprovalRequired,retryFrom});
  }
  const insert = () => {
    beforeInsert?.();
    database.prepare(`INSERT INTO publication
      (id, generation_id, account, title, description, cover, ai, planned, zone, status, created, updated, mode, scope, social_workspace, video_scope, account_snapshot, recording_source,distribution_options,video_file_id,retry_of,material_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, generationId, account.id, title, description, cover, ai,
      planned, zone, awaitingReview ? 'awaiting_review' : planned === null ? 'queued' : 'scheduled', now, now, mode, connection.scope ?? null,
      live ? accountTagScope(mode, connection.appId) : null, generation?.scope ?? null, live ? JSON.stringify(account) : null, recording && JSON.stringify(recording),storedDistribution,videoFileId,retryFrom,materialId);
  };
  if (!retryFrom) insert();
  else {
    database.exec('BEGIN IMMEDIATE');
    try {
      const source = getPublication.get(retryFrom);
      if (!source || !canRepublish(source) || publicationRetryId(source) || live && configuration('social').scope !== connection.scope) {
        fail(409, '原任务或社媒连接已更新，请刷新后重试。');
      }
      if (planned !== null && planned <= Date.now()) fail(400, '预约时间已到，请重新选择发布时间。');
      insert();
      const run = database.prepare('SELECT id,spec FROM automation_run WHERE mode=? AND publication_id=?').get(mode, retryFrom);
      if (run) {
        const spec = JSON.parse(run.spec);
        spec.previousPublications = [...(spec.previousPublications ?? []), retryFrom];
        database.prepare("UPDATE automation_run SET spec=?,publication_id=?,publish_at=?,status='publication',error=NULL,updated=? WHERE id=?")
          .run(JSON.stringify(spec), id, planned ?? now, now, run.id);
        if (spec.content?.campaignId) campaignUsage.record(mode, 'distribution', { ...spec.content, runId: run.id }, { publicationId: id }, 'distribution:' + id);
      }
      database.exec('COMMIT');
    } catch (error) { database.exec('ROLLBACK'); throw error; }
  }
  return publicationView(getPublication.get(id));
}

const groups = {
  social: { publicFields: ['appId'], secret: 'accessToken' },
  video: { publicFields: [], secret: 'apiKey' },
  ai: { publicFields: ['provider', 'model'], secret: 'apiKey' },
  tts: { publicFields: [], secret: 'apiKey' },
  preferences: { publicFields: ['zone'] }
};
const recordingVoices = createVoiceCatalog(database);

function readSetting(name) {
  return JSON.parse(getSetting.get(name)?.value ?? '{}');
}

function currentEnv() {
  let local = {};
  try { local = parseEnv(readFileSync(new URL('./doc/.env.local', import.meta.url), 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') fail(422, '无法读取 doc/.env.local，请检查文件格式和权限。'); }
  return (...names) => names.map(name => process.env[name] || local[name]).find(value => value?.trim())?.trim() ?? '';
}

function unseal(encoded) {
  if (!encoded) return '';
  try {
    const bytes = Buffer.from(encoded, 'base64');
    const decoder = createDecipheriv('aes-256-gcm', readFileSync(resolve(directory, '.credentials-key')), bytes.subarray(0, 12));
    decoder.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([decoder.update(bytes.subarray(28)), decoder.final()]).toString('utf8');
  } catch { fail(422, '无法读取已保存的密钥，请在连接设置重新保存。'); }
}

function configuration(name, saved = readSetting(name)) {
  const env = currentEnv();
  const savedKey = unseal(saved.encrypted);
  let fields;
  let fallback;
  if (name === 'social') {
    fields = { appId: saved.appId || env('BIAI_SOCIAL_APP_ID', 'BIAI_APP_ID', 'biai_app_id', 'biai_api_app_id') };
    fallback = env('BIAI_SOCIAL_ACCESS_TOKEN', 'BIAI_ACCESS_TOKEN', 'biai_access_token', 'biai_api_key');
  } else if (name === 'video') {
    fields = {};
    fallback = env('BIAI_VIDEO_API_KEY', 'biai_video_api_key', 'biai_video_key');
  } else if (name === 'tts') {
    fields = {};
    fallback = env('BIAI_RECORDING_TTS_API_KEY', 'tts2_0_key');
  } else {
    const deepseek = env('DEEPSEEK_API_KEY', 'deepseek_api_key', 'dp_api_key');
    const doubao = env('ARK_API_KEY', 'DOUBAO_API_KEY', 'doubao_api_key');
    const deepseekModel = env('DEEPSEEK_MODEL', 'deepseek_model', 'dp_model');
    const doubaoModel = env('DOUBAO_MODEL', 'ARK_MODEL', 'doubao_model');
    const provider = saved.provider || env('BIAI_AI_PROVIDER') || (deepseek && deepseekModel ? 'deepseek' : doubao && doubaoModel ? 'doubao' :
      deepseek ? 'deepseek' : doubao ? 'doubao' : '');
    fields = { provider, model: saved.model || (provider === 'deepseek' ? deepseekModel : doubaoModel) };
    fallback = provider === 'deepseek' ? deepseek : provider === 'doubao' ? doubao : '';
  }
  const key = savedKey || fallback;
  const ready = Boolean(key && (name === 'social' ? fields.appId : name === 'ai' ? fields.model && ['deepseek', 'doubao'].includes(fields.provider) : true));
  const scope = ready ? createHash('sha256').update(JSON.stringify([name, fields, key])).digest('hex') : null;
  return { ...fields, key, scope, ready, source: savedKey ? 'saved' : fallback ? 'env' : '' };
}

function settingView(name) {
  const saved = readSetting(name);
  if (name === 'preferences') return saved;
  const { key, scope, ...config } = configuration(name, saved);
  let catalog;
  if (name === 'tts') {
    const { source, synced, total, verified } = recordingVoices.view(scope);
    catalog = { source, synced, total, verified };
  }
  return { ...config, hasSecret: Boolean(key), hasSavedSecret: Boolean(saved.encrypted), ...(catalog ? { catalog } : {}) };
}

function storageConfiguration(saved = readSetting('storage')) {
  const env = currentEnv();
  const accessKeyId = unseal(saved.encryptedId) || env('OSS_ACCESS_KEY_ID');
  const accessKeySecret = unseal(saved.encrypted) || env('OSS_ACCESS_KEY_SECRET');
  return {
    provider: saved.provider ?? (env('BIAI_STORAGE_PROVIDER') === 'oss' ? 'oss' : 'local'),
    publicOrigin: saved.publicOrigin ?? env('BIAI_MEDIA_PUBLIC_ORIGIN'),
    localDirectory: saved.localDirectory || env('BIAI_MEDIA_DIRECTORY') || filesDirectory,
    bucket: saved.bucket ?? env('OSS_BUCKET'), region: saved.region ?? env('OSS_REGION'),
    endpoint: saved.endpoint ?? env('OSS_ENDPOINT'), customDomain: saved.customDomain ?? env('OSS_CUSTOM_DOMAIN'),
    prefix: saved.prefix ?? env('OSS_FILE_DIR'), accessKeyId, accessKeySecret, securityToken: env('OSS_SECURITY_TOKEN')
  };
}

function storageView() {
  const { accessKeyId, accessKeySecret, securityToken, ...config } = storageConfiguration();
  const ready = config.provider === 'local' ? Boolean(config.publicOrigin) : Boolean(accessKeyId && accessKeySecret && config.bucket && config.region);
  return { ...config, hasAccessKeyId: Boolean(accessKeyId), hasSecret: Boolean(accessKeySecret), ready };
}

function configureStorage(body) {
  if (!['local', 'oss'].includes(body.provider)) fail(400, '请选择一种文件服务。');
  const saved = readSetting('storage');
  const next = { ...saved, provider: body.provider };
  const field = name => validateText(body[name] ?? '', 4096, name, false);
  if (body.provider === 'local') {
    next.publicOrigin = httpsOrigin(field('publicOrigin'));
    const folder = field('localDirectory');
    if (folder && !isAbsolute(folder)) fail(400, '请输入服务器上的绝对目录。');
    next.localDirectory = folder ? resolve(folder) : '';
  } else {
    next.bucket = field('bucket');
    if (next.bucket && !/^[a-z\d][a-z\d-]{1,61}[a-z\d]$/.test(next.bucket)) fail(400, '请检查 OSS Bucket 名称。');
    next.region = field('region') ? normalizeOssRegion(field('region')) : '';
    next.endpoint = ossEndpoint(field('endpoint'));
    next.customDomain = httpsOrigin(field('customDomain'));
    next.prefix = storagePrefix(field('prefix'));
    if (field('accessKeyId')) next.encryptedId = seal(field('accessKeyId'));
    if (field('accessKeySecret')) next.encrypted = seal(field('accessKeySecret'));
  }
  saveSetting.run('storage', JSON.stringify(next));
  return storageView();
}

async function attachmentReferences(files) {
  if (!files.length) return [];
  if(files.some(file=>!mediaTypes[extname(file.name).toLowerCase()]))fail(400,'项目文档可用于整理资料。请为视频或图片选择相应的参考素材。');
  const config = storageConfiguration();
  if (config.provider === 'local') {
    const origin = httpsOrigin(config.publicOrigin);
    if (!origin) fail(422, '请在连接设置填写文件服务的公网 HTTPS 域名，或改用 OSS。');
    return files.map(file => ({ type: mediaTypes[extname(file.name).toLowerCase()][0], url: signedLocalMedia(file, origin, directory, access.basePath) }));
  }
  if (!config.accessKeyId || !config.accessKeySecret || !config.bucket || !config.region) fail(422, '请补齐 OSS 密钥、Bucket 和地域。');
  return ossReferenceLinks({ ...config, endpoint: ossEndpoint(config.endpoint), customDomain: httpsOrigin(config.customDomain), prefix: storagePrefix(config.prefix) }, files, { reuse: true });
}
function validateDistributionCover(distribution,mode) {
  if(distribution?.coverMode!=='custom')return;
  const file=database.prepare('SELECT name,size FROM uploaded_file WHERE id=?').get(distribution.coverFileId);
  if(!file||!/\.(png|jpe?g)$/iu.test(file.name)||file.size>10*1024*1024)fail(422,'请选择不超过 10 MB 的 JPG 或 PNG 封面。');
  if(mode==='live')recordingStorage();
}

async function publicationCover(distribution,fallback) {
  if(distribution?.coverMode==='none')return '';
  if(distribution?.coverMode!=='custom')return fallback;
  const file=await getUpload(distribution.coverFileId);
  await previewImageType(file.path,file.name);
  const [reference]=await attachmentReferences([file]);
  return reference.url;
}

function recordingStorage(config = storageConfiguration(), folder = 'recordings') {
  if (config.provider === 'local') {
    const origin = httpsOrigin(config.publicOrigin);
    if (!origin) fail(422, '请先在连接设置为成片配置公网 HTTPS 文件服务，或改用 OSS。');
    return { origin };
  }
  if (!config.accessKeyId || !config.accessKeySecret || !config.bucket || !config.region) fail(422, '请补齐 OSS 密钥、Bucket 和地域。');
  return { oss: { ...config, endpoint: ossEndpoint(config.endpoint), customDomain: httpsOrigin(config.customDomain), prefix: `${storagePrefix(config.prefix)}/${folder}` } };
}

async function recordingMedia(mode, reference) {
  checkPublicationRecording(mode, reference);
  const { batchId, purpose, revision } = reference;
  const { origin, oss } = recordingStorage();
  const files = await Promise.all((reference.cover ? ['video', 'cover'] : ['video']).map(type => recordingJobs.artifact(mode, batchId, purpose, revision, type)));
  const [url, cover] = origin ? files.map((_, i) => signedMediaPath(`${access.basePath}/recording-media/${batchId}/${purpose}/${revision}/${i === 0 ? 'video' : 'cover'}`, origin, directory)) :
    (await ossReferenceLinks(oss, files.map(file => ({ ...file, id: `${batchId}-${purpose}-v${revision}`, name: `clip${file.extension}` })), { reuse: true })).map(item => item.url);
  return { state: 'completed', url, cover };
}

async function publicationVideoFile(id) {
  const file = await getUpload(id);
  if (!/\.(mp4|mov)$/i.test(file.name)) fail(422, '发布视频附件须为 MP4 或 MOV 文件。');
  return file;
}

function attachmentPublicationStorage() {
  const config = storageConfiguration();
  if (config.provider !== 'oss') fail(422, '请先在连接设置中配置阿里云 OSS，再发布视频附件。');
  return recordingStorage(config, 'publication-videos').oss;
}

async function attachmentPublicationMedia(id) {
  const oss = attachmentPublicationStorage();
  const file = await publicationVideoFile(id);
  const [reference] = await ossReferenceLinks(oss, [file], { reuse: true });
  return { state: 'completed', url: reference.url, cover: '' };
}

function seal(value) {
  const file = resolve(directory, '.credentials-key');
  try { writeFileSync(file, randomBytes(32), { flag: 'wx', mode: 0o600 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', readFileSync(file), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
}

function configure(name, body) {
  const group = groups[name];
  if (!group) fail(404, '设置项不存在。');
  const previous = readSetting(name);
  const next = Object.fromEntries(group.publicFields.map(field => [field, validateText(body[field], 160, field)]));
  if (name === 'ai' && !['deepseek', 'doubao'].includes(next.provider)) fail(400, '请选择 DeepSeek 或豆包。');
  if (name === 'preferences') next.zone = timezone(next.zone);
  if (group.secret) {
    const input = validateText(body[group.secret] ?? '', 4096, 'API 凭证', false);
    const canKeep = name !== 'ai' || previous.provider === next.provider;
    next.encrypted = body.clearSecret === true ? null : input ? seal(input) : canKeep ? previous.encrypted ?? null : null;
  }
  if (name === 'social') socialConnection();
  saveSetting.run(name, JSON.stringify(next));
  return settingView(name);
}

const liveJobs = createLiveJobs(database, configuration, lateWindow, recordingMedia,publicationCover,campaignUsage.publicationResult,attachmentPublicationMedia);
let modelCache;
let imageModelCache;

async function liveModels(connection = configuration('video')) {
  if (modelCache?.scope === connection.scope && modelCache.until > Date.now()) return modelCache.list;
  const list = await videoClient(connection).models();
  modelCache = { scope: connection.scope, list, until: Date.now() + 60_000 };
  return list;
}

async function liveImageModels(connection = configuration('video')) {
  if (imageModelCache?.scope === connection.scope && imageModelCache.until > Date.now()) return imageModelCache.list;
  const list = await imageClient(connection).models();
  imageModelCache = { scope: connection.scope, list, until: Date.now() + 60_000 };
  return list;
}

const imageJobs = createImageJobs(database, {
  connection: () => configuration('video'), models: liveImageModels,
  async prepareFiles(ids, model, mask = false) {
    const files = [];
    for (const id of ids) {
      const file = await getUpload(id);
      const extension = extname(file.name).toLowerCase().slice(1);
      const format = extension === 'avif' ? 'png' : extension === 'jpg' ? 'jpeg' : extension;
      if (!['png', 'jpeg', 'webp'].includes(format) || mask && extension !== 'png' ||
          model.capabilities.input_formats?.length && !model.capabilities.input_formats.includes(format)) fail(400, mask ? '蒙版请使用带透明区域的 PNG 图片。' : '参考图片请使用模型支持的 PNG、JPEG 或 WebP 文件。');
      const reference = extension === 'avif' ? await avifReference(file, true) : file;
      if (reference.size > (model.capabilities.image_max_mb ?? 50) * 1024 * 1024) fail(400, '参考图片超过所选模型的文件大小限制。');
      await previewImageType(reference.path, reference.name);
      files.push(reference);
    }
    return attachmentReferences(files);
  }
});

async function bootstrap(mode) {
  const settings = Object.fromEntries(Object.keys(groups).map(name => [name, settingView(name)]));
  settings.storage = storageView();
  if (mode === 'mock') return { mode, version: appVersion, agent: {enabled:true,semantic:false}, accounts: accountTags.enrich(tagScope(mode), accounts), accountTags: accountTags.snapshot(tagScope(mode)), models, imageModels, settings, issues: {} };
  const [social, video, image] = await Promise.allSettled([Promise.resolve().then(() => socialAccounts(mode)), liveModels(), liveImageModels()]);
  const found = social.status === 'fulfilled' ? social.value.accounts : [];
  const catalog = video.status === 'fulfilled' ? video.value : [];
  return {
    mode, version: appVersion, agent: {enabled:true,semantic:true}, accounts: found, socialSync: social.value?.sync, accountTags: settings.social.appId ? accountTags.snapshot(tagScope(mode)) : { scope: '', tags: [], assignments: {}, revisions: {} }, models: catalog, imageModels: image.status === 'fulfilled' ? image.value : [], settings,
    issues: {
      social: social.status === 'rejected' ? social.reason.message : social.value.issue || social.value.sync?.error || '',
      video: video.status === 'rejected' ? video.reason.message : catalog.length ? '' : '已连接生成服务，请在 Smart BIAI 开通视频模型。',
      image: image.status === 'rejected' ? image.reason.message : image.value.length ? '' : '当前应用尚无可用的生图模型，请在 Smart BIAI 开通图片模型。',
      ai: settings.ai.ready ? '' : '请在连接设置填写 DeepSeek 或豆包的模型 ID 和 API Key。'
    }
  };
}

async function agent(body, mode) {
  if (body.protocol === agentProtocol) return conversationAgent(body, mode);
  if(body.protocol)fail(400,'Agent 协议版本不受支持，请刷新工作台。');
  const message = validateText(body.message, 2000, '消息');
  const fileIds = body.fileIds ?? [];
  if (!Array.isArray(fileIds) || fileIds.length > 9) fail(400, '每条消息最多添加 9 个文件。');
  const attachments = fileIds.map(id => {
    validId(id);
    const file = database.prepare('SELECT name FROM uploaded_file WHERE id = ?').get(id);
    if (!file) fail(404, '找不到参考附件，请重新上传。');
    return { type: mediaTypes[extname(file.name).toLowerCase()]?.[0] || 'document' };
  });
  if (mode === 'mock') return interpret(message);
  const history = Array.isArray(body.history) ? body.history.slice(-5).filter(item => typeof item === 'string').map(item => item.slice(0, 1000)) : [];
  const intent = await understand(configuration('ai'), message, history, false, { attachments });
  let found = [];
  let accountError;
  let limited;
  if (intent.query || intent.publish && (intent.accountId || intent.keyword || intent.platform || intent.country)) {
    try {
      const result = await queryAccounts(mode, {
        id: intent.accountId, keyword: intent.keyword, platform: intent.platform, country: intent.country
      });
      found = result.accounts;
      limited = result.limited;
    } catch (error) { accountError = error.message; }
  }
  return { ...intent, accounts: found, targetId: found.length === 1 && found[0].canPublish ? found[0].id : '', accountError, limited };
}

const agentTurns = new Map();
function currentAgentUpdates(updates,mode){
  const current={...updates};
  for(const [name,read] of [['images',id=>imageJobs.get(id,mode)],['generations',id=>generationView(getGeneration.get(id),mode)],['publications',id=>{const row=getPublication.get(id);if(row?.mode!==mode)fail(404,'记录不存在');return publicationView(row);}]] )
    current[name]=(updates?.[name]||[]).flatMap(item=>{try{return [read(item.id)];}catch{return [];}});
  return current;
}
async function conversationAgent(body, mode) {
  const id=validId(body.turnId), conversationId=validId(body.conversationId), message=validateText(body.message,2000,'消息');
  const fileIds=body.fileIds ?? [];
  if(!Array.isArray(fileIds)||fileIds.length>9)fail(400,'请检查本条消息的附件。');
  fileIds.forEach(validId);
  if(!Number.isSafeInteger(body.revision)||body.revision<1)fail(400,'请先保存对话。');
  const fingerprint=createHash('sha256').update(JSON.stringify({mode,conversationId,message,fileIds,command:body.command||null})).digest('hex');
  const previous=database.prepare('SELECT * FROM agent_turn WHERE id=?').get(id);
  const readConversation=()=>conversationView(database.prepare('SELECT * FROM conversation WHERE mode=? AND id=?').get(mode,conversationId));
  if(previous){
    if(previous.fingerprint!==fingerprint)fail(409,'该轮编号已用于另一项请求。');
    const data=JSON.parse(previous.data);
    return {protocol:agentProtocol,conversation:readConversation(),updates:currentAgentUpdates(data.updates,mode),turnId:id};
  }
  if(agentTurns.has(id)){
    const pending=agentTurns.get(id);
    if(pending.fingerprint!==fingerprint)fail(409,'该轮编号已用于另一项请求。');
    return pending.promise;
  }
  const work=async()=>{
    const snapshot=readConversation();
    if(snapshot.revision!==body.revision)fail(409,'对话已有更新，请基于最新记录重新操作。');
    const last=snapshot.chat.at(-1);
    if(last?.type!=='user'||last.text?.trim()!==message||fileIds.some(fileId=>!last.files?.some(file=>file.id===fileId)))fail(409,'本条消息尚未保存到当前对话，请重新发送。');
    const recent=database.prepare('SELECT data FROM agent_turn WHERE mode=? AND conversation_id=? ORDER BY created DESC LIMIT 3').all(mode,conversationId).map(row=>JSON.parse(row.data));
    const zone=readSetting('preferences').zone||'Asia/Shanghai';
    const accountQuery=async filters=>{
      const result=await queryAccounts(mode,filters);
      return {...result,accounts:result.accounts.map(account=>({...account,positioning:contentOperations.profiles.get(mode,account.id)}))};
    };
    let automationDraft = latestAutomationDraft(snapshot.chat);
    const contentDrafts = {project:latestContentCard(snapshot.chat,'project'),campaign:latestContentCard(snapshot.chat,'campaign')};
    const resource=async(kind,targetId,refresh=false)=>{
      validId(targetId);
      let result;
      if(kind==='image')result=refresh?await imageJobs.refresh(targetId,mode):imageJobs.get(targetId,mode);
      else if(kind==='video'){
        let row=getGeneration.get(targetId);
        generationView(row,mode);
        if(refresh&&mode==='live'&&row.source_id)row=await liveJobs.refreshVideo(row);
        result=generationView(row,mode);
      } else {
        const row=getPublication.get(targetId);
        if(!row||row.mode!==mode)fail(404,'未找到当前模式中的发布任务。');
        if(refresh&&mode==='live'&&row.source_id){
          // The existing scheduler queries confirmed publishing jobs. This tool never resubmits them.
          result=publicationView(row);
        }else result=publicationView(row);
      }
      const lineage=database.prepare('SELECT source FROM agent_lineage WHERE mode=? AND id=?').get(mode,targetId);
      return {...result,...(lineage?.source?{source:JSON.parse(lineage.source)}:{})};
    };
    const result=await runConversationAgent({conversation:snapshot,message,fileIds,mode,zone,memory:recent[0]?.memory||'',
      recentActions:recent.flatMap(turn=>(turn.observations||[]).map(step=>({tool:step.tool,ok:step.ok,error:step.error,target:step.result?.target,status:step.result?.status,credits:step.result?.credits})))}, {
      plan:body.command||mode==='mock'?mockAgentPlanner(message,body.command):state=>planAgent(configuration('ai'),state),
      uuid:randomUUID,
      models:kind=>mode==='mock'?(kind==='image'?imageModels:models):kind==='image'?liveImageModels():liveModels(),
      task:resource,
      list:kind=>kind==='image'?imageJobs.list(mode):kind==='video'?database.prepare('SELECT * FROM generation WHERE mode=? ORDER BY created DESC').all(mode).map(row=>generationView(row,mode)):database.prepare('SELECT * FROM publication WHERE mode=? ORDER BY created DESC').all(mode).map(publicationView),
      file:async fileId=>{const file=await getUpload(fileId);return {id:file.id,name:file.name,size:file.size,type:mediaTypes[extname(file.name).toLowerCase()]?.[0]||'document'};},
      accounts:accountQuery,
      accountTags:async()=>accountTags.snapshot(tagScope(mode)).tags,
      automationDraft: () => automationDraft,
      automation: async (tool, args) => {
        const result = await automationAgentCard(mode, tool, args, automationDraft, zone);
        if (result.card.kind === 'draft') automationDraft = result.card;
        return result;
      },
      contentDrafts: () => contentDrafts,
      recordings: (tool, args, prior, attachment) => recordingAgentCard(mode, tool, args, prior, attachment),
      reviewedRecording: reference => recordingJobs.approved(mode, recordingReference(reference), true),
      operations: async (tool,args) => {
        const result=await contentAgentCard(mode,tool,args,contentDrafts,zone,snapshot.chat,fileIds);
        if(['draft','action','intake'].includes(result.card.kind))contentDrafts[result.card.entity]=result.card;
        return result;
      },
      quote:(kind,parameters)=>kind==='image'?imageJobs.quote(parameters,mode):estimate(parameters,mode),
      outputUrl:url=>mode==='mock'?new URL(url,'https://demo.invalid/').href:url
    });
    database.exec('BEGIN IMMEDIATE');
    try{
      for(const changedId of result.changedIds){
        if(getGeneration.get(changedId)||getPublication.get(changedId)||database.prepare('SELECT id FROM image_generation WHERE id=?').get(changedId))fail(409,'该草稿已在其他页面确认，请先刷新当前对话。');
        const draft=result.drafts.find(item=>item.id===changedId);
        if(!draft.generationId&&!draft.recording&&draft.credits==null){database.prepare('DELETE FROM image_quote WHERE id=?').run(changedId);database.prepare('DELETE FROM video_quote WHERE id=?').run(changedId);}
        database.prepare('INSERT OR REPLACE INTO agent_lineage VALUES(?,?,?,?,?)').run(mode,changedId,conversationId,draft.source?JSON.stringify(draft.source):null,Date.now());
      }
      const committed=new Map();
      for(const draft of result.drafts){
        if(getGeneration.get(draft.id)?.mode===mode)committed.set(draft.id,'result');
        else if(getPublication.get(draft.id)?.mode===mode)committed.set(draft.id,'confirmed');
        else if(database.prepare('SELECT mode FROM image_generation WHERE id=?').get(draft.id)?.mode===mode)committed.set(draft.id,'image-result');
      }
      saveConversation(mode,conversationId,{revision:snapshot.revision,chat:result.chat.map(entry=>committed.has(entry.id)&&['generation','image-generation','publication'].includes(entry.type)?{...entry,type:committed.get(entry.id)}:entry),drafts:result.drafts.filter(draft=>!committed.has(draft.id))});
      const observations=result.observations.map(step=>({tool:step.tool,ok:step.ok,error:step.error,result:step.result?{
        target:step.result.target,id:step.result.id,status:step.result.status,credits:step.result.credits,total:step.result.total,
        model:step.result.parameters?.model,n:step.result.parameters?.n,requiresConfirmation:step.result.requiresConfirmation,
        adjustments:step.result.adjustments,quoteError:step.result.quoteError
      }:undefined}));
      const replayUpdates={...result.updates};
      for(const group of ['images','generations','publications'])replayUpdates[group]=(result.updates[group]||[]).map(item=>({id:item.id}));
      database.prepare('INSERT INTO agent_turn VALUES(?,?,?,?,?,?)').run(id,mode,conversationId,fingerprint,JSON.stringify({memory:result.memory,observations,notes:result.notes,updates:replayUpdates}),Date.now());
      database.exec('COMMIT');
    }catch(error){database.exec('ROLLBACK');throw error;}
    return {protocol:agentProtocol,conversation:readConversation(),updates:result.updates,turnId:id};
  };
  const promise=work();agentTurns.set(id,{fingerprint,promise});
  try{return await promise;}finally{agentTurns.delete(id);}
}

async function estimate(body, mode) {
  if (mode === 'mock') return { parameters: generationParameters(body, models, false), credits: mockCredits(body) };
  const id = validId(body.id);
  if (getGeneration.get(id)) fail(409, '该草稿已有生成任务，请查看视频生成任务。');
  const connection = configuration('video');
  const catalog = await liveModels(connection);
  if (!catalog.length) fail(422, '当前应用没有可用的视频模型，请在 Smart BIAI 开通视频模型。');
  const parameters = generationParameters(body, catalog, true);
  const model = catalog.find(item => item.id === parameters.model);
  const payload = { prompt: parameters.prompt, model: parameters.model, aspect_ratio: parameters.ratio, resolution: parameters.resolution, duration: parameters.duration };
  if (model.audio) payload.generate_audio = parameters.audio;
  if (model.lastFrame) payload.return_last_frame = true;
  const files = [];
  for (const id of parameters.fileIds) {
    const file = await getUpload(id);
    files.push(/\.avif$/i.test(file.name) ? await avifReference(file, true) : file);
  }
  const references = [...parameters.references, ...await attachmentReferences(files)];
  validateVideoReferences(references, model, parameters.ratio);
  if (references.length) payload.references = references;
  const credits = await videoClient(connection).quote(payload);
  if (credits < 1 || credits > 2_000_000_000) fail(422, '本次报价无法建立明确的费用上限，请调整生成参数。');
  const now = Date.now();
  database.prepare('DELETE FROM video_quote WHERE expires <= ?').run(now);
  database.prepare('INSERT OR REPLACE INTO video_quote (id, scope, parameters, payload, credits, expires) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, connection.scope, JSON.stringify(parameters), JSON.stringify(payload), credits, now + 5 * 60_000);
  return { parameters, credits };
}

function createGeneration(body, mode) {
  const id = validId(body.id);
  const live = mode === 'live';
  const existing = getGeneration.get(id);
  if (existing && existing.mode !== mode) fail(409, '该编号属于另一种运行模式。');
  const now = Date.now();
  if (live) {
    const connection = configuration('video');
    const estimate = existing || database.prepare('SELECT * FROM video_quote WHERE id = ? AND expires > ?').get(id, now);
    if (!estimate || estimate.scope !== connection.scope || estimate.credits !== body.credits) fail(409, '请重新获取并确认视频报价。');
    const prior = JSON.parse(estimate.parameters);
    if (typeof body.prompt !== 'string' || prior.prompt !== body.prompt.trim() || prior.model !== body.model || prior.ratio !== body.ratio || prior.resolution !== body.resolution ||
        prior.duration !== body.duration || prior.audio !== body.audio || JSON.stringify(prior.references) !== JSON.stringify(body.references ?? []) ||
        JSON.stringify(prior.fileIds ?? []) !== JSON.stringify(body.fileIds ?? [])) {
      fail(409, '生成参数已修改，请重新获取报价。');
    }
    if (!existing) database.prepare(`INSERT INTO generation (id, parameters, credits, created, mode, scope, state, payload)
      VALUES (?, ?, ?, ?, 'live', ?, 'queued', ?)`).run(id, estimate.parameters, estimate.credits, now, estimate.scope,
      JSON.stringify({ ...JSON.parse(estimate.payload), request_id: id, max_credits: estimate.credits }));
  } else {
    const parameters = JSON.stringify(generationParameters(body, models, false));
    const credits = mockCredits(body);
    if (credits !== body.credits) fail(409, '报价已变化，请重新确认。');
    if (existing && existing.parameters !== parameters) fail(409, '该任务编号已用于另一份生成草稿。');
    if (!existing) database.prepare('INSERT INTO generation (id, parameters, credits, created) VALUES (?, ?, ?, ?)')
      .run(id, parameters, credits, now);
  }
  return generationView(getGeneration.get(id), mode);
}

const automation = createAutomation(database, {
  usage:campaignUsage.record,
  campaignBudget:(mode,id)=>contentOperations.campaignBudget(mode,id),
  positioning:(mode,id)=>contentOperations.profiles.get(mode,id),
  connection: (mode, kind) => {
    if (mode === 'mock') return 'mock';
    const social = configuration('social');
    if (kind && kind !== 'ai') {
      if (!social.ready) fail(422, '请先配置社媒连接。');
      recordingStorage();
      return [kind, social.scope];
    }
    const video = configuration('video');
    if (!video.ready || !social.ready) fail(422, '请先配置视频生成和社媒连接。');
    return [video.scope, social.scope];
  },
  parameters: async (video, mode) => {
    if (!video || typeof video !== 'object' || Array.isArray(video)) fail(400, '请填写视频生成参数。');
    const { model, prompt, ratio, resolution, duration, audio, fileIds } = video;
    const catalog=mode === 'mock' ? models : await liveModels();
    // Validate the model configuration and stable attachment IDs; actual signed links are created at execution.
    return videoParameters({ model, prompt, ratio, resolution, duration, audio, ...(fileIds?{fileIds}:{}) }, catalog, mode === 'live'||Boolean(fileIds));
  },
  account: async (mode, id) => {
    const account = mode === 'mock' ? accounts.find(item => item.id === id && item.authStatus === 20)
      : (await socialClient(configuration('social')).accounts({ id })).accounts.find(item => item.id === id && item.canPublish);
    if (!account) fail(422, '目标账号当前无法发布，请检查授权和服务有效期。');
    return account;
  },
  video: (id, mode) => {
    const row = getGeneration.get(id);
    return row?.mode === mode ? generationView(row, mode) : null;
  },
  publication: (id, mode) => {
    const row = getPublication.get(id);
    return row?.mode === mode ? publicationView(row) : null;
  },
  reviewPublication: (id, mode, { action, planned, title, description, note, ...copyOptions }) => {
    const row = getPublication.get(id);
    if (!row || row.mode !== mode) fail(409, '排期已更新，请刷新后重试。');
    if(action==='supersede'){
      const changed=database.prepare("UPDATE publication SET status='superseded',updated=? WHERE id=? AND status IN ('scheduled','awaiting_review') AND payload IS NULL AND source_id IS NULL AND submitted IS NULL")
        .run(Date.now(),id);
      if(!changed.changes)fail(409,'排期已经开始提交，当前无法修改。');
      return;
    }
    if(row.status!=='awaiting_review')fail(409,'排期已更新，请刷新后重试。');
    if (action === 'approve') {
      const platform = row.account_snapshot ? JSON.parse(row.account_snapshot).platform : accounts.find(account => account.id === row.account)?.platform;
      const distribution=row.distribution_options?distributionFields({...JSON.parse(row.distribution_options),...copyOptions}):null;
      validateDistributionCover(distribution,mode);
      const copy=platformCopy(platform,{title,description,topics:distribution?.topics});
      database.prepare("UPDATE publication SET status='scheduled',planned=?,title=?,description=?,distribution_options=?,updated=? WHERE id=?")
        .run(planned,copy.title,copy.description,distribution?JSON.stringify(distribution):null,Date.now(),id);
    } else {
      database.prepare('UPDATE publication SET status=?,review_note=?,updated=? WHERE id=?')
        .run(action === 'reject' ? 'rejected' : 'canceled',note||null,Date.now(),id);
    }
  },
  quote: estimate, generate: createGeneration, publish: createPublication,
  resolveContent:(mode,body)=>contentOperations.resolveContent(mode,body),
  verifyContent:(mode,content)=>{const scope=mode==='mock'?'mock':configuration('ai').scope;if(!scope||scope!==content.aiScope)fail(409,'对话 AI 连接已变化，请重新保存规则。');},
  compose:(mode,input)=>contentOperations.compose(mode,input),
  campaignMedia,
  checkRecording:(mode,reference,id,approvalRequired)=>{
    recordingJobs.completed(mode,reference,id);
    if(approvalRequired)recordingJobs.approved(mode,reference);
  },
  selectRecording:campaignApprovedAsset,
  composeCopy:(mode,{rule,account,fixedTopics,recommendTopics,captionLimit})=>{
    const {project,target,theme,idea,language,brief}=rule.content;
    const clip=rule.media?.reference ? recordingJobs.report(mode,rule.media.reference.batchId,rule.media.reference.purpose,rule.media.reference.revision) : null;
    if(mode==='mock')return {title:`${theme.slice(0,44)} · ${account.name.slice(0,18)}`,
      description:[clip?.title||theme,account.platform,target?.positioning?.audience].filter(Boolean).join(' · '),
      topics:recommendTopics?[theme.normalize('NFKC').replace(/[^\p{L}\p{N}\p{M}_]/gu,'').slice(0,18)].filter(Boolean):[]};
    return composeCampaignCopy(configuration('ai'),{
      project:{name:project.name,facts:project.facts,brand:project.brand,cta:project.cta,constraints:project.constraints,productVersion:project.productVersion,industryDetails:project.industryDetails},
      theme,idea,brief,language,account:target??{name:account.name,platform:account.platform,country:account.country},
      fixedTopics,recommendTopics,captionLimit,manualCopy:rule.content.copy,
      clip:clip ? {title:clip.title,narration:clip.shots.map(shot=>shot.text)} : rule.video?.prompt
    },usage=>campaignUsage.record(mode,'copyModel',rule.content,usage));
  }
});

const contentOperations=createContentOperations(database,{
  automation,
  usage:campaignUsage,
  cover:validateDistributionCover,
  applyIntake:(mode,body,current)=>projectIntake.apply(mode,body,current),
  accountScope:tagScope,
  asset:campaignApprovedAsset,
  models:mode=>mode==='mock'?models:liveModels(),
  account:async (mode,id)=>{
    const account=(await queryAccounts(mode,{id})).accounts.find(item=>item.id===id&&item.authStatus===20&&item.canPublish!==false);
    if(!account)fail(422,'目标账号当前无法发布，请检查授权。');return account;
  },
  file:async id=>{const file=await getUpload(id);const type=mediaTypes[extname(file.name).toLowerCase()]?.[0];if(!type)fail(400,'请使用支持的图片、视频或音频参考素材。');return {id:file.id,name:file.name,type};},
  aiScope:mode=>{if(mode==='mock')return 'mock';const config=configuration('ai');if(!config.ready)fail(422,'请在连接设置配置对话 AI，才能执行动态创作。');return config.scope;},
  suggest:async(mode,context)=>{
    if(mode==='live')return suggestContentPlan(configuration('ai'),context);
    const angles=['受众需求','使用场景','产品细节','功能展示','常见问题','操作流程','日常体验','品牌风格','购买决策','维护与使用建议'];
    const formats=['故事短片','情景演示','镜头特写'];
    return Array.from({length:context.count},(_,i)=>({theme:`${angles[i%angles.length]} · ${formats[Math.floor(i/angles.length)]}`,idea:`围绕「${context.project.name}」已提供的资料，采用${formats[Math.floor(i/angles.length)]}表现${angles[i%angles.length]}；结合推广目标 ${context.goal.slice(0,120)}，不增加未核实的产品信息。`}));
  },
  compose:async(mode,context,onUsage)=>{
    if(mode==='live')return composeContent(configuration('ai'),context,onUsage);
    const date=new Date(context.scheduledAt).toISOString();
    const theme=context.theme||`第 ${context.history.length+1} 次动态创作`;
    return {prompt:`${theme}：${context.idea||context.direction}\n项目：${context.project.name}；依据资料 ${context.project.facts.slice(0,1500)}，结合参考素材，以 ${context.video.duration} 秒、${context.video.ratio} 展示不同场景。面向 ${context.account.country||context.account.platform}，本次创意时间 ${date}，账号 ${context.account.id}。`,title:`${context.project.name.slice(0,45)} · ${theme.slice(0,40)}`,description:`模拟创作：${context.goal.slice(0,300)}`,summary:`${theme} · ${context.account.platform}`};
  }
});

const projectIntake=createProjectIntake(database,{file:getUpload,project:contentOperations.project,
  summarize:context=>summarizeProjectSources(configuration('ai'),context)});

function recordingNarration(mode) {
  if (mode !== 'live' || process.env.BIAI_RECORDING_VOICE === 'off') return null;
  const connection = configuration('tts');
  if (!connection.ready) return null;
  const env = currentEnv();
  const rate = env('BIAI_RECORDING_TTS_SPEECH_RATE');
  return { key: connection.key, scope: connection.scope, speaker: env('BIAI_RECORDING_TTS_SPEAKER') || undefined, speechRate: rate ? Number(rate) : 0 };
}

const recordingJobs = createRecordingJobs(database, { directory, file: getUpload, project: contentOperations.project,
  narration: recordingNarration, voices: recordingVoices,usage:campaignUsage.record,
  analyze: (file, folder, { mode, goals, project, language, workflow,usage,onProgress }) => {
    const env = currentEnv();
    const cloud = mode === 'live' && env('BIAI_RECORDING_ANALYSIS_PROVIDER') === 'cloud';
    const localPort = Number(env('BIAI_RECORDING_LOCAL_PORT'));
    const ai = cloud ? configuration('ai') : null;
    const model = cloud ? env('BIAI_RECORDING_VISION_MODEL') : '';
    const key = model ? env('BIAI_RECORDING_VISION_API_KEY') || (ai?.provider === 'doubao' ? ai.key : '') || env('ARK_API_KEY', 'DOUBAO_API_KEY', 'doubao_api_key') : '';
    const vision = model && key ? { provider: 'doubao', model, key } : null;
    const local = !cloud && Number.isInteger(localPort) && localPort > 0 && localPort <= 65535;
    const localModel = env('BIAI_RECORDING_LOCAL_MODEL') || 'recording';
    const recordModel=detail=>usage?.('analysisModel',detail);
    const callLocal=async callback=>{
      const started=Date.now();let status='failed';
      try{const value=await callback();status='completed';return value;}
      finally{recordModel({provider:'local',model:localModel,status,seconds:(Date.now()-started)/1000});}
    };
    return analyzeRecording(file, folder, {
      workflow, goals, project, language, onProgress, includeFrames: Boolean(vision), whisper: env('BIAI_RECORDING_WHISPER'), whisperModel: env('BIAI_RECORDING_WHISPER_MODEL'),
      onTranscribe:detail=>usage?.('transcription',detail),
      plan: local ? evidence => callLocal(()=>planRecordingLocally(localPort, localModel, evidence)) :
        vision || ai?.ready ? (evidence, frames) => planRecording(vision || ai, evidence, frames,recordModel) : undefined,
      planDrafts: local ? input => callLocal(()=>planDraftsLocally(localPort, localModel, input)) :
        vision || ai?.ready ? (input, frames) => planRecordingDrafts(vision || ai, recordingDraftInstructions, input, frames,recordModel) : undefined
    });
  }
});

async function campaignAsset(mode, reference) {
  const {batchId,purpose,revision}=reference;
  const report=recordingJobs.report(mode,batchId,purpose,revision);
  const artifact=await recordingJobs.artifact(mode,batchId,purpose,revision);
  const hash=createHash('sha256');
  for await(const chunk of createReadStream(artifact.path))hash.update(chunk);
  const sources=new Map(report.sources?.map(item=>[item.fileId,item.sha256||item.fileId]));
  const ranges=report.shots.flatMap(shot=>(shot.retained??[[shot.start,shot.end]])
    .map(([start,end])=>({start,end,...(shot.sourceId?{sourceHash:sources.get(shot.sourceId)}:{})})));
  return {reference,identity:hash.digest('hex'),format:report.format,duration:report.duration,language:report.language,
    ...(report.sources?{}:{sourceHash:report.source.sha256||report.source.fileId}),ranges};
}

function campaignApprovedAsset(mode,projectId,input) {
  const reference=recordingReference(input);
  recordingJobs.completed(mode,reference,projectId);
  recordingJobs.approved(mode,reference);
  return campaignAsset(mode,reference);
}

async function campaignMedia(mode, content) {
  const {production,project,theme,idea,brief}=content;
  if(production.kind==='existing')return {media:await campaignApprovedAsset(mode,project.id,production.asset)};
  let batch;
  try{batch=recordingJobs.get(mode,production.id);}catch(error){if(error.status!==404)throw error;}
  if(!batch){
    const {focus,audience,guidance}=production.accounts[0].positioning;
    const language=production.language.toLowerCase();
    const supported=language==='auto'?'auto':language.startsWith('zh')?'zh-CN':language.startsWith('en')?'en':null;
    if(!supported)return {issue:'从源视频自动制作目前支持中文或英文旁白，请更换语言或选择对应语言的已有成片。'};
    const title=theme.replace(/[|\r\n]+/gu,' ').slice(0,58);
    const detail=[focus,audience,idea,guidance,brief].filter(Boolean).join('，').replace(/[|\r\n]+/gu,' ');
    const goals=`${title} | ${detail}`.slice(0,140);
    await recordingJobs.create(mode,{id:production.id,fileId:production.fileId,projectId:project.id,goals,language:supported},{projectSnapshot:project});
    return {};
  }
  if(batch.stage==='failed')return {issue:batch.analysisError||'源视频分析失败，请检查原片。'};
  if(batch.stage!=='ready'||batch.clips.some(clip=>['queued','working'].includes(clip.status)))return {};
  const completed=batch.clips.filter(clip=>clip.status==='completed').sort((a,b)=>(
    (b.history[0]?.created??0)-(a.history[0]?.created??0)
  ))[0];
  if(completed){
    const media=await campaignAsset(mode,{batchId:batch.id,purpose:completed.purpose,revision:completed.revision});
    return media.format===production.format?{media}:{issue:'成片画幅与推广计划不一致，请调整草稿后重新制作。'};
  }
  const clip=batch.clips.find(item=>item.draftReady);
  if(!clip)return {issue:batch.analysisError||'未找到可用成片，请在素材成片中补充选段和旁白。'};
  const draft=recordingJobs.edit(mode,batch.id,clip.purpose);
  const selected=draft.format===production.format?clip:recordingJobs.saveDraft(mode,batch.id,clip.purpose,
    {...draft,format:production.format}).clips.find(item=>item.purpose===clip.purpose);
  recordingJobs.confirm(mode,batch.id,[{purpose:clip.purpose,revision:selected.draftRevision}]);
  return {};
}

async function recordingAgentCard(mode, tool, args, prior, attachment) {
  if (tool === 'list_recordings') {
    const projectId = validId(args.projectId);
    const batches = recordingJobs.list(mode, projectId).slice(0, 8).map(batch => ({ id: batch.id, fileName: batch.fileName, stage: batch.stage,
      clips: batch.clips.map(clip => ({ purpose:clip.purpose,title: clip.title, status: clip.status,
        revision:clip.revision,format:clip.format,review:clip.review?.status,
        approvedVersions:clip.history.filter(version=>version.review?.status==='approved').map(version=>version.revision) })) }));
    return { text: batches.length ? `找到了 ${batches.length} 个素材成片批次。` : '该项目还没有素材成片批次。', card: { kind: 'list', projectId, batches } };
  }
  const previous = args.newDraft === true ? null : prior;
  const sourceBatchId = args.sourceBatchId ? validId(args.sourceBatchId) : attachment ? null : previous?.sourceBatchId;
  const sourceBatch = sourceBatchId ? recordingJobs.get(mode, sourceBatchId) : null;
  const projectId = args.projectId ? validId(args.projectId) : sourceBatch?.projectId ?? previous?.projectId;
  const project = projectId ? contentOperations.project(mode, projectId) : null;
  if (sourceBatch && sourceBatch.projectId !== projectId) fail(409, '请选择原片所属的项目，或在当前对话上传源视频。');
  const sources = sourceBatch ? sourceBatch.sources : attachment ? [attachment].flat() :
    await Promise.all((previous?.fileIds ?? (previous?.fileId ? [previous.fileId] : [])).map(getUpload));
  const [source] = sources;
  if (sources.some(item=>!/\.(mp4|mov)$/i.test(item.name))) fail(422, '源视频支持 MP4 或 MOV，请更换附件。');
  const language = args.language ?? previous?.language ?? 'auto';
  if (!['auto', 'zh-CN', 'en'].includes(language)) fail(422, '请选择跟随原片、简体中文或英语旁白。');
  const goals = args.goals === undefined ? previous?.goals ?? '' : validateText(args.goals, 600, '成片用途', false);
  const missing = [!project && '已保存的项目', !source && '一段源视频'].filter(Boolean);
  return { text: missing.length ? `请继续补充${missing.join('和')}。` : '已选好源视频。确认后开始分析并准备成片草稿。', card: {
    kind: 'draft', id: randomUUID(), projectId, projectName: project?.name, fileId: source?.id,
    ...(sources.length > 1 ? {fileIds: sources.map(item => item.id)} : {}),
    fileName: sources.length > 1 ? `${source.name} 等 ${sources.length} 段原片` : source?.name,
    sourceBatchId, language, goals, missing, ready: !missing.length
  } };
}

function latestAutomationDraft(chat) {
  const last = chat.findLast(entry => ['draft', 'saved'].includes(entry.automation?.kind))?.automation;
  return last?.kind === 'draft' ? last : null;
}

function latestContentCard(chat,entity) {
  const last=chat.findLast(entry=>entry.operations?.entity===entity&&['draft','action','intake','saved'].includes(entry.operations.kind))?.operations;
  return last?.kind==='saved'?null:last||null;
}

async function projectIntakeCard(mode,args,previous,chat,currentFiles) {
  const {action,projectId}=args;
  if(!['create','append','rework'].includes(action))fail(400,'请选择导入、补充或重新整理。');
  const project=action==='create'?null:contentOperations.project(mode,validId(projectId));
  const prior=args.newDraft!==true&&previous?.kind==='intake'&&previous.action===action&&previous.projectId===project?.id?previous:null;
  if(prior&&project&&prior.sourceRevision!==project.revision)fail(409,'项目资料已有更新，请重新发起整理。');
  const attachments=new Set(chat.flatMap(entry=>(entry.files||[]).map(file=>file.id)));
  if(args.sources!==undefined&&!Array.isArray(args.sources))fail(400,'请检查资料来源。');
  if(args.sourceIds!==undefined&&(!Array.isArray(args.sourceIds)||action!=='rework'))fail(400,'仅重新整理时可选择已有来源。');
  const supplied=args.sources??[];
  for(const source of supplied)if(source?.kind==='document'&&!attachments.has(source.fileId))fail(400,'请先将这份文档上传到当前对话。');
  const saved=project?.intake?.sources||[];
  if(args.sourceIds?.some(id=>!saved.some(source=>source.id===id)))fail(400,'请从该项目的资料来源中选择。');
  const stored=action==='rework'?saved.filter(source=>args.sourceIds?args.sourceIds.includes(source.id):true):[];
  const documents=[];
  if(action!=='rework'&&!supplied.length){
    for(const id of currentFiles){
      const file=await getUpload(id);
      if(projectDocumentTypes.has(extname(file.name).toLowerCase()))documents.push({kind:'document',fileId:id});
    }
  }
  const additions=[...supplied,...documents];
  const inherit=prior&&args.sourceIds===undefined?prior.request.sources:stored;
  const sources=Array.from(new Map([...inherit,...additions].map(source=>{
    const value={kind:source?.kind,
      ...(source?.kind==='document'?{fileId:source.fileId}:source?.kind==='url'?{url:source.url}:{notes:source?.notes})};
    return [JSON.stringify(value),value];
  })).values());
  const industry=args.industry??prior?.request.industry??project?.intake?.industry??'';
  if(industry&&!projectTemplates.some(template=>template.id===industry))fail(400,'请从可用行业模板中选择。');
  const request={id:project?.id,revision:project?.revision,industry,sources,preserveSources:Boolean(project)};
  const cached=prior?.intakeId&&Date.now()-prior.preparedAt<600_000&&JSON.stringify(prior.request)===JSON.stringify(request)?prior:null;
  const preview=cached?{id:cached.intakeId,fields:cached.fields,sources:cached.sources,industryLabel:cached.industryLabel,warnings:cached.warnings}:
    sources.length?await projectIntake.analyze(mode,request):null;
  const name=args.name===undefined?prior?.name??project?.name:validateText(args.name,80,'项目名称');
  const fields=preview?.fields.map(item=>{
    const before=project?.[item.key]??project?.intake?.fields.find(field=>field.key===item.key)?.value;
    const value=item.key==='name'&&name?name:item.value;
    const selected=item.key==='name'&&Boolean(name)||item.status==='found'&&(action!=='append'||!before||before===value);
    const {key,label,core,max,evidence,status,alternatives}=item;
    return {key,label,core,max,evidence,status,alternatives,value,before,selected};
  })||[];
  const missing=preview?[]:['文档、公开链接或文字资料'];
  if(preview&&!fields.find(field=>field.key==='name')?.value)missing.push('项目名称');
  return {text:preview?'已整理资料。请核对原文、待补项和有冲突的内容，选择要保存的项目资料。':'请提供要整理的资料。',
    card:{kind:'intake',entity:'project',action,id:project?.id??prior?.id??randomUUID(),projectId:project?.id,version:randomUUID(),
      request,name,sourceRevision:project?.revision,intakeId:preview?.id,preparedAt:cached?.preparedAt??Date.now(),fields,industryLabel:preview?.industryLabel,
      sources:preview?.sources.map(({id,name,kind,error,limited})=>({id,name,kind,error,limited})),warnings:preview?.warnings,
      missing,ready:Boolean(preview)}};
}

async function contentAgentCard(mode,tool,args,drafts,zone,chat,currentFiles=[]) {
  const isProject=['list_projects','prepare_project','prepare_project_intake'].includes(tool),entity=isProject?'project':'campaign';
  const operationName=isProject?'项目':'推广计划';
  const read=isProject?contentOperations.project:contentOperations.campaign;
  if(tool==='prepare_project_intake')return projectIntakeCard(mode,args,drafts.project,chat,currentFiles);
  if(tool==='list_projects'||tool==='list_campaigns') {
    const id=isProject?args.projectId:args.campaignId;
    const keyword=validateText(args.keyword??'',80,'名称',false).toLowerCase();
    const list=id?[read(mode,validId(id))]:(isProject?contentOperations.projects(mode):contentOperations.campaigns(mode));
    const filtered=list.filter(item=>!keyword||item.name.toLowerCase().includes(keyword));
    const rows=filtered.slice(0,20);
    const executionView=!isProject&&(Boolean(id)||args.period!=null||Boolean(args.status||args.accountId||args.usage));
    const runMatches=run=>(args.period==null||run.day===args.period)&&(!args.accountId||run.accountId===args.accountId)&&
      (!args.status||(args.status==='recoverable'?Boolean(run.recoverGeneration):run.status===args.status));
    const details=executionView&&!id?rows.map(item=>read(mode,item.id)):rows;
    const items=details.map(item=>isProject?{id:item.id,name:item.name,revision:item.revision,...(id?{facts:item.facts,sellingPoints:item.sellingPoints,audience:item.audience,brand:item.brand,constraints:item.constraints,files:item.files,recordings:item.recordings,productVersion:item.productVersion,cta:item.cta,featureStatus:item.featureStatus}:{}),fileCount:item.fileIds?.length||0}:
      {id:item.id,name:item.name,revision:item.revision,projectId:item.projectId,projectName:item.projectName,state:item.state,remaining:item.remaining,totalSlots:item.totalSlots,reservedCredits:item.reservedCredits,maxCredits:item.maxCredits,totalCredits:item.totalCredits,
        ...(id?{goal:item.goal,direction:item.direction,entries:item.entries,accountIds:item.accountIds,policy:item.policy,frequency:item.frequency,startsAt:item.startsAt,publishAt:item.publishAt,zone:item.zone,video:item.video,
          production:item.production,topicSettings:item.topicSettings,projectRevision:item.projectRevision,latestProjectRevision:item.latestProjectRevision,
          refreshableDays:[...new Set(item.rules.filter(rule=>rule.refreshable&&item.rules.filter(other=>other.day===rule.day).every(other=>other.refreshable)).map(rule=>rule.day))]}:{}),
        ...(args.usage&&item.usage?{usage:{totals:item.usage.totals,periods:args.period?{[args.period]:item.usage.periods[args.period]??{}}:{}}}:{}),
        ...(executionView?{runs:item.runs.filter(runMatches).slice(-15)
          .map(({id,ruleId,status,theme,scheduledAt,publishAt,accountId,error,day,recoverGeneration,budgetFailure,retryable,reviewable,canReplaceMedia})=>
            ({id,ruleId,status,theme,scheduledAt,publishAt,accountId,error,day,recoverGeneration,budgetFailure,retryable,reviewable,canReplaceMedia,link:'#automation/'+ruleId+'/'+id})),
          runCount:item.runs.filter(runMatches).length}: {})});
    if(isProject&&id&&rows[0]?.intake){
      const {industry,industryLabel,sources,fields}=rows[0].intake;
      items[0].intake={industry,industryLabel,sources:sources.map(({id,name,kind,error})=>({id,name,kind,error})),
        fields:fields.map(({key,label,value,status,evidence})=>({key,label,value,status,evidence}))};
    }
    return {text:`找到 ${filtered.length} 个${operationName}。`,card:{kind:'list',entity,items,total:filtered.length}};
  }
  if(tool==='prepare_campaign_action') {
    if(!['enable','pause','budget','refresh'].includes(args.action))fail(400,'请选择计划操作。');
    const plan=contentOperations.campaign(mode,validId(args.campaignId),args.action==='budget'&&args.retryPeriod!=null);
    const previous=drafts.campaign?.kind==='action'&&drafts.campaign.id===plan.id&&drafts.campaign.action===args.action&&args.newDraft!==true?
      drafts.campaign.request:null;
    const card={kind:'action',entity,id:plan.id,version:randomUUID(),revision:plan.revision,name:plan.name,action:args.action,
      slots:plan.totalSlots,remaining:plan.remaining,policy:plan.policy,totalCredits:plan.totalCredits,reservedCredits:plan.reservedCredits,accountIds:plan.accountIds,ready:true};
    if(args.action==='budget'){
      if(args.retryPeriod!=null&&(!Number.isInteger(args.retryPeriod)||args.retryPeriod<1||args.retryPeriod>plan.count||args.runIds!==undefined))fail(400,'请选择一组失败排期或一个完整期次。');
      const eligible=args.retryPeriod==null?null:plan.runs.filter(run=>run.day===args.retryPeriod&&run.recoverGeneration);
      if(eligible&&!eligible.length)fail(409,'所选期次没有可重新制作的失败排期。');
      const request={id:plan.id,revision:plan.revision,maxCredits:args.maxCredits??previous?.maxCredits??plan.maxCredits,totalCredits:args.totalCredits??previous?.totalCredits??plan.totalCredits,
        runIds:eligible?.map(run=>run.id)??args.runIds??previous?.runIds??[],planned:Object.hasOwn(args,'planned')?args.planned:previous?.planned};
      const {token,...preview}=await contentOperations.previewCampaignBudget(mode,request);
      Object.assign(card,{token,preview,request,ready:Boolean(token)});
    }
    if(args.action==='refresh'){
      const assets={...previous?.assets};
      for(const [day,groups] of Object.entries(args.assets||{}))assets[day]={...assets[day],...groups};
      const request={id:plan.id,revision:plan.revision,days:args.days??previous?.days,project:args.project??previous?.project,
        positioning:args.positioning??previous?.positioning,assets,files:{...previous?.files,...args.files}};
      const {token,...preview}=await contentOperations.refreshCampaign(mode,request);
      Object.assign(card,{token,request,preview,ready:preview.ready});
    }
    return {text:card.ready?'请核对推广计划中的变更，确认后执行。':'请先解决预览中列出的问题。',card};
  }
  if(!(isProject?['create','edit']:['create','edit','copy']).includes(args.action))fail(400,'请选择新建、修改或复制。');
  const targetId=isProject?args.projectId:args.campaignId;
  const prior=args.action==='edit'||args.action==='copy'?read(mode,validId(targetId),false):null;
  const ongoing=drafts[entity];
  const editing=args.action==='edit', copying=args.action==='copy';
  const previous=args.newDraft!==true&&ongoing?.kind==='draft'&&ongoing.action===args.action&&(!prior||(copying?ongoing.copiedFrom:ongoing.id)===prior.id)?ongoing:null;
  if(editing&&!isProject&&(prior.enabled||prior.executed))fail(409,'计划已开始。可更新未制作期次、调整预算或复制为下一阶段。');
  const changes={...(args.changes??{})};
  const allFiles = changes.accountDistribution ? new Set(chat.flatMap(entry=>(entry.files||[]).map(file=>file.id))) : null;
  for(const distribution of Object.values(changes.accountDistribution||{})){
    if(distribution?.coverFileId&&!allFiles.has(distribution.coverFileId))fail(400,'请先将封面上传到当前对话。');
  }
  const uploaded=isProject&&(args.attachments||args.recordingAttachments)?await Promise.all(currentFiles.map(getUpload)):[];
  if(isProject&&args.attachments){
    if(!['append','replace','clear'].includes(args.attachments))fail(400,'请选择参考素材操作。');
    const chosen=changes.fileIds??uploaded.filter(file=>mediaTypes[extname(file.name).toLowerCase()]).map(file=>file.id);
    if(args.attachments!=='clear'&&(!Array.isArray(chosen)||!chosen.length))fail(400,'请选一份参考素材。');
    changes.fileIds=args.attachments==='clear'?[]:args.attachments==='replace'?chosen:[...new Set([...(previous?.proposal?.fileIds||prior?.fileIds||[]),...chosen])];
  }
  if(isProject&&args.recordingAttachments){
    if(!['append','replace','clear'].includes(args.recordingAttachments))fail(400,'请选择源视频操作。');
    const chosen=changes.recordingFileIds??uploaded.filter(file=>/\.(mp4|mov)$/i.test(file.name)).map(file=>file.id);
    if(args.recordingAttachments!=='clear'&&(!Array.isArray(chosen)||!chosen.length))fail(400,'请选择一段 MP4 或 MOV 源视频。');
    changes.recordingFileIds=args.recordingAttachments==='clear'?[]:args.recordingAttachments==='replace'?chosen:
      [...new Set([...(previous?.proposal?.recordingFileIds||prior?.recordingFileIds||[]),...chosen])];
  }
  const base=previous?.proposal||(prior&&(isProject?prior:planPatch(prior)))||{};
  if(copying&&!previous){base.name=`${base.name.slice(0,70)} · 下一阶段`;base.startsAt='';}
  const draft=isProject?await contentOperations.projectDraft(mode,changes,base):await contentOperations.planDraft(mode,changes,base,{zone,generate:args.generateSchedule===true,partial:true,periods:args.periodChanges});
  if(isProject)delete draft.proposal.intake;
  if(isProject&&prior){delete draft.proposal.id;delete draft.proposal.revision;}
  if(!isProject&&draft.projectRevision){
    const project=contentOperations.project(mode,draft.proposal.projectId);
    draft.recordings=project.recordings;
    const chosenVersions=new Set(draft.productions.flat().flatMap(group=>group.asset?[JSON.stringify([group.asset.batchId,group.asset.purpose,group.asset.revision])]:[]));
    if(chosenVersions.size){
      const batches=recordingJobs.list(mode,project.id);
      draft.versions=batches.flatMap(batch=>batch.clips.flatMap(clip=>clip.history.filter(version=>version.review?.status==='approved'&&
        chosenVersions.has(JSON.stringify([batch.id,clip.purpose,version.revision])))
        .map(version=>({reference:{batchId:batch.id,purpose:clip.purpose,revision:version.revision},label:`${version.title||clip.title} · 第 ${version.revision} 版`}))));
    }
  }
  const card={kind:'draft',entity,action:args.action,id:(editing?prior.id:previous?.id)||randomUUID(),version:randomUUID(),
    ...(copying?{copiedFrom:prior.id}:{}),sourceRevision:editing?previous?.sourceRevision??prior.revision:undefined,...draft};
  return {text:card.ready?`请检查并确认${operationName}草稿。`:`已记录${operationName}资料，可继续在对话中补充。`,card};
}

async function confirmContentCard(mode,body) {
  const conversationId=validId(body.conversationId),id=validId(body.id),version=validId(body.version),entity=body.entity;
  if(!['project','campaign'].includes(entity))fail(400,'请选择有效草稿。');
  const read=()=>conversationView(database.prepare('SELECT * FROM conversation WHERE mode=? AND id=?').get(mode,conversationId));
  const snapshot=read();
  const get=entity==='project'?contentOperations.project:contentOperations.campaign;
  if(snapshot.chat.some(entry=>entry.operations?.kind==='saved'&&entry.operations.entity===entity&&entry.operations.id===id&&entry.operations.version===version))return {record:get(mode,id),conversation:snapshot};
  const card=latestContentCard(snapshot.chat,entity);
  if(snapshot.revision!==body.revision||card?.id!==id||card.version!==version)fail(409,'草稿已有更新，请查看最新卡片。');
  if(!card.ready)fail(400,'请先补齐草稿信息。');
  const confirmation={recordId:id,check(){if(read().revision!==snapshot.revision)fail(409,'草稿已有更新，请查看最新卡片。');},record(saved){
    const index=snapshot.chat.findLastIndex(entry=>entry.operations?.version===version&&entry.operations?.entity===entity);
    const summary=card.action==='refresh'?'所选未制作期次已更新。':card.action==='budget'?'预算或所选重试排期已更新。':
      card.kind==='action'?'计划状态已更新。':entity==='project'?'项目已保存，可用于推广与创作。':'推广计划已保存，请检查排期并单独确认启用。';
    const chat=[...snapshot.chat];chat[index]={type:'text',text:summary,operations:{kind:'saved',entity,id,version,name:saved.name}};
    saveConversation(mode,conversationId,{revision:snapshot.revision,chat,drafts:snapshot.drafts});
  }};
  const input={...card.proposal,...(card.action==='edit'?{id,revision:card.sourceRevision}:{id:undefined,revision:undefined}),expectedProjectRevision:card.projectRevision,actor:operator(),
    ...(card.proposal?.production?{expectedPositioning:Object.fromEntries(card.accounts.map(account=>[account.id,account.positioning.revision]))}:{})};
  let record;
  if(card.kind==='intake'){
    const values=body.confirmedFields??Object.fromEntries(card.fields.filter(field=>field.selected).map(field=>[field.key,field.value]));
    if(!values||typeof values!=='object'||Array.isArray(values)||Object.keys(values).some(key=>!card.fields.some(field=>field.key===key)))fail(400,'请核对要保存的项目资料。');
    record=await contentOperations.saveProject(mode,{id:card.projectId,revision:card.sourceRevision,intakeId:card.intakeId,confirmedFields:values},confirmation);
  }else if(card.kind==='action'&&card.action==='budget'){
    record=await contentOperations.confirmCampaignBudget(mode,{id,token:card.token,actor:operator()},confirmation);
  }else if(card.kind==='action'&&card.action==='refresh'){
    record=await contentOperations.refreshCampaign(mode,{...card.request,token:card.token,actor:operator()},true,confirmation);
  }else if(card.kind==='action'){
    record=contentOperations.manageCampaign(mode,{id,action:card.action,revision:card.revision},confirmation);
  }else{
    record=entity==='project'?await contentOperations.saveProject(mode,input,confirmation):await contentOperations.saveCampaign(mode,input,confirmation);
  }
  return {record,conversation:read()};
}

async function automationAgentCard(mode, tool, args, currentDraft, zone) {
  if (tool === 'list_automations') {
    const keyword = validateText(args.keyword ?? '', 80, '规则名称', false).toLowerCase();
    const data = automation.list(mode, args.ruleId ? validId(args.ruleId) : '');
    const matching = data.rules.filter(rule => !keyword || rule.name.toLowerCase().includes(keyword));
    const rules=matching.filter(rule=>args.ruleId||!rule.content?.campaignId);
    const ids = new Set(matching.map(rule => rule.id));
    const runs = data.runs.filter(run => ids.has(run.ruleId) && (!args.reviewOnly || run.reviewable));
    return { text: `匹配 ${rules.length} 条规则，最近记录中有 ${runs.length} 次执行。`,
      card: { kind: 'list', rules: rules.slice(0, 12).map(({ id, name, enabled, frequency, policy, nextAt, zone }) => ({ id, name, enabled, frequency, policy, nextAt, zone })),
        runs: runs.slice(0, 12).map(({ id, ruleId, name, status, reviewable, scheduledAt, publishAt, error }) => ({ id, ruleId, name, status, reviewable, scheduledAt, publishAt, error })) } };
  }
  const action = args.action;
  if (!['create', 'edit', 'enable', 'pause', 'run', 'review'].includes(action)) fail(400, '请选择支持的规则操作。');
  if (action === 'review') {
    const run = automation.run(mode, validId(args.runId));
    if (!run.reviewable) fail(409, '该任务当前无需审核。');
    return { text: '这条视频已排期并等待人工审核。打开卡片可预览视频、检查文案并确认发布。', card: { kind: 'review', id: run.ruleId, runId: run.id, name: run.name } };
  }
  const rule = action === 'create' ? null : automation.rule(mode, validId(args.ruleId));
  if (action === 'edit' && rule.enabled) fail(409, '请先暂停规则，再准备修改。');
  if (rule?.content?.campaignId && action !== 'review') fail(409,'请在推广计划中管理此排期。');
  if (action === 'create') {
    const card = await collectAutomationDraft(args.newDraft === true ? null : currentDraft, args.changes ?? {}, {
      zone, modelCatalog: () => mode === 'mock' ? models : liveModels(),
      findAccount: async id => (await queryAccounts(mode, { id })).accounts[0],findProject: id=>contentOperations.project(mode,id)
    });
    const text = card.ready ? '规则参数已齐全，请检查并确认草稿。'
      : card.issues.length ? '我已保留本轮参数，草稿中列出了需要调整的内容。'
      : '我已记录当前信息，可以继续在对话中补充。';
    return { text, card };
  }
  if (action === 'edit') {
    return { text: '规则修改草稿已准备，请检查参数后保存。', card: {
      kind: action, id: rule.id, name: rule.name, proposal: automationDraftChanges(args.changes ?? {})
    } };
  }
  return { text: '请打开卡片检查规则，确认后执行此操作。', card: { kind: 'action', action, id: rule.id, name: rule.name } };
}

async function confirmAutomationDraft(mode, body) {
  const conversationId = validId(body.conversationId), id = validId(body.id), version = validId(body.version);
  const read = () => conversationView(database.prepare('SELECT * FROM conversation WHERE mode=? AND id=?').get(mode, conversationId));
  const snapshot = read();
  if (snapshot.chat.some(entry => entry.automation?.kind === 'saved' && entry.automation.id === id && entry.automation.version === version)) {
    return { rule: automation.rule(mode, id), conversation: snapshot };
  }
  const draft = latestAutomationDraft(snapshot.chat);
  if (snapshot.revision !== body.revision || draft?.id !== id || draft.version !== version) fail(409, '任务草稿已有更新，请查看最新卡片。');
  if (!draft.ready) fail(400, '请先在对话中补齐任务参数。');
  const rule = await automation.save(mode, { ...draft.proposal, id: undefined, revision: undefined }, {
    ruleId: id,
    check() {
      if (read().revision !== snapshot.revision) fail(409, '任务草稿已有更新，请查看最新卡片。');
      if (wallTime(draft.proposal.startsAt, draft.proposal.zone) <= Date.now()) fail(400, '首次生成时间已过，请在对话中更新后确认。');
    },
    record(saved) {
      const index = snapshot.chat.findLastIndex(entry => entry.automation?.kind === 'draft' && entry.automation.version === version);
      const chat = [...snapshot.chat];
      chat[index] = { type: 'text', text: '规则已保存。可前往自动化任务确认启用。', automation: { kind: 'saved', id, version, name: saved.name } };
      saveConversation(mode, conversationId, { revision: snapshot.revision, chat, drafts: snapshot.drafts });
    }
  });
  return { rule, conversation: read() };
}

function conversationView(row) {
  if (!row) fail(404, '找不到这段对话。');
  const { content, ...summary } = row;
  return { ...summary, ...JSON.parse(content) };
}

function validateAttachedFiles(files) {
  if (files === undefined) return;
  if (!Array.isArray(files) || files.length > 9 || files.some(file => typeof file?.name !== 'string')) fail(400, '无法保存文件附件。');
  for (const file of files) validId(file.id);
}

function saveConversation(mode, id, body) {
  const { revision, chat, drafts } = body;
  if (!Number.isSafeInteger(revision) || revision < 0 || !Array.isArray(chat) || !chat.length || !Array.isArray(drafts)) {
    fail(400, '对话内容有误，无法保存。');
  }
  for (const entry of chat) {
    if (!entry || !['user', 'text', 'generation', 'result', 'image-generation', 'image-result', 'publication', 'confirmed', 'tasks'].includes(entry.type)) fail(400, '无法保存这条对话消息。');
    if (['generation', 'result', 'image-generation', 'image-result', 'publication', 'confirmed'].includes(entry.type)) validId(entry.id);
    if (entry.type === 'tasks' && (!Array.isArray(entry.ids) || entry.ids.some(taskId => typeof taskId !== 'string'))) fail(400, '无法保存任务卡片。');
    if (entry.accounts !== undefined && (!Array.isArray(entry.accounts) || entry.accounts.some(account => !account || typeof account.id !== 'string'))) fail(400, '无法保存账号卡片。');
    validateAttachedFiles(entry.files);
  }
  for (const draft of drafts) {
    validId(draft?.id);
    validateAttachedFiles(draft.files);
    if (draft.generationId || draft.recording || draft.attachment) {
      if (draft.recording) recordingReference(draft.recording);
      else if (draft.attachment) validateAttachedFiles([draft.attachment]);
      else validId(draft.generationId);
      timezone(draft.zone);
    } else if (!draft.parameters || typeof draft.parameters.model !== 'string' || !Array.isArray(draft.links)) fail(400, '无法保存视频生成草稿。');
  }
  const firstMessage = chat.find(item => item.type === 'user');
  const subject = (typeof firstMessage?.text === 'string' ? firstMessage.text.trim() : '') || firstMessage?.files?.[0]?.name;
  const title = subject?.replace(/\s+/g, ' ').trim().slice(0, 48) || '图片、视频和发布草稿';
  const content = JSON.stringify({ chat, drafts });
  const now = Date.now();
  const result = revision === 0
    ? database.prepare(`INSERT OR IGNORE INTO conversation (mode, id, title, content, revision, updated)
        VALUES (?, ?, ?, ?, 1, ?)`).run(mode, id, title, content, now)
    : database.prepare(`UPDATE conversation SET title = ?, content = ?, revision = revision + 1, updated = ?
        WHERE mode = ? AND id = ? AND revision = ?`).run(title, content, now, mode, id, revision);
  if (!result.changes) fail(409, '这段对话已在另一个页面更新。');
  return { id, title, revision: revision + 1, updated: now };
}

async function api(request, path, searchParams) {
  const { method } = request;
  const mode = request.headers['x-biai-mode'] ?? 'mock';
  if (!['mock', 'live'].includes(mode)) fail(400, '运行模式无效。');
  const conversation = path.match(/^\/api\/conversations\/([a-f\d-]+)$/i);
  const positioning = path.match(/^\/api\/accounts\/([1-9]\d{0,18})\/positioning$/);
  if (method === 'GET') {
    if (path === '/api/assets/files') return uploadAssets.list(searchParams);
    if (path.startsWith('/api/assets/files/')) {
      const id = validId(path.split('/').at(-1));
      const item = uploadAssets.detail(id, mode);
      if (!item) fail(404, '找不到这项上传记录。');
      const available = await getUpload(id).then(() => true, () => false);
      return { ...item, available };
    }
    if(path==='/api/campaigns/usage'){
      const projectId=searchParams.get('projectId');
      if(projectId)contentOperations.project(mode,validId(projectId));
      return campaignUsage.summary(mode,null,projectId);
    }
    if (path === '/api/projects/templates') return projectTemplates;
    if (path === '/api/recordings/voices') return recordingVoices.view(recordingNarration(mode)?.scope);
    const projectRecordings = path.match(/^\/api\/projects\/([a-f\d-]+)\/recordings$/i);
    if (projectRecordings) return recordingJobs.list(mode, projectRecordings[1]);
    const recording = path.match(/^\/api\/recordings\/([a-f\d-]+)$/i);
    if (recording) return recordingJobs.get(mode, recording[1]);
    const editRecording = path.match(/^\/api\/recordings\/([a-f\d-]+)\/(introduction|tutorial|review|[a-f\d-]{36})\/edit$/i);
    if (editRecording) return recordingJobs.edit(mode, editRecording[1], editRecording[2]);
    if (path === '/api/projects') return contentOperations.projects(mode);
    if (/^\/api\/projects\/[a-f\d-]+$/i.test(path)) return contentOperations.project(mode,path.split('/').at(-1));
    if (path === '/api/campaigns') return contentOperations.campaigns(mode);
    if (/^\/api\/campaigns\/[a-f\d-]+$/i.test(path)) return contentOperations.campaign(mode,path.split('/').at(-1));
    if (path === '/api/automation') return automation.list(mode);
    const automationRule = path.match(/^\/api\/automation\/rules\/([a-f\d-]+)$/i);
    if (automationRule) return automation.list(mode, validId(automationRule[1]));
    const automationRun = path.match(/^\/api\/automation\/runs\/([a-f\d-]+)$/i);
    if (automationRun) return automation.run(mode, validId(automationRun[1]));
    if (path === '/api/conversations') return database.prepare('SELECT id, title, revision, updated FROM conversation WHERE mode = ? ORDER BY updated DESC').all(mode);
    if (conversation) return conversationView(database.prepare('SELECT * FROM conversation WHERE mode = ? AND id = ?').get(mode, validId(conversation[1])));
    if (path === '/api/bootstrap') return bootstrap(mode);
    if (path === '/api/accounts') return socialAccounts(mode);
    if (positioning) return contentOperations.profiles.get(mode, positioning[1]);
    const works = path.match(/^\/api\/accounts\/([1-9]\d{0,18})\/works$/);
    if (works) {
      const page = searchParams.get('pageNo') ?? '1';
      if (!/^[1-9]\d{0,7}$/.test(page)) fail(400, '作品页码无效。');
      const accountId = works[1];
      const pageNo = Number(page);
      return socialWorks(mode, accountId, pageNo,{ source:searchParams.get('source')??'all',order:searchParams.get('order')??'newest' });
    }
    if (path === '/api/account-tags') return accountTags.snapshot(tagScope(mode));
    if (path === '/api/images') return imageJobs.list(mode);
    if (/^\/api\/images\/[a-f\d-]+$/i.test(path)) return imageJobs.get(path.split('/').at(-1), mode);
    if (path === '/api/generations') return database.prepare('SELECT * FROM generation WHERE mode = ? ORDER BY created DESC').all(mode).map(row => generationView(row, mode));
    if (path.startsWith('/api/generations/')) return generationView(getGeneration.get(path.slice(17)), mode);
    if (path === '/api/publications') return database.prepare('SELECT * FROM publication WHERE mode = ? ORDER BY created DESC').all(mode).map(publicationView);
  }
  if (method === 'POST') {
    const largeCampaignBody=['/api/campaigns/preview','/api/campaigns/save'].includes(path);
    const body = await readBody(request, conversation||largeCampaignBody ? 2_000_000 : path==='/api/projects/analyze'?480_000:undefined);
    if (path === '/api/accounts/sync') return socialAccounts(mode, true);
    const refreshWorks = path.match(/^\/api\/accounts\/([1-9]\d{0,18})\/works\/sync$/);
    if (refreshWorks) return socialWorks(mode, refreshWorks[1], 1,{ refresh:true,source:body.source,order:body.order });
    if (path === '/api/recordings') return recordingJobs.create(mode,body,{actor:operator(),reusePending:true});
    if (path === '/api/recordings/from-conversation') {
      const conversationId = validId(body.conversationId);
      const conversation = conversationView(database.prepare('SELECT * FROM conversation WHERE mode=? AND id=?').get(mode, conversationId));
      const card = conversation.chat.findLast(entry => entry.recordingCard?.kind === 'draft')?.recordingCard;
      if (!card?.ready || card.id !== validId(body.id)) fail(409, '成片分析草稿已变化，请确认对话中的最新草稿。');
      return recordingJobs.create(mode,card,{actor:operator()});
    }
    if (path === '/api/settings/tts/voices/sync') {
      await recordingVoices.sync();
      return settingView('tts');
    }
    if (path === '/api/recordings/voices/recommend') {
      return recordingJobs.suggestions(mode, validId(body.projectId), {
        title: validateText(body.title ?? '', 58, '成片标题', false),
        goal: validateText(body.goal ?? '', 140, '视频用途', false),
        text: validateText(body.text ?? '', 640, '旁白', false)
      });
    }
    if (path === '/api/recordings/voices/preview') {
      const config = recordingNarration(mode);
      if (!config) fail(422, '请切换到真实模式，并在连接设置配置豆包语音 2.0 密钥。');
      const speaker = validateText(body.voiceId, 128, '音色 ID');
      if (!validSpeaker(speaker)) fail(422, '请输入有效的豆包音色 ID。');
      const paragraph = validateText(body.text, 60, '试听旁白').replace(/\s+/gu, ' ');
      const file = await doubaoNarration(resolve(directory, 'voice-previews', config.scope), paragraph, { ...config, speaker, style: recordingVoiceStyle });
      recordingVoices.verify(config.scope, speaker);
      return { id: basename(file, '.mp3') };
    }
    const confirmRecording = path.match(/^\/api\/recordings\/([a-f\d-]+)\/confirm$/i);
    if (confirmRecording) return recordingJobs.confirm(mode, confirmRecording[1], body.selected);
    const addRecording = path.match(/^\/api\/recordings\/([a-f\d-]+)\/drafts$/i);
    if (addRecording) return recordingJobs.addDraft(mode, addRecording[1]);
    const reviewRecording = path.match(/^\/api\/recordings\/([a-f\d-]+)\/(introduction|tutorial|review|[a-f\d-]{36})\/review$/i);
    if (reviewRecording) return recordingJobs.review(mode,reviewRecording[1],reviewRecording[2],{...body,actor:operator()});
    const saveRecording = path.match(/^\/api\/recordings\/([a-f\d-]+)\/([a-f\d-]{36})\/draft$/i);
    if (saveRecording) return recordingJobs.saveDraft(mode, saveRecording[1], saveRecording[2], body);
    const redo = path.match(/^\/api\/recordings\/([a-f\d-]+)\/(introduction|tutorial|review|[a-f\d-]{36})\/redo$/i);
    if (redo) return recordingJobs.redo(mode, redo[1], redo[2], body.revision, body.shots, body);
    if (path === '/api/projects/analyze') return projectIntake.analyze(mode,body);
    if (path === '/api/projects/save') return contentOperations.saveProject(mode,body);
    if (path === '/api/campaigns/suggest') return {entries:await contentOperations.suggest(mode,body)};
    if (path === '/api/campaigns/preview') return contentOperations.planDraft(mode,body);
    if (path === '/api/campaigns/save') return contentOperations.saveCampaign(mode,{...body,actor:operator()});
    if (path === '/api/campaigns/manage') return contentOperations.manageCampaign(mode,body);
    if (path === '/api/campaigns/budget-preview') return contentOperations.previewCampaignBudget(mode,body);
    if (path === '/api/campaigns/budget') return contentOperations.confirmCampaignBudget(mode,{...body,actor:operator()});
    if (path === '/api/campaigns/approve-group') return automation.approveGroup(mode,validId(body.id),validId(body.productionId),body.items,operator());
    if (path === '/api/campaigns/refresh-preview') return contentOperations.refreshCampaign(mode,body);
    if (path === '/api/campaigns/refresh') return contentOperations.refreshCampaign(mode,{...body,actor:operator()},true);
    if (positioning) {
      if (!(await queryAccounts(mode,{id:positioning[1]})).accounts.some(account=>account.id===positioning[1])) fail(404,'找不到该社媒账号。');
      return contentOperations.profiles.save(mode,positioning[1],body);
    }
    if (path === '/api/content/confirm') return confirmContentCard(mode,body);
    if (path === '/api/automation/save') return automation.save(mode, { ...body, ...(body.id ? { id: validId(body.id) } : {}) });
    if (path === '/api/automation/confirm-draft') return confirmAutomationDraft(mode, body);
    if (path === '/api/automation/manage') return automation.manage(mode, { ...body, id: validId(body.id) });
    if (path === '/api/automation/review') return automation.review(mode, { ...body, id: validId(body.id), actor:operator() });
    if (path === '/api/automation/replace-recording') return automation.replaceRecording(mode,{id:validId(body.id),recording:body.recording,planned:body.planned,actor:operator()});
    if (path === '/api/automation/change-destination') return automation.changeDestination(mode,{id:validId(body.id),accountId:body.accountId,planned:body.planned,actor:operator()});
    if (path === '/api/account-tags') return accountTags.save(tagWriteScope(mode, body), body);
    if (path === '/api/account-tags/delete') return accountTags.remove(tagWriteScope(mode, body), body);
    if (path === '/api/account-tags/assign') return accountTags.assign(tagWriteScope(mode, body), body);
    if (conversation) return saveConversation(mode, validId(conversation[1]), body);
    if (path === '/api/settings/storage') return configureStorage(body);
    if (path === '/api/agent') return agent(body, mode);
    if (path === '/api/quote') return estimate(body, mode);
    if (path === '/api/images/quote') return imageJobs.quote(body, mode);
    if (path === '/api/images') return imageJobs.create(body, mode);
    const imageRefresh = path.match(/^\/api\/images\/([a-f\d-]+)\/refresh$/i);
    if (imageRefresh) return imageJobs.refresh(imageRefresh[1], mode);
    if (path === '/api/generations') return createGeneration(body, mode);
    const refresh = path.match(/^\/api\/generations\/([a-f\d-]+)\/refresh$/i);
    if (refresh) {
      const row = getGeneration.get(validId(refresh[1]));
      const view = generationView(row, mode);
      if (mode === 'mock' || row.state !== 'completed' || view.status === 'expired') return view;
      if (row.scope !== configuration('video').scope) fail(409, '视频密钥已更换，请改回原密钥再打开此视频。');
      return generationView(await liveJobs.refreshVideo(row), mode);
    }
    if (path === '/api/copywriting' && mode === 'live') {
      if (body.videoFileId) {
        const file = await publicationVideoFile(body.videoFileId);
        return understand(configuration('ai'), '根据这个文件名撰写作品标题和说明，不猜测视频内容：' + file.name, [], true);
      }
      const row = getGeneration.get(validId(body.generationId));
      const view = generationView(row, mode);
      return understand(configuration('ai'), view.parameters.prompt, [], true);
    }
    if (path === '/api/publications') return createPublication(body, mode);
    const retry = path.match(/^\/api\/publications\/([a-f\d-]+)\/retry$/i);
    if (retry) return retryPublication(validId(retry[1]), mode, body);
    const cancel = path.match(/^\/api\/publications\/([a-f\d-]+)\/cancel$/i);
    if (cancel) {
      const id = validId(cancel[1]);
      const row = getPublication.get(id);
      if (!row || row.mode !== mode) fail(404, '未找到这项发布任务。');
      const result = database.prepare("UPDATE publication SET status = 'canceled', updated = ? WHERE id = ? AND status IN ('scheduled','awaiting_review') AND payload IS NULL").run(Date.now(), id);
      if (!result.changes && row.status !== 'canceled') fail(409, '这条任务已开始发布，无法取消预约。');
      return publicationView(getPublication.get(id));
    }
    const settings = path.match(/^\/api\/settings\/(social|video|ai|tts|preferences)$/);
    if (settings) return configure(settings[1], body);
  }
  fail(404, '未找到请求的资源。');
}

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/styles.css', ['styles.css', 'text/css']],
  ['/workbench.css', ['workbench.css', 'text/css']],
  ['/generation-models.js', ['../generation-models.js', 'text/javascript']],
  ['/account-properties.js', ['account-properties.js', 'text/javascript']],
  ['/account-tag-controls.js', ['account-tag-controls.js', 'text/javascript']],
  ['/content-operations.js', ['content-operations.js', 'text/javascript']],
  ['/recording.js', ['recording.js', 'text/javascript']],
  ['/publication-copy.js', ['publication-copy.js', 'text/javascript']],
  ['/automation.js', ['automation.js', 'text/javascript']]
]);
const loginMediaTypes = new Map([
  ['/brand/public-sans.woff2', 'font/woff2'],
  ['/demo-assets/sample-cover.jpg', 'image/jpeg']
]);
const publicAssets = new Map([
  ['/login', ['login.html', 'text/html']],
  ['/login.js', ['login.js', 'text/javascript']],
  ['/login.css', ['login.css', 'text/css']],
  ['/tutorial.html', ['tutorial.html', 'text/html']],
  ['/material-video-guide.html', ['material-video-guide.html', 'text/html']],
  ['/project-promotion-guide.html', ['project-promotion-guide.html', 'text/html']],
  ['/tutorial.css', ['tutorial.css', 'text/css']],
  ['/tutorial.js', ['tutorial.js', 'text/javascript']]
]);
const { port, host } = access;

const server = createServer(async (request, response) => {
  response.setHeader('X-BIAI-Version', appVersion);
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; img-src 'self' https: data:; media-src 'self' https:; form-action 'self'");
  try {
    if (!access.validHost(request.headers.host)) fail(403, '访问域名与工作台配置不一致。');
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/healthz' && request.method === 'GET') {
      database.prepare('SELECT 1').get();
      response.setHeader('Content-Type', 'application/json');
      response.end('{"status":"ok"}');
      return;
    }
    const path = access.path(url.pathname);
    if (access.basePath && url.pathname === access.basePath && request.method === 'GET') {
      response.writeHead(301, { Location: `${access.basePath}/${url.search}` });
      response.end();
      return;
    }
    if (path === null) fail(404, '找不到这个页面。');
    const brandType = /^\/brand\/(?:biai-logo-(?:64|128|256|512)\.png|favicon\.ico)$/.test(path)
      ? (path.endsWith('.ico') ? 'image/x-icon' : 'image/png')
      : loginMediaTypes.get(path);
    if (['GET', 'HEAD'].includes(request.method) && brandType) {
      response.setHeader('Content-Type', brandType);
      response.setHeader('Cache-Control', 'public, max-age=86400');
      response.end(request.method === 'HEAD' ? undefined : readFileSync(new URL(`./web${path}`, import.meta.url)));
      return;
    }
    const shared = path.match(/^\/media\/([a-f\d-]+)(\.[a-z0-9]+)$/);
    if (shared && ['GET', 'HEAD'].includes(request.method)) {
      await sendSharedMedia(request, response, url, shared);
      return;
    }
    const sharedRecording = path.match(/^\/recording-media\/([a-f\d-]+)\/(introduction|tutorial|review|[a-f\d-]{36})\/(\d+)\/(video|cover)$/);
    if (sharedRecording && ['GET', 'HEAD'].includes(request.method)) {
      if (!verifyLocalMedia(url, directory)) fail(403, '成片链接无效或已过期。');
      const [, batchId, purpose, version, type] = sharedRecording;
      const revision = Number(version);
      recordingJobs.completed('live', { batchId, purpose, revision });
      const artifact = await recordingJobs.artifact('live', batchId, purpose, revision, type);
      return await sendMediaFile(request, response, artifact, artifact.extension, 'inline');
    }
    response.setHeader('Cache-Control', 'no-store');
    const authorized = sessions.authorized(request);
    if (['GET', 'HEAD'].includes(request.method) && publicAssets.has(path)) {
      if (path === '/login' && authorized) {
        response.writeHead(303, { Location: sessions.safeReturn(url.searchParams.get('next')) });
        response.end();
        return;
      }
      const [file, type] = publicAssets.get(path);
      response.setHeader('Content-Type', `${type}; charset=utf-8`);
      response.end(request.method === 'HEAD' ? undefined : readFileSync(new URL(`./web/${file}`, import.meta.url), 'utf8').replaceAll('__BIAI_VERSION__', appVersion));
      return;
    }
    if (request.method === 'POST' && ['/auth/login', '/auth/logout'].includes(path)) {
      if (!request.headers.origin || !access.validOrigin(request.headers.origin)) fail(403, '请求来源无效。');
      response.setHeader('Content-Type', 'application/json; charset=utf-8');
      if (path === '/auth/logout') {
        response.setHeader('Set-Cookie', sessions.logout(request));
        response.end(JSON.stringify({ redirect: `${access.basePath}/login` }));
        return;
      }
      const body = await readBody(request, 4096);
      if (!access.requireAuth) { response.end(JSON.stringify({ redirect: `${access.basePath}/` })); return; }
      const result = sessions.login(request, body.username, body.password, body.remember === true);
      response.statusCode = result.status;
      if (result.cookie) response.setHeader('Set-Cookie', result.cookie);
      if (result.retryAfter) response.setHeader('Retry-After', result.retryAfter);
      response.end(JSON.stringify(result.error ? { error: result.error } : { redirect: sessions.safeReturn(body.next) }));
      return;
    }
    if (!authorized) {
      if (path === '/' && ['GET', 'HEAD'].includes(request.method)) {
        response.writeHead(303, { Location: `${access.basePath}/login?next=${encodeURIComponent(`${access.basePath}/${url.search}`)}` });
        response.end();
      } else {
        response.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
        response.end(JSON.stringify({ error: '登录已过期，请重新登录工作台。' }));
      }
      return;
    }
    if (request.method === 'POST' && !access.validOrigin(request.headers.origin)) fail(403, '请求来源无效。');
    const voicePreview = path.match(/^\/api\/recordings\/voices\/previews\/([a-f\d]{64})$/);
    if (voicePreview && ['GET', 'HEAD'].includes(request.method)) {
      const config = recordingNarration('live');
      if (!config) fail(404, '找不到这段试听音频。');
      const file = resolve(directory, 'voice-previews', config.scope, `${voicePreview[1]}.mp3`);
      const info = await stat(file).catch(() => null);
      if (!info?.isFile()) fail(404, '找不到这段试听音频。');
      return await sendMediaFile(request, response, { path: file, size: info.size }, '.mp3', 'inline');
    }
    const reviewSheet = path.match(/^\/api\/recordings\/([a-f\d-]+)\/review-sheet$/i);
    if (reviewSheet && ['GET', 'HEAD'].includes(request.method)) {
      const mode = url.searchParams.get('mode') ?? 'mock';
      if (!['mock', 'live'].includes(mode)) fail(400, '运行模式无效。');
      const csv = recordingJobs.reviewSheet(mode, reviewSheet[1]);
      response.setHeader('Cache-Control', 'private, no-store');
      response.setHeader('Content-Type', 'text/csv; charset=utf-8');
      response.setHeader('Content-Disposition', 'attachment; filename="recording-review.csv"');
      return response.end(request.method === 'HEAD' ? undefined : csv);
    }
    const recordingVideo = path.match(/^\/api\/recordings\/([a-f\d-]+)\/(?:(introduction|tutorial|review|[a-f\d-]{36})\/(video|cover|subtitles|copy|report)|source)$/i);
    if (recordingVideo && ['GET', 'HEAD'].includes(request.method)) {
      const mode = url.searchParams.get('mode') ?? 'mock';
      if (!['mock', 'live'].includes(mode)) fail(400, '运行模式无效。');
      const [, id, purpose, type] = recordingVideo;
      if (!purpose) {
        const source = await recordingJobs.source(mode, id, url.searchParams.get('file'));
        const extension = extname(source.name).toLowerCase();
        const disposition = url.searchParams.has('download') ? `attachment; filename="biai-agent-recording${extension}"` : 'inline';
        return await sendMediaFile(request, response, source, extension, disposition);
      }
      const revision = url.searchParams.has('v') ? Number(url.searchParams.get('v')) : undefined;
      if (type === 'report') {
        const report = recordingJobs.report(mode, id, purpose, revision);
        response.setHeader('Cache-Control', 'private, no-store');
        response.setHeader('Content-Type', 'application/json; charset=utf-8');
        if (url.searchParams.has('download')) response.setHeader('Content-Disposition', `attachment; filename="biai-agent-${purpose}-v${report.revision}-review.json"`);
        return response.end(request.method === 'HEAD' ? undefined : JSON.stringify(report, null, 2));
      }
      const artifact = await recordingJobs.artifact(mode, id, purpose, revision, type);
      const asFile = url.searchParams.has('download') || ['copy','subtitles'].includes(type);
      const disposition = asFile ? `attachment; filename="biai-agent-${purpose}-v${artifact.revision}${artifact.extension}"` : 'inline';
      const mime = asFile && ['copy','subtitles'].includes(type) ? 'text/plain; charset=utf-8' : undefined;
      return await sendMediaFile(request, response, { ...artifact, mime }, artifact.extension, disposition);
    }
    if (['GET', 'HEAD'].includes(request.method) && path === '/demo-assets/sample-video.mp4') {
      const file = fileURLToPath(new URL(`./web${path}`, import.meta.url));
      return await sendMediaFile(request, response, { path: file, size: (await stat(file)).size }, extname(file), 'inline');
    }
    const upload = path.match(/^\/api\/files\/([a-f\d-]+)(\/preview)?$/i);
    if (['GET', 'HEAD'].includes(request.method) && upload) {
      response.setHeader('Cache-Control', 'no-store');
      await sendUploadedFile(upload[1], request, response, Boolean(upload[2]));
      return;
    }
    if (request.method === 'GET' && assets.has(path)) {
      const [file, type] = assets.get(path);
      response.setHeader('Content-Type', `${type}; charset=utf-8`);
      response.setHeader('Cache-Control', 'no-store');
      response.end(readFileSync(new URL(`./web/${file}`, import.meta.url), 'utf8').replaceAll('__BIAI_VERSION__', appVersion));
      return;
    }
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    if (request.method === 'POST' && path === '/api/files') {
      response.statusCode = 201;
      response.end(JSON.stringify(await uploadFile(request)));
      return;
    }
    if (request.method === 'POST' && path === '/api/projects/documents') {
      response.statusCode = 201;
      response.end(JSON.stringify(await uploadFile(request,true)));
      return;
    }
    advanceJobs();
    const result = await api(request, path, url.searchParams);
    if (path === '/api/bootstrap') result.access = { required: access.requireAuth, username: access.requireAuth ? access.username : '' };
    response.end(JSON.stringify(result));
  } catch (error) {
    if (response.headersSent || response.destroyed) { response.destroy(); return; }
    response.statusCode = error.status || 500;
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.end(JSON.stringify({ error: error.status ? error.message : '本地服务暂时无法完成请求。' }));
    if (!error.status) console.error('Workbench request failed:', error.code || error.name);
  }
});

server.listen(port, host, () => console.log(`BIAI Agent · http://${host}:${port}${access.basePath}/`));
setInterval(() => {
  try { socialData.tick(); }
  catch (error) { console.error('Social data sync check failed:', error.code || error.name); }
}, 5000).unref();
setInterval(() => {
  try { advanceJobs(); }
  catch (error) { console.error('Worker update failed:', error.code || error.name); }
  void liveJobs.run().catch(error => console.error('Live Worker update failed:', error.code || error.name));
  void imageJobs.run().catch(error => console.error('Image Worker update failed:', error.code || error.name));
  void automation.tick().catch(error => console.error('Automation Worker update failed:', error.code || error.name));
  void recordingJobs.tick().catch(error => console.error('Recording Worker update failed:', error.code || error.name));
}, 1000).unref();
