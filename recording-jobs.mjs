import { extname, join } from 'node:path';
import { stat } from 'node:fs/promises';
import { analyzeRecording, recordingPurposes, recordingTitle, renderRecording } from './recording-media.mjs';

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const uuid = value => typeof value === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value);

export function createRecordingJobs(db, { directory, file, project, analyze = analyzeRecording, render = renderRecording }) {
  db.exec(`CREATE TABLE IF NOT EXISTS recording_batch (
    id TEXT PRIMARY KEY, mode TEXT NOT NULL, project_id TEXT NOT NULL, file_id TEXT NOT NULL,
    file_name TEXT NOT NULL, analysis TEXT, created INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS recording_variant (
    batch_id TEXT NOT NULL REFERENCES recording_batch(id), purpose TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL, result TEXT, error TEXT,
    PRIMARY KEY (batch_id, purpose)
  );
  UPDATE recording_variant SET status='queued' WHERE status='working';`);

  const batches = db.prepare('SELECT * FROM recording_batch WHERE mode=? AND id=?');
  const variants = db.prepare('SELECT * FROM recording_variant WHERE batch_id=?');
  const selectVariant = db.prepare('SELECT * FROM recording_variant WHERE batch_id=? AND purpose=?');
  const work = db.prepare(`SELECT b.*,v.purpose,v.revision FROM recording_variant v JOIN recording_batch b ON b.id=v.batch_id
    WHERE v.status='queued' ORDER BY b.created, v.rowid LIMIT 1`);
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
    const items = new Map(variants.all(row.id).map(item => [item.purpose, item]));
    return {
      id: row.id, projectId: row.project_id, fileName: row.file_name, created: row.created,
      analyzed: Boolean(row.analysis), clips: recordingPurposes.map(purpose => {
        const item = items.get(purpose);
        return { purpose, title: recordingTitle(purpose), revision: item.revision, status: item.status, error: item.error,
          result: item.result ? JSON.parse(item.result) : null };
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
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('INSERT INTO recording_batch VALUES (?,?,?,?,?,NULL,?)').run(body.id, mode, selected.id, source.id, source.name, Date.now());
      const insert = db.prepare("INSERT INTO recording_variant (batch_id,purpose,status) VALUES (?,?,'queued')");
      for (const purpose of recordingPurposes) insert.run(body.id, purpose);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    return view(find(mode, body.id));
  }

  function redo(mode, id, purpose, revision) {
    const batch = find(mode, id);
    if (!recordingPurposes.includes(purpose)) fail(404, '找不到这条成片。');
    const changed = db.prepare(`UPDATE recording_variant SET revision=revision+1,status='queued',error=NULL
      WHERE batch_id=? AND purpose=? AND revision=? AND status IN ('completed','failed')`).run(id, purpose, Number.isSafeInteger(revision) ? revision : 0);
    if (!changed.changes) fail(409, '这条视频的状态已变化，请刷新后重试。');
    return view(batch);
  }

  async function artifact(mode, id, purpose) {
    find(mode, id);
    if (!recordingPurposes.includes(purpose)) fail(404, '找不到这条成片。');
    const item = selectVariant.get(id, purpose);
    if (!item?.result) fail(404, '这条视频还未制作完成。');
    const { revision } = JSON.parse(item.result);
    const path = videoPath(id, purpose, revision);
    try { return { path, size: (await stat(path)).size, revision }; }
    catch { fail(404, '成片文件已不可用，请重新制作。'); }
  }

  async function tick() {
    if (busy) return;
    const row = work.get();
    if (!row) return;
    busy = true;
    db.prepare("UPDATE recording_variant SET status='working' WHERE batch_id=? AND purpose=?").run(row.id, row.purpose);
    let analysis;
    try {
      const source = await file(row.file_id);
      analysis = row.analysis ? JSON.parse(row.analysis) : await analyze(source.path, join(batchPath(row.id), 'analysis'));
      if (!row.analysis) db.prepare('UPDATE recording_batch SET analysis=? WHERE id=?').run(JSON.stringify(analysis), row.id);
      const result = await render(source.path, analysis, row.purpose, row.revision, join(batchPath(row.id), row.purpose, String(row.revision)), row.mode);
      db.prepare("UPDATE recording_variant SET status='completed',result=?,error=NULL WHERE batch_id=? AND purpose=?")
        .run(JSON.stringify({ ...result, revision: row.revision }), row.id, row.purpose);
    } catch (error) {
      const message = error.status ? error.message : '服务端未能制作成片，请检查录像及渲染环境后重试。';
      if (!error.status) console.error('Recording Worker failed:', error.code || error.name);
      if (analysis) db.prepare("UPDATE recording_variant SET status='failed',error=? WHERE batch_id=? AND purpose=?").run(message, row.id, row.purpose);
      else db.prepare("UPDATE recording_variant SET status='failed',error=? WHERE batch_id=? AND status IN ('queued','working')").run(message, row.id);
    } finally { busy = false; }
  }

  return { list, get: (mode, id) => view(find(mode, id)), create, redo, artifact, tick };
}
