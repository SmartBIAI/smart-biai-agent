import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createRecordingJobs } from '../recording-jobs.mjs';

test('one recording is analyzed once and redoing one output preserves the other versions', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const directory = tmpdir();
  const projectId = randomUUID();
  const fileId = randomUUID();
  const calls = [];
  let analyses = 0;
  const jobs = createRecordingJobs(db, {
    directory, project: (mode, id) => {
      assert.equal(mode, 'mock');
      assert.equal(id, projectId);
      return { id };
    },
    file: async id => ({ id, name: 'screen.mp4', path: join(directory, 'screen') }),
    analyze: async () => { analyses++; return { duration: 130, scenes: [] }; },
    render: async (_path, _analysis, purpose, revision) => {
      calls.push([purpose, revision]);
      return { duration: 21, voiced: 3, shotCount: 3 };
    }
  });
  const input = { id: randomUUID(), projectId, fileId };
  assert.equal((await jobs.create('mock', input)).clips.length, 3);
  assert.equal((await jobs.create('mock', input)).id, input.id);
  assert.equal(jobs.list('mock', projectId).length, 1);
  assert.throws(() => jobs.get('live', input.id), { status: 404 });
  for (let i = 0; i < 3; i++) await jobs.tick();
  assert.deepEqual(jobs.get('mock', input.id).clips.map(item => item.result.revision), [1, 1, 1]);
  jobs.redo('mock', input.id, 'tutorial', 1);
  assert.throws(() => jobs.redo('mock', input.id, 'tutorial', 1), { status: 409 });
  assert.equal(jobs.get('mock', input.id).clips[1].result.revision, 1);
  await jobs.tick();
  assert.deepEqual(jobs.get('mock', input.id).clips.map(item => item.result.revision), [1, 2, 1]);
  assert.deepEqual(calls, [['introduction', 1], ['tutorial', 1], ['review', 1], ['tutorial', 2]]);
  assert.equal(analyses, 1);
});
