import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';

test('attachment retries reuse a confirmed upstream material or defer OSS until the new schedule', async t => {
  const probe = createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));

  const directory = await mkdtemp(join(tmpdir(), 'biai-attachment-retry-'));
  const fixture = `
    import OSS from ${JSON.stringify(import.meta.resolve('ali-oss'))};
    OSS.prototype.head = async () => {
      console.log('FIXTURE OSS HEAD');
      throw Object.assign(new Error('fixture OSS outage'), {status:403, code:'AccessDenied'});
    };
    globalThis.fetch = async (url, options) => {
      const path = new URL(url).pathname;
      if (path.endsWith('/v1/account/page')) return Response.json({code:0,data:{list:[{id:101,platform:10,authStatus:20}],total:1}});
      if (path.endsWith('/v1/publish/videos')) {
        console.log('FIXTURE PUBLISH '+options.body);
        const [body]=JSON.parse(options.body);
        return Response.json({code:0,data:[{id:'record-'+body.clientTaskId,clientTaskId:body.clientTaskId,accountId:101,status:30}]});
      }
      throw Error('Unexpected service request');
    };
  `;
  let db;
  const child = spawn(process.execPath, [`--import=data:text/javascript,${encodeURIComponent(fixture)}`, 'server.mjs'], {
    cwd: new URL('..', import.meta.url), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: String(port), BIAI_HOST: '127.0.0.1', BIAI_BIND_PORT: '', BIAI_BASE_PATH: '', BIAI_DATA_DIR: directory,
      BIAI_MEDIA_DIRECTORY: join(directory, 'uploads'),
      BIAI_REQUIRE_AUTH: 'false', BIAI_LOGIN_USER: '', BIAI_LOGIN_PASSWORD: '', BIAI_PUBLIC_ORIGIN: '',
      BIAI_SOCIAL_APP_ID: '111', BIAI_SOCIAL_ACCESS_TOKEN: 'local-test-token', BIAI_STORAGE_PROVIDER: 'oss',
      OSS_REGION: 'cn-hangzhou', OSS_BUCKET: 'retry-fixture-bucket', OSS_ACCESS_KEY_ID: 'test-id', OSS_ACCESS_KEY_SECRET: 'test-secret' }
  });
  let logs = '';
  child.stdout.on('data', data => { logs += data; });
  child.stderr.on('data', data => { logs += data; });
  t.after(async () => {
    child.kill();
    if (child.exitCode === null) await new Promise(resolve => child.once('exit', resolve));
    db?.close();
    await rm(directory, { recursive: true, force: true, maxRetries: 4 });
  });

  const origin = `http://127.0.0.1:${port}`;
  async function until(check, label) {
    for (let i = 0; i < 100; i++) {
      if (child.exitCode !== null) assert.fail(logs);
      const state = await check();
      if (state) return state;
      await wait(30);
    }
    assert.fail(label);
  }
  await until(() => fetch(origin+'/healthz').then(response=>response.ok).catch(()=>false), 'server startup');
  const upload = await fetch(origin+'/api/files', { method:'POST',
    headers: { Origin: origin, 'Content-Type': 'application/octet-stream', 'X-File-Name': 'sample.mp4' },
    body:Buffer.from('00000018667479706d703432000000006d70343269736f6d','hex') });
  assert.equal(upload.status, 201);
  const file = await upload.json();
  db = new DatabaseSync(join(directory, 'workbench.sqlite'));
  const scope = createHash('sha256').update(JSON.stringify(['social', {appId:'111'}, 'local-test-token'])).digest('hex');
  const insert = db.prepare(`INSERT INTO publication (id, mode, account, title, description, ai, zone, status,
    created, updated, video_file_id, scope, source_id, upstream_status, material_id)
    VALUES (?, 'live', '101', 'Attachment retry', '', 0, 'UTC', 'failed', ?, ?, ?, ?, ?, ?, ?)`);
  const registered = randomUUID(), missing = randomUUID();
  const time = Date.now();
  insert.run(registered, time, time, file.id, scope, 'upstream-failure', '40', '9007199254740993');
  insert.run(missing, time, time, file.id, scope, null, null, null);
  async function retry(id, planned) {
    const response = await fetch(`${origin}/api/publications/${id}/retry`, { method:'POST',
      headers: { Origin:origin, 'Content-Type':'application/json', 'X-BIAI-Mode':'live' }, body:JSON.stringify({planned,zone:'UTC'}) });
    const task = await response.json();
    assert.equal(response.status, 200, task.error);
    return task;
  }
  const planned = Date.now() + 3600_000;
  const reusable = await retry(registered, planned);
  const deferred = await retry(missing, planned);
  assert.equal(reusable.materialId, '9007199254740993');
  assert.equal(deferred.materialId, null);
  assert.doesNotMatch(logs, /FIXTURE OSS HEAD|FIXTURE PUBLISH/);

  const markDue = db.prepare('UPDATE publication SET planned=? WHERE id=?');
  const status = db.prepare('SELECT status,error FROM publication WHERE id=?');
  markDue.run(Date.now()-100, reusable.id);
  await until(() => status.get(reusable.id).status === 'completed', 'publish by existing material');
  assert.match(logs, /FIXTURE PUBLISH .*"videoId":9007199254740993/);
  assert.doesNotMatch(logs, /"videoUrl"|FIXTURE OSS HEAD/);

  markDue.run(Date.now()-100, deferred.id);
  const failed = await until(() => {
    const row = status.get(deferred.id);
    return row.status === 'failed' && row;
  }, 'delayed OSS validation');
  assert.match(failed.error, /准备 OSS 素材失败.*sample\.mp4.*AccessDenied/);
  assert.equal((logs.match(/FIXTURE OSS HEAD/g) || []).length, 1);
  assert.equal((logs.match(/FIXTURE PUBLISH/g) || []).length, 1);
});
