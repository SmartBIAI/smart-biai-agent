import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {createAutomation} from '../automation.mjs';
import {createContentOperations} from '../content-operations.mjs';
import {models,videoParameters} from '../generation-models.js';
import {campaignGroups,duplicateMedia,platformCopy} from '../campaign-production.mjs';

function setup(t,extra={}){
  const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');t.after(()=>db.close());
  let clock=Date.parse('2026-12-10T08:00Z'), scope='ai-1',authorized=true,repeat=false;
  const videos=new Map(),publications=new Map(),compositions=[],quotes=[],suggestions=[];let operations;
  const fileId=randomUUID();const model=models.find(m=>m.id==='seedance-2-5-v7-261209');
  const account=async(_mode,id)=>{if(!authorized||!['101','102','103','104'].includes(id))throw Object.assign(Error('账号未授权'),{status:422});return {id,name:`账号 ${id}`,platform:['101','104'].includes(id)?'TikTok':id==='102'?'YouTube':'Instagram',country:id==='101'?'JP':'DE',authStatus:20};};
  const automation=createAutomation(db,{now:()=>clock,connection:()=>['video','social'],parameters:async body=>videoParameters(body,models,true),account,
    campaignBudget:(mode,id)=>operations.campaignBudget(mode,id),
    video:id=>videos.get(id),publication:id=>publications.get(id),quote:async body=>{quotes.push(structuredClone(body));return {parameters:body,credits:12};},generate:body=>videos.set(body.id,{id:body.id,credits:body.credits,status:'generating',parameters:structuredClone(body)}),
    publish:async(body,_mode,{beforeInsert,awaitingReview})=>{beforeInsert();publications.set(body.id,{...body,status:awaitingReview?'awaiting_review':'scheduled'});},reviewPublication:(id,mode,changes)=>Object.assign(publications.get(id),changes,{status:changes.action==='approve'?'scheduled':'rejected'}),
    resolveContent:(mode,body)=>operations.resolveContent(mode,body),compose:(mode,input)=>operations.compose(mode,input),...extra.automation});
  operations=createContentOperations(db,{automation,now:()=>clock,models:async()=>models,account,file:async id=>{assert.equal(id,fileId);return extra.recording?{id,name:'sample.mp4',type:'video'}:{id,name:'reference.jpg',type:'image'};},aiScope:()=>scope,
    suggest:async(_mode,context)=>{suggestions.push(context);return Array.from({length:context.count},(_,i)=>({theme:`主题 ${i+1}`,idea:`产品创意 ${i+1}`}));},
    compose:async(_mode,context)=>{compositions.push(structuredClone(context));return {prompt:repeat?'完全重复的视频提示词':`场景：${context.theme||'产品展示'}；${context.account.id}；${context.scheduledAt}；${context.project.facts}`,title:`标题 ${context.account.id} ${context.theme||context.history.length}`,description:'本地语言描述',summary:'本次创意说明'};},...extra.operations});
  const createProject=()=>operations.saveProject('mock',{name:'测试产品',facts:'产品是陶瓷杯。',sellingPoints:'可重复使用',fileIds:[fileId],brand:'真实简约'});
  const planInput=(project,patch={})=>({name:'测试计划',projectId:project.id,goal:'新品推广',direction:'多种创意展示产品',language:'auto',accountIds:['101','102'],count:2,frequency:'daily',zone:'UTC',startsAt:'2026-12-10T08:01',publishAt:'09:00',policy:'review',maxCredits:15,totalCredits:30,video:{model:model.id,ratio:'9:16',resolution:'720p',duration:6,audio:false},entries:[{theme:'使用场景',idea:'晨间饮品'},{theme:'产品细节',idea:'展示杯柄'}],...patch});
  return {db,automation,operations,fileId,model,videos,publications,compositions,quotes,suggestions,createProject,planInput,at:value=>{clock=Date.parse(value);},complete:()=>{for(const video of videos.values())Object.assign(video,{status:'completed',expiresAt:clock+86400000});},scope:()=>{scope='ai-2';},authorize:value=>{authorized=value;},repeat:()=>{repeat=true;}};
}

test('budget preview has no side effects and retries only a selected failed slot after confirming its new deadline',async t=>{
  const h=setup(t),project=await h.createProject();
  let plan=await h.operations.saveCampaign('mock',h.planInput(project,{maxCredits:5,totalCredits:35}));
  plan=h.operations.manageCampaign('mock',{id:plan.id,revision:plan.revision,action:'enable'});
  h.at('2026-12-10T08:02Z');
  await h.automation.tick();
  plan=h.operations.campaign('mock',plan.id);
  assert.equal(plan.runs.length,2);
  assert.ok(plan.runs.every(run=>run.budgetFailure==='single-budget'));
  const [selected,other]=plan.runs;
  h.db.prepare('UPDATE automation_run SET failure_code=NULL WHERE id=?').run(selected.id);
  assert.equal(h.automation.run('mock',selected.id).budgetFailure,'single-budget');
  h.at('2026-12-10T09:30Z');
  const body={id:plan.id,revision:plan.revision,maxCredits:15,totalCredits:60,runIds:[selected.id]};
  await assert.rejects(h.operations.previewCampaignBudget('mock',body),/新的未来时间/);
  const blocked=await h.operations.previewCampaignBudget('mock',{...body,maxCredits:10,planned:'2026-12-10T19:00'});
  assert.equal(blocked.token,null);
  assert.match(blocked.issues.join(),/超过单条上限/);
  const preview=await h.operations.previewCampaignBudget('mock',{...body,planned:'2026-12-10T19:00'});
  assert.deepEqual([preview.credits,preview.reserved],[12,0]);
  assert.equal(h.videos.size,0);
  assert.equal(h.operations.campaign('mock',plan.id).totalCredits,35);
  const updated=await h.operations.confirmCampaignBudget('mock',{id:plan.id,token:preview.token});
  assert.equal(updated.totalCredits,60);
  assert.equal(updated.runs.find(run=>run.id===selected.id).status,'pending');
  assert.equal(updated.runs.find(run=>run.id===other.id).status,'failed');
  assert.ok(updated.rules.filter(rule=>rule.day===2).every(rule=>rule.maxCredits===15));
  await assert.rejects(h.operations.confirmCampaignBudget('mock',{id:plan.id,token:preview.token}),/重新预览/);
  await h.automation.tick();
  assert.equal(h.videos.size,1);
  assert.equal(h.operations.campaign('mock',plan.id).reservedCredits,12);
  h.complete();
  await h.automation.tick();
  await h.automation.tick();
  const result=h.automation.run('mock',selected.id);
  assert.equal(result.status,'awaiting_review');
  assert.match(result.budgetRetries[0].error,/超过单次上限/);
  assert.equal(result.publishAt,Date.parse('2026-12-10T19:00Z'));
  assert.equal(h.publications.size,1);
});

test('budget retry quotes a shared production once and stops if the execution price exceeds the confirmed amount',async t=>{
  let price=12;
  const priced=[];
  const h=setup(t,{automation:{quote:async body=>{priced.push(body.id);return {parameters:body,credits:price};}}});
  for(const id of ['101','102'])h.operations.profiles.save('mock',id,{revision:0,market:'US',focus:'品牌讲解',audience:'新用户',language:'en'});
  const project=await h.createProject();
  let plan=await h.operations.saveCampaign('mock',h.planInput(project,{count:1,maxCredits:5,totalCredits:8,entries:[{theme:'产品展示',idea:'展示杯柄'}],
    production:{kind:'ai',share:true,format:'9:16'}}));
  plan=h.operations.manageCampaign('mock',{id:plan.id,revision:plan.revision,action:'enable'});
  h.at('2026-12-10T08:02Z');
  await h.automation.tick();
  await h.automation.tick();
  plan=h.operations.campaign('mock',plan.id);
  assert.ok(plan.runs.every(run=>run.budgetFailure==='single-budget'));
  const quoteCount=priced.length;
  const preview=await h.operations.previewCampaignBudget('mock',{id:plan.id,revision:plan.revision,maxCredits:20,totalCredits:40,runIds:plan.runs.map(run=>run.id)});
  assert.equal(preview.credits,12);
  assert.equal(priced.length,quoteCount+1);
  assert.equal(new Set(preview.items.map(run=>run.groupId)).size,1);
  await h.operations.confirmCampaignBudget('mock',{id:plan.id,token:preview.token});
  price=18;
  await h.automation.tick();
  await h.automation.tick();
  assert.equal(h.videos.size,0);
  assert.ok(h.operations.campaign('mock',plan.id).runs.every(run=>run.budgetFailure==='retry-quote'));
});

test('a finished final period can retry a confirmed AI failure without reopening other accounts or losing prior budget',async t=>{
  const h=setup(t), project=await h.createProject();
  const original=h.planInput(project,{count:1,entries:[{theme:'产品展示',idea:'展示杯柄'}]});
  let plan=await h.operations.saveCampaign('mock',original);
  h.operations.manageCampaign('mock',{id:plan.id,revision:plan.revision,action:'enable'});
  h.at('2026-12-10T08:02Z');
  await h.automation.tick();
  assert.equal(h.videos.size,2);
  for(const video of h.videos.values())Object.assign(video,{status:'failed',error:'上游已确认视频生成失败'});
  await h.automation.tick();
  h.at('2026-12-10T10:30Z');
  plan=h.operations.campaign('mock',plan.id);
  assert.equal(plan.state,'finished');
  assert.ok(plan.runs.every(run=>run.recoverGeneration==='regenerate'));
  const [selected,other]=plan.runs;
  const request={id:plan.id,revision:plan.revision,maxCredits:15,totalCredits:30,runIds:[selected.id]};
  await assert.rejects(h.operations.previewCampaignBudget('mock',request),/新的未来时间/);
  const planned='2026-12-10T19:00';
  const blocked=await h.operations.previewCampaignBudget('mock',{...request,planned});
  assert.equal(blocked.token,null);
  assert.deepEqual([blocked.reserved,blocked.credits],[24,12]);
  const preview=await h.operations.previewCampaignBudget('mock',{...request,totalCredits:36,planned});
  assert.ok(preview.token);
  assert.equal(h.videos.size,2);
  assert.equal(h.publications.size,0);
  await h.operations.confirmCampaignBudget('mock',{id:plan.id,token:preview.token});
  await h.automation.tick();
  assert.equal(h.videos.size,3);
  const newId=h.automation.run('mock',selected.id).generationId;
  assert.notEqual(newId,selected.generationId);
  assert.equal(h.videos.get(selected.generationId).status,'failed');
  assert.equal(h.automation.run('mock',other.id).status,'failed');
  assert.equal(h.operations.campaign('mock',plan.id).reservedCredits,36);
  Object.assign(h.videos.get(newId),{status:'completed'});
  await h.automation.tick();
  await h.automation.tick();
  const result=h.automation.run('mock',selected.id);
  assert.equal(result.status,'awaiting_review');
  assert.equal(result.budgetRetries[0].generationId,selected.generationId);
  assert.equal(result.publishAt,Date.parse(planned+'Z'));
  assert.equal(h.publications.size,1);
});

test('legacy AI campaigns honor plan, account and period tags, preserve manual copy, and expose the actual platform text',async t=>{
  let h;
  const captions=[];
  h=setup(t,{automation:{
    composeCopy:async(_mode,input)=>{
      captions.push(input);
      return {title:'AI generated caption',description:'The finished tutorial',topics:['smartbiai','Cup','RelevantTopicWithALongName']};
    },
    publish:async(body,_mode,{beforeInsert,awaitingReview})=>{
      beforeInsert();
      const platform=body.accountId==='102'?'YouTube':'TikTok';
      h.publications.set(body.id,{...body,...platformCopy(platform,body),status:awaitingReview?'awaiting_review':'scheduled'});
    }
  }});
  const project=await h.createProject(),title='A'.repeat(71);
  const input=h.planInput(project,{maxCredits:20,totalCredits:80,topicSettings:{mode:'auto',fixed:['#SmartBIAI']},
    accountDistribution:{'102':{topics:['ProductGuide']}}});
  input.entries[0].topics=['#Christmas','#SMARTBIAI'];
  input.entries[0].copyByAccount={'101':{title},'102':{title:'Manual tutorial',description:'Demo #SmartBIAIPlus'}};
  const preview=await h.operations.planDraft('mock',input);
  assert.ok(preview.ready,preview.issues.join());
  assert.deepEqual(preview.topicPreviews[0]['101'].fixed,['SmartBIAI','Christmas']);
  assert.match(preview.topicPreviews[0]['102'].description,/#SmartBIAIPlus\n\n#SmartBIAI #ProductGuide #Christmas$/);
  let plan=await h.operations.saveCampaign('mock',input);
  plan=h.operations.manageCampaign('mock',{id:plan.id,revision:plan.revision,action:'enable'});
  for(const date of ['2026-12-10T08:02Z','2026-12-11T08:02Z']){
    h.at(date);
    await h.automation.tick();
    h.complete();
    await h.automation.tick();
    await h.automation.tick();
  }
  const runs=h.operations.campaign('mock',plan.id).runs;
  const tiktok=runs.find(run=>run.day===1&&run.accountId==='101');
  const youtube=runs.find(run=>run.day===1&&run.accountId==='102');
  assert.equal(captions.length,4);
  assert.equal(tiktok.title,title);
  assert.deepEqual(tiktok.topics,['SmartBIAI','Christmas','Cup']);
  assert.equal(tiktok.publishedCopy.title,title+' #SmartBIAI #Christmas #Cup');
  assert.equal(youtube.publishedCopy.title,'Manual tutorial');
  assert.match(youtube.publishedCopy.description,/#SmartBIAIPlus\n\n#SmartBIAI #ProductGuide #Christmas #Cup/);
  assert.ok(runs.filter(run=>run.day===2).every(run=>!run.topics.includes('Christmas')));
  assert.equal(h.publications.size,4);
});

test('project drafts retain attachments and project revisions; plan suggestions use selected accounts and changed requirements invalidate entries',async t=>{
  const h=setup(t),p=await h.createProject();assert.equal(p.revision,1);assert.equal(p.files[0].id,h.fileId);
  await assert.rejects(h.operations.saveProject('mock',{id:p.id,revision:0,facts:'changed'}),/已有更新/);
  const edited=await h.operations.saveProject('mock',{id:p.id,revision:1,sellingPoints:'杯柄易握'});assert.equal(edited.revision,2);assert.deepEqual(edited.fileIds,[h.fileId]);assert.equal(edited.facts,p.facts);
  assert.equal(h.operations.projects('live').length,0);assert.throws(()=>h.operations.project('live',p.id),/找不到/);
  const incomplete=await h.operations.planDraft('mock',{projectId:p.id,goal:'新品推广'}, {},{zone:'UTC'});assert.equal(incomplete.ready,false);assert.ok(incomplete.missing.includes('内容排期（可由 AI 制定）'));
  const input=h.planInput(edited);delete input.entries;
  const complete=await h.operations.planDraft('mock',input,{}, {generate:true});assert.equal(complete.ready,true,complete.issues.join(';'));assert.equal(complete.proposal.entries.length,2);assert.equal(complete.slots,4);assert.equal(h.suggestions[0].accounts.length,2);
  const changed=await h.operations.planDraft('mock',{count:3},complete.proposal);assert.equal(changed.ready,false);assert.equal(changed.proposal.entries,undefined);
  await assert.rejects(h.operations.saveCampaign('mock',{...h.planInput(edited),expectedProjectRevision:1}),/项目资料已有更新/);
  assert.equal(h.automation.list('mock').rules.length,0);
});

test('campaign preview and save validate each account and period against the same local schedule',async t=>{
  const h=setup(t),project=await h.createProject();
  const input=h.planInput(project,{zone:'America/New_York',startsAt:'2027-03-13T01:30',publishAt:'18:00',publishTimes:{'102':'02:30'}});
  const invalid=await h.operations.planDraft('mock',input);
  assert.equal(invalid.ready,false);
  assert.equal(invalid.schedule[0].releases[1].valid,true);
  assert.equal(invalid.schedule[1].releases[1].valid,false);
  assert.match(invalid.issues.join(' '),/第 2 期「账号 102」.*处于时区切换/);
  await assert.rejects(h.operations.saveCampaign('mock',input),/第 2 期「账号 102」/);
  input.publishTimes['102']='00:30';
  const valid=await h.operations.planDraft('mock',input);
  assert.equal(valid.ready,true,valid.issues.join(' '));
  assert.equal(valid.schedule[0].releases[1].publishLocal,'2027-03-14T00:30');
  assert.equal((await h.operations.saveCampaign('mock',input)).rules.find(rule=>rule.accountId==='102').publishAt,'00:30');
});

test('independent AI campaigns use account guidance and apply fixed copy only to its account and period',async t=>{
  const h=setup(t),project=await h.createProject();
  const input=h.planInput(project,{accountIds:['102'],accountGuidance:{'102':'本账号强调耐用性'},accountDistribution:{'102':{topics:['Tutorial'],coverMode:'none'}}});
  input.entries[0].copyByAccount={'102':{title:'只用于第一期的标题',description:'只用于第一期的正文'}};
  const saved=await h.operations.saveCampaign('mock',input);
  h.operations.manageCampaign('mock',{id:saved.id,revision:saved.revision,action:'enable'});
  for(const time of ['2026-12-10T08:01Z','2026-12-11T08:01Z']){
    h.at(time);await h.automation.tick();h.complete();await h.automation.tick();await h.automation.tick();
  }
  assert.ok(h.compositions.every(item=>item.direction.includes('本账号强调耐用性')));
  const [first,second]=h.operations.campaign('mock',saved.id).runs.sort((a,b)=>a.day-b.day);
  assert.equal(h.publications.get(first.publicationId).title,'只用于第一期的标题');
  assert.equal(h.publications.get(first.publicationId).description,'只用于第一期的正文');
  assert.equal(h.publications.get(second.publicationId).description,'本地语言描述');
  assert.deepEqual(h.publications.get(second.publicationId).topics,['Tutorial']);
  assert.equal(h.publications.get(second.publicationId).coverMode,'none');
});

test('campaign recording shares one revision across platforms and holds the same-platform duplicate independently',async t=>{
  let same=true;
  const refs=new Map();
  const h=setup(t,{recording:true,automation:{
    checkRecording() {},
    selectRecording:async (_mode,_project,reference)=>({reference,identity:'approved-replacement',format:'9:16',duration:20,language:'en'}),
    composeCopy:async(_mode,{account})=>({title:`标题 ${account.id}`,description:`文案 ${account.platform}`}),
    campaignMedia:async(_mode,{production})=>{
      if(!refs.has(production.id))refs.set(production.id,{batchId:production.id,purpose:randomUUID()});
      const original=production.accounts[0].id==='101';
      return {media:{reference:{...refs.get(production.id),revision:same||original?1:2},identity:production.id,sourceHash:'one',
        ranges:[same||original?{start:0,end:10}:{start:15,end:25}]}};
    }
  }});
  const profile={revision:0,focus:'产品',audience:'用户',market:'US',language:'en'};
  const ids=['101','102','103','104'];
  for(const id of ids)h.operations.profiles.save('mock',id,profile);
  assert.throws(()=>h.operations.profiles.save('mock','101',profile),/更新/);
  assert.equal(h.operations.profiles.get('live','101').revision,0);
  const p=await h.operations.saveProject('mock',{name:'录屏项目',facts:'功能演示',productVersion:'v1',recordingFileIds:[h.fileId]});
  const input=h.planInput(p,{accountIds:ids,count:1,entries:[{theme:'教程',idea:'展示已上线功能'}],publishTimes:{'102':'10:00'},
    production:{kind:'recording',share:true,format:'16:9',fileId:h.fileId}});
  delete input.maxCredits;delete input.totalCredits;delete input.video;
  const draft=await h.operations.planDraft('mock',input);
  assert.ok(draft.ready,JSON.stringify(draft.issues));
  assert.deepEqual(draft.productions[0].map(group=>group.accounts.map(a=>a.id)),[['101','102','103'],['104']]);
  const saved=await h.operations.saveCampaign('mock',input);
  h.operations.manageCampaign('mock',{id:saved.id,revision:saved.revision,action:'enable'});
  h.at('2026-12-10T08:01Z');
  for(let i=0;i<12;i++)await h.automation.tick();
  let {runs}=h.operations.campaign('mock',saved.id);
  const shared=runs.filter(run=>['101','102','103'].includes(run.accountId));
  assert.ok(shared.every(run=>run.reviewable));
  assert.equal(new Set(shared.map(run=>run.recording.batchId)).size,1);
  assert.equal(new Set(shared.map(run=>run.title)).size,3);
  assert.equal(shared.find(run=>run.accountId==='102').publishAt,Date.parse('2026-12-10T10:00:00Z'));
  const blocked=runs.find(run=>run.accountId==='104');
  assert.equal(blocked.status,'needs_material');
  assert.equal(h.operations.campaign('mock',saved.id).reservedCredits,0);
  same=false;h.automation.review('mock',{id:blocked.id,action:'retry'});
  await h.automation.tick();await h.automation.tick();
  runs=h.operations.campaign('mock',saved.id).runs;
  assert.equal(runs.find(run=>run.id===blocked.id).recording.revision,2);
  const [keep,returnForChanges]=shared;
  h.automation.approveGroup('mock',saved.id,keep.productionId,[{id:keep.id,publicationId:keep.publicationId}]);
  h.automation.review('mock',{id:returnForChanges.id,action:'reject'});
  h.automation.review('mock',{id:returnForChanges.id,action:'resubmit',title:'新文案'});
  await h.automation.tick();
  assert.equal(h.automation.run('mock',keep.id).status,'scheduled');
  assert.equal(h.automation.run('mock',returnForChanges.id).status,'awaiting_review');
  assert.equal(h.automation.run('mock',returnForChanges.id).title,'新文案');
  assert.equal(h.publications.get(returnForChanges.publicationId).status,'rejected');
  h.at('2026-12-10T11:00Z');
  const newPlan='2026-12-10T19:00';
  const replacement={id:blocked.id,recording:{batchId:randomUUID(),purpose:randomUUID(),revision:1}};
  await assert.rejects(h.automation.replaceRecording('mock',replacement),/新的未来时间/);
  const changed=await h.automation.replaceRecording('mock',{...replacement,planned:newPlan});
  assert.equal(changed.publishAt,Date.parse(newPlan+'Z'));
  await h.automation.tick();await h.automation.tick();
  assert.equal(h.automation.run('mock',blocked.id).status,'awaiting_review');
  assert.deepEqual(h.automation.run('mock',blocked.id).recording,replacement.recording);
});

test('campaign grouping splits distinct markets and compares actual source ranges',()=>{
  const positioning={focus:'产品',audience:'用户',language:'en'};
  const profiles=[{id:'1',platform:'TikTok',country:'US',positioning},{id:'2',platform:'YouTube',country:'DE',positioning}];
  assert.equal(campaignGroups(profiles,true,'auto').length,2);
  const asset={sourceHash:'same',ranges:[{start:0,end:10},{start:3,end:8}]};
  assert.ok(duplicateMedia(asset,{sourceHash:'same',ranges:[{start:0,end:9}]}));
  assert.ok(!duplicateMedia(asset,{sourceHash:'same',ranges:[{start:8,end:20}]}));
});

test('future project revisions apply only to explicitly selected periods and stale previews cannot overwrite them',async t=>{
  const h=setup(t),p=await h.createProject();
  const plan=await h.operations.saveCampaign('mock',h.planInput(p,{count:3,totalCredits:100,
    entries:[{theme:'第一期',idea:'操作入口'},{theme:'第二期',idea:'使用方式'},{theme:'第三期',idea:'常见问题'}]}));
  const started=h.operations.manageCampaign('mock',{id:plan.id,revision:plan.revision,action:'enable'});
  h.at('2026-12-10T08:01Z');
  await h.automation.tick();
  const changed=await h.operations.saveProject('mock',{id:p.id,revision:1,facts:'更新后的产品事实'});
  const body={id:plan.id,revision:started.revision,days:[2],project:true};
  await assert.rejects(h.operations.refreshCampaign('mock',{...body,days:[1]}),/已开始/);
  const preview=await h.operations.refreshCampaign('mock',body);
  assert.deepEqual(preview.changes[0].fields,['产品/服务资料']);
  assert.equal(preview.changes[0].to,2);
  await assert.rejects(h.operations.refreshCampaign('mock',{...body,token:'invalid'},true),/重新预览/);
  const updated=await h.operations.refreshCampaign('mock',{...body,token:preview.token},true);
  assert.deepEqual(updated.rules.map(rule=>rule.projectRevision),[1,1,2,2,1,1]);
  assert.deepEqual(updated.rules.map(rule=>rule.id),started.rules.map(rule=>rule.id));
  assert.ok(updated.rules.filter(rule=>rule.day===2).every(rule=>rule.enabled));
  assert.equal(changed.revision,2);
  await assert.rejects(h.operations.refreshCampaign('mock',{...body,token:preview.token},true),/更新/);
});

test('updating account positioning can split a future shared existing clip and confirm new versions',async t=>{
  const h=setup(t,{operations:{asset:async(_mode,_project,asset)=>({identity:asset.batchId,format:'16:9',language:'en',duration:23})}});
  const original={batchId:randomUUID(),purpose:'tutorial',revision:1};
  const alternative={batchId:randomUUID(),purpose:'tutorial',revision:2};
  const profile={revision:0,focus:'产品介绍',audience:'用户',market:'US',language:'en'};
  for(const id of ['101','102'])h.operations.profiles.save('mock',id,profile);
  const project=await h.createProject();
  const plan=await h.operations.saveCampaign('mock',h.planInput(project,{count:1,entries:[{theme:'教程',idea:'展示项目流程'}],
    production:{kind:'existing',format:'16:9',share:true,assets:[original]}}));
  assert.equal(plan.productions[0].length,1);
  h.operations.profiles.save('mock','102',{...profile,revision:1,focus:'功能教程'});
  const input={id:plan.id,revision:plan.revision,days:[1],positioning:true};
  const incomplete=await h.operations.refreshCampaign('mock',input);
  assert.equal(incomplete.ready,false);
  assert.equal(incomplete.changes[0].groups.length,2);
  const options={...input,assets:{1:{101:original,102:alternative}}};
  const preview=await h.operations.refreshCampaign('mock',options);
  assert.equal(preview.ready,true);
  const updated=await h.operations.refreshCampaign('mock',{...options,token:preview.token},true);
  assert.deepEqual(updated.productions[0].map(group=>group.asset.revision),[1,2]);
  assert.equal(updated.rules.find(rule=>rule.accountId==='102').positioningRevision,2);
});

test('a confirmed multi-account plan snapshots product data, creates independent creative runs, enforces aggregate budget and reuses review scheduling',async t=>{
  const h=setup(t),project=await h.createProject();
  const saved=await h.operations.saveCampaign('mock',h.planInput(project));assert.equal(saved.enabled,false);assert.equal(saved.totalSlots,4);assert.equal(saved.projectRevision,1);
  assert.equal(h.compositions.length,0);assert.equal(h.videos.size,0);assert.equal(h.automation.list('mock').runs.length,0);
  const child=h.automation.list('mock').rules[0];assert.throws(()=>h.automation.manage('mock',{id:child.id,revision:child.revision,action:'run'}),/推广计划/);
  await h.operations.saveProject('mock',{id:project.id,revision:1,facts:'后来修改的资料。'});
  const enabled=h.operations.manageCampaign('mock',{id:saved.id,revision:saved.revision,action:'enable'});assert.equal(enabled.enabled,true);
  assert.throws(()=>h.operations.manageCampaign('mock',{id:saved.id,revision:saved.revision,action:'enable'}),/已有更新/);
  h.at('2026-12-10T08:01Z');await Promise.all([h.automation.tick(),h.automation.tick()]);
  assert.equal(h.videos.size,2);assert.equal(h.compositions.length,2);assert.ok(h.compositions.every(input=>input.project.facts===project.facts));
  assert.equal(new Set([...h.videos.values()].map(v=>v.parameters.prompt)).size,2);
  assert.ok(h.quotes.every(quote=>quote.fileIds[0]===h.fileId));assert.equal(h.operations.campaign('mock',saved.id).reservedCredits,24);
  h.complete();await h.automation.tick();await h.automation.tick();
  const plan=h.operations.campaign('mock',saved.id);assert.equal(plan.runs.length,2);assert.ok(plan.runs.every(run=>run.reviewable&&run.status==='awaiting_review'&&run.creative.prompt));
  assert.equal(h.publications.size,2);const first=plan.runs[0];h.automation.review('mock',{id:first.id,action:'approve'});assert.equal(h.publications.get(first.publicationId).status,'scheduled');
  h.at('2026-12-11T08:01Z');await h.automation.tick();
  const final=h.operations.campaign('mock',saved.id);assert.equal(final.runs.length,4);assert.equal(final.reservedCredits,24);assert.equal(h.videos.size,2);
  assert.equal(final.runs.filter(run=>run.status==='failed'&&/总积分上限/.test(run.error)).length,2);assert.equal(final.enabled,false);
  assert.ok(h.compositions.slice(2).every(input=>input.history.length>=2));
  assert.throws(()=>h.operations.manageCampaign('mock',{id:saved.id,revision:final.revision,action:'enable'}),/未来排期/);
});

test('dynamic recurring rules generate different prompts at execution, preserve references and reject duplicate creative instead of submitting twice',async t=>{
  const h=setup(t),project=await h.createProject();h.repeat();
  const rule=await h.automation.save('mock',{name:'动态规则',contentMode:'dynamic',projectId:project.id,creativeBrief:'围绕官方产品资料进行创作',language:'auto',zone:'UTC',startsAt:'2026-12-10T08:01',frequency:'daily',publishAt:'09:00',policy:'auto',accountId:'101',maxCredits:20,video:{model:h.model.id,ratio:'9:16',resolution:'720p',duration:6,audio:false}});
  assert.equal(rule.enabled,false);assert.equal(h.compositions.length,0);assert.equal(rule.content.project.id,project.id);
  h.automation.manage('mock',{id:rule.id,revision:rule.revision,action:'enable'});h.at('2026-12-10T08:01Z');await h.automation.tick();assert.equal(h.videos.size,1);
  h.complete();await h.automation.tick();await h.automation.tick();assert.equal(h.publications.size,1);assert.equal([...h.publications.values()][0].status,'scheduled');
  h.at('2026-12-11T08:01Z');await h.automation.tick();assert.equal(h.compositions.length,2);assert.equal(h.videos.size,1);assert.equal(h.automation.list('mock').runs[0].status,'failed');assert.match(h.automation.list('mock').runs[0].error,/重复/);
});

test('campaign authorization and AI credential changes block execution; pause leaves future slots disabled and resumes without repeating started slots',async t=>{
  const h=setup(t),project=await h.createProject();h.authorize(false);await assert.rejects(h.operations.saveCampaign('mock',h.planInput(project)),/未授权/);h.authorize(true);
  const plan=await h.operations.saveCampaign('mock',h.planInput(project,{totalCredits:100}));let current=h.operations.manageCampaign('mock',{id:plan.id,revision:plan.revision,action:'enable'});
  current=h.operations.manageCampaign('mock',{id:plan.id,revision:current.revision,action:'pause'});assert.equal(current.enabled,false);
  h.at('2026-12-10T08:02Z');await h.automation.tick();assert.equal(h.videos.size,0);
  assert.equal(h.operations.campaign('mock',plan.id).remaining,2);current=h.operations.manageCampaign('mock',{id:plan.id,revision:current.revision,action:'enable'});assert.equal(current.remaining,2);
  h.scope();h.at('2026-12-11T08:01Z');await h.automation.tick();assert.equal(h.videos.size,0);assert.ok(h.operations.campaign('mock',plan.id).runs.every(run=>run.status==='failed'&&run.error.includes('AI')));
});

test('existing automation tables migrate without replacing legacy fixed-prompt rules or execution rows',t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  db.exec(`CREATE TABLE automation_rule(id TEXT PRIMARY KEY,mode TEXT NOT NULL,spec TEXT NOT NULL,connection TEXT NOT NULL,enabled INTEGER NOT NULL,next_at INTEGER,revision INTEGER NOT NULL,updated INTEGER NOT NULL);
    CREATE TABLE automation_run(id TEXT PRIMARY KEY,rule_id TEXT NOT NULL,mode TEXT NOT NULL,spec TEXT NOT NULL,connection TEXT NOT NULL,scheduled_at INTEGER NOT NULL,publish_at INTEGER,generation_id TEXT NOT NULL,publication_id TEXT NOT NULL,status TEXT NOT NULL,error TEXT,credits INTEGER,approval TEXT,created INTEGER NOT NULL,updated INTEGER NOT NULL);`);
  const spec={name:'原有固定任务',zone:'UTC',startsAt:'2026-12-10T09:00',frequency:'daily',publishAt:'12:00',policy:'review',accountId:'101',title:'原有视频',description:'',maxCredits:100,video:{prompt:'固定提示词'}};
  db.prepare('INSERT INTO automation_rule VALUES(?,?,?,?,?,?,?,?)').run('legacy','mock',JSON.stringify(spec),'"mock"',1,123,5,100);
  db.prepare('INSERT INTO automation_run VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run('legacy-run','legacy','mock',JSON.stringify(spec),'"mock"',100,200,'generation','publication','failed','旧错误',10,null,100,100);
  const store=createAutomation(db,{video:()=>null,publication:()=>null});
  assert.equal(store.rule('mock','legacy').video.prompt,'固定提示词');assert.equal(store.rule('mock','legacy').revision,5);assert.equal(store.rule('mock','legacy').enabled,true);
  assert.equal(store.run('mock','legacy-run').error,'旧错误');assert.equal(db.prepare('SELECT reserved_credits FROM automation_run').get().reserved_credits,0);
});
