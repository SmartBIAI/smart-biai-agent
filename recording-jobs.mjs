import { extname, join } from 'node:path';
import { stat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { analyzeRecording } from './recording-analysis.mjs';
import { recordingEditPlan, recordingLayouts, recordingTitle, renderRecording, validateRecordingEdits } from './recording-media.mjs';
import { defaultDoubaoSpeaker } from './doubao-tts.mjs';
import { validSpeaker } from './voice-catalog.mjs';

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const uuid = value => typeof value === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value);
const maxDrafts = 5;

function shortText(value, max) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '';
}

function draftSpec(input, duration, current) {
  const title = shortText(input?.title ?? current?.title, 58);
  const goal = shortText(input?.goal ?? current?.goal, 140);
  const format = input?.format ?? current?.format;
  const voiceId = input?.voiceId ?? current?.voiceId ?? '';
  const voiceRate = current?.voiceRate;
  if (!title || !Object.hasOwn(recordingLayouts, format)) fail(422, '请填写成片标题并选择 16:9 或 9:16。');
  if (voiceId !== '' && !validSpeaker(voiceId)) fail(422, '请输入有效的豆包音色 ID。');
  return { title, goal, format, ...(voiceId ? { voiceId } : {}), ...(Number.isInteger(voiceRate) ? { voiceRate } : {}),
    shots: validateRecordingEdits(input?.shots ?? current?.shots, duration, true) };
}

export function createRecordingJobs(db, { directory, file, project, analyze = analyzeRecording, render = renderRecording, narration, voices }) {
  db.exec(`CREATE TABLE IF NOT EXISTS recording_batch (
    id TEXT PRIMARY KEY, mode TEXT NOT NULL, project_id TEXT NOT NULL, file_id TEXT NOT NULL,
    file_name TEXT NOT NULL, analysis TEXT, created INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS recording_variant (
    batch_id TEXT NOT NULL REFERENCES recording_batch(id), purpose TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL, result TEXT, error TEXT, edits TEXT,
    PRIMARY KEY (batch_id, purpose)
  );
  UPDATE recording_variant SET status='queued' WHERE status='working';`);
  const batchColumns = new Set(db.prepare('PRAGMA table_info(recording_batch)').all().map(column => column.name));
  const variantColumns = new Set(db.prepare('PRAGMA table_info(recording_variant)').all().map(column => column.name));
  for (const [name, type] of [['stage', 'TEXT'], ['goals', 'TEXT'], ['analysis_error', 'TEXT']]) {
    if (!batchColumns.has(name)) db.exec(`ALTER TABLE recording_batch ADD COLUMN ${name} ${type}`);
  }
  for (const [name, type] of [['edits', 'TEXT'], ['spec', 'TEXT'], ['draft_revision', 'INTEGER NOT NULL DEFAULT 1']]) {
    if (!variantColumns.has(name)) db.exec(`ALTER TABLE recording_variant ADD COLUMN ${name} ${type}`);
  }
  db.exec("UPDATE recording_batch SET stage='queued' WHERE stage='analyzing'");

  const batches = db.prepare('SELECT * FROM recording_batch WHERE mode=? AND id=?');
  const variants = db.prepare('SELECT * FROM recording_variant WHERE batch_id=? ORDER BY rowid');
  const selectVariant = db.prepare('SELECT * FROM recording_variant WHERE batch_id=? AND purpose=?');
  const work = db.prepare(`SELECT b.*,v.purpose,v.revision,v.edits,v.result,v.spec FROM recording_variant v JOIN recording_batch b ON b.id=v.batch_id
    WHERE v.status='queued' ORDER BY b.created, v.rowid LIMIT 1`);
  const analysisWork = db.prepare("SELECT * FROM recording_batch WHERE stage='queued' ORDER BY created LIMIT 1");
  const insertDraft = db.prepare("INSERT INTO recording_variant(batch_id,purpose,status,spec) VALUES (?,?,'draft',?)");
  const batchPath = id => join(directory, 'recording-renders', id);
  const videoPath = (id, purpose, revision) => join(batchPath(id), purpose, String(revision), 'video.mp4');
  let busy = false;

  function find(mode, id) {
    if (!uuid(id)) fail(400, '请选择有效的录屏批次。');
    const row = batches.get(mode, id);
    if (!row) fail(404, '找不到当前模式中的录屏批次。');
    return row;
  }

  function view(row) {
    const analysis = JSON.parse(row.analysis);
    return {
      id: row.id, projectId: row.project_id, fileName: row.file_name, created: row.created,
      analyzed: Boolean(analysis), stage: row.stage, analysisError: row.analysis_error || analysis?.automaticIssue,
      evidence: analysis?.evidence, clips: variants.all(row.id).map(item => {
        const result = item.result ? JSON.parse(item.result) : null;
        const spec = JSON.parse(item.spec);
        return { purpose: item.purpose, title: spec?.title ?? recordingTitle(item.purpose), goal: spec?.goal,
          format: spec?.format, voiceId: spec?.voiceId, draftRevision: spec ? item.draft_revision : undefined,
          draftReady: item.status === 'draft' && Boolean(spec?.shots.length),
          plannedDuration: spec?.shots.reduce((total, shot) => total + shot.end - shot.start, 0),
          revision: item.revision, status: item.status, error: item.error, result,
          editable: Boolean(row.analysis && ['draft', 'completed', 'failed'].includes(item.status)) };
      })
    };
  }

  function list(mode, projectId) {
    project(mode, projectId);
    return db.prepare('SELECT * FROM recording_batch WHERE mode=? AND project_id=? ORDER BY created DESC LIMIT 30').all(mode, projectId).map(view);
  }

  async function create(mode, body) {
    if (!uuid(body.id) || !uuid(body.fileId)) fail(400, '请选择有效的录屏文件。');
    const selected = project(mode, body.projectId);
    const source = await file(body.fileId);
    if (!['.mp4', '.mov'].includes(extname(source.name).toLowerCase())) fail(422, '请选择 MP4 或 MOV 格式的录屏。');
    const existing = db.prepare('SELECT * FROM recording_batch WHERE id=?').get(body.id);
    if (existing) {
      if (existing.mode !== mode || existing.project_id !== selected.id || existing.file_id !== source.id) fail(409, '该批次编号已被另一段录屏使用。');
      return view(existing);
    }
    const goals = typeof body.goals === 'string' ? body.goals.split(/\r?\n/).map(line => shortText(line, 140)).filter(Boolean).slice(0, maxDrafts) : [];
    db.prepare(`INSERT INTO recording_batch(id,mode,project_id,file_id,file_name,created,stage,goals) VALUES (?,?,?,?,?,?,'queued',?)`)
      .run(body.id, mode, selected.id, source.id, source.name, Date.now(), JSON.stringify(goals));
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
    if (batch.stage !== 'ready') fail(409, '请先完成录屏分析。');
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
      shots: spec.shots.length ? spec.shots : [{ start: null, end: null, text: '' }] };
    const plan = recordingEditPlan(analysis, purpose, JSON.parse(item.result), JSON.parse(item.edits));
    return { ...plan, revision: item.revision, title: recordingTitle(purpose), retryDraft: item.status === 'failed' && Boolean(item.edits) };
  }

  function saveDraft(mode, id, purpose, body) {
    const batch = find(mode, id);
    const item = variant(id, purpose);
    if (item.status !== 'draft' || item.draft_revision !== body.revision) fail(409, '成片草稿已变化，请重新打开。');
    const spec = draftSpec(body, JSON.parse(batch.analysis).duration, JSON.parse(item.spec));
    db.prepare('UPDATE recording_variant SET spec=?, draft_revision=draft_revision+1 WHERE batch_id=? AND purpose=?').run(JSON.stringify(spec), id, purpose);
    if (spec.voiceId && typeof body.voiceId === 'string') voices?.remember(batch.project_id, spec.voiceId);
    return view(batch);
  }

  function confirm(mode, id, selected) {
    const batch = find(mode, id);
    if (batch.stage !== 'ready' || !Array.isArray(selected) || selected.length < 1 || selected.length > maxDrafts) fail(422, '请选择要制作的成片草稿。');
    const duration = JSON.parse(batch.analysis).duration;
    const items = new Map();
    for (const choice of selected) {
      if (!uuid(choice?.purpose) || items.has(choice.purpose)) fail(422, '请选择有效且不重复的成片草稿。');
      const item = variant(id, choice.purpose);
      if (item.draft_revision !== choice.revision) fail(409, '成片草稿已变化，请重新确认。');
      items.set(choice.purpose, item.status === 'draft' ? applyVoice(mode, batch.project_id, draftSpec(JSON.parse(item.spec), duration)) : null);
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
      const duration = JSON.parse(batch.analysis).duration;
      if (spec) spec = draftSpec({ ...changes, shots: edits }, duration, spec);
      else saved = JSON.stringify(validateRecordingEdits(edits, duration));
    }
    if (spec) spec = applyVoice(mode, batch.project_id, spec);
    const nextSpec = spec ? JSON.stringify(spec) : null;
    const changed = db.prepare(`UPDATE recording_variant SET revision=revision+1,status='queued',error=NULL,edits=COALESCE(?,edits),spec=COALESCE(?,spec)
      WHERE batch_id=? AND purpose=? AND revision=? AND status IN ('completed','failed')`).run(saved, nextSpec, id, purpose, revision);
    if (!changed.changes) fail(409, '这条视频的状态已变化，请刷新后重试。');
    if (spec?.voiceId && edits !== undefined && typeof changes?.voiceId === 'string') voices?.remember(batch.project_id, spec.voiceId);
    return view(batch);
  }

  async function source(mode, id) { return file(find(mode, id).file_id); }

  async function artifact(mode, id, purpose) {
    find(mode, id);
    const item = variant(id, purpose);
    if (!item?.result) fail(404, '这条视频还未制作完成。');
    const { revision } = JSON.parse(item.result);
    const path = videoPath(id, purpose, revision);
    try { return { path, size: (await stat(path)).size, revision }; }
    catch { fail(404, '成片文件已不可用，请重新制作。'); }
  }

  async function tick() {
    if (busy) return;
    const row = work.get();
    if (!row) {
      const pending = analysisWork.get();
      if (!pending) return;
      busy = true;
      db.prepare("UPDATE recording_batch SET stage='analyzing' WHERE id=?").run(pending.id);
      try {
        const source = await file(pending.file_id);
        const analysis = await analyze(source.path, join(batchPath(pending.id), 'analysis'), { mode: pending.mode, goals: JSON.parse(pending.goals), workflow: true });
        const drafts = (analysis.drafts ?? []).slice(0, maxDrafts).flatMap(item => {
          try { return [draftSpec(item, analysis.duration)]; } catch { return []; }
        });
        db.exec('BEGIN IMMEDIATE');
        try {
          for (const draft of drafts) insertDraft.run(pending.id, randomUUID(), JSON.stringify(draft));
          const { drafts: suggestions, ...metadata } = analysis;
          db.prepare("UPDATE recording_batch SET stage='ready', analysis=? WHERE id=?").run(JSON.stringify(metadata), pending.id);
          db.exec('COMMIT');
        } catch (error) { db.exec('ROLLBACK'); throw error; }
      } catch (error) {
        db.prepare("UPDATE recording_batch SET stage='failed', analysis_error=? WHERE id=?").run(
          error.status ? error.message : '录屏分析失败，请检查文件或重新上传。', pending.id);
      } finally { busy = false; }
      return;
    }
    busy = true;
    db.prepare("UPDATE recording_variant SET status='working' WHERE batch_id=? AND purpose=?").run(row.id, row.purpose);
    let analysis;
    try {
      const source = await file(row.file_id);
      const edits = JSON.parse(row.edits);
      const previous = JSON.parse(row.result);
      const spec = JSON.parse(row.spec);
      analysis = JSON.parse(row.analysis);
      if (!analysis || (!spec && row.revision > 1 && !edits && !previous && !analysis.plan?.clips?.[row.purpose])) {
        analysis = await analyze(source.path, join(batchPath(row.id), 'analysis'), { mode: row.mode });
        db.prepare('UPDATE recording_batch SET analysis=? WHERE id=?').run(JSON.stringify(analysis), row.id);
      }
      const manualOnly = Boolean(edits && (!previous || previous.manualOnly) && !analysis.plan?.clips?.[row.purpose]);
      const voiceConfig = narration?.(row.mode);
      const result = await render(source.path, analysis, row.purpose, row.revision, join(batchPath(row.id), row.purpose, String(row.revision)), row.mode, edits, manualOnly, previous, spec, voiceConfig);
      db.prepare("UPDATE recording_variant SET status='completed',result=?,error=NULL WHERE batch_id=? AND purpose=?")
        .run(JSON.stringify({ ...result, revision: row.revision, ...(manualOnly ? { manualOnly } : {}) }), row.id, row.purpose);
      voices?.verify(voiceConfig?.scope, result.voiceId);
    } catch (error) {
      const message = error.status ? error.message : '服务端未能制作成片，请检查录像及渲染环境后重试。';
      if (!error.status) console.error('Recording Worker failed:', error.code || error.name);
      if (analysis) db.prepare("UPDATE recording_variant SET status='failed',error=? WHERE batch_id=? AND purpose=?").run(message, row.id, row.purpose);
      else db.prepare("UPDATE recording_variant SET status='failed',error=? WHERE batch_id=? AND status IN ('queued','working')").run(message, row.id);
    } finally { busy = false; }
  }

  return { list, get: (mode, id) => view(find(mode, id)), create, edit, saveDraft, addDraft, confirm, redo, source, artifact, tick, suggestions };
}
