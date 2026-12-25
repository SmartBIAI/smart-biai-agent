const minute = 60_000;
const pageSize = 20;

export function createSocialData(db, { connection, client, interval = 360 * minute, now = Date.now }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS social_account (
      scope TEXT NOT NULL, id TEXT NOT NULL, position INTEGER NOT NULL, active INTEGER NOT NULL,
      data TEXT NOT NULL, synced_at INTEGER NOT NULL, PRIMARY KEY(scope,id)
    );
    CREATE TABLE IF NOT EXISTS social_work (
      scope TEXT NOT NULL, account_id TEXT NOT NULL, id TEXT NOT NULL, published_at INTEGER,
      data TEXT NOT NULL, synced_at INTEGER NOT NULL, PRIMARY KEY(scope,account_id,id)
    );
    CREATE INDEX IF NOT EXISTS idx_social_work_published ON social_work(scope,account_id,published_at DESC,id DESC);
    CREATE TABLE IF NOT EXISTS social_sync (
      scope TEXT NOT NULL, account_id TEXT NOT NULL, credential TEXT NOT NULL,
      synced_at INTEGER, next_run INTEGER NOT NULL, error TEXT, PRIMARY KEY(scope,account_id)
    );
  `);
  const getSync = db.prepare('SELECT * FROM social_sync WHERE scope=? AND account_id=?');
  const listAccounts = db.prepare('SELECT data FROM social_account WHERE scope=? AND active=1 ORDER BY position');
  const hasAccount = db.prepare('SELECT 1 FROM social_account WHERE scope=? AND id=? AND active=1');
  const hideAccounts = db.prepare('UPDATE social_account SET active=0 WHERE scope=?');
  const saveAccount = db.prepare(`INSERT INTO social_account(scope,id,position,active,data,synced_at) VALUES(?,?,?,1,?,?)
    ON CONFLICT(scope,id) DO UPDATE SET position=excluded.position, active=1, data=excluded.data, synced_at=excluded.synced_at`);
  const listWorks = db.prepare('SELECT data FROM social_work WHERE scope=? AND account_id=? ORDER BY published_at DESC,id DESC LIMIT ? OFFSET ?');
  const accountWorks = db.prepare('SELECT data FROM social_work WHERE scope=? AND account_id=?');
  const countWorks = db.prepare('SELECT count(*) AS total FROM social_work WHERE scope=? AND account_id=?');
  const saveWork = db.prepare(`INSERT INTO social_work(scope,account_id,id,published_at,data,synced_at) VALUES(?,?,?,?,?,?)
    ON CONFLICT(scope,account_id,id) DO UPDATE SET published_at=excluded.published_at, data=excluded.data, synced_at=excluded.synced_at`);
  const dueWorks = db.prepare(`SELECT a.id FROM social_account a LEFT JOIN social_sync s ON s.scope=a.scope AND s.account_id=a.id
    WHERE a.scope=? AND a.active=1 AND (s.next_run IS NULL OR s.credential<>? OR s.next_run<=?)
    ORDER BY COALESCE(s.next_run,0),a.position LIMIT 3`);
  const recordSync = db.prepare(`INSERT INTO social_sync(scope,account_id,credential,synced_at,next_run,error) VALUES(?,?,?,?,?,?)
    ON CONFLICT(scope,account_id) DO UPDATE SET credential=excluded.credential,
      synced_at=COALESCE(excluded.synced_at,social_sync.synced_at), next_run=excluded.next_run, error=excluded.error`);

  const catalogs = new Map();
  const workJobs = new Map();
  let runningWorks = 0;

  function transaction(save) {
    db.exec('BEGIN IMMEDIATE');
    try { save(); db.exec('COMMIT'); }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }

  function current(config) { return connection()?.scope === config.scope; }
  const workKey = (config, id) => `${config.scope}:${id}`;

  function status(config, id = '') {
    const row = getSync.get(config.workspace, id);
    return {
      syncedAt: row?.synced_at ?? null,
      syncing: id ? workJobs.has(workKey(config, id)) : catalogs.has(config.scope),
      error: row?.credential === config.scope ? row.error : null
    };
  }

  async function runSync(config, accountId, save) {
    try {
      const update = await save();
      if (!current(config) || accountId && !hasAccount.get(config.workspace, accountId)) return;
      const time = now();
      transaction(() => {
        update(time);
        recordSync.run(config.workspace, accountId, config.scope, time, time + interval, null);
      });
    } catch (error) {
      if (!current(config)) return;
      const delay = Math.max(Math.min(interval, 10 * minute), error.retryAfter || 0);
      recordSync.run(config.workspace, accountId, config.scope, null, now() + delay, error.status ? error.message : '本地同步暂时未完成，请稍后重试。');
    }
  }

  function startCatalog(config) {
    if (catalogs.has(config.scope)) return;
    const job = runSync(config, '', async () => {
      const result = await client(config).accounts({ maxPages: Infinity });
      return time => {
        hideAccounts.run(config.workspace);
        result.accounts.forEach((account, position) => saveAccount.run(config.workspace, account.id, position, JSON.stringify(account), time));
      };
    });
    catalogs.set(config.scope, job);
    void job.finally(() => { catalogs.delete(config.scope); }).catch(() => {});
  }

  async function collectWorks(config, accountId) {
    const upstream = client(config);
    const found = new Map();
    for (let pageNo = 1; ; pageNo++) {
      if (!current(config)) return found;
      const page = await upstream.works({ accountId, pageNo, pageSize: 50 });
      const count = found.size;
      for (const work of page.list) found.set(work.id, work);
      if (!page.hasMore) return found;
      if (found.size === count) throw Object.assign(new Error('Smart BIAI 作品分页暂不完整，请稍后重试。'), { status: 502 });
    }
  }

  function queueWork(config, id) {
    const key = workKey(config, id);
    if (!workJobs.has(key)) workJobs.set(key, { key, config, id, running: false });
  }

  function pumpWorks() {
    for (const job of workJobs.values()) {
      if (runningWorks >= 2) break;
      if (job.running) continue;
      const { config, id, key } = job;
      if (!current(config) || !hasAccount.get(config.workspace, id)) { workJobs.delete(key); continue; }
      job.running = true;
      runningWorks++;
      const task = runSync(config, id, async () => {
        const works = await collectWorks(config, id);
        return time => {
          for (const work of works.values()) saveWork.run(config.workspace, id, work.id, work.publishTime ?? work.createTime, JSON.stringify(work), time);
        };
      });
      void task.finally(() => { workJobs.delete(key); runningWorks--; pumpWorks(); }).catch(() => {});
    }
  }

  function tick() {
    const config = connection();
    if (!config) return;
    const catalog = getSync.get(config.workspace, '');
    if (!catalog || catalog.credential !== config.scope || catalog.next_run <= now()) startCatalog(config);
    if (catalog?.synced_at && !catalog.error && runningWorks === 0) {
      const next = dueWorks.all(config.workspace, config.scope, now()).find(({ id }) => !workJobs.has(workKey(config, id)));
      if (next) queueWork(config, next.id);
    }
    pumpWorks();
  }

  function accounts(config, refresh = false) {
    if (refresh || !getSync.get(config.workspace, '')) startCatalog(config);
    const accounts = listAccounts.all(config.workspace).map(row => JSON.parse(row.data));
    return { accounts, sync: status(config) };
  }

  function prepareWorkRead(config, id, refresh) {
    if (!hasAccount.get(config.workspace, id)) throw Object.assign(new Error('该账号未出现在当前连接的账号目录中，请先同步账号。'), { status: 404 });
    if (refresh) { queueWork(config, id); pumpWorks(); }
  }

  function works(config, id, pageNo, refresh = false) {
    prepareWorkRead(config, id, refresh);
    const total = countWorks.get(config.workspace, id).total;
    const list = listWorks.all(config.workspace, id, pageSize, (pageNo - 1) * pageSize).map(row => JSON.parse(row.data));
    return { list, total, hasMore: pageNo * pageSize < total, sync: status(config, id) };
  }
  function snapshotWorks(config, id, refresh = false) {
    prepareWorkRead(config, id, refresh);
    return { synced: accountWorks.all(config.workspace, id).map(row => JSON.parse(row.data)), sync: status(config, id) };
  }

  return { accounts, works, snapshotWorks, tick };
}
