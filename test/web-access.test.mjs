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
  assert.match(loginHtml, /登录工作台/);
  assert.match(loginHtml, /用 AI 制作出海营销内容/);
  assert.match(loginHtml, /成片可一键分发到TikTok、YouTube、Instagram和Facebook，也可通过推广计划按期自动发布。/);
  assert.match(loginHtml, /href="\.\/tutorial\.html"/);
  assert.equal(loginPage.headers.get('cache-control'), 'no-store');
  for (const asset of ['login.css', 'login.js']) assert.equal((await fetch(`${url}/${asset}`)).status, 200);
  const tutorial = await fetch(`${url}/tutorial.html`);
  assert.equal(tutorial.status, 200);
  assert.match(tutorial.headers.get('content-type'), /^text\/html/);
  const tutorialHtml = await tutorial.text();
  assert.match(tutorialHtml, /id="chapter-10"/);
  for (const [name, heading, back] of [
    ['material-video-guide.html', '素材成片使用指南', 'material-video'],
    ['project-promotion-guide.html', '项目管理与推广计划使用指南', 'chapter-6'],
  ]) {
    assert.ok(tutorialHtml.includes(`href="./${name}"`));
    assert.ok(tutorialHtml.includes(`id="${back}"`));
    const guide = await fetch(`${url}/${name}`);
    assert.equal(guide.status, 200);
    assert.match(guide.headers.get('content-type'), /^text\/html/);
    const markup = await guide.text();
    assert.ok(markup.includes(`<h1>${heading}</h1>`));
    assert.ok(markup.includes(`href="./tutorial.html#${back}"`));
    assert.equal((markup.match(/<h3>案例[一二三四]/g) || []).length, 4);
    assert.equal((await fetch(`${url}/${name}`, { method: 'HEAD' })).status, 200);
  }
  assert.match(tutorialHtml, /href="\.\/tutorial\.css"/);
  assert.match(tutorialHtml, /src="\.\/tutorial\.js"/);
  for (const asset of ['tutorial.css', 'tutorial.js']) assert.equal((await fetch(`${url}/${asset}`)).status, 200);
  assert.equal((await fetch(`${url}/tutorial.html`, { method: 'HEAD' })).status, 200);
  assert.equal((await fetch(`${url}/brand/biai-logo-128.png`, { method: 'HEAD' })).headers.get('content-type'), 'image/png');
  assert.equal((await fetch(`${url}/brand/favicon.ico`)).headers.get('content-type'), 'image/x-icon');
  for (const [asset, type] of [['brand/public-sans.woff2', 'font/woff2'], ['demo-assets/sample-cover.jpg', 'image/jpeg']]) {
    const result = await fetch(`${url}/${asset}`);
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('content-type'), type);
    assert.ok((await result.arrayBuffer()).byteLength);
  }
  for (const asset of ['app.js', 'api/bootstrap', 'api/accounts', 'api/accounts/101/works', 'demo-assets/sample-video.mp4']) assert.equal((await fetch(`${url}/${asset}`)).status, 401);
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
  const uploadConversationId = crypto.randomUUID();
  const upload = await fetch(`${url}/api/files`, {
    method: 'POST', headers: { ...auth, Origin: origin, 'X-File-Name': 'fixture.mp4', 'Content-Type': 'application/octet-stream',
      'X-BIAI-Upload-Source': 'conversation', 'X-BIAI-Upload-Context': uploadConversationId }, body: fixture
  });
  assert.equal(upload.status, 201);
  const uploaded = await upload.json();
  const mediaUrl = `${url}/api/files/${uploaded.id}`;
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
  const avif = Buffer.from('AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAAD5bWV0YQAAAAAAAAAvaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAFBpY3R1cmVIYW5kbGVyAAAAAA5waXRtAAAAAAABAAAAHmlsb2MAAAAARAAAAQABAAAAAQAAASEAAAAiAAAAKGlpbmYAAAAAAAEAAAAaaW5mZQIAAAAAAQAAYXYwMUNvbG9yAAAAAGppcHJwAAAAS2lwY28AAAAUaXNwZQAAAAAAAAAQAAAAEAAAABBwaXhpAAAAAAMICAgAAAAMYXYxQ4EADAAAAAATY29scm5jbHgAAgACAAIAAAAAF2lwbWEAAAAAAAAAAQABBAECgwQAAAAqbWRhdAoKAAAAAZ/5//MAgDIUEADAAAACgAACAppnuA9T1yM+spg=', 'base64');
  const avifHeaders = { ...auth, Origin: origin, 'X-File-Name': 'reference.AVIF', 'Content-Type': 'application/octet-stream' };
  const avifUpload = await fetch(`${url}/api/files`, { method: 'POST', headers: avifHeaders, body: avif });
  assert.equal(avifUpload.status, 201);
  const avifId = (await avifUpload.json()).id;
  const avifPreview = await fetch(`${url}/api/files/${avifId}/preview`, { headers: auth });
  assert.equal(avifPreview.headers.get('content-type'), 'image/avif');
  assert.equal(avifPreview.headers.get('content-disposition'), 'inline');
  assert.deepEqual(Buffer.from(await avifPreview.arrayBuffer()), avif);
  assert.equal((await fetch(`${url}/api/files`, { method: 'POST', headers: avifHeaders, body: fixture })).status, 415);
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
  await api(`conversations/${uploadConversationId}`, { revision: 0, chat: [{ type: 'user', text: '上传原片', files: [uploaded] }], drafts: [] });
  const uploadedList = await api('assets/files?type=video&source=conversation&q=fixture');
  assert.equal(uploadedList.items[0].id, uploaded.id);
  assert.equal(uploadedList.items[0].type, 'video');
  assert.equal(uploadedList.items[0].source, 'conversation');
  assert.ok(uploadedList.items[0].created);
  assert.equal((await api('assets/files?type=document')).items.length, 0);
  const publishUpload = { id: crypto.randomUUID(), videoFileId: uploaded.id, accountId: '101', title: '上传原片发布', zone: 'UTC', ai: false };
  await api('publications', { ...publishUpload, accountId: '103' }, 400);
  await api('publications', { ...publishUpload, videoFileId: avifId }, 422);
  const uploadedTask = await api('publications', publishUpload);
  assert.equal(uploadedTask.attachment.id, uploaded.id);
  assert.equal(uploadedTask.coverUrl, null);
  assert.equal((await api('publications', publishUpload)).id, uploadedTask.id);
  assert.equal((await api('publications')).find(item => item.id === uploadedTask.id).status, 'publishing');
  const detail = await api(`assets/files/${uploaded.id}`);
  assert.equal(detail.available, true);
  assert.ok(detail.relations.some(item => item.kind === 'conversation' && item.id === uploadConversationId));
  assert.ok(detail.relations.some(item => item.kind === 'tasks' && item.id === uploadedTask.id));
  const scheduledUpload = await api('publications', { ...publishUpload, id: crypto.randomUUID(), planned: Date.now() + 35 * 3_600_000 });
  assert.equal(scheduledUpload.status, 'scheduled');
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
  async function operation(message,tool,args,files=[]){
    const saved=await api(`conversations/${opsId}`,{revision:opsConversation.revision,chat:[...opsConversation.chat,{type:'user',text:message,files}],drafts:opsConversation.drafts});
    const turn=await api('agent',{protocol:'agent.v1',turnId:randomUUID(),conversationId:opsId,revision:saved.revision,message,fileIds:files.map(file=>file.id),command:{tool,arguments:args}});
    opsConversation=turn.conversation;return turn.conversation.chat.findLast(entry=>entry.operations).operations;
  }
  const confirmOperation=async(card,status=200,confirmedFields)=>{
    const result=await api('content/confirm',{conversationId:opsId,revision:opsConversation.revision,id:card.id,version:card.version,entity:card.entity,confirmedFields},status);
    if(status===200)opsConversation=result.conversation;
    return result;
  };
  const projectPartial=await operation('先记录一个陶瓷杯产品项目。','prepare_project',{action:'create',changes:{name:'陶瓷杯项目'}});
  assert.equal(projectPartial.ready,false);assert.equal((await api('projects')).length,0);await confirmOperation(projectPartial,400);
  const projectReady=await operation('杯子使用陶瓷材质，品牌风格简约。','prepare_project',{action:'create',changes:{facts:'材质为陶瓷。',brand:'简约',fileIds:[avifId]}});
  assert.equal(projectReady.id,projectPartial.id);assert.equal(projectReady.ready,true);
  await confirmOperation(projectPartial,409);
  const project=(await confirmOperation(projectReady)).record;
  assert.deepEqual(project.files, [{ id: avifId, name: 'reference.AVIF', type: 'image' }]);
  assert.equal((await api('projects')).length,1);
  assert.equal((await confirmOperation(projectReady)).record.id,project.id);
  const campaignPartial=await operation('根据这个项目做推广。','prepare_campaign',{action:'create',changes:{projectId:project.id,name:'两期内容运营',goal:'展示产品设计'}});
  assert.equal(campaignPartial.ready,false);assert.equal((await api('campaigns')).length,0);
  const campaignReady=await operation('面向两个已授权账号，每天一期，先人工审核，由 AI 制定主题。','prepare_campaign',{action:'create',generateSchedule:true,changes:{direction:'围绕产品资料创作，避免夸大宣传。',accountIds:boot.accounts.filter(item=>item.authStatus===20).slice(0,2).map(item=>item.id),count:2,frequency:'daily',zone:'UTC',startsAt:utc(40),publishAt:utc(50).slice(11),policy:'review',maxCredits:100,totalCredits:350,video:{model:model.id}}});
  assert.equal(campaignReady.id,campaignPartial.id);assert.equal(campaignReady.ready,true,campaignReady.issues.join(' '));assert.equal(campaignReady.proposal.entries.length,2);assert.equal(campaignReady.slots,4);
  const [firstAccount,secondAccount]=campaignReady.proposal.accountIds;
  const withPublishingSettings=await operation('逐个账号配置发布细节','prepare_campaign',{action:'create',
    changes:{publishTimes:{[firstAccount]:'18:10',[secondAccount]:'18:30'},topicSettings:{mode:'fixed',fixed:['#CupDemo']},
      accountDistribution:{[firstAccount]:{coverMode:'none',topics:['#Ceramic']},[secondAccount]:{topics:['#DailyUse']}}},
    periodChanges:[{period:1,topics:['#Launch'],copyByAccount:{[firstAccount]:{title:'首次亮相'},[secondAccount]:{title:'家用杯子'}}}]});
  assert.equal(withPublishingSettings.ready,true,withPublishingSettings.issues.join(' '));
  const adjusted=await operation('只改第一个账号的时间和第一期的标题','prepare_campaign',{action:'create',changes:{publishTimes:{[firstAccount]:'19:10'},direction:'增加生活场景'},
    periodChanges:[{period:1,copyByAccount:{[firstAccount]:{title:'新品开箱'}}}]});
  assert.equal(adjusted.ready,true,adjusted.issues.join(' '));
  assert.equal(adjusted.proposal.publishTimes[secondAccount],'18:30');
  assert.equal(adjusted.proposal.entries[0].copyByAccount[secondAccount].title,'家用杯子');
  assert.equal(adjusted.proposal.entries[1].theme,campaignReady.proposal.entries[1].theme);
  assert.deepEqual(adjusted.topicPreviews[0][firstAccount].fixed,['CupDemo','Ceramic','Launch']);
  const campaign=(await confirmOperation(adjusted)).record;assert.equal(campaign.enabled,false);assert.equal(campaign.totalSlots,4);assert.equal(campaign.executed,0);
  const action=await operation('请启用该计划','prepare_campaign_action',{campaignId:campaign.id,action:'enable'});
  assert.equal((await api(`campaigns/${campaign.id}`)).enabled,false,'agent cannot enable directly');
  const enabled=(await confirmOperation(action)).record;assert.equal(enabled.enabled,true);assert.equal(enabled.executed,0);
  const pause=await operation('暂停计划','prepare_campaign_action',{campaignId:campaign.id,action:'pause'});
  assert.equal((await confirmOperation(pause)).record.enabled,false);
  const uploadedDocument=await fetch(`${url}/api/projects/documents`,{method:'POST',headers:{...auth,Origin:origin,'Content-Type':'application/octet-stream',
    'X-File-Name':'product.txt'},body:'产品或服务介绍：陶瓷马克杯，使用加宽杯柄。\n目标受众：喜欢家用咖啡的用户。'});
  assert.equal(uploadedDocument.status,201);
  const file=await uploadedDocument.json();
  const intake=await operation('把这份商品文档整理为项目的补充资料','prepare_project_intake',{action:'append',projectId:project.id,industry:'commerce'},[file]);
  assert.equal(intake.kind,'intake');
  assert.equal(intake.sources[0].name,'product.txt');
  assert.ok(intake.fields.find(field=>field.key==='facts').evidence.length);
  assert.equal((await api(`projects/${project.id}`)).facts,project.facts);
  const facts=intake.fields.find(field=>field.key==='facts');
  const updatedProject=(await confirmOperation(intake,200,{facts:facts.value})).record;
  assert.match(updatedProject.facts,/加宽杯柄/);
  assert.ok(updatedProject.intake.fields.find(field=>field.key==='facts').evidence.length);
  const readProject=await operation('查看项目资料来源','list_projects',{projectId:project.id});
  const rework=await operation('重新读取这份来源','prepare_project_intake',{action:'rework',projectId:project.id,sourceIds:[readProject.items[0].intake.sources[0].id]});
  assert.equal(rework.fields.find(field=>field.key==='facts').before,updatedProject.facts);
  const update=await operation('把新版项目资料用到第二期','prepare_campaign_action',{action:'refresh',campaignId:campaign.id,days:[2],project:true});
  assert.equal(update.ready,true);
  assert.equal(update.preview.changes[0].to,updatedProject.revision);
  assert.equal((await api(`campaigns/${campaign.id}`)).rules.find(rule=>rule.day===2).projectRevision,project.revision);
  const refreshed=(await confirmOperation(update)).record;
  assert.equal(refreshed.rules.find(rule=>rule.day===2).projectRevision,updatedProject.revision);
  assert.equal(refreshed.rules.find(rule=>rule.day===1).projectRevision,project.revision);
  assert.equal((await confirmOperation(update)).record.revision,refreshed.revision);
  const nextStage=await operation('按这个计划复制下一阶段','prepare_campaign',{action:'copy',campaignId:campaign.id,changes:{startsAt:utc(150)}});
  assert.equal(nextStage.ready,true,nextStage.issues.join(' '));
  assert.notEqual(nextStage.id,campaign.id);
  assert.equal(nextStage.proposal.entries[0].copyByAccount[firstAccount].title,'新品开箱');
  const copied=(await confirmOperation(nextStage)).record;
  assert.equal(copied.enabled,false);
  assert.equal(copied.executed,0);
  const createFailedRun=new DatabaseSync(join(directory,'workbench.sqlite'));
  const retryId=randomUUID(),unknownId=randomUUID(),runTime=Date.now()-60_000;
  try{
    const rule=refreshed.rules.find(item=>item.day===1&&item.accountId===firstAccount);
    const updateDb=createFailedRun.prepare(`INSERT INTO automation_run
      (id,rule_id,mode,spec,connection,scheduled_at,publish_at,generation_id,publication_id,status,error,created,updated,failure_code)
      SELECT ?,id,mode,spec,connection,?,?,?,?,?,?,?, ?,? FROM automation_rule WHERE id=?`);
    for(const [id,status,reason] of [[retryId,'failed','single-budget'],[unknownId,'unknown',null]]){
      updateDb.run(id,runTime,runTime,randomUUID(),randomUUID(),status,'测试执行结果',runTime,runTime,reason,rule.id);
    }
  }finally{createFailedRun.close();}
  const diagnosed=await operation('查看可以重新制作的排期','list_campaigns',{campaignId:campaign.id,status:'recoverable',usage:true});
  assert.deepEqual(diagnosed.items[0].runs.map(run=>run.id),[retryId]);
  const retry=await operation('只重试这一条并改到新的时间','prepare_campaign_action',{action:'budget',campaignId:campaign.id,
    maxCredits:300,totalCredits:1000,runIds:[retryId],planned:utc(180)});
  assert.equal(retry.ready,true,retry.preview.issues.join(' '));
  assert.ok(retry.preview.credits>0);
  assert.equal((await api(`campaigns/${campaign.id}`)).runs.find(run=>run.id===retryId).status,'failed');
  const retried=(await confirmOperation(retry)).record;
  assert.equal(retried.maxCredits,300);
  assert.notEqual(retried.runs.find(run=>run.id===retryId).status,'failed');
  assert.equal(retried.runs.find(run=>run.id===unknownId).status,'unknown');
  assert.equal((await confirmOperation(retry)).record.revision,retried.revision);
  const retryDb = new DatabaseSync(join(directory, 'workbench.sqlite'));
  try {
    retryDb.prepare("UPDATE publication SET status='unknown' WHERE id=?").run(scheduledUpload.id);
    retryDb.prepare("UPDATE publication SET status='failed',source_id=NULL,submitted=NULL,payload=NULL WHERE id=?").run(uploadedTask.id);
    retryDb.prepare("UPDATE publication SET status='failed',source_id='confirmed-upstream-failure',upstream_status='40' WHERE id=?").run(publication.id);
  } finally { retryDb.close(); }
  await api(`publications/${scheduledUpload.id}/retry`, { planned: null, zone: 'UTC' }, 409);
  const [immediateRetry, duplicateRetry] = await Promise.all(Array.from({ length: 2 }, () =>
    api(`publications/${uploadedTask.id}/retry`, { planned: null, zone: 'UTC' })));
  assert.equal(immediateRetry.id, duplicateRetry.id);
  assert.equal(immediateRetry.retryOf, uploadedTask.id);
  assert.equal(immediateRetry.attachment.id, uploadedTask.attachment.id);
  assert.equal(immediateRetry.planned, null);
  const oldTask = (await api('publications')).find(task => task.id === uploadedTask.id);
  assert.equal(oldTask.status, 'failed');
  assert.equal(oldTask.canRepublish, false);
  assert.equal(oldTask.retryId, immediateRetry.id);
  const retryPath = `publications/${publication.id}/retry`;
  await api(retryPath, { planned: Date.now() - 1000, zone: 'UTC' }, 400);
  const newTime = Date.now() + 1800_000;
  const newSchedule = await api(retryPath, { planned: newTime, zone: 'UTC' });
  assert.equal(newSchedule.status, 'scheduled');
  assert.equal(newSchedule.planned, newTime);
  assert.equal(newSchedule.title, publication.title);
  assert.equal(newSchedule.generationId, publication.generationId);
  const linkedRun = await api(runPath);
  assert.equal(linkedRun.publicationId, newSchedule.id);
  await api(retryPath, { planned: newTime + 60_000, zone: 'UTC' }, 409);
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
