import { randomUUID } from 'node:crypto';
import { distributionFields, duplicateMedia, platformCopy, platformFit } from './campaign-production.mjs';
import { campaignCopyBudget, distinctTopics, validTopic } from './web/publication-copy.js';

const day = 86_400_000;
const minute = 60_000;
const startWindow = 15 * minute;
const validClock = /^([01]\d|2[0-3]):[0-5]\d$/;
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const text = (value, max, label, optional = false) => {
  if (typeof value !== 'string' || !optional && !value.trim() || value.trim().length > max) fail(400, `请检查${label}。`);
  return value.trim();
};
const formatter = zone => new Intl.DateTimeFormat('sv-SE', {
  timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
const local = (time, zone) => formatter(zone).format(time).replace(' ', 'T');
const addDays = (date, days) => new Date(Date.parse(date + 'T00:00Z') + days * day).toISOString().slice(0, 10);
const samePrompt = value => String(value||'').normalize('NFKC').replace(/\s+/g,'').toLowerCase();
const dynamicPreview='根据已确认的产品资料及创作要求，生成独立的产品视频内容。';
const budgetFailure = row => row.failure_code || (
  /^报价 \d+ 积分，超过单次上限 \d+。$/u.test(row.error||'') ? 'single-budget' :
    ['推广计划总积分预算已用完，未提交生成。','本次报价将超过推广计划的总积分上限，未提交生成。'].includes(row.error) ? 'plan-budget' : null
);
const trimCopy = (value, limit) => {
  const trimmed = String(value ?? '').trim();
  if (trimmed.length <= limit) return trimmed;
  return limit > 0 ? trimmed.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/u, '').trimEnd() + '…' : '';
};

export function wallTime(value, zone) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value)) return null;
  const utc = Date.parse(value + 'Z');
  if (!Number.isFinite(utc) || new Date(utc).toISOString().slice(0, 16) !== value) return null;
  const format = formatter(zone);
  const asLocal = time => format.format(time).replace(' ', 'T');
  const offsets = new Set([-day, 0, day].map(delta => Date.parse(asLocal(utc + delta) + 'Z') - utc - delta));
  const matches = [...offsets].map(offset => utc - offset).filter(time => asLocal(time) === value);
  return matches.length === 1 ? matches[0] : null;
}

function nextTime(rule, after) {
  const first = wallTime(rule.startsAt, rule.zone);
  if (rule.frequency === 'once') return first > after ? first : null;
  const startDate = rule.startsAt.slice(0, 10);
  const interval = rule.frequency === 'weekly' ? 7 : 1;
  const passed = Math.floor((Date.parse(local(after, rule.zone).slice(0, 10)) - Date.parse(startDate)) / day);
  let index = Math.max(0, Math.floor(passed / interval));
  for (let attempt = 0; attempt < 4; attempt++, index++) {
    const timestamp = wallTime(addDays(startDate, index * interval) + rule.startsAt.slice(10), rule.zone);
    if (timestamp !== null && timestamp > after) return timestamp;
  }
  return null;
}

function publicationTime(rule, timestamp) {
  const at = local(timestamp, rule.zone);
  const date = addDays(at.slice(0, 10), Number(rule.publishAt <= at.slice(11)));
  return wallTime(`${date}T${rule.publishAt}`, rule.zone);
}

function validateRule(body, parameters, content = null) {
  const name = text(body.name, 80, '规则名称');
  const zone = text(body.zone, 80, '时区');
  try { formatter(zone); } catch { fail(400, '请选择有效时区。'); }
  if (!['once', 'daily', 'weekly'].includes(body.frequency)) fail(400, '请选择执行频率。');
  if (wallTime(body.startsAt, zone) === null) fail(400, '首次生成时间无效，或处于时区切换，请另选时间。');
  if (typeof body.publishAt !== 'string' || !validClock.test(body.publishAt) || body.publishAt === body.startsAt.slice(11)) fail(400, '请选择与生成时间不同的发布时间。');
  if (!['review', 'auto'].includes(body.policy)) fail(400, '请选择人工审核或自动发布。');
  if (typeof body.accountId !== 'string' || !/^[1-9]\d{0,18}$/.test(body.accountId)) fail(400, '请选择发布账号。');
  if (!Number.isSafeInteger(body.maxCredits) || body.maxCredits < 1 || body.maxCredits > 2_000_000_000) fail(400, '请输入有效的单次生成积分上限。');
  return { name, zone, startsAt: body.startsAt, frequency: body.frequency, publishAt: body.publishAt, policy: body.policy,
    accountId: body.accountId, title: text(body.title, 100, '发布标题'), description: text(body.description ?? '', 1000, '发布描述', true),
    maxCredits: body.maxCredits, video: parameters, ...(content ? { content } : {}) };
}

export function createAutomation(db, dependencies) {
  const now = dependencies.now || Date.now;
  db.exec(`CREATE TABLE IF NOT EXISTS automation_rule (
    id TEXT PRIMARY KEY, mode TEXT NOT NULL, spec TEXT NOT NULL, connection TEXT NOT NULL,
    enabled INTEGER NOT NULL, next_at INTEGER, revision INTEGER NOT NULL, updated INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS automation_run (
    id TEXT PRIMARY KEY, rule_id TEXT NOT NULL REFERENCES automation_rule(id), mode TEXT NOT NULL,
    spec TEXT NOT NULL, connection TEXT NOT NULL, scheduled_at INTEGER NOT NULL, publish_at INTEGER,
    generation_id TEXT NOT NULL, publication_id TEXT NOT NULL, status TEXT NOT NULL,
    error TEXT, credits INTEGER, approval TEXT, created INTEGER NOT NULL, updated INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS automation_rule_due ON automation_rule(enabled, next_at);
  CREATE INDEX IF NOT EXISTS automation_run_history ON automation_run(mode, created DESC);
  CREATE INDEX IF NOT EXISTS automation_run_publication ON automation_run(publication_id);
  CREATE INDEX IF NOT EXISTS automation_run_work ON automation_run(status, updated);`);
  if (!db.prepare('PRAGMA table_info(automation_run)').all().some(column => column.name === 'reserved_credits')) {
    db.exec('ALTER TABLE automation_run ADD COLUMN reserved_credits INTEGER NOT NULL DEFAULT 0');
  }
  if (!db.prepare('PRAGMA table_info(automation_run)').all().some(column => column.name === 'failure_code')) {
    db.exec('ALTER TABLE automation_run ADD COLUMN failure_code TEXT');
  }
  for (const table of ['automation_rule','automation_run']) if (!db.prepare(`PRAGMA table_info(${table})`).all().some(column=>column.name==='workspace_id')) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN workspace_id TEXT NOT NULL DEFAULT 'default'`);
  }
  const ruleById = db.prepare('SELECT * FROM automation_rule WHERE id=? AND mode=?');
  const runById = db.prepare('SELECT * FROM automation_run WHERE id=? AND mode=?');
  const transaction = work => {
    db.exec('BEGIN IMMEDIATE');
    try { const result = work(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  };
  const viewRule = row => ({ id: row.id, ...JSON.parse(row.spec), enabled: Boolean(row.enabled), nextAt: row.next_at, revision: row.revision, updated: row.updated });
  function generationRecovery(row, rule, video, publication) {
    if (row.status !== 'failed' || publication || !rule.content?.campaignId || !rule.video || rule.replacement) return null;
    if (video?.status === 'unknown') return null;
    if (['failed', 'expired'].includes(video?.status) || video?.expiresAt && video.expiresAt <= Math.max(row.publish_at ?? 0, now())) return 'regenerate';
    if (budgetFailure(row) && !row.reserved_credits) return 'budget';
    return !video && !row.reserved_credits ? 'start' : null;
  }
  function canReplaceMedia(row, rule, publication) {
    if (!rule.content?.production) return false;
    if (!publication) return ['needs_material','failed'].includes(row.status);
    return ['awaiting_review','rejected'].includes(publication.status) ||
      publication.status==='scheduled' && publication.canRevise && rule.policy==='review' ||
      ['failed','missed'].includes(publication.status) && publication.canRetry===true;
  }
  function recoveryTime(value, zone, original) {
    const planned=value?wallTime(value,zone):original;
    if(!planned||planned<=now())fail(400,'原发布时间已过，或所选时间无效。请选择新的未来时间。');
    return planned;
  }
  const viewRun = row => {
    const rule = JSON.parse(row.spec);
    const video = !rule.media?.reference&&!rule.replacement&&rule.content?.production?.kind !== 'recording' && rule.content?.production?.kind !== 'existing'
      ? dependencies.video(row.generation_id, row.mode) : null;
    const publication = ['publication', 'release', 'review', 'failed'].includes(row.status) ? dependencies.publication(row.publication_id, row.mode) : null;
    const reviewable = publication?.status === 'awaiting_review';
    const recoverGeneration = generationRecovery(row,rule,video,publication);
    return { id: row.id, ruleId: row.rule_id, name: rule.name, accountId: rule.accountId, policy: rule.policy, zone: rule.zone,
      title: row.approval ? JSON.parse(row.approval).title : rule.title, description: row.approval ? JSON.parse(row.approval).description : rule.description,
      scheduledAt: row.scheduled_at, publishAt: publication ? publication.planned : row.publish_at, status: publication?.status ?? row.status,
      reviewable, cancelable: !publication && ['pending', 'generating', 'review', 'release', 'needs_material'].includes(row.status),
      generationId: video?.id, videoStatus: video?.status, publicationId: publication?.id,
      credits: row.credits, error: publication?.error || row.error || video?.error, updated: row.updated,
      ...(publication?.reviewNote?{reviewNote:publication.reviewNote}:{}),
      ...(rule.content ? { campaignId: rule.content.campaignId, projectId: rule.content.project?.id, theme: rule.content.theme,day:rule.content.day,
        creative: rule.creative || null, reservedCredits: row.reserved_credits } : {}),
      ...(row.status==='failed'&&rule.content?.campaignId&&!row.reserved_credits&&!publication&&budgetFailure(row)?{budgetFailure:budgetFailure(row)}:{}),
      ...(recoverGeneration ? { recoverGeneration } : {}),
      ...(rule.budgetRetries?.length?{budgetRetries:rule.budgetRetries}:{}),
      ...(rule.distribution?{distribution:true,topics:rule.topics||[],coverMode:rule.coverMode||'inherit',coverFileId:rule.coverFileId,coverUrl:publication?.coverUrl,
        platform:rule.content?.target?.platform??publication?.account?.platform,topicNote:rule.topicNote,
        ...(publication?{publishedCopy:{title:publication.title,description:publication.description}}:{})}:{}),
      ...(rule.content?.production ? {productionId: rule.content.production.id, productionKind: rule.content.production.kind,
        remade: rule.content.production.kind==='ai' && row.generation_id!==rule.content.production.id,
        canReplaceMedia: canReplaceMedia(row,rule,publication),
        recording: rule.media?.reference ?? publication?.recording, recordingBatchId: rule.content.production.kind === 'recording' ? row.generation_id : null,
        platform:rule.content.target.platform } : {}),
      ...(rule.content?.production||rule.distribution ? {
        previousPublications: rule.previousPublications, resubmittable: publication?.status === 'rejected', replaced: Boolean(rule.replacement||rule.preferLatest||rule.redirected),
        reopenable:rule.policy==='review'&&publication?.status==='scheduled'&&publication.canRevise===true,
        retryable:publication?.canRetry===true||!publication&&row.status==='failed'&&!recoverGeneration&&Boolean(rule.media||video?.status==='completed') } : {}) };
  };
  const list = (mode, id = '') => ({
    rules: (id ? [ruleById.get(id, mode)].filter(Boolean) : db.prepare('SELECT * FROM automation_rule WHERE mode=? ORDER BY updated DESC').all(mode)).map(viewRule),
    runs: (id ? db.prepare('SELECT * FROM automation_run WHERE mode=? AND rule_id=? ORDER BY created DESC LIMIT 100').all(mode, id)
      : db.prepare('SELECT * FROM automation_run WHERE mode=? ORDER BY created DESC LIMIT 100').all(mode)).map(viewRun)
  });
  const connection = (mode, kind) => JSON.stringify(dependencies.connection(mode, kind));
  function requireConnection(row) {
    const content = JSON.parse(row.spec).content;
    if (connection(row.mode, content?.production?.kind) !== row.connection) fail(409, '服务连接已变化。请重新保存规则，确认新连接后再安排新的执行。');
    if (content && dependencies.verifyContent) dependencies.verifyContent(row.mode, content);
  }
  const getRule = (id, mode) => ruleById.get(id || '', mode) || fail(404, '找不到任务规则。');
  const getRun = (id, mode) => runById.get(id || '', mode) || fail(404, '找不到任务执行记录。');
  const checkRevision = (row, revision) => { if (row.revision !== revision) fail(409, '规则已有更新，请刷新后重试。'); };
  function insertRun(row, scheduled, manual = false) {
    const rule = JSON.parse(row.spec);
    const planned = publicationTime(rule, scheduled);
    const missed = !manual && now() - scheduled > startWindow;
    const status = missed ? 'missed' : planned === null ? 'failed' : 'pending';
    const error = missed ? '已错过生成时间。' : planned === null ? '发布时间处于时区切换，请调整规则。' : null;
    const id = randomUUID();
    db.prepare(`INSERT INTO automation_run
      (id,rule_id,mode,spec,connection,scheduled_at,publish_at,generation_id,publication_id,status,error,created,updated)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, row.id, row.mode, row.spec, row.connection, scheduled, planned,
      rule.content?.production?.id ?? randomUUID(), randomUUID(), status, error, now(), now());
    return id;
  }
  async function save(mode, body, confirmation) {
    const captured = connection(mode);
    const content = body.contentMode === 'dynamic' ? await dependencies.resolveContent?.(mode, body) : null;
    if (body.contentMode && !['fixed','dynamic'].includes(body.contentMode)) fail(400, '请选择固定提示词或 AI 动态创作。');
    if (body.contentMode === 'dynamic' && !content) fail(422, '请先选择项目及创作要求。');
    const parameters = await dependencies.parameters(content ? { ...body.video, prompt: dynamicPreview, fileIds: content.project.fileIds } : body.video, mode);
    const rule = validateRule(content ? { ...body, title: body.title || 'AI 动态创作', description: '' } : body, parameters, content);
    const before = body.id ? getRule(body.id, mode) : null;
    if (before) checkRevision(before, body.revision);
    if (before && JSON.parse(before.spec).content?.campaignId) fail(409, '请在推广计划中管理此排期。');
    if (before?.enabled) fail(409, '请先暂停规则，再修改参数。');
    await dependencies.account(mode, rule.accountId);
    if (connection(mode) !== captured) fail(409, '服务连接已变化，请重新保存。');
    return transaction(() => {
      confirmation?.check();
      const id = before?.id || confirmation?.ruleId || randomUUID();
      if (before) {
        checkRevision(getRule(id, mode), body.revision);
        db.prepare('UPDATE automation_rule SET spec=?,connection=?,next_at=NULL,revision=revision+1,updated=? WHERE id=?').run(JSON.stringify(rule), captured, now(), id);
      } else {
        db.prepare('INSERT INTO automation_rule(id,mode,spec,connection,enabled,next_at,revision,updated) VALUES(?,?,?,?,0,NULL,1,?)').run(id, mode, JSON.stringify(rule), captured, now());
      }
      const saved = viewRule(getRule(id, mode));
      confirmation?.record(saved);
      return saved;
    });
  }
  function manage(mode, body) {
    if (!['enable', 'pause', 'run'].includes(body.action)) fail(400, '请选择规则操作。');
    return transaction(() => {
      const row = getRule(body.id, mode);
      checkRevision(row, body.revision);
      if (body.action !== 'pause') requireConnection(row);
      const rule = JSON.parse(row.spec);
      if (rule.content?.campaignId) fail(409, '此任务由推广计划管理。');
      if(body.action!=='pause'&&rule.content)dependencies.verifyContent?.(mode,rule.content);
      if (body.action === 'run') {
        if (db.prepare("SELECT 1 FROM automation_run WHERE rule_id=? AND status IN ('pending','generating','release') LIMIT 1").get(row.id)) fail(409, '该规则已有执行中的任务。');
        // Bump the revision so repeating a confirmation cannot spend credits again.
        db.prepare('UPDATE automation_rule SET revision=revision+1,updated=? WHERE id=?').run(now(), row.id);
        return viewRun(getRun(insertRun(row, now(), true), mode));
      }
      const enabled = body.action === 'enable';
      const next = enabled ? nextTime(rule, now()) : null;
      if (enabled && next === null) fail(400, '首次生成时间已过，请修改时间或选择立即执行。');
      db.prepare('UPDATE automation_rule SET enabled=?,next_at=?,revision=revision+1,updated=? WHERE id=?').run(Number(enabled), next, now(), row.id);
      return viewRule(getRule(row.id, mode));
    });
  }
  const setRun = (row, status, error = null, credits = row.credits, failure = null) => db.prepare(
    'UPDATE automation_run SET status=?,error=?,credits=?,failure_code=?,updated=? WHERE id=? AND status=?'
  ).run(status, error, credits, failure, now(), row.id, row.status);

  function reservedBudget(mode,campaignId) {
    return db.prepare("SELECT COALESCE(SUM(reserved_credits),0) AS credits FROM automation_run WHERE mode=? AND json_extract(spec,'$.content.campaignId')=?")
      .get(mode,campaignId).credits;
  }
  function budgetLimits(mode,rule) {
    const current=rule.content?.campaignId&&dependencies.campaignBudget?.(mode,rule.content.campaignId);
    return current||{maxCredits:rule.maxCredits,totalCredits:rule.content?.totalCredits};
  }
  function reviewOne(mode, body) {
      const row = getRun(body.id, mode), rule = JSON.parse(row.spec);
      const publication = dependencies.publication(row.publication_id, mode);
      if(body.editingMinutes!=null&&(!Number.isFinite(body.editingMinutes)||body.editingMinutes<0||body.editingMinutes>1440))
        fail(400,'请输入 0–1440 分钟的人工处理耗时。');
      const note=text(body.note??'',500,'审核意见',true);
      if (body.publicationId && body.publicationId !== publication?.id) fail(409,'排期已有更新，请重新核对。');
      if (publication?.status === 'awaiting_review' && ['reject', 'cancel'].includes(body.action)) {
        dependencies.reviewPublication(publication.id, mode, { action: body.action, note });
      } else if (!publication && body.action === 'cancel' && ['pending', 'generating', 'review', 'release', 'needs_material'].includes(row.status)) {
        setRun(row, 'canceled');
      } else if ((rule.content?.production||rule.distribution)&&(
        body.action==='resubmit'&&publication?.status==='rejected'||
        body.action==='reopen'&&publication?.status==='scheduled'&&rule.policy==='review'||
        body.action==='retryDistribution'&&(publication?.canRetry||!publication&&row.status==='failed'&&(rule.media||dependencies.video(row.generation_id,mode)?.status==='completed'))
      )) {
        requireConnection(row);
        const planned = body.planned ? wallTime(body.planned, rule.zone) : publication?.planned??row.publish_at;
        if (!planned || planned <= now()) fail(400,'请选择有效且在未来的发布时间。');
        const priorCopy=row.approval?JSON.parse(row.approval):rule;
        const title = text(body.title ?? priorCopy.title,100,'发布标题');
        const description = text(body.description ?? priorCopy.description,1000,'发布描述',true);
        const attempts = [...(rule.previousPublications||[]),...(publication?[publication.id]:[])];
        const refreshMedia=body.refreshMedia===true&&rule.content?.production?.kind==='recording';
        const next={...rule,...distributionFields({...rule,...body}),title,description,distribution:true,previousPublications:attempts};
        if(refreshMedia){delete next.media;next.preferLatest=true;delete next.replacement;}
        if(body.action==='reopen')dependencies.reviewPublication(publication.id,mode,{action:'supersede'});
        db.prepare('UPDATE automation_run SET spec=?,publication_id=?,publish_at=?,status=?,approval=NULL,error=NULL,updated=? WHERE id=?')
          .run(JSON.stringify(next),randomUUID(),planned,refreshMedia?'generating':'release',now(),row.id);
      } else if (!publication && body.action === 'retry' && row.status === 'needs_material') {
        requireConnection(row);
        const planned=recoveryTime(body.planned,rule.zone,row.publish_at);
        const next=pinnedMedia(row)?{...rule,preferLatest:true}:rule;
        db.prepare("UPDATE automation_run SET spec=?,publish_at=?,status='generating',error=NULL,failure_code=NULL,updated=? WHERE id=?")
          .run(JSON.stringify(next),planned,now(),row.id);
      } else if (body.action === 'approve' && publication?.status === 'awaiting_review') {
        requireConnection(row);
        const planned = body.planned == null ? publication.planned : wallTime(body.planned, rule.zone);
        if (!planned || planned <= now()) fail(400, '原发布时间已过，或所选时间无效。请选择未来的发布时间。');
        if (rule.media?.reference) dependencies.checkRecording(mode, rule.media.reference, rule.content.project.id,
          rule.content.production.kind==='existing'||Boolean(rule.replacement));
        else {
          const video = dependencies.video(row.generation_id, mode);
          if (video?.status !== 'completed' || video.expiresAt && planned >= video.expiresAt) fail(409, '视频在该时间不可用，请调整发布时间。');
        }
        const title = text(body.title ?? rule.title, 100, '发布标题');
        const description = text(body.description ?? rule.description, 1000, '发布描述', true);
        const copy=rule.distribution?distributionFields({...rule,...body}):{};
        dependencies.reviewPublication(publication.id, mode, { action: 'approve', planned, title, description, ...copy });
        db.prepare('UPDATE automation_run SET spec=?,approval=?,publish_at=?,updated=? WHERE id=?')
          .run(JSON.stringify({...rule,...copy}),JSON.stringify({ title, description }), planned, now(), row.id);
      } else fail(409, '当前状态无法执行此操作，请刷新后重试。');
      if(rule.content?.campaignId)dependencies.usage?.(mode,body.action,{...rule.content,runId:row.id},
        {actor:body.actor,note,editingMinutes:Number.isFinite(body.editingMinutes)?body.editingMinutes:undefined});
      return viewRun(getRun(row.id, mode));
  }
  const review = (mode,body) => transaction(() => reviewOne(mode,body));
  function approveGroup(mode,campaignId,productionId,items,actor) {
    if (!Array.isArray(items) || !items.length || items.length>20 || new Set(items.map(item=>item?.id)).size!==items.length) fail(400,'请勾选需要通过的账号排期。');
    return transaction(()=>items.map(item=>{
      const row=getRun(item?.id,mode), rule=JSON.parse(row.spec);
      if (rule.content?.campaignId!==campaignId || rule.content?.production?.id!==productionId || row.generation_id!==productionId || rule.replacement || rule.preferLatest || rule.redirected || !item.publicationId) fail(409,'请重新核对本组成片和排期。');
      return reviewOne(mode,{id:row.id,publicationId:item.publicationId,action:'approve',actor});
    }));
  }
  async function replaceRecording(mode,body) {
    const before=getRun(body.id,mode), rule=JSON.parse(before.spec), content=rule.content;
    const publication=dependencies.publication(before.publication_id,mode);
    if(!canReplaceMedia(before,rule,publication))fail(409,'该排期当前无法替换成片。');
    recoveryTime(body.planned,rule.zone,publication?.planned??before.publish_at);
    requireConnection(before);
    const media=await dependencies.selectRecording(mode,content.project.id,body.recording);
    const fit=platformFit(content.target.platform,media);
    if(fit.error)fail(422,fit.error);
    if(media.language&&media.language!=='auto'&&content.language!=='auto'&&media.language.split('-')[0]!==content.language.split('-')[0])fail(422,'替换成片需要符合计划旁白语言。');
    return transaction(()=>{
      const latest=getRun(before.id,mode);
      if(latest.status!==before.status||latest.spec!==before.spec||latest.publication_id!==before.publication_id)fail(409,'排期已有更新，请刷新后重试。');
      const current=dependencies.publication(latest.publication_id,mode);
      if(current?.status!==publication?.status||!canReplaceMedia(latest,rule,current))fail(409,'发布状态已变化，请重新核对排期。');
      const planned=recoveryTime(body.planned,rule.zone,current?.planned??latest.publish_at);
      requireConnection(latest);
      const next={...rule,replacement:media.reference,forceReview:Boolean(publication)||rule.forceReview,
        previousPublications:[...(rule.previousPublications||[]),...(publication?[publication.id]:[])]};
      delete next.media;
      if(current&&['awaiting_review','scheduled'].includes(current.status))dependencies.reviewPublication(current.id,mode,{action:'supersede'});
      db.prepare("UPDATE automation_run SET spec=?,publication_id=?,publish_at=?,status='generating',approval=NULL,error=NULL,failure_code=NULL,updated=? WHERE id=?")
        .run(JSON.stringify(next),current?randomUUID():latest.publication_id,planned,now(),latest.id);
      dependencies.usage?.(mode,'replaceMedia',{...content,runId:before.id},{actor:body.actor});
      return viewRun(getRun(before.id,mode));
    });
  }
  async function changeDestination(mode,body){
    const before=getRun(body.id,mode),rule=JSON.parse(before.spec),content=rule.content;
    const publication=dependencies.publication(before.publication_id,mode);
    if(!content?.production||!publication||!(publication.status==='awaiting_review'||publication.status==='rejected'||
      publication.status==='scheduled'&&publication.canRevise&&rule.policy==='review'))fail(409,'发布已开始，无法更换目标账号。');
    if(typeof body.accountId!=='string'||!/^[1-9]\d{0,18}$/u.test(body.accountId)||body.accountId===rule.accountId)
      fail(400,'请选择另一个已授权账号。');
    requireConnection(before);
    const account=await dependencies.account(mode,body.accountId);
    const positioning=dependencies.positioning(mode,body.accountId);
    const {target}=content;
    const normalize=value=>String(value??'').normalize('NFKC').trim().toLowerCase();
    if(account.platform!==target.platform||
      ['focus','audience','language'].some(key=>!positioning[key]||normalize(positioning[key])!==normalize(target.positioning[key]))||
      normalize(positioning.market||account.country)!==normalize(target.positioning.market||target.country))
      fail(422,'更换账号需要保持平台、市场、定位、受众和语言一致。其他账号可建立独立制作安排。');
    const planned=body.planned?wallTime(body.planned,rule.zone):publication.planned;
    if(!planned||planned<=now())fail(400,'请输入未来的发布时间。');
    return transaction(()=>{
      const latest=getRun(before.id,mode);
      if(latest.spec!==before.spec||latest.publication_id!==before.publication_id||latest.status!==before.status)
        fail(409,'排期已有更新，请刷新。');
      requireConnection(latest);
      if(dependencies.positioning(mode,body.accountId).revision!==positioning.revision)fail(409,'目标账号定位已更新，请重新检查。');
      const used=campaignRules(mode,content.campaignId).some(row=>{
        const candidate=JSON.parse(row.spec);
        return candidate.content.day===content.day&&candidate.accountId===body.accountId;
      })||db.prepare(`SELECT 1 FROM automation_run WHERE mode=? AND id<>? AND json_extract(spec,'$.content.campaignId')=?
        AND json_extract(spec,'$.content.day')=? AND json_extract(spec,'$.accountId')=? LIMIT 1`).get(mode,before.id,content.campaignId,content.day,body.accountId);
      if(used)fail(409,'该账号在同一期已有独立排期，请到对应排期操作。');
      if(publication.status!=='rejected')dependencies.reviewPublication(publication.id,mode,{action:'supersede'});
      const next={...rule,accountId:body.accountId,title:content.theme,description:'',distribution:false,forceReview:true,redirected:true,
        content:{...content,distribution:undefined,copy:undefined,topicSettings:content.topicDefaults,brief:content.baseBrief??content.brief,
          target:{id:account.id,name:account.name,platform:account.platform,country:account.country,positioning}},
        previousPublications:[...(rule.previousPublications||[]),publication.id]};
      db.prepare("UPDATE automation_run SET spec=?,publication_id=?,publish_at=?,status='release',approval=NULL,error=NULL,updated=? WHERE id=?")
        .run(JSON.stringify(next),randomUUID(),planned,now(),before.id);
      dependencies.usage?.(mode,'changeDestination',{...content,runId:before.id},{actor:body.actor,accountId:body.accountId,previousAccountId:rule.accountId});
      return viewRun(getRun(before.id,mode));
    });
  }
  function saveExecution(row, rule) {
    return db.prepare('UPDATE automation_run SET spec=?,updated=? WHERE id=? AND status=?')
      .run(JSON.stringify(rule), now(), row.id, row.status).changes;
  }
  function claimMedia(row, rule, media) {
    return transaction(() => {
      const fit=platformFit(rule.content.target.platform,media);
      if(fit.error){setRun(row,'needs_material',fit.error);return;}
      const waiting = db.prepare(`SELECT 1 FROM automation_run WHERE mode=? AND
        json_extract(spec,'$.content.production.id') IN (SELECT value FROM json_each(?)) AND json_extract(spec,'$.content.target.platform')=?
        AND status IN ('pending','generating') AND json_type(spec,'$.media') IS NULL LIMIT 1`)
        .get(row.mode,JSON.stringify(rule.content.earlierPeers||[]),rule.content.target.platform);
      if(waiting){saveExecution(row,rule);return;}
      const others = db.prepare(`SELECT spec,publication_id,status FROM automation_run WHERE mode=? AND status<>'canceled' AND
        json_extract(spec,'$.content.production.id') IN (SELECT value FROM json_each(?)) AND json_type(spec,'$.media') IS NOT NULL`)
        .all(row.mode, JSON.stringify(rule.content.peers));
      if (others.some(other => {
        const peer = other.status==='publication'?dependencies.publication(other.publication_id,row.mode):null;
        return !['rejected','canceled'].includes(peer?.status)&&duplicateMedia(JSON.parse(other.spec).media,media);
      })) {
        setRun(row, 'needs_material', '同平台另一账号已有相同或近似成片，请修改选段和讲述后重试。');
        return;
      }
      if (saveExecution(row, {...rule, media})) setRun(row, 'release');
    });
  }
  function pinnedMedia(row) {
    const saved=db.prepare(`SELECT json_extract(spec,'$.media') AS media FROM automation_run
      WHERE mode=? AND generation_id=? AND json_type(spec,'$.media')='object'
      AND json_type(spec,'$.replacement') IS NULL AND json_type(spec,'$.preferLatest') IS NULL ORDER BY rowid LIMIT 1`).get(row.mode,row.generation_id);
    return saved?JSON.parse(saved.media):null;
  }
  async function release(row, rule) {
    const awaitingReview = (rule.policy === 'review'||rule.forceReview) && !row.approval;
    if (!awaitingReview && now() >= row.publish_at) { setRun(row, 'missed', '未能在计划时间前排入发布。'); return; }
    const {production,distribution:settings,copy:overrides,topicSettings}=rule.content||{};
    if ((production||settings||overrides||topicSettings) && !rule.distribution) {
      requireConnection(row);
      const account = await dependencies.account(row.mode, rule.accountId);
      const youtube=account.platform==='YouTube';
      const fixed=topicSettings?.fixed??settings?.topics??[];
      const needsCopy=Boolean(production)&&!(overrides?.title&&(!youtube||overrides?.description));
      const recommend=topicSettings ? topicSettings.mode==='auto'&&fixed.length<5 : Boolean(production)&&!fixed.length;
      const captionLimit=campaignCopyBudget(account.platform,fixed);
      let copy=rule,topicNote;
      if(needsCopy||recommend){
        try {
          copy=await dependencies.composeCopy(row.mode,{rule,account,fixedTopics:fixed,recommendTopics:recommend,captionLimit});
        } catch(error) {
          if(needsCopy)throw error;
          topicNote='本次未获取到 AI 话题建议，已使用现有文案与固定标签。';
        }
      }
      const title=text(overrides?.title||trimCopy(copy.title||rule.title,youtube?100:captionLimit),100,'发布标题');
      const description=text(overrides?.description||trimCopy(copy.description,youtube?captionLimit:1000),1000,'发布描述',true);
      const suggested=recommend&&Array.isArray(copy.topics)?distinctTopics(copy.topics.filter(validTopic))
        .filter(topic=>!fixed.some(value=>value.toLowerCase()===topic.toLowerCase())).slice(0,topicSettings?2:5):[];
      const topics=[...fixed];
      platformCopy(account.platform,{title,description,topics});
      for(const topic of suggested){
        if(topics.length===5)break;
        try {platformCopy(account.platform,{title,description,topics:[...topics,topic]});topics.push(topic);}
        catch(error) {if(error.status!==400)throw error;}
      }
      const options=distributionFields({...settings,topics});
      rule = {...rule,...options,title,description,topicNote,distribution:true};
      if (!saveExecution(row, rule)) return;
    }
    const copy = row.approval ? JSON.parse(row.approval) : rule;
    const recording = rule.media?.reference;
    await dependencies.publish({ id: row.publication_id, ...(recording ? {recording} : {generationId: row.generation_id}), accountId: rule.accountId,
      title: copy.title, description: copy.description, planned: row.publish_at, zone: rule.zone, ai: true,
      ...(rule.distribution?distributionFields(rule):{}) }, row.mode, {
      awaitingReview, campaignSource: Boolean(recording),
      campaignDistribution:Boolean(rule.distribution),
      recordingApprovalRequired: rule.content?.production?.kind==='existing'||Boolean(rule.replacement),
      beforeInsert: () => {
        if (getRun(row.id, row.mode).status !== row.status) fail(409, '本次任务已取消。');
        requireConnection(row);
      }
    });
    if(rule.content?.campaignId)dependencies.usage?.(row.mode,'distribution',{...rule.content,runId:row.id},{publicationId:row.publication_id},'distribution:'+row.publication_id);
    setRun(row, 'publication');
  }
  async function advance(row) {
    let rule = JSON.parse(row.spec);
    try {
      if (['release', 'review'].includes(row.status) && dependencies.publication(row.publication_id, row.mode)) {
        setRun(row, 'publication');
        return;
      }
      if (['pending', 'release', 'review'].includes(row.status)) requireConnection(row);
      const production = rule.content?.production;
      if (production && (production.kind !== 'ai'||rule.replacement)) {
        if (row.status === 'pending') {
          if (now() >= row.publish_at || now() - row.scheduled_at > startWindow) setRun(row, 'missed', '已错过本次执行时间。');
          else setRun(row, 'generating');
        } else if (row.status === 'generating') {
          requireConnection(row);
          const pinned = rule.preferLatest ? null : pinnedMedia(row);
          const result = rule.replacement
            ? {media:await dependencies.selectRecording(row.mode,rule.content.project.id,rule.replacement)}
            : pinned ? {media:pinned} : await dependencies.campaignMedia(row.mode, rule.content);
          if (result.issue) setRun(row, 'needs_material', result.issue);
          else if (result.media) claimMedia(row, rule, result.media);
          else saveExecution(row, rule);
        } else await release(row, rule);
        return;
      }
      const video = dependencies.video(row.generation_id, row.mode);
      if (row.status === 'pending') {
        if (now() >= row.publish_at || rule.retryQuoteLimit==null&&now()-row.scheduled_at>startWindow) { setRun(row, 'missed', '已错过本次执行时间。'); return; }
        if (video) { setRun(row, 'generating', null, video.credits); return; }
        if(rule.content?.campaignId) {
          const used=reservedBudget(row.mode,rule.content.campaignId);
          if(used>=budgetLimits(row.mode,rule).totalCredits){setRun(row,'failed','推广计划总积分预算已用完，未提交生成。',null,'plan-budget');return;}
        }
        const account = await dependencies.account(row.mode, rule.accountId);
        if (getRun(row.id, row.mode).status !== 'pending') return;
        requireConnection(row);
        if (rule.content && !rule.creative) {
          const historyQuery = () => db.prepare("SELECT spec FROM automation_run WHERE mode=? AND id<>? AND json_extract(spec,'$.content.project.id')=? AND json_extract(spec,'$.creative') IS NOT NULL ORDER BY updated DESC LIMIT 30").all(row.mode, row.id, rule.content.project.id)
            .map(item => { const previous = JSON.parse(item.spec); return { theme: previous.content.theme, ...previous.creative, accountId: previous.accountId }; });
          const history=historyQuery();
          const creative = await dependencies.compose(row.mode, { rule, account, history, scheduledAt: row.scheduled_at });
          if (getRun(row.id, row.mode).status !== 'pending') return;
          requireConnection(row);
          if(historyQuery().some(item=>samePrompt(item.prompt)===samePrompt(creative.prompt)))fail(422,'本次 AI 创意与近期记录重复，未提交视频生成。');
          rule = { ...rule, title: creative.title, description: creative.description, video: { ...rule.video, prompt: creative.prompt }, creative };
          db.prepare("UPDATE automation_run SET spec=?,updated=? WHERE id=? AND status='pending'").run(JSON.stringify(rule), now(), row.id);
        }
        let quote;
        try { quote = await dependencies.quote({ ...rule.video, id: row.generation_id }, row.mode); }
        catch(error) {
          if(rule.content?.campaignId&&error.upstreamStatus===402){
            setRun(row,'failed',error.message,null,'wallet-budget');
            return;
          }
          throw error;
        }
        transaction(() => {
          if (getRun(row.id, row.mode).status !== 'pending') return;
          if (production && dependencies.video(row.generation_id, row.mode)) {
            setRun(row, 'generating');
            return;
          }
          requireConnection(row);
          if (now() >= row.publish_at) { setRun(row, 'missed', '已错过本次执行时间。'); return; }
          const limits=budgetLimits(row.mode,rule);
          if (quote.credits > limits.maxCredits) {
            setRun(row,'failed',`报价 ${quote.credits} 积分，超过单次上限 ${limits.maxCredits}。`,quote.credits,'single-budget');return;
          }
          if(rule.retryQuoteLimit!=null&&quote.credits>rule.retryQuoteLimit) {
            setRun(row,'failed',`新报价 ${quote.credits} 积分超过已确认的 ${rule.retryQuoteLimit} 积分，请重新预览。`,quote.credits,'retry-quote');return;
          }
          if (rule.content?.campaignId) {
            const used=reservedBudget(row.mode,rule.content.campaignId);
            if (used+quote.credits>limits.totalCredits) { setRun(row,'failed','本次报价将超过推广计划的总积分上限，未提交生成。',quote.credits,'plan-budget');return; }
          }
          dependencies.generate({ ...quote.parameters, id: row.generation_id, credits: quote.credits }, row.mode);
          if(rule.content?.campaignId)dependencies.usage?.(row.mode,'videoGeneration',rule.content,
            {credits:quote.credits,model:quote.parameters.model,creditBasis:'quote'},'video:'+row.generation_id);
          db.prepare('UPDATE automation_run SET reserved_credits=reserved_credits+? WHERE id=?').run(quote.credits, row.id);
          setRun(row, 'generating', null, quote.credits);
        });
      } else if (row.status === 'generating') {
        if (['failed', 'expired'].includes(video?.status)) setRun(row, 'failed', video.error || '视频生成失败或已过期。');
        else if (video?.status === 'completed' && production) claimMedia(row, rule, {identity: row.mode === 'mock' ? video.id : video.url || video.id,
          format:video.parameters?.ratio,duration:video.parameters?.duration});
        else if (video?.status === 'completed') setRun(row, 'release');
        else db.prepare('UPDATE automation_run SET updated=? WHERE id=? AND status=?').run(now(), row.id, row.status);
      } else await release(row, rule);
    } catch (error) { setRun(row, 'failed', error.status ? error.message : '服务暂时无法完成此任务。'); }
  }
  let busy = false;
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      transaction(() => {
        for (const row of db.prepare('SELECT * FROM automation_rule WHERE enabled=1 AND next_at<=? ORDER BY next_at LIMIT 20').all(now())) {
          const next = nextTime(JSON.parse(row.spec), now());
          insertRun(row, row.next_at);
          db.prepare('UPDATE automation_rule SET next_at=?,enabled=?,revision=revision+1,updated=? WHERE id=?').run(next, Number(next !== null), now(), row.id);
        }
      });
      const work = db.prepare("SELECT * FROM automation_run WHERE status IN ('pending','generating','release','review') ORDER BY updated LIMIT 20").all();
      const claimedGroups = new Set();
      const active = work.filter(row => {
        if (row.status !== 'pending' && row.status !== 'generating') return true;
        if (claimedGroups.has(row.generation_id)) return false;
        claimedGroups.add(row.generation_id);
        return true;
      });
      const dynamic=active.filter(row=>row.status==='pending'&&JSON.parse(row.spec).content&&!JSON.parse(row.spec).creative);
      const others=active.filter(row=>!dynamic.includes(row));
      // Bound concurrent AI requests; regular generation polling and publication can continue independently.
      await Promise.all([Promise.all(others.map(advance)),(async()=>{for(let index=0;index<dynamic.length;index+=3)await Promise.all(dynamic.slice(index,index+3).map(advance));})()]);
    } finally { busy = false; }
  }
  // Campaign plans install immutable one-shot child rules only after plan confirmation.
  async function prepareBatch(mode, specs) {
    const unique = [...new Set(specs.map(spec => spec.accountId))];
    for (const id of unique) await dependencies.account(mode, id);
    const prepared = [];
    for (const spec of specs) {
      const kind = spec.content.production?.kind, captured = connection(mode, kind);
      const video = !kind || kind === 'ai'
        ? await dependencies.parameters({ ...spec.video, prompt: dynamicPreview, fileIds: spec.content.project.fileIds }, mode) : null;
      if (connection(mode, kind) !== captured) fail(409, '服务连接已变化，请重新确认推广计划。');
      prepared.push({ id: spec.id||randomUUID(), rule: validateRule(spec, video, spec.content), captured });
    }
    return { prepared };
  }
  function installBatch(mode, batch) {
    for (const {id,rule,captured} of batch.prepared) {
      if (connection(mode, rule.content.production?.kind) !== captured) fail(409, '服务连接已变化，请重新确认推广计划。');
      db.prepare('INSERT INTO automation_rule(id,mode,spec,connection,enabled,next_at,revision,updated) VALUES(?,?,?,?,0,NULL,1,?)').run(id, mode, JSON.stringify(rule), captured, now());
    }
  }
  function campaignRules(mode, campaignId) {
    return db.prepare("SELECT * FROM automation_rule WHERE mode=? AND json_extract(spec,'$.content.campaignId')=? ORDER BY json_extract(spec,'$.startsAt'),json_extract(spec,'$.accountId')").all(mode, campaignId);
  }
  function budgetTargets(mode, campaignId, runIds, planned) {
    const targets=runIds.map(id=>{
      const row=getRun(id,mode),rule=JSON.parse(row.spec);
      const video=dependencies.video(row.generation_id,mode);
      const recovery=generationRecovery(row,rule,video,dependencies.publication(row.publication_id,mode));
      if(rule.content?.campaignId!==campaignId||!recovery)fail(409,'所选排期已变化，或当前无法重新制作。');
      requireConnection(row);
      const publishAt=recoveryTime(planned,rule.zone,row.publish_at);
      const regenerate=recovery==='regenerate'||Boolean(video?.expiresAt&&video.expiresAt<=publishAt);
      return {row,rule,publishAt,recovery,regenerate,reuse:Boolean(video)&&!regenerate};
    });
    const remadeGroups=new Set(targets.filter(item=>item.regenerate).map(item=>item.row.generation_id));
    return targets.map(item=>remadeGroups.has(item.row.generation_id)?{...item,regenerate:true,reuse:false}:item);
  }
  async function previewBudgetRetries(mode,campaignId,runIds,planned) {
    const targets=budgetTargets(mode,campaignId,runIds,planned);
    const accounts=[...new Set(targets.map(({rule})=>rule.accountId))];
    const groups=new Map(targets.map(target=>[target.row.generation_id,target]));
    const quotes=new Map();
    for(let i=0;i<accounts.length;i+=6){
      await Promise.all(accounts.slice(i,i+6).map(id=>dependencies.account(mode,id)));
    }
    const jobs=[...groups];
    for(let i=0;i<jobs.length;i+=6){
      await Promise.all(jobs.slice(i,i+6).map(async ([key,target])=>{
        const credits=target.reuse?0:(await dependencies.quote({...target.rule.video,id:randomUUID()},mode)).credits;
        if(!Number.isSafeInteger(credits)||credits<0||credits>2_000_000_000)fail(422,'无法确定本次重试的积分报价。');
        quotes.set(key,credits);
      }));
    }
    return {reserved:reservedBudget(mode,campaignId),credits:[...quotes.values()].reduce((sum,value)=>sum+value,0),
      items:targets.map(({row,rule,publishAt,reuse,recovery,regenerate})=>({
        id:row.id,accountId:rule.accountId,day:rule.content.day,theme:rule.content.theme,
        policy:rule.policy,zone:rule.zone,publishAt,updated:row.updated,groupId:row.generation_id,reuse,
        reason:budgetFailure(row)||recovery,recovery,regenerate,error:row.error,credits:quotes.get(row.generation_id)
      }))};
  }
  function applyCampaignBudget(mode,campaignId,limits,preview) {
    const targets=budgetTargets(mode,campaignId,preview.items.map(item=>item.id),preview.planned);
    if(targets.some(({row,publishAt,reuse,recovery,regenerate},index)=>{
      const item=preview.items[index];
      return row.updated!==item.updated||row.error!==item.error||row.generation_id!==item.groupId||publishAt!==item.publishAt||
        reuse!==item.reuse||regenerate!==item.regenerate||recovery!==item.recovery||(budgetFailure(row)||recovery)!==item.reason;
    }))fail(409,'排期或成片状态已变化，请重新预览。');
    if(reservedBudget(mode,campaignId)+preview.credits>limits.totalCredits)fail(409,'当前已预留积分加上重试报价会超过计划总上限，请重新预览。');
    const timestamp=now();
    for(const row of campaignRules(mode,campaignId)){
      const rule=JSON.parse(row.spec);
      if(!rule.video||wallTime(rule.startsAt,rule.zone)<=timestamp||db.prepare('SELECT 1 FROM automation_run WHERE rule_id=? LIMIT 1').get(row.id))continue;
      const next={...rule,maxCredits:limits.maxCredits,content:{...rule.content,totalCredits:limits.totalCredits}};
      db.prepare('UPDATE automation_rule SET spec=?,revision=revision+1,updated=? WHERE id=?').run(JSON.stringify(next),timestamp,row.id);
    }
    const newGenerations=new Map();
    for(const [index,{row,rule,publishAt,regenerate}] of targets.entries()){
      const retries=[...(rule.budgetRetries||[]),{at:timestamp,error:row.error,scheduledAt:row.scheduled_at,publishAt:row.publish_at,lastQuote:row.credits,
        ...(regenerate?{generationId:row.generation_id}:{})}];
      const next={...rule,maxCredits:limits.maxCredits,content:{...rule.content,totalCredits:limits.totalCredits},
        budgetRetries:retries,retryQuoteLimit:preview.items[index].credits};
      if(regenerate){
        if(!newGenerations.has(row.generation_id))newGenerations.set(row.generation_id,randomUUID());
        delete next.media;
      }
      db.prepare(`UPDATE automation_run SET spec=?,scheduled_at=?,publish_at=?,generation_id=?,status='pending',error=NULL,
        failure_code=NULL,credits=NULL,updated=? WHERE id=?`).run(JSON.stringify(next),timestamp,publishAt,
          newGenerations.get(row.generation_id)??row.generation_id,timestamp,row.id);
    }
  }
  function replaceFutureBatch(mode,campaignId,batch){
    for(const {id,rule,captured} of batch.prepared){
      const row=getRule(id,mode),before=viewRule(row);
      if(before.content?.campaignId!==campaignId||before.content.day!==rule.content.day||
        wallTime(before.startsAt,before.zone)<=now()||db.prepare('SELECT 1 FROM automation_run WHERE rule_id=? LIMIT 1').get(id)){
        fail(409,'所选期次已有账号开始执行，请刷新制作安排。');
      }
      if(connection(mode,rule.content.production?.kind)!==captured)fail(409,'服务连接已变化，请重新确认。');
      db.prepare('UPDATE automation_rule SET spec=?,connection=?,revision=revision+1,updated=? WHERE id=?')
        .run(JSON.stringify(rule),captured,now(),id);
    }
  }
  function campaignState(mode, campaignId) {
    const rules = campaignRules(mode,campaignId);
    const rows = db.prepare("SELECT * FROM automation_run WHERE mode=? AND json_extract(spec,'$.content.campaignId')=? ORDER BY scheduled_at").all(mode,campaignId);
    const completed=rows.flatMap(row=>{
      const {content,media}=JSON.parse(row.spec);
      if(!content.production)return [];
      if(media?.reference)return [JSON.stringify(media.reference)];
      return media&&content.production.kind==='ai'?[row.generation_id]:[];
    });
    const distributionAttempts=rows.reduce((sum,row)=>sum+(dependencies.publication(row.publication_id,mode)?1:0)+
      (JSON.parse(row.spec).previousPublications?.length||0),0);
    return { rules: rules.map(viewRule), runs: rows.map(viewRun), reservedCredits: rows.reduce((sum,row)=>sum+row.reserved_credits,0),
      completedProductions:new Set(completed).size, distributionAttempts };
  }
  function controlBatch(mode, campaignId, action) {
    const rules = campaignRules(mode,campaignId);
    const available = [];
    for (const row of rules) {
      const rule = JSON.parse(row.spec);
      if (action === 'enable') {
        if (db.prepare('SELECT 1 FROM automation_run WHERE rule_id=? LIMIT 1').get(row.id)) continue;
        const next = nextTime(rule,now());
        if (next !== null) {requireConnection(row);available.push({row,next});}
      } else available.push({row, next:null});
    }
    if (action === 'enable' && !available.length) fail(409,'没有尚未执行的未来排期，请制定新的推广计划。');
    for (const {row,next} of available) db.prepare('UPDATE automation_rule SET enabled=?,next_at=?,revision=revision+1,updated=? WHERE id=?').run(Number(next!==null),next,now(),row.id);
  }
  function removeUnstartedBatch(mode,campaignId) {
    for(const row of campaignRules(mode,campaignId)) {
      if(row.enabled || db.prepare('SELECT 1 FROM automation_run WHERE rule_id=? LIMIT 1').get(row.id)) fail(409,'已开始执行的推广计划须保留历史，请创建新的计划。');
      db.prepare('DELETE FROM automation_rule WHERE id=?').run(row.id);
    }
  }
  return { list, save, manage, review, approveGroup, replaceRecording, changeDestination, tick, prepareBatch, installBatch, replaceFutureBatch, campaignState, previewBudgetRetries, applyCampaignBudget, controlBatch, removeUnstartedBatch,
    rule: (mode, id) => viewRule(getRule(id, mode)), run: (mode, id) => viewRun(getRun(id, mode)) };
}
