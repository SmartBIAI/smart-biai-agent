import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { webAccess } from '../web-access.mjs';
import { createWebSessions } from '../web-sessions.mjs';

const username = 'admin';
const password = 'test-password-long-enough';
const env = { BIAI_LOGIN_USER: username, BIAI_LOGIN_PASSWORD: password, BIAI_BASE_PATH: '/agent', BIAI_PUBLIC_ORIGIN: 'https://agent.example.com' };
const request = (cookie, headers = {}) => ({ headers: { cookie, ...headers }, socket: { remoteAddress: '127.0.0.1' } });
const firstCookie = result => result.cookie.split(';')[0];

test('sessions expire, persist across reopening, rotate, revoke and bind to current credentials', () => {
  const db = new DatabaseSync(':memory:');
  let time = 1000;
  const access = webAccess(env);
  const sessions = createWebSessions(db, access, () => time);
  const login = sessions.login(request(), username, password);
  const cookie = firstCookie(login);
  assert.equal(login.status, 200);
  assert.match(login.cookie, /Path=\/agent\/; HttpOnly; SameSite=Lax; Secure$/);
  assert.ok(!db.prepare('SELECT token FROM web_session').get().token.includes(cookie.split('=')[1]));
  assert.ok(sessions.authorized(request(cookie)));
  assert.ok(!sessions.authorized(request('biai_session_invalid=anything')));
  assert.ok(createWebSessions(db, access, () => time).authorized(request(cookie)));
  time += 12 * 60 * 60 * 1000;
  assert.ok(!sessions.authorized(request(cookie)));
  const remember = sessions.login(request(), username, password, true);
  assert.match(remember.cookie, /Max-Age=604800/);
  const rotated = sessions.login(request(firstCookie(remember)), username, password, true);
  assert.ok(!sessions.authorized(request(firstCookie(remember))));
  assert.ok(sessions.authorized(request(firstCookie(rotated))));
  const changed = createWebSessions(db, webAccess({ ...env, BIAI_LOGIN_PASSWORD: `${password}-changed` }), () => time);
  assert.ok(!changed.authorized(request(firstCookie(rotated))));
  assert.match(sessions.logout(request(firstCookie(rotated))), /Max-Age=0/);
  assert.ok(!sessions.authorized(request(firstCookie(rotated))));
  const last = sessions.login(request(), username, password, true);
  time += 7 * 24 * 60 * 60 * 1000;
  assert.ok(!sessions.authorized(request(firstCookie(last))));
  db.close();
});

test('login returns only safe app redirects and bounds repeated authentication failures', () => {
  const db = new DatabaseSync(':memory:');
  let time = 0;
  const sessions = createWebSessions(db, webAccess(env), () => time);
  for (const value of ['https://evil.example/', '//evil.example/agent/', '/elsewhere/', '/agent/../elsewhere', '/agent/login', '/agent/\\evil']) assert.equal(sessions.safeReturn(value), '/agent/');
  assert.equal(sessions.safeReturn('/agent/?mode=mock#tasks'), '/agent/?mode=mock#tasks');
  for (let i = 0; i < 8; i++) assert.equal(sessions.login(request(), username, 'wrong').status, 401);
  assert.equal(sessions.login(request(), username, password).status, 429);
  // A client cannot reset the limit by adding a forged first forwarded address.
  assert.equal(sessions.login(request(undefined, { 'x-forwarded-for': '203.0.113.10, 127.0.0.1' }), username, password).status, 429);
  time += 15 * 60 * 1000;
  assert.equal(sessions.login(request(), username, password).status, 200);
  db.close();
});

test('subpath login serves assets, authorizes cookies and logs out without a browser Basic prompt', async t => {
  const probe = createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const directory = await mkdtemp(join(tmpdir(), 'biai-login-test-'));
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('..', import.meta.url), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...env, PORT: String(port), BIAI_HOST: '127.0.0.1', BIAI_BIND_PORT: '', BIAI_PUBLIC_ORIGIN: '', BIAI_DATA_DIR: directory,
      BIAI_MEDIA_DIRECTORY: join(directory, 'uploads') }
  });
  let logs = '';
  child.stdout.on('data', data => { logs += data; });
  child.stderr.on('data', data => { logs += data; });
  t.after(async () => {
    child.kill();
    await new Promise(resolve => { if (child.exitCode !== null) resolve(); else child.once('exit', resolve); });
    assert.ok(directory.startsWith(join(tmpdir(), 'biai-login-test-')));
    await rm(directory, { recursive: true, force: true, maxRetries: 4 });
  });
  const origin = `http://127.0.0.1:${port}`;
  const url = `${origin}/agent`;
  for (let i = 0; i < 150; i++) {
    if (child.exitCode !== null) assert.fail(`Server stopped: ${logs}`);
    try { if ((await fetch(`${origin}/healthz`)).ok) break; } catch { /* Startup. */ }
    if (i === 149) assert.fail('Login server did not start');
    await wait(20);
  }
  const root = await fetch(`${url}/`, { redirect: 'manual' });
  assert.equal(root.status, 303);
  assert.match(root.headers.get('location'), /^\/agent\/login\?next=/);
  assert.equal(root.headers.get('www-authenticate'), null);
  const loginPage = await fetch(`${url}/login`);
  assert.equal(loginPage.status, 200);
  const loginHtml = await loginPage.text();
  assert.match(loginHtml, /欢迎回来/);
  assert.match(loginHtml, /href="\.\/tutorial\.html"/);
  assert.equal(loginPage.headers.get('cache-control'), 'no-store');
  for (const asset of ['login.css', 'login.js']) assert.equal((await fetch(`${url}/${asset}`)).status, 200);
  const tutorial = await fetch(`${url}/tutorial.html`);
  assert.equal(tutorial.status, 200);
  assert.match(tutorial.headers.get('content-type'), /^text\/html/);
  const tutorialHtml = await tutorial.text();
  assert.match(tutorialHtml, /id="chapter-10"/);
  assert.match(tutorialHtml, /href="\.\/tutorial\.css"/);
  assert.match(tutorialHtml, /src="\.\/tutorial\.js"/);
  for (const asset of ['tutorial.css', 'tutorial.js']) assert.equal((await fetch(`${url}/${asset}`)).status, 200);
  assert.equal((await fetch(`${url}/tutorial.html`, { method: 'HEAD' })).status, 200);
  assert.equal((await fetch(`${url}/brand/biai-logo-128.png`, { method: 'HEAD' })).headers.get('content-type'), 'image/png');
  assert.equal((await fetch(`${url}/brand/favicon.ico`)).headers.get('content-type'), 'image/x-icon');
  for (const asset of ['app.js', 'api/bootstrap', 'api/accounts', 'api/accounts/101/works']) assert.equal((await fetch(`${url}/${asset}`)).status, 401);
  const authenticate = (body, headers = {}) => fetch(`${url}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, ...headers }, body: JSON.stringify(body) });
  assert.equal((await authenticate({ username, password }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await authenticate({ username, password: 'wrong' })).status, 401);
  const login = await authenticate({ username, password, remember: true, next: '/agent/#tasks' });
  assert.equal(login.status, 200);
  assert.equal((await login.json()).redirect, '/agent/#tasks');
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const auth = { Cookie: cookie, 'Sec-Fetch-Site': 'same-origin' };
  const workbench = await fetch(`${url}/`, { headers: auth });
  assert.equal(workbench.status, 200);
  assert.match(await workbench.text(), /href="\.\/tutorial\.html"/);
  assert.equal((await fetch(`${url}/workbench.css`, { headers: auth })).status, 200);
  const fixture = Buffer.from('00000018667479706d703432000000006d70343269736f6d', 'hex');
  const upload = await fetch(`${url}/api/files`, {
    method: 'POST', headers: { ...auth, Origin: origin, 'X-File-Name': 'fixture.mp4', 'Content-Type': 'application/octet-stream' }, body: fixture
  });
  assert.equal(upload.status, 201);
  const mediaUrl = `${url}/api/files/${(await upload.json()).id}`;
  assert.equal((await fetch(mediaUrl + '/preview')).status, 401);
  const videoHead = await fetch(mediaUrl + '/preview', { method: 'HEAD', headers: auth });
  assert.equal(videoHead.status, 200);
  assert.equal(videoHead.headers.get('content-type'), 'video/mp4');
  assert.equal(videoHead.headers.get('content-disposition'), 'inline');
  const videoRange = await fetch(mediaUrl + '/preview', { headers: { ...auth, Range: 'bytes=4-7' } });
  assert.equal(videoRange.status, 206);
  assert.equal(videoRange.headers.get('content-range'), 'bytes 4-7/' + fixture.length);
  assert.equal(await videoRange.text(), 'ftyp');
  assert.match((await fetch(mediaUrl, { method: 'HEAD', headers: auth })).headers.get('content-disposition'), /^attachment/);
  const bootstrap = await fetch(`${url}/api/bootstrap`, { headers: auth });
  assert.equal(bootstrap.status, 200);
  const boot = await bootstrap.json();
  const accountRefresh = await fetch(`${url}/api/accounts`, { headers: auth }).then(response => response.json());
  assert.equal(accountRefresh.accounts.find(account => account.id === '101').followersCount, 12500);
  const workPage = await fetch(`${url}/api/accounts/101/works?pageNo=1`, { headers: auth }).then(response => response.json());
  assert.equal(workPage.total, 2);
  assert.equal(workPage.list[0].metrics.fullVideoWatchedRate, 0.42);
  assert.equal((await fetch(`${url}/api/accounts/101/works?pageNo=0`, { headers: auth })).status, 400);
  assert.deepEqual(boot.access, { required: true, username });
  const api = async (path, body, status = 200) => {
    const response = await fetch(`${url}/api/${path}`, {
      headers: { ...auth, Origin: origin, 'Content-Type': 'application/json' },
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {})
    });
    const result = await response.json();
    assert.equal(response.status, status, result.error);
    return result;
  };
  const utc = offset => new Date(Date.now() + offset * 60_000).toISOString().slice(0, 16);
  const model = boot.models[0];
  const rule = await api('automation/save', { name: '审核后发布', zone: 'UTC', startsAt: utc(5), frequency: 'once',
    policy: 'review', publishAt: utc(15).slice(11), accountId: boot.accounts[0].id, title: '产品视频', maxCredits: 1000,
    video: { model: model.id, prompt: '细节展示：一只白色陶瓷杯缓慢旋转。', ratio: model.ratios[0],
      resolution: model.resolutions[0], duration: model.durations?.[0] ?? model.min, audio: false } });
  assert.equal(rule.enabled, false);
  assert.equal((await api('automation')).runs.length, 0);
  const execution = await api('automation/manage', { id: rule.id, action: 'run', revision: rule.revision });
  await api('automation/manage', { id: rule.id, action: 'run', revision: rule.revision }, 409);
  const runPath = `automation/runs/${execution.id}`;
  async function untilRun(check) {
    for (let attempt = 0; attempt < 90; attempt++) {
      const run = await api(runPath);
      if (check(run)) return run;
      if (['failed','missed'].includes(run.status)) assert.fail(run.error);
      await wait(100);
    }
    assert.fail('automation execution timed out');
  }
  const held = await untilRun(run => run.reviewable);
  const [heldPublication] = await api('publications');
  assert.equal(heldPublication.status, 'awaiting_review');
  assert.equal(heldPublication.automationRunId, execution.id);
  assert.equal(heldPublication.id, held.publicationId);
  // Move the test schedule into the past, then let the normal mock publish worker run on the next API call.
  const fixtureDb = new DatabaseSync(join(directory, 'workbench.sqlite'));
  try { fixtureDb.prepare('UPDATE publication SET planned=? WHERE id=?').run(Date.now() - 60_000, heldPublication.id); }
  finally { fixtureDb.close(); }
  const overdue = (await api('publications'))[0];
  assert.equal(overdue.status, 'awaiting_review');
  assert.equal(overdue.submitted, null);
  const draftId = randomUUID(), draftMessage = '新建自动化任务';
  await api(`conversations/${draftId}`, { revision: 0, chat: [{ type: 'user', text: draftMessage }], drafts: [] });
  const draft = await api('agent', { protocol: 'agent.v1', turnId: randomUUID(), conversationId: draftId, revision: 1, message: draftMessage,
    command: { tool: 'prepare_automation', arguments: { action: 'create', changes: { name: 'Agent 规则草稿', policy: 'auto' } } } });
  const partial = draft.conversation.chat.find(entry => entry.automation).automation;
  assert.equal(partial.proposal.name, 'Agent 规则草稿');
  assert.equal(partial.ready, false);
  assert.equal((await api('automation')).rules.length, 1, 'the agent proposal does not save or enable a rule');
  const confirm = (card, revision, expected) => api('automation/confirm-draft', {
    conversationId: draftId, id: card.id, version: card.version, revision
  }, expected);
  await confirm(partial, draft.conversation.revision, 400);
  const details = '每天跑一轮，使用品牌主号，视频展示一只白色陶瓷杯。';
  const nextTurn = await api(`conversations/${draftId}`, { revision: draft.conversation.revision,
    chat: [...draft.conversation.chat, { type: 'user', text: details }], drafts: [] });
  const filled = await api('agent', { protocol: 'agent.v1', turnId: randomUUID(), conversationId: draftId, revision: nextTurn.revision, message: details,
    command: { tool: 'prepare_automation', arguments: { action: 'create', changes: {
      frequency: 'daily', accountId: boot.accounts[0].id, zone: 'UTC', startsAt: utc(5), publishAt: utc(15).slice(11),
      title: '每日产品展示', maxCredits: 100, video: { model: model.id, prompt: '细节展示：一只白色陶瓷杯缓慢旋转。' }
    } } } });
  const ready = filled.conversation.chat.findLast(entry => entry.automation).automation;
  assert.equal(ready.id, partial.id);
  assert.equal(ready.proposal.name, partial.proposal.name);
  assert.equal(ready.proposal.policy, 'auto');
  assert.equal(ready.ready, true, ready.issues.join(' '));
  await confirm(partial, filled.conversation.revision, 409);
  const confirmed = await confirm(ready, filled.conversation.revision);
  assert.equal(confirmed.rule.enabled, false);
  assert.equal(confirmed.conversation.chat.findLast(entry => entry.automation).automation.kind, 'saved');
  assert.equal((await confirm(ready, filled.conversation.revision)).rule.id, confirmed.rule.id);
  assert.equal((await api('automation')).rules.length, 2);
  const conversationId = randomUUID(), message = '查看自动化任务';
  await api(`conversations/${conversationId}`, { revision: 0, chat: [{ type: 'user', text: message }], drafts: [] });
  const response = await api('agent', { protocol: 'agent.v1', turnId: randomUUID(), conversationId, revision: 1, message,
    command: { tool: 'list_automations', arguments: { reviewOnly: true } } });
  assert.equal(response.conversation.chat.find(entry => entry.automation)?.automation.runs[0].id, execution.id);
  assert.equal((await api('publications'))[0].status, 'awaiting_review');
  await api('automation/review', { id: execution.id, action: 'approve' }, 400);
  await api('automation/review', { id: execution.id, action: 'approve', title: '确认后的标题',
    planned: new Date(heldPublication.planned).toISOString().slice(0, 16) });
  const scheduled = await untilRun(run => run.status === 'scheduled');
  const [publication] = await api('publications');
  assert.equal(publication.id, scheduled.publicationId);
  assert.equal(publication.id, heldPublication.id);
  assert.equal(publication.title, '确认后的标题');
  assert.equal((await fetch(`${url}/automation.js`, { headers: auth })).status, 200);
  assert.equal((await fetch(`${url}/content-operations.js`, { headers: auth })).status, 200);
  const opsId=randomUUID();
  let opsConversation={revision:0,chat:[],drafts:[]};
  async function operation(message,tool,args){
    const saved=await api(`conversations/${opsId}`,{revision:opsConversation.revision,chat:[...opsConversation.chat,{type:'user',text:message}],drafts:opsConversation.drafts});
    const turn=await api('agent',{protocol:'agent.v1',turnId:randomUUID(),conversationId:opsId,revision:saved.revision,message,command:{tool,arguments:args}});
    opsConversation=turn.conversation;return turn.conversation.chat.findLast(entry=>entry.operations).operations;
  }
  const confirmOperation=async(card,status=200)=>{
    const result=await api('content/confirm',{conversationId:opsId,revision:opsConversation.revision,id:card.id,version:card.version,entity:card.entity},status);
    if(status===200)opsConversation=result.conversation;
    return result;
  };
  const projectPartial=await operation('先记录一个陶瓷杯产品项目。','prepare_project',{action:'create',changes:{name:'陶瓷杯项目'}});
  assert.equal(projectPartial.ready,false);assert.equal((await api('projects')).length,0);await confirmOperation(projectPartial,400);
  const projectReady=await operation('杯子使用陶瓷材质，品牌风格简约。','prepare_project',{action:'create',changes:{facts:'材质为陶瓷。',brand:'简约'}});
  assert.equal(projectReady.id,projectPartial.id);assert.equal(projectReady.ready,true);
  await confirmOperation(projectPartial,409);
  const project=(await confirmOperation(projectReady)).record;
  assert.equal((await api('projects')).length,1);
  assert.equal((await confirmOperation(projectReady)).record.id,project.id);
  const campaignPartial=await operation('根据这个项目做推广。','prepare_campaign',{action:'create',changes:{projectId:project.id,name:'两期内容运营',goal:'展示产品设计'}});
  assert.equal(campaignPartial.ready,false);assert.equal((await api('campaigns')).length,0);
  const campaignReady=await operation('面向两个已授权账号，每天一期，先人工审核，由 AI 制定主题。','prepare_campaign',{action:'create',generateSchedule:true,changes:{direction:'围绕产品资料创作，避免夸大宣传。',accountIds:boot.accounts.filter(item=>item.authStatus===20).slice(0,2).map(item=>item.id),count:2,frequency:'daily',zone:'UTC',startsAt:utc(40),publishAt:utc(50).slice(11),policy:'review',maxCredits:100,totalCredits:350,video:{model:model.id}}});
  assert.equal(campaignReady.id,campaignPartial.id);assert.equal(campaignReady.ready,true,campaignReady.issues.join(' '));assert.equal(campaignReady.proposal.entries.length,2);assert.equal(campaignReady.slots,4);
  const campaign=(await confirmOperation(campaignReady)).record;assert.equal(campaign.enabled,false);assert.equal(campaign.totalSlots,4);assert.equal(campaign.executed,0);
  const action=await operation('请启用该计划','prepare_campaign_action',{campaignId:campaign.id,action:'enable'});
  assert.equal((await api(`campaigns/${campaign.id}`)).enabled,false,'agent cannot enable directly');
  const enabled=(await confirmOperation(action)).record;assert.equal(enabled.enabled,true);assert.equal(enabled.executed,0);
  const pause=await operation('暂停计划','prepare_campaign_action',{campaignId:campaign.id,action:'pause'});
  assert.equal((await confirmOperation(pause)).record.enabled,false);
  assert.equal((await fetch(`${url}/api/projects`,{headers:{...auth,'X-BIAI-Mode':'live'}}).then(r=>r.json())).length,0);
  const basic = { Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}` };
  assert.equal((await fetch(`${url}/api/bootstrap`, { headers: basic })).status, 200);
  assert.equal((await fetch(`${url}/api/bootstrap`, { headers: { ...basic, 'Sec-Fetch-Site': 'same-origin' } })).status, 401);
  const logout = await fetch(`${url}/auth/logout`, { method: 'POST', headers: { ...auth, Origin: origin } });
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await fetch(`${url}/api/bootstrap`, { headers: auth })).status, 401);
  assert.equal((await fetch(`${url}/api/automation`, { headers: auth })).status, 401);
  assert.equal((await fetch(`${url}/api/projects`, { headers: auth })).status, 401);
});
