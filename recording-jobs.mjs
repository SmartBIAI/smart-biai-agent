import { extname, join } from 'node:path';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { analyzeRecording } from './recording-analysis.mjs';
import { recordingEditPlan, recordingLayouts, recordingTitle, renderRecording, validateRecordingEdits } from './recording-media.mjs';
import { defaultDoubaoSpeaker } from './doubao-tts.mjs';
import { validSpeaker } from './voice-catalog.mjs';
import { recordingExports, reviewCriteria, reviewCsv } from './recording-exports.mjs';

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const uuid = value => typeof value === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value);
const maxDrafts = 5;
const maxSources = 5;

function shortText(value, max) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '';
}

function draftSpec(input, analysis, current, trusted = false) {
  const title = shortText(input?.title ?? current?.title, 58);
  const goal = shortText(input?.goal ?? current?.goal, 140);
  const format = input?.format ?? current?.format;
  const voiceId = input?.voiceId ?? current?.voiceId ?? '';
  const voiceRate = current?.voiceRate;
  const description = shortText(input?.description ?? current?.description, 800);
  const cta = shortText(input?.cta ?? current?.cta, 64);
  if (!title || !Object.hasOwn(recordingLayouts, format)) fail(422, '请填写成片标题并选择 16:9 或 9:16。');
  if (voiceId !== '' && !validSpeaker(voiceId)) fail(422, '请输入有效的豆包音色 ID。');
  const source = input?.shots ?? current?.shots;
  const origin = trusted ? source : current?.shots;
  const shots = validateRecordingEdits(source, analysis.sources ?? analysis.duration, true).map(shot => {
    const original = origin?.find(item => item.sourceId === shot.sourceId && item.start === shot.start && item.end === shot.end && item.text === shot.text);
    return original?.factIds?.length ? { ...shot, factIds: original.factIds } : shot;
  });
  return { title, goal, format, ...(description ? { description } : {}), ...(cta ? { cta } : {}), ...(voiceId ? { voiceId } : {}), ...(Number.isInteger(voiceRate) ? { voiceRate } : {}), shots };
}

export function createRecordingJobs(db, { directory, file, project, analyze = analyzeRecording, render = renderRecording, narration, voices,usage }) {
  db.exec(`CREATE TABLE IF NOT EXISTS recording_batch (
    id TEXT PRIMARY KEY, mode TEXT NOT NULL, project_id TEXT NOT NULL, file_id TEXT NOT NULL,
    file_name TEXT NOT NULL, analysis TEXT, created INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS recording_variant (
    batch_id TEXT NOT NULL REFERENCES recording_batch(id), purpose TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL, result TEXT, error TEXT, edits TEXT,
    PRIMARY KEY (batch_id, purpose)
  );
  CREATE TABLE IF NOT EXISTS recording_revision (
    batch_id TEXT NOT NULL, purpose TEXT NOT NULL, revision INTEGER NOT NULL, result TEXT NOT NULL, review TEXT, created INTEGER,
    PRIMARY KEY (batch_id, purpose, revision)
  );
  UPDATE recording_variant SET status='queued' WHERE status='working';`);
  const batchColumns = new Set(db.prepare('PRAGMA table_info(recording_batch)').all().map(column => column.name));
  const variantColumns = new Set(db.prepare('PRAGMA table_info(recording_variant)').all().map(column => column.name));
  for (const [name, type] of [['stage', 'TEXT'], ['goals', 'TEXT'], ['analysis_error', 'TEXT'], ['project_snapshot', 'TEXT'], ['source_files', 'TEXT'], ['analysis_progress', 'TEXT']]) {
    if (!batchColumns.has(name)) db.exec(`ALTER TABLE recording_batch ADD COLUMN ${name} ${type}`);
  }
  if (!batchColumns.has('language')) db.exec('ALTER TABLE recording_batch ADD COLUMN language TEXT');
  if (!batchColumns.has('workspace_id')) db.exec("ALTER TABLE recording_batch ADD COLUMN workspace_id TEXT NOT NULL DEFAULT 'default'");
  for (const [name, type] of [['edits', 'TEXT'], ['spec', 'TEXT'], ['draft_revision', 'INTEGER NOT NULL DEFAULT 1']]) {
    if (!variantColumns.has(name)) db.exec(`ALTER TABLE recording_variant ADD COLUMN ${name} ${type}`);
  }
  db.exec("UPDATE recording_batch SET stage='queued', analysis_progress=NULL WHERE stage='analyzing'");

  const batches = db.prepare('SELECT * FROM recording_batch WHERE mode=? AND id=?');
  const variants = db.prepare('SELECT * FROM recording_variant WHERE batch_id=? ORDER BY rowid');
  const selectVariant = db.prepare('SELECT * FROM recording_variant WHERE batch_id=? AND purpose=?');
  const revisions = db.prepare('SELECT revision,created,result,review FROM recording_revision WHERE batch_id=? AND purpose=? ORDER BY revision DESC');
  const selectRevision = db.prepare('SELECT result,review,created FROM recording_revision WHERE batch_id=? AND purpose=? AND revision=?');
  const saveRevision = db.prepare('INSERT INTO recording_revision(batch_id,purpose,revision,result,created) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING');
  const work = db.prepare(`SELECT b.*,v.purpose,v.revision,v.edits,v.result,v.spec FROM recording_variant v JOIN recording_batch b ON b.id=v.batch_id
    WHERE v.status='queued' ORDER BY b.created, v.rowid LIMIT 1`);
  const analysisWork = db.prepare("SELECT * FROM recording_batch WHERE stage='queued' ORDER BY created LIMIT 1");
  const activeAnalyses = db.prepare("SELECT * FROM recording_batch WHERE mode=? AND project_id=? AND stage IN ('queued','analyzing') ORDER BY created");
  const storeProgress = db.prepare("UPDATE recording_batch SET analysis_progress=? WHERE id=? AND stage='analyzing'");
  const insertDraft = db.prepare("INSERT INTO recording_variant(batch_id,purpose,status,spec) VALUES (?,?,'draft',?)");
  const batchPath = id => join(directory, 'recording-renders', id);
  let busy = false;

  function find(mode, id) {
    if (!uuid(id)) fail(400, '请选择有效的制作批次。');
    const row = batches.get(mode, id);
    if (!row) fail(404, '找不到当前模式中的制作批次。');
    return row;
  }

  const sourceFiles = row => JSON.parse(row.source_files) ?? [{ id: row.file_id, name: row.file_name }];
  const sourceDetails = (row, analysis) => analysis?.sources ?? sourceFiles(row).map(item => ({ ...item, duration: analysis?.duration }));

  function view(row) {
    const analysis = JSON.parse(row.analysis);
    return {
      id: row.id, projectId: row.project_id, fileName: row.file_name, created: row.created, language:row.language??'auto',
      analyzed: Boolean(analysis), stage: row.stage, analysisError: row.analysis_error || analysis?.automaticIssue,
      analysisProgress: JSON.parse(row.analysis_progress), goals: JSON.parse(row.goals)?.join('\n') ?? '',
      evidence: analysis?.evidence, sourceDuration: analysis?.duration, sourceFileId: row.file_id,
      sources: sourceDetails(row, analysis).map(({id,name,duration,evidence}) => ({id,name,duration,evidence})),
      scenes: analysis?.steps?.map(({label, start, end, sourceId}) => ({label, start, end, sourceId})),
      clips: variants.all(row.id).map(item => {
        const result = item.result ? JSON.parse(item.result) : null;
        const spec = JSON.parse(item.spec);
        const history = revisions.all(row.id, item.purpose).map(saved => {
          const output = JSON.parse(saved.result);
          return { revision: saved.revision, created: saved.created, review: JSON.parse(saved.review), exports: output.exports, title: output.title };
        });
        if (result && !history.some(entry => entry.revision === result.revision)) {
          history.unshift({ revision: result.revision, exports: result.exports, title: result.title });
        }
        return { purpose: item.purpose, title: spec?.title ?? recordingTitle(item.purpose), goal: spec?.goal,
          format: spec?.format, voiceId: spec?.voiceId, draftRevision: spec ? item.draft_revision : undefined,
          draftReady: item.status === 'draft' && Boolean(spec?.shots.length),
          plannedDuration: spec?.shots.reduce((total, shot) => total + shot.end - shot.start, 0),
          revision: item.revision, status: item.status, error: item.error, result, history,
          review: history.find(entry => entry.revision === result?.revision)?.review,
          editable: Boolean(row.analysis && ['draft', 'completed', 'failed'].includes(item.status)) };
      })
    };
  }

  function list(mode, projectId) {
    project(mode, projectId);
    return db.prepare('SELECT * FROM recording_batch WHERE mode=? AND project_id=? ORDER BY created DESC LIMIT 30').all(mode, projectId).map(view);
  }

  async function create(mode, body, {projectSnapshot,actor,reusePending = false} = {}) {
    const ids = body.fileIds ?? [body.fileId];
    if (!uuid(body.id) || !Array.isArray(ids) || !ids.length || ids.length > maxSources || !ids.every(uuid) || new Set(ids).size !== ids.length) {
      fail(400, `请选择 1 至 ${maxSources} 个有效且不重复的源视频。`);
    }
    const selected = project(mode, body.projectId);
    const files = await Promise.all(ids.map(file));
    if (files.some(source => !['.mp4', '.mov'].includes(extname(source.name).toLowerCase()) || source.size > 100 * 1024 * 1024)) {
      fail(422, '请选择 100 MB 以内的 MP4 或 MOV 源视频。');
    }
    const [primary] = files;
    const existing = db.prepare('SELECT * FROM recording_batch WHERE id=?').get(body.id);
    if (existing) {
      if (existing.mode !== mode || existing.project_id !== selected.id || JSON.stringify(sourceFiles(existing).map(item => item.id)) !== JSON.stringify(ids)) {
        fail(409, '该批次编号已被其他源视频使用。');
      }
      return view(existing);
    }
    const goals = typeof body.goals === 'string' ? body.goals.split(/\r?\n/).map(line => shortText(line, 140)).filter(Boolean).slice(0, ids.length > 1 ? 1 : maxDrafts) : [];
    const facts = projectSnapshot ?? selected;
    const snapshot = Object.fromEntries(['name', 'revision', 'facts', 'sellingPoints', 'audience', 'brand', 'constraints', 'productVersion', 'featureStatus', 'cta', 'industryDetails']
      .filter(key => facts[key] !== undefined).map(key => [key, facts[key]]));
    const language = body.language ?? 'auto';
    if (!['auto', 'zh-CN', 'en'].includes(language)) fail(422, '请选择跟随原片、简体中文或英语旁白。');
    const encodedGoals = JSON.stringify(goals);
    if (reusePending) {
      const encodedIds = JSON.stringify(ids);
      const duplicate = activeAnalyses.all(mode, selected.id).find(row =>
        row.goals === encodedGoals && (row.language ?? 'auto') === language && JSON.stringify(sourceFiles(row).map(item => item.id)) === encodedIds);
      if (duplicate) return view(duplicate);
    }
    db.prepare(`INSERT INTO recording_batch(id,mode,project_id,file_id,file_name,created,stage,goals,project_snapshot,language,source_files) VALUES (?,?,?,?,?,?,'queued',?,?,?,?)`)
      .run(body.id, mode, selected.id, primary.id, primary.name, Date.now(), encodedGoals, JSON.stringify(snapshot), language,
        ids.length > 1 ? JSON.stringify(files.map(({id,name}) => ({id,name}))) : null);
    usage?.(mode,'productionRequested',{projectId:selected.id,productionId:body.id},{actor,source:'recording'},'recording:'+body.id);
    return view(find(mode, body.id));
  }

  function variant(id, purpose) {
    if (!uuid(purpose) && !recordingTitle(purpose)) fail(404, '找不到这条成片。');
    const item = selectVariant.get(id, purpose);
    if (!item) fail(404, '找不到这条成片。');
    return item;
  }

  function suggestions(mode, projectId, draft) {
    if (!voices) return undefined;
    const settings = narration?.(mode);
    const text = draft.text ?? draft.shots?.map(shot => shot.text).join('\n') ?? '';
    return voices.recommend(settings?.scope, project(mode, projectId), { ...draft, text });
  }

  function applyVoice(mode, projectId, draft) {
    const config = narration?.(mode);
    if (!config?.key) return draft;
    const candidate = draft.voiceId || suggestions(mode, projectId, draft)?.recommended[0]?.id || config.speaker || defaultDoubaoSpeaker;
    return { ...draft, voiceId: candidate, voiceRate: draft.voiceRate ?? config.speechRate ?? 0 };
  }

  function addDraft(mode, id) {
    const batch = find(mode, id);
    if (batch.stage !== 'ready') fail(409, '请先完成原片分析。');
    if (variants.all(id).length >= maxDrafts) fail(422, `每个批次最多保留 ${maxDrafts} 条成片。`);
    const purpose = randomUUID();
    const analysis = JSON.parse(batch.analysis);
    insertDraft.run(id, purpose, JSON.stringify({ title: '自定义成片', goal: '', format: analysis.wide ? '16:9' : '9:16', shots: [] }));
    return { batch: view(batch), purpose };
  }

  function edit(mode, id, purpose) {
    const batch = find(mode, id);
    const item = variant(id, purpose);
    if (!batch.analysis || !['draft', 'completed', 'failed'].includes(item.status)) fail(409, '请等这条视频制作完成后再改片。');
    const analysis = JSON.parse(batch.analysis);
    const spec = JSON.parse(item.spec);
    const recommendations = spec ? suggestions(mode, batch.project_id, spec) : undefined;
    if (spec) return { ...spec, recommendations, voiceReady: Boolean(narration?.(mode)?.key), revision: item.status === 'draft' ? item.draft_revision : item.revision,
      sourceDuration: analysis.duration, scenes: analysis.steps ?? [], layouts: recordingLayouts, retryDraft: item.status === 'failed',
      sources: sourceDetails(batch, analysis).map(({id,name,duration}) => ({id,name,duration})),
      shots: spec.shots.length ? spec.shots : [{ start: null, end: null, text: '' }] };
    const plan = recordingEditPlan(analysis, purpose, JSON.parse(item.result), JSON.parse(item.edits));
    return { ...plan, revision: item.revision, title: recordingTitle(purpose), retryDraft: item.status === 'failed' && Boolean(item.edits) };
  }

  function saveDraft(mode, id, purpose, body) {
    const batch = find(mode, id);
    const item = variant(id, purpose);
    if (item.status !== 'draft' || item.draft_revision !== body.revision) fail(409, '成片草稿已变化，请重新打开。');
    const spec = draftSpec(body, JSON.parse(batch.analysis), JSON.parse(item.spec));
    db.prepare('UPDATE recording_variant SET spec=?, draft_revision=draft_revision+1 WHERE batch_id=? AND purpose=?').run(JSON.stringify(spec), id, purpose);
    if (spec.voiceId && typeof body.voiceId === 'string') voices?.remember(batch.project_id, spec.voiceId);
    return view(batch);
  }

  function confirm(mode, id, selected) {
    const batch = find(mode, id);
    if (batch.stage !== 'ready' || !Array.isArray(selected) || selected.length < 1 || selected.length > maxDrafts) fail(422, '请选择要制作的成片草稿。');
    const analysis = JSON.parse(batch.analysis);
    const items = new Map();
    for (const choice of selected) {
      if (!uuid(choice?.purpose) || items.has(choice.purpose)) fail(422, '请选择有效且不重复的成片草稿。');
      const item = variant(id, choice.purpose);
      if (item.draft_revision !== choice.revision) fail(409, '成片草稿已变化，请重新确认。');
      items.set(choice.purpose, item.status === 'draft' ? applyVoice(mode, batch.project_id, draftSpec(JSON.parse(item.spec), analysis, null, true)) : null);
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      const enqueue = db.prepare("UPDATE recording_variant SET spec=?, status='queued' WHERE batch_id=? AND purpose=? AND status='draft'");
      for (const [purpose, spec] of items) if (spec) enqueue.run(JSON.stringify(spec), id, purpose);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    return view(batch);
  }

  function redo(mode, id, purpose, revision, edits, changes) {
    const batch = find(mode, id);
    const item = variant(id, purpose);
    if (revision !== item.revision || !['completed', 'failed'].includes(item.status)) fail(409, '这条视频的状态已变化，请刷新后重试。');
    let saved = null;
    let spec = JSON.parse(item.spec);
    if (edits !== undefined) {
      if (!batch.analysis) fail(409, '请等原片分析完成后再调整选段。');
      const analysis = JSON.parse(batch.analysis);
      if (spec) spec = draftSpec({ ...changes, shots: edits }, analysis, spec);
      else saved = JSON.stringify(validateRecordingEdits(edits, analysis.duration));
    }
    if (spec) spec = applyVoice(mode, batch.project_id, spec);
    const nextSpec = spec ? JSON.stringify(spec) : null;
    const changed = db.prepare(`UPDATE recording_variant SET revision=revision+1,status='queued',error=NULL,edits=COALESCE(?,edits),spec=COALESCE(?,spec)
      WHERE batch_id=? AND purpose=? AND revision=? AND status IN ('completed','failed')`).run(saved, nextSpec, id, purpose, revision);
    if (!changed.changes) fail(409, '这条视频的状态已变化，请刷新后重试。');
    if (spec?.voiceId && edits !== undefined && typeof changes?.voiceId === 'string') voices?.remember(batch.project_id, spec.voiceId);
    return view(batch);
  }

  async function source(mode, id, fileId) {
    const row = find(mode, id);
    const selected = fileId == null ? row.file_id : fileId;
    if (!sourceFiles(row).some(item => item.id === selected)) fail(404, '找不到本批次的这段原片。');
    return file(selected);
  }

  function revisionResult(mode, id, purpose, requested) {
    const batch = find(mode, id);
    const item = variant(id, purpose);
    const current = JSON.parse(item.result);
    const revision = requested ?? current?.revision;
    if (!Number.isSafeInteger(revision) || revision < 1) fail(404, '找不到这版成片。');
    const saved = selectRevision.get(id, purpose, revision);
    const result = saved ? JSON.parse(saved.result) : current?.revision === revision ? current : null;
    if (!result) fail(404, '找不到这版成片。');
    return { batch, item, revision, result, review: saved ? JSON.parse(saved.review) : null, created: saved?.created };
  }

  async function artifact(mode, id, purpose, requested, type = 'video') {
    const { revision, result } = revisionResult(mode, id, purpose, requested);
    if (type !== 'video' && !result.exports?.includes(type)) fail(404, '这版成片没有此附件。');
    const [filename, extension] = recordingExports[type];
    const path = join(batchPath(id), purpose, String(revision), filename);
    try { return { path, size: (await stat(path)).size, revision, extension }; }
    catch { fail(404, '成片文件已不可用，请重新制作。'); }
  }

  function review(mode, id, purpose, body) {
    const current = revisionResult(mode, id, purpose, body.revision);
    if (current.item.status !== 'completed' || current.item.revision !== body.revision) fail(409, '请审核当前已完成的成片版本。');
    if ((current.review?.updated ?? null) !== (body.previous ?? null)) fail(409, '审核结果已更新，请刷新后重试。');
    const scores = Object.fromEntries(reviewCriteria.map(name => [name, body.scores?.[name]]));
    if (Object.values(scores).some(score => ![0, 1, 2].includes(score))) fail(422, '请为五项质量检查分别评分。');
    const status = body.status;
    const notes = shortText(body.notes, 1200);
    const total = Object.values(scores).reduce((sum, score) => sum + score, 0);
    if (status === 'approved' && (total < 8 || scores.accuracy < 2 || body.blocker !== false)) fail(422, '通过审核需要至少 8 分，确认事实和来源无误且不存在隐私或真实性问题。');
    if (status !== 'approved' && (status !== 'changes_requested' || !notes)) fail(422, '请填写需要修改的原因。');
    const editingMinutes = body.editingMinutes ?? null;
    if (editingMinutes !== null && (!Number.isFinite(editingMinutes) || editingMinutes < 0 || editingMinutes > 1440)) fail(422, '请输入有效的人工处理耗时。');
    const cost = body.cost ?? null;
    if (cost !== null && (!Number.isFinite(cost) || cost < 0 || cost > 100_000)) fail(422, '请输入有效的成本（元）。');
    const value = { status, scores, total, blocker: body.blocker === true, notes, editingMinutes, cost, updated: Math.max(Date.now(), (current.review?.updated ?? 0) + 1) };
    saveRevision.run(id, purpose, body.revision, JSON.stringify(current.result), current.created ?? null);
    db.prepare('UPDATE recording_revision SET review=? WHERE batch_id=? AND purpose=? AND revision=?').run(JSON.stringify(value), id, purpose, body.revision);
    usage?.(mode,'qualityReview',{projectId:current.batch.project_id,productionId:id},{actor:body.actor,status,score:total,notes,editingMinutes,
      ...(cost!==null?{amount:cost,currency:'CNY',estimated:true,basis:'manual'}:{})},'quality:'+id+':'+purpose+':'+body.revision+':'+value.updated);
    return view(current.batch);
  }

  function report(mode, id, purpose, requested) {
    const { batch, result, review, revision, created } = revisionResult(mode, id, purpose, requested);
    const analysis = JSON.parse(batch.analysis);
    const source = { fileId: batch.file_id, name: batch.file_name, duration: analysis?.duration, sha256: analysis?.sha256 };
    const sources = analysis?.sources?.map(({id,name,duration,sha256}) => ({fileId:id,name,duration,sha256}));
    const names = new Map(sources?.map(item => [item.fileId, item.name]));
    const shots = (result.shots ?? []).map((shot, index) => ({ ...shot, ...(shot.sourceId ? {sourceName:names.get(shot.sourceId)} : {}),
      retained: result.sourceRanges?.[index],
      evidence: (analysis?.steps ?? []).filter(step => step.sourceId === shot.sourceId && Math.min(step.end, shot.end) - Math.max(step.start, shot.start) > .1),
      facts: (analysis?.facts ?? []).filter(fact => shot.factIds?.includes(fact.id)) }));
    return { revision, created, source, ...(sources ? { sources } : {}), title: result.title ?? recordingTitle(purpose), duration: result.duration, format: result.format ?? '9:16', language:batch.language??'auto',
      renderSeconds: result.renderSeconds, quality: result.quality, review, shots };
  }

  function approved(mode, { batchId, purpose, revision }, currentOnly = false) {
    const version = revisionResult(mode, batchId, purpose, revision);
    if (version.review?.status !== 'approved' || (currentOnly &&
        (version.item.status !== 'completed' || version.item.revision !== revision))) fail(409, '请先通过当前成片版本的审核，再确认发布。');
    return version.result;
  }

  function completed(mode, {batchId, purpose, revision}, projectId) {
    const {batch, result} = revisionResult(mode, batchId, purpose, revision);
    if (projectId && batch.project_id !== projectId) fail(422, '请选择该项目的成片版本。');
    return result;
  }

  function reviewSheet(mode, id) {
    const batch = view(find(mode, id));
    const states = { draft: '草稿', queued: '等待制作', working: '制作中', completed: '已完成', failed: '失败' };
    const status = { approved: '通过', changes_requested: '待修改' };
    return reviewCsv(batch.clips.flatMap(clip => {
      const history = clip.history.some(item => item.revision === clip.revision) ? clip.history : [{ revision: clip.revision }, ...clip.history];
      return history.map(({ revision, review }) => {
        const saved = selectRevision.get(id, clip.purpose, revision);
        const result = saved ? JSON.parse(saved.result) : clip.result?.revision === revision ? clip.result : null;
        return [result?.title ?? clip.title, revision, revision === clip.revision ? states[clip.status] : '历史成片', status[review?.status] ?? '待审核',
          review?.total, ...reviewCriteria.map(key => review?.scores?.[key]), review?.blocker ? '是' : review ? '否' : '', review?.notes,
          review?.editingMinutes, review?.cost, result?.renderSeconds, revision === clip.revision ? clip.error : ''];
      });
    }));
  }

  async function tick() {
    if (busy) return;
    const row = work.get();
    if (!row) {
      const pending = analysisWork.get();
      if (!pending) return;
      busy = true;
      const started=Date.now(),context={projectId:pending.project_id,productionId:pending.id};
      let status='failed';
      try {
        const sources = sourceFiles(pending);
        const onProgress = (phase, completed = 0) => storeProgress.run(
          JSON.stringify({ phase, completed, total: sources.length, updatedAt: Date.now() }), pending.id);
        db.prepare("UPDATE recording_batch SET stage='analyzing' WHERE id=?").run(pending.id);
        onProgress('checking');
        const files = await Promise.all(sources.map(item => file(item.id)));
        const analysis = await analyze(files.length === 1 ? files[0].path : files, join(batchPath(pending.id), 'analysis'), { mode: pending.mode, goals: JSON.parse(pending.goals),
          project: JSON.parse(pending.project_snapshot), language: pending.language ?? 'auto', workflow: true, onProgress,
          usage:(kind,detail)=>usage?.(pending.mode,kind,context,detail) });
        onProgress('saving', sources.length);
        for (const source of files) {
          if (!(source.size > 0)) continue;
          const hash = createHash('sha256');
          for await (const chunk of createReadStream(source.path)) hash.update(chunk);
          const metadata = files.length === 1 ? analysis : analysis.sources.find(item => item.id === source.id);
          metadata.sha256 = hash.digest('hex');
        }
        const drafts = (analysis.drafts ?? []).slice(0, maxDrafts).flatMap(item => {
          try { return [draftSpec(item, analysis, null, true)]; } catch { return []; }
        });
        db.exec('BEGIN IMMEDIATE');
        try {
          for (const draft of drafts) insertDraft.run(pending.id, randomUUID(), JSON.stringify(draft));
          const { drafts: suggestions, ...metadata } = analysis;
          db.prepare("UPDATE recording_batch SET stage='ready', analysis=?, analysis_progress=NULL WHERE id=?").run(JSON.stringify(metadata), pending.id);
          db.exec('COMMIT');
          status='completed';
        } catch (error) { db.exec('ROLLBACK'); throw error; }
      } catch (error) {
        db.prepare("UPDATE recording_batch SET stage='failed', analysis_error=? WHERE id=?").run(
          error.status ? error.message : '原片分析失败，请检查文件或重新上传。', pending.id);
        console.error(`Recording analysis failed (${pending.id}):`, error.status || error.code || error.name);
      } finally {
        busy = false;
        usage?.(pending.mode,'recordingAnalysis',context,{status,seconds:(Date.now()-started)/1000});
      }
      return;
    }
    busy = true;
    db.prepare("UPDATE recording_variant SET status='working' WHERE batch_id=? AND purpose=?").run(row.id, row.purpose);
    let analysis;
    const context={projectId:row.project_id,productionId:row.id};
    const started=Date.now();
    let status='failed';
    try {
      const files = await Promise.all(sourceFiles(row).map(item => file(item.id)));
      const source = files.length === 1 ? files[0].path : files;
      const edits = JSON.parse(row.edits);
      const previous = JSON.parse(row.result);
      const spec = JSON.parse(row.spec);
      analysis = JSON.parse(row.analysis);
      if (!analysis || (!spec && row.revision > 1 && !edits && !previous && !analysis.plan?.clips?.[row.purpose])) {
        analysis = await analyze(source, join(batchPath(row.id), 'analysis'), { mode: row.mode });
        db.prepare('UPDATE recording_batch SET analysis=? WHERE id=?').run(JSON.stringify(analysis), row.id);
      }
      const manualOnly = Boolean(edits && (!previous || previous.manualOnly) && !analysis.plan?.clips?.[row.purpose]);
      const configured=narration?.(row.mode);
      const voiceConfig=configured?{...configured,onUsage:detail=>usage?.(row.mode,'voiceSynthesis',context,detail)}:null;
      const result = await render(source, analysis, row.purpose, row.revision, join(batchPath(row.id), row.purpose, String(row.revision)), row.mode, edits, manualOnly, previous, spec, voiceConfig);
      const now = Date.now();
      const rendered = JSON.stringify({ ...result, revision: row.revision, renderSeconds: (now - started) / 1000, ...(manualOnly ? { manualOnly } : {}) });
      db.exec('BEGIN IMMEDIATE');
      try {
        if (previous) saveRevision.run(row.id, row.purpose, previous.revision, JSON.stringify(previous), null);
        saveRevision.run(row.id, row.purpose, row.revision, rendered, now);
        db.prepare("UPDATE recording_variant SET status='completed',result=?,error=NULL WHERE batch_id=? AND purpose=?").run(rendered, row.id, row.purpose);
        db.exec('COMMIT');
        status='completed';
      } catch (error) { db.exec('ROLLBACK'); throw error; }
      voices?.verify(voiceConfig?.scope, result.voiceId);
    } catch (error) {
      const message = error.status ? error.message : '服务端未能制作成片，请检查录像及渲染环境后重试。';
      if (!error.status) console.error('Recording Worker failed:', error.code || error.name);
      if (analysis) db.prepare("UPDATE recording_variant SET status='failed',error=? WHERE batch_id=? AND purpose=?").run(message, row.id, row.purpose);
      else db.prepare("UPDATE recording_variant SET status='failed',error=? WHERE batch_id=? AND status IN ('queued','working')").run(message, row.id);
    } finally { usage?.(row.mode,'render',context,{status,seconds:(Date.now()-started)/1000,revision:row.revision,purpose:row.purpose},
      status==='completed'?'render:'+row.id+':'+row.purpose+':'+row.revision:undefined);busy = false; }
  }

  return { list, get: (mode, id) => view(find(mode, id)), create, edit, saveDraft, addDraft, confirm, redo, source, artifact, review, report, approved, completed, reviewSheet, tick, suggestions };
}
