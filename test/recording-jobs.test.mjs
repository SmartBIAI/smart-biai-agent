import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createRecordingJobs } from '../recording-jobs.mjs';

test('analysis saves optional drafts and renders only the confirmed versions', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const directory = tmpdir();
  const projectId = randomUUID();
  const fileId = randomUUID();
  const calls = [];
  const initialShots = [{ start: 7, end: 16, text: '先选择文件。' }, { start: 32, end: 44, text: '核对设置。' }];
  const voiceId = 'zh_male_m191_uranus_bigtts';
  let analyses = 0;
  const jobs = createRecordingJobs(db, {
    directory, project: (mode, id) => {
      assert.equal(mode, 'mock');
      assert.equal(id, projectId);
      return { id };
    },
    file: async id => ({ id, name: 'screen.mp4', path: join(directory, 'screen') }),
    analyze: async (_file, _folder, options) => {
      analyses++;
      assert.deepEqual(options.goals, ['完整操作教程', '精讲一个设置']);
      return { duration: 130, steps: [], drafts: ['完整操作教程', '精讲一个设置'].map(title => ({ title, format: '16:9', shots: initialShots })) };
    },
    render: async (_path, _analysis, purpose, revision, _folder, _mode, _shots, _manual, _previous, spec) => {
      calls.push([purpose, revision, spec.format, spec.voiceId]);
      return { duration: 21, voiced: 2, shotCount: 2, shots: spec.shots };
    }
  });
  const input = { id: randomUUID(), projectId, fileId, goals: '完整操作教程\n精讲一个设置' };
  assert.equal((await jobs.create('mock', input)).stage, 'queued');
  assert.equal((await jobs.create('mock', input)).id, input.id);
  assert.equal(jobs.list('mock', projectId).length, 1);
  assert.throws(() => jobs.get('live', input.id), { status: 404 });
  await jobs.tick();
  const [first, second] = jobs.get('mock', input.id).clips;
  assert.deepEqual([first.status, second.status], ['draft', 'draft']);
  await jobs.tick();
  assert.deepEqual(calls, []);
  jobs.saveDraft('mock', input.id, first.purpose, { revision: 1, title: '更准确的操作教程', format: '9:16', shots: initialShots, voiceId });
  assert.throws(() => jobs.confirm('mock', input.id, [{ purpose: first.purpose, revision: 1 }]), { status: 409 });
  const selection = [{ purpose: first.purpose, revision: 2 }];
  jobs.confirm('mock', input.id, selection);
  jobs.confirm('mock', input.id, selection);
  await jobs.tick();
  assert.deepEqual(jobs.get('mock', input.id).clips.map(item => [item.status, item.revision]), [['completed', 1], ['draft', 1]]);
  jobs.redo('mock', input.id, first.purpose, 1);
  assert.throws(() => jobs.redo('mock', input.id, first.purpose, 1), { status: 409 });
  await jobs.tick();
  assert.deepEqual(jobs.get('mock', input.id).clips.map(item => [item.status, item.revision]), [['completed', 2], ['draft', 1]]);
  assert.deepEqual(calls, [[first.purpose, 1, '9:16', voiceId], [first.purpose, 2, '9:16', voiceId]]);
  assert.equal(analyses, 1);
});

test('legacy results can be edited, and a rejected or failed edit preserves the previous recording', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`CREATE TABLE recording_variant (
    batch_id TEXT NOT NULL, purpose TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL, result TEXT, error TEXT, PRIMARY KEY (batch_id, purpose)
  )`);
  const projectId = randomUUID(), fileId = randomUUID(), id = randomUUID();
  let reject = false;
  const automatic = [
    { kind: 'project', start: 1, end: 9 }, { kind: 'campaign', start: 20, end: 29 }, { kind: 'campaign_settings', start: 32, end: 41 }
  ];
  const jobs = createRecordingJobs(db, {
    directory: tmpdir(), project: (_mode, projectId) => ({ id: projectId }),
    file: async fileId => ({ id: fileId, name: 'capture.mp4' }),
    analyze: async () => ({ duration: 78, scenes: [{ kind: 'project', from: 0, to: 10 }] }),
    render: async (_path, _analysis, _purpose, _revision, _directory, _mode, shots) => {
      if (reject) throw Object.assign(new Error('无法制作成片'), { status: 422 });
      return { duration: 30, voiced: 3, shotCount: 3, shots: shots ?? automatic };
    }
  });
  db.prepare('INSERT INTO recording_batch(id,mode,project_id,file_id,file_name,analysis,created) VALUES (?,?,?,?,?,?,1)')
    .run(id, 'mock', projectId, fileId, 'capture.mp4', JSON.stringify({ duration: 78, scenes: [{ kind: 'project', from: 0, to: 10 }] }));
  for (const purpose of ['introduction', 'tutorial', 'review']) db.prepare("INSERT INTO recording_variant(batch_id,purpose,status,result) VALUES (?,?,'completed',?)")
    .run(id, purpose, JSON.stringify({ revision: 1, shots: automatic }));
  assert.equal((await jobs.source('mock', id)).id, fileId);
  await assert.rejects(jobs.source('live', id), { status: 404 });
  const initial = jobs.edit('mock', id, 'tutorial');
  assert.equal(initial.sourceDuration, 78);
  assert.match(initial.shots[1].text, /查看目标账号/);
  const shots = [{ start: 4.25, end: 8, text: '这是改过的旁白。' }, ...initial.shots.slice(1)];
  assert.throws(() => jobs.redo('mock', id, 'tutorial', 1, [{ ...shots[0], end: 90 }, ...shots.slice(1)]), { status: 422 });
  assert.equal(jobs.get('mock', id).clips[1].revision, 1);
  jobs.redo('mock', id, 'tutorial', 1, shots);
  assert.throws(() => jobs.redo('mock', id, 'tutorial', 1, shots), { status: 409 });
  reject = true;
  await jobs.tick();
  const failed = jobs.get('mock', id).clips[1];
  assert.equal(failed.status, 'failed');
  assert.equal(failed.result.revision, 1);
  assert.deepEqual(jobs.edit('mock', id, 'tutorial').shots, shots);
  reject = false;
  jobs.redo('mock', id, 'tutorial', 2);
  await jobs.tick();
  const final = jobs.get('mock', id).clips;
  assert.deepEqual(final.map(clip => clip.result.revision), [1, 3, 1]);
  assert.deepEqual(final[1].result.shots, shots);
});

test('an unrecognized recording can start a custom clip and render a single confirmed shot', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const projectId = randomUUID(), fileId = randomUUID(), id = randomUUID();
  const renders = [];
  const jobs = createRecordingJobs(db, {
    directory: tmpdir(), project: (_mode, projectId) => ({ id: projectId }),
    file: async id => ({ id, name: 'external.mp4' }),
    analyze: async () => ({ duration: 105.535, scenes: [] }),
    render: async (_path, _analysis, purpose, revision, _directory, _mode, _shots, _manual, _previous, spec) => {
      renders.push({ purpose, revision });
      return { duration: 8, voiced: 1, shotCount: 1, shots: spec.shots };
    }
  });
  await jobs.create('live', { id, projectId, fileId });
  await jobs.tick();
  assert.deepEqual(jobs.get('live', id).clips, []);
  const { purpose } = jobs.addDraft('live', id);
  const form = jobs.edit('live', id, purpose);
  assert.deepEqual(form.shots, [{ start: null, end: null, text: '' }]);
  assert.throws(() => jobs.confirm('live', id, [{ purpose, revision: 1 }]), { status: 422 });
  const shots = [{ start: 10, end: 18, text: '介绍选中的步骤。', focus: { x: 75, y: 55, zoom: 2 } }];
  jobs.saveDraft('live', id, purpose, { revision: 1, shots });
  jobs.confirm('live', id, [{ purpose, revision: 2 }]);
  await jobs.tick();
  assert.deepEqual(jobs.edit('live', id, purpose).shots, shots);
  assert.deepEqual(renders, [{ purpose, revision: 1 }]);
});

test('a review is scoped to its rendered revision and an approved source remains pinned when redone', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const jobs = createRecordingJobs(db, {
    directory: tmpdir(), project: (_mode, id) => ({ id, revision: 3, facts: 'Publish only after approval.' }),
    file: async id => ({ id, name: 'recording.mp4' }),
    analyze: async (_file, _folder, { project }) => {
      assert.equal(project.revision, 3);
      return { duration: 35, steps: [{ id: 'segment-1', start: 2, end: 8, label: 'Review a draft' }], drafts: [{ title: 'Review a draft', format: '16:9', shots: [{ start: 2, end: 8, text: 'Review the draft.' }] }] };
    },
    render: async (_source, _analysis, _purpose, _revision, _workdir, _mode, _edits, _manual, _previous, spec) =>
      ({ title: spec.title, shots: spec.shots, duration: 6, quality: { decoded: true } })
  });
  const batchId = randomUUID();
  await jobs.create('mock', { id: batchId, fileId: randomUUID(), projectId: randomUUID(), language: 'en' });
  await jobs.tick();
  const { purpose, draftRevision } = jobs.get('mock', batchId).clips[0];
  jobs.confirm('mock', batchId, [{ purpose, revision: draftRevision }]);
  await jobs.tick();
  const source = { batchId, purpose, revision: 1 };
  const scores = { accuracy: 2, purpose: 2, alignment: 2, readability: 1, pace: 2 };
  assert.throws(() => jobs.approved('mock', source, true), { status: 409 });
  assert.throws(() => jobs.review('mock', batchId, purpose, { revision: 1, status: 'approved', scores, blocker: true }), { status: 422 });
  jobs.review('mock', batchId, purpose, { revision: 1, status: 'approved', scores, blocker: false, notes: '=unsafe CSV value', cost: .32 });
  assert.equal(jobs.approved('mock', source, true).title, 'Review a draft');
  assert.match(jobs.reviewSheet('mock', batchId), /'=unsafe CSV value/);
  assert.throws(() => jobs.approved('live', source), { status: 404 });
  jobs.redo('mock', batchId, purpose, 1);
  await jobs.tick();
  assert.equal(jobs.report('mock', batchId, purpose, 1).shots[0].evidence[0].id, 'segment-1');
  assert.equal(jobs.report('mock', batchId, purpose, 1).review.total, 9);
  assert.equal(jobs.report('mock', batchId, purpose, 2).review, null);
  assert.throws(() => jobs.approved('mock', source, true), { status: 409 });
  assert.ok(jobs.approved('mock', source));
  assert.throws(() => jobs.approved('mock', { ...source, revision: 2 }), { status: 409 });
});
