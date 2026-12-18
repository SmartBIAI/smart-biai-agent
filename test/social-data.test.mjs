import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { setImmediate as later } from 'node:timers/promises';
import { socialClient } from '../integrations.mjs';
import { createSocialData } from '../social-data.mjs';

test('social data adapter reads Facebook profiles and paginated published work metrics without rounding IDs', async t => {
  const queries = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const path = new URL(url);
    queries.push(path);
    assert.equal(options.method, 'GET');
    assert.equal(options.headers['Client-Id'], 'test-app');
    if (path.pathname.endsWith('/account/page')) return new Response(`{"code":0,"data":{"total":1,"list":[{
      "id":9223372036854775805,"platform":20,"name":"品牌页","country":"DE","authStatus":20,"expiryDate":"2099-01-01",
      "profileImage":"https://media.example.com/avatar.jpg","followersCount":0,"createTime":1795046400000,
      "followerDetail":{"audienceCountry":[{"country":"DE","percentage":"0.65"},{"country":"CA","percentage":""}],"audienceGender":[{"gender":"Female","percentage":"0.54"}]}
    }]}}`);
    return new Response(`{"code":0,"data":{"total":52,"list":[{
      "id":"task-one","accountId":9223372036854775805,"videoId":9223372036854775806,"status":30,"title":"历史作品",
      "videoUrl":"javascript:alert(1)","thumbnailUrl":"https://media.example.com/cover.jpg","publishTime":1795046400000,
      "aigc":0,"views":9223372036854775806,"likes":0,"comments":null,"fullVideoWatchedRate":0.42,"totalTimeWatched":25100,"averageTimeWatched":12.55
    },{"id":"different","accountId":3,"status":30},{"id":"failed","accountId":9223372036854775805,"status":40}]}}`);
  });
  const client = socialClient({ key: 'test-key', appId: 'test-app' });
  const { accounts: [account] } = await client.accounts({ platform: 'Facebook' });
  assert.equal(queries[0].searchParams.get('platform'), '20');
  assert.equal(account.id, '9223372036854775805');
  assert.equal(account.canPublish, true);
  assert.equal(account.followersCount, 0);
  assert.equal(account.profileImage, 'https://media.example.com/avatar.jpg');
  assert.deepEqual(account.followerDetail, {
    audienceCountry: [{ country: 'DE', percentage: 0.65 }], audienceGender: [{ gender: 'Female', percentage: 0.54 }]
  });
  const works = await client.works({ accountId: account.id, pageNo: 2 });
  assert.deepEqual(Object.fromEntries(queries[1].searchParams), { accountId: account.id, status: '30', pageSize: '20', pageNo: '2' });
  assert.equal(works.total, 52);
  assert.equal(works.hasMore, true);
  assert.equal(works.list.length, 1);
  assert.equal(works.list[0].videoId, '9223372036854775806');
  assert.equal(works.list[0].videoUrl, null);
  assert.deepEqual(works.list[0].metrics, { likes: 0, views: '9223372036854775806', fullVideoWatchedRate: 0.42, totalTimeWatched: 25100, averageTimeWatched: 12.55 });
});

test('social sync imports all pages, serves stored snapshots and preserves them on a later sync failure', async () => {
  const db = new DatabaseSync(':memory:');
  const config = { workspace: 'app-a', scope: 'credential-a' };
  let time = 1000;
  let failedPage = false;
  let calls = [];
  const remote = {
    async accounts() { calls.push('accounts'); return { accounts: [{ id: '101', followersCount: time }] }; },
    async works({ accountId, pageNo, pageSize }) {
      calls.push([accountId, pageNo, pageSize]);
      if (failedPage && pageNo === 2) throw Object.assign(new Error('作品服务暂不可用'), { status: 503, retryAfter: 65_000 });
      const list = Array.from({ length: pageNo === 1 ? 50 : 1 }, (_, i) => ({
        id: `work-${pageNo}-${i}`, publishTime: pageNo === 1 ? 60 + i : 1, metrics: { views: time, likes: 0 }
      }));
      return { list, hasMore: pageNo === 1 };
    }
  };
  const options = { connection: () => config, client: () => remote, interval: 60_000, now: () => time };
  try {
    const social = createSocialData(db, options);
    assert.equal(social.accounts(config).sync.syncing, true);
    social.accounts(config, true);
    await later();
    assert.deepEqual(calls, ['accounts']);
    assert.equal(social.accounts(config).accounts[0].followersCount, 1000);
    social.tick();
    await later();
    assert.deepEqual(calls.slice(1), [['101', 1, 50], ['101', 2, 50]]);
    const page = social.works(config, '101', 1);
    assert.equal(page.total, 51);
    assert.equal(page.hasMore, true);
    assert.equal(page.list.length, 20);
    assert.equal(social.works(config, '101', 3).list.length, 11);
    const reopened = createSocialData(db, options);
    assert.deepEqual(reopened.works(config, '101', 1), page);

    time += 60_001;
    failedPage = true;
    calls = [];
    assert.equal(social.works(config, '101', 1, true).sync.syncing, true);
    social.works(config, '101', 1, true);
    await later();
    assert.deepEqual(calls, [['101', 1, 50], ['101', 2, 50]]);
    const failed = social.works(config, '101', 1);
    assert.deepEqual(failed.list, page.list);
    assert.equal(failed.sync.syncedAt, 1000);
    assert.equal(failed.sync.error, '作品服务暂不可用');

    social.tick();
    await later();
    assert.deepEqual(calls, [['101', 1, 50], ['101', 2, 50], 'accounts']);
    assert.equal(social.accounts(config).accounts[0].followersCount, time);
    assert.throws(() => social.works({ ...config, workspace: 'another-app' }, '101', 1), { status: 404 });
  } finally { db.close(); }
});

test('a catalog that finishes after a connection change cannot change the stored account list', async () => {
  const db = new DatabaseSync(':memory:');
  const initial = { scope: 'old-credential', workspace: 'app' };
  let config = initial;
  let finish;
  const wait = new Promise(resolve => { finish = resolve; });
  const social = createSocialData(db, { connection: () => config, client: () => ({ accounts: () => wait }) });
  try {
    social.accounts(initial, true);
    config = { ...initial, scope: 'new-credential' };
    finish({ accounts: [{ id: '101' }] });
    await later();
    assert.equal(db.prepare('SELECT COUNT(*) AS total FROM social_account').get().total, 0);
  } finally { db.close(); }
});
