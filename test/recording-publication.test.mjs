import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { migrateLive } from '../live-jobs.mjs';

test('publication migration preserves a scheduled generation and supports a separate recording source', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE generation (id TEXT PRIMARY KEY);
    CREATE TABLE publication (id TEXT PRIMARY KEY, generation_id TEXT NOT NULL REFERENCES generation(id), status TEXT, planned INTEGER);
    INSERT INTO generation VALUES ('video');
    INSERT INTO publication VALUES ('existing','video','scheduled',1234);`);
  migrateLive(db);
  migrateLive(db);
  assert.deepEqual({ ...db.prepare('SELECT generation_id, status, planned FROM publication WHERE id=?').get('existing') },
    { generation_id: 'video', status: 'scheduled', planned: 1234 });
  db.prepare('INSERT INTO publication(id, recording_source, status) VALUES (?,?,?)').run('new', '{"revision":1}', 'queued');
  assert.equal(db.prepare('SELECT generation_id FROM publication WHERE id=?').get('new').generation_id, null);
  assert.throws(() => db.exec("INSERT INTO publication(id,generation_id) VALUES ('broken','missing-video')"), /FOREIGN KEY/);
});
