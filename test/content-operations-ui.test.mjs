import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {JSDOM} from 'jsdom';
import {setTimeout as wait} from 'node:timers/promises';
import {createContentControls} from '../web/content-operations.js';
import {createAutomationControls} from '../web/automation.js';
import {createContentOperations} from '../content-operations.mjs';
import {createAutomation} from '../automation.mjs';
import {createProjectIntake,projectTemplates} from '../project-intake.mjs';
import {models,videoParameters} from '../generation-models.js';

async function until(check){for(let i=0;i<100;i++){const result=check();if(result)return result;await wait(15);}throw Error('UI timeout');}

test('project usage uses the plan usage cards and shows project totals, period details and activity',async t=>{
  const {window}=new JSDOM('<main></main>',{url:'http://localhost/#projects/demo'});
  t.after(()=>window.close());
  const {document}=window,main=document.querySelector('main');
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  window.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new window.Event('close'));};
  const project={id:'demo',name:'体验项目',revision:1};
  const item={count:2,seconds:25,inputTokens:120,outputTokens:40,amounts:{},estimates:{CNY:0.16}};
  const totals={recordingAnalysis:item};
  const usage={totals,periods:{1:totals},rows:[{kind:'recordingAnalysis',actor:'项目编辑',note:'已核对原片',at:1}]};
  const controls=createContentControls({document,main,escape:String,formatDate:time=>`时间 ${time}`,notify(){},
    context:()=>({page:'projects',mode:'mock'}),request:async path=>{
      if(path==='projects')return [project];
      if(path==='campaigns')return [{id:'plan',projectId:project.id,name:'体验计划'}];
      if(path==='campaigns/usage?projectId=demo')return usage;
      throw Error(path);
    }});
  controls.render('projects',project.id);
  (await until(()=>document.querySelector('#project-tab-plans'))).click();
  const opener=await until(()=>main.querySelector('[data-content-action="project-usage"]'));
  opener.click();
  const dialog=await until(()=>document.querySelector('dialog.project-usage-dialog[open]'));
  assert.equal(dialog.querySelector('.workflow-head p').textContent,project.name);
  assert.deepEqual([...dialog.querySelectorAll('.campaign-metrics dd')].map(node=>node.textContent),['1','2','0','0']);
  assert.match(dialog.querySelector('.campaign-usage-title').textContent,/原片分析.*2 次/s);
  assert.match(dialog.querySelector('.campaign-measures').textContent,/25\.0 秒.*Token 120 输入 \/ 40 输出.*CNY/s);
  assert.match(dialog.querySelector('.campaign-usage-disclosure').textContent,/第 1 期/);
  assert.match(dialog.querySelector('.campaign-activity').textContent,/项目编辑 · 已核对原片/);
  dialog.querySelector('[data-content-action="close"]').click();
  assert.equal(dialog.open,false);
  assert.equal(document.activeElement,opener);
});

test('Agent confirmation cards show field evidence and the actual campaign schedule',t=>{
  const {window}=new JSDOM('<main></main>');
  t.after(()=>window.close());
  const {document}=window,main=document.querySelector('main');
  const account={id:'101',name:'品牌主页',platform:'YouTube'};
  const controls=createContentControls({document,main,escape:String,context:()=>({accounts:[account]})});
  main.innerHTML=controls.renderAgentCard({kind:'intake',entity:'project',action:'append',ready:true,name:'陶瓷杯',
    fields:[{key:'facts',label:'产品介绍',value:'加宽杯柄',before:'陶瓷杯',status:'check',max:8000,selected:false,
      evidence:[{sourceName:'product.txt',quote:'宽杯柄尺寸 3 厘米'}]}]},2,true);
  const field=main.querySelector('[data-agent-intake-field="facts"]');
  assert.match(field.textContent,/宽杯柄尺寸 3 厘米/);
  assert.equal(field.querySelector('input').checked,false);
  assert.equal(field.querySelector('textarea').value,'加宽杯柄');
  const asset={batchId:'batch',purpose:'tutorial',revision:2};
  main.innerHTML=controls.renderAgentCard({kind:'draft',entity:'campaign',action:'edit',ready:true,accounts:[account],
    proposal:{name:'首发',zone:'UTC',policy:'review',accountIds:[account.id],production:{kind:'existing'},entries:[
      {theme:'新手操作',idea:'演示开箱',copyByAccount:{101:{title:'新手开箱'}}}]},
    productions:[[{kind:'existing',accounts:[account],format:'9:16',language:'en',asset}]],
    versions:[{reference:asset,label:'开箱教程 · 第 2 版'}],schedule:[{startsAt:'2028-04-07T14:00',
      releases:[{accountId:account.id,valid:true,publishLocal:'2028-04-07T18:35'}]}],
    topicPreviews:[{101:{fixed:['Ceramic'],mode:'fixed',title:'新手开箱'}}],warnings:['核对平台画幅']},3,true);
  assert.match(main.textContent,/开箱教程 · 第 2 版/);
  assert.match(main.textContent,/2028-04-07 18:35/);
  assert.match(main.textContent,/#Ceramic/);
  assert.match(main.textContent,/核对平台画幅/);
  assert.equal(main.querySelector('[data-content-action="plan-field"]'),null);
  assert.equal(main.querySelector('[data-action="content-confirm"]').dataset.id,'3');
});

test('project materials share type-specific previews in project details and the edit dialog',async t=>{
  const {window}=new JSDOM('<main></main>',{url:'http://localhost/agent/#projects/project'});
  t.after(()=>window.close());
  const {document}=window,main=document.querySelector('main');
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  window.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new window.Event('close'));};
  const project={id:'project',name:'测试项目',facts:'项目资料',revision:1,
    files:[{id:'logo',name:'品牌封面.PNG'},{id:'audio',name:'讲解.mp3'}],recordings:[{id:'recording',name:'操作录屏.mp4'}]};
  const calls=[];
  const controls=createContentControls({document,main,appPath:'/agent/',escape:String,notify(){},formatDate:String,
    icon:kind=>`<svg data-symbol="${kind}"></svg>`,context:()=>({page:'projects',mode:'mock'}),
    request:async path=>{calls.push(path);if(path==='projects')return [project];if(path==='campaigns')return [];throw Error(path);}});
  controls.render('projects','project');
  const sources=await until(()=>main.querySelector('[data-content-action="project-tab"][data-id="sources"]'));
  sources.click();
  const logo=main.querySelector('[data-content-action="preview-project-asset"][data-id="logo"]');
  assert.equal(logo.querySelector('img').getAttribute('src'),'/agent/api/files/logo/preview');
  logo.querySelector('img').dispatchEvent(new window.Event('error'));
  assert.equal(logo.querySelector('img').hidden,true);
  logo.click();
  const preview=document.querySelector('.project-asset-preview');
  assert.equal(preview.open,true);
  assert.equal(preview.querySelector('img').alt,'品牌封面.PNG');
  assert.equal(preview.querySelector('a[download]').getAttribute('href'),'/agent/api/files/logo');
  preview.close();
  assert.equal(document.activeElement,logo);

  main.querySelector('[data-content-action="edit"]').click();
  const editor=document.querySelector('.content-dialog');
  editor.querySelector('[data-group="recording"]').click();
  assert.equal(preview.querySelector('video').getAttribute('src'),'/agent/api/files/recording/preview');
  assert.equal(preview.querySelector('video').controls,true);
  preview.close();
  assert.equal(editor.open,true);
  editor.querySelector('[data-id="audio"][data-content-action="preview-project-asset"]').click();
  assert.equal(preview.querySelector('audio').getAttribute('src'),'/agent/api/files/audio/preview');
  preview.querySelector('audio').dispatchEvent(new window.Event('error'));
  assert.equal(preview.querySelector('[data-asset-fallback]').hidden,false);
  preview.close();
  editor.querySelector('[data-content-action="remove-source"]').click();
  assert.match(editor.querySelector('[data-source-files]').textContent,/暂未添加源视频/);
  assert.equal(project.recordings.length,1);
  assert.deepEqual(calls,['projects','campaigns']);
});

test('campaign periods group shared productions and submit only accounts confirmed in the final review step',async t=>{
  const {window}=new JSDOM('<main></main>',{url:'http://localhost/#campaigns/plan'});
  t.after(()=>window.close());
  const {document}=window,main=document.querySelector('main');
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  const accounts=[{id:'a',platform:'TikTok',name:'品牌主号',country:'JP'},{id:'b',platform:'YouTube',name:'教程频道',country:'JP'}];
  const rules=accounts.map(account=>({id:'rule-'+account.id,day:1,accountId:account.id,startsAt:'2027-01-01T09:00',publishAt:'17:00',zone:'UTC',enabled:true}));
  const runs=rules.map(rule=>({id:'run-'+rule.accountId,ruleId:rule.id,accountId:rule.accountId,productionId:'shared',publicationId:'release-'+rule.accountId,
    status:'awaiting_review',reviewable:true,day:1,title:'使用教程',theme:'功能演示',publishAt:Date.parse('2027-01-01T17:00:00Z'),zone:'UTC'}));
  const plan={id:'plan',name:'功能上新',projectId:'project',projectName:'品牌',projectRevision:2,state:'active',enabled:true,count:1,totalSlots:2,frequency:'daily',zone:'UTC',policy:'review',
    entries:[{theme:'功能演示',idea:'演示完整操作'}],accountIds:accounts.map(account=>account.id),rules,runs,
    productions:[[{id:'shared',kind:'ai',format:'9:16',accounts}]],video:{model:'video'}};
  const approvals=[];
  const controls=createContentControls({document,main,escape:String,notify(){},formatDate:time=>new Date(time).toISOString(),context:()=>({page:'campaigns',mode:'mock',accounts,models:[],mayPublish:()=>true}),
    request:async (path,body)=>{
      if(path==='projects')return [{id:'project',name:'品牌'}];
      if(path==='campaigns')return [plan];
      if(path==='campaigns/plan')return plan;
      if(path==='campaigns/approve-group'){approvals.push(body);return {};}
      throw Error(path);
    }
  });
  controls.render('campaigns','plan');
  const review=await until(()=>main.querySelector('[data-content-action="review-group"]'));
  assert.match(review.closest('.campaign-production').textContent,/TikTok.*YouTube/s);
  assert.equal(main.querySelectorAll('.campaign-period').length,1);
  review.click();
  let dialog=document.querySelector('dialog[open]'),form=dialog.querySelector('form');
  assert.equal(form.querySelector('[type="submit"]').disabled,true);
  form.querySelector('[name="reviewIds"][value="run-b"]').click();
  form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  assert.equal(approvals.length,0);
  assert.match(dialog.textContent,/确认通过所选排期/);
  assert.match(dialog.textContent,/教程频道/);
  assert.doesNotMatch(dialog.textContent,/品牌主号/);
  form=dialog.querySelector('form');
  form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  await until(()=>approvals.length);
  assert.deepEqual(approvals,[{id:'plan',productionId:'shared',items:[{id:'run-b',publicationId:'release-b'}]}]);
});

test('the final failed period still offers batch regeneration with a preview before confirmation',async t=>{
  const {window}=new JSDOM('<main></main>',{url:'http://localhost/#campaigns/plan'});
  t.after(()=>window.close());
  const {document}=window,main=document.querySelector('main');
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  const accounts=[{id:'101',name:'品牌主号'},{id:'102',name:'教程频道'}];
  const rules=accounts.map(account=>({id:'rule-'+account.id,day:1,accountId:account.id,zone:'UTC'}));
  const runs=rules.map(rule=>({id:'run-'+rule.accountId,ruleId:rule.id,accountId:rule.accountId,recoverGeneration:'regenerate',
    status:'failed',error:'视频生成失败',day:1,theme:'功能演示',publishAt:Date.parse('2026-12-10T17:00Z'),zone:'UTC'}));
  const plan={id:'plan',revision:1,name:'功能上新',projectId:'project',projectName:'品牌',projectRevision:1,state:'finished',count:1,
    totalSlots:2,zone:'UTC',maxCredits:15,totalCredits:50,reservedCredits:24,entries:[{theme:'功能演示',idea:'展示设置'}],accountIds:accounts.map(a=>a.id),rules,runs};
  const submissions=[];
  const controls=createContentControls({document,main,escape:String,notify(){},formatDate:time=>new Date(time).toISOString(),
    context:()=>({page:'campaigns',mode:'mock',accounts,models:[],mayPublish:()=>true}),request:async(path,body)=>{
      if(path==='projects')return [{id:'project',name:'品牌'}];
      if(path==='campaigns')return [plan];
      if(path==='campaigns/plan')return plan;
      submissions.push({path,body});
      if(path==='campaigns/budget-preview')return {before:{maxCredits:15,totalCredits:50},limits:{maxCredits:15,totalCredits:50},
        reserved:24,credits:24,issues:[],token:'confirmed-quote',items:runs.map(item=>({...item,groupId:item.id,publishAt:Date.parse(body.planned+'Z'),policy:'review',credits:12}))};
      if(path==='campaigns/budget')return {};
      throw Error(path);
    }});
  controls.render('campaigns','plan');
  const retry=await until(()=>main.querySelector('[data-content-action="retry-period"]'));
  assert.match(main.textContent,/排期已结束/);
  retry.click();
  const dialog=document.querySelector('dialog[open]');
  assert.equal(dialog.querySelectorAll('[name="runIds"]:checked').length,2);
  dialog.querySelector('[name="planned"]').value='2026-12-27T18:00';
  const submit=()=>dialog.querySelector('form').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  submit();
  await until(()=>dialog.textContent.includes('确认预算与重试范围'));
  assert.deepEqual(submissions,[{path:'campaigns/budget-preview',body:{id:'plan',revision:1,maxCredits:15,totalCredits:50,runIds:runs.map(run=>run.id),planned:'2026-12-27T18:00'}}]);
  submit();
  await until(()=>!dialog.open);
  assert.deepEqual(submissions[1],{path:'campaigns/budget',body:{id:'plan',token:'confirmed-quote'}});
});

test('project and campaign screens upload source material, select multiple accounts, draft AI topics and confirm the plan before enabling',async t=>{
  const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');t.after(()=>db.close());
  const window=new JSDOM('<main></main>',{url:'https://example.com/agent/#projects',pretendToBeVisual:true}).window,document=window.document,main=document.querySelector('main');t.after(()=>window.close());
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  const accounts=[{id:'101',name:'日本品牌号',country:'JP',platform:'TikTok',authStatus:20,tags:[{id:'t',name:'母婴'}]},{id:'102',name:'德国品牌号',country:'DE',platform:'YouTube',authStatus:20},{id:'103',name:'未授权账号',country:'US',platform:'Facebook',authStatus:10}];
  const account=async(mode,id)=>{const a=accounts.find(a=>a.id===id&&a.authStatus===20);if(!a)throw Error('未授权');return a;};
  const file=randomUUID(),uploaded=new Map(),calls=[];
  const now=()=>Date.parse('2026-12-10T08:00:00Z');
  const automation=createAutomation(db,{now,connection:()=>['mock'],parameters:async v=>videoParameters(v,models,true),account,video:()=>null,publication:()=>null});
  const operations=createContentOperations(db,{now,automation,models:async()=>models,account,file:async id=>uploaded.get(id),aiScope:()=> 'mock',suggest:async(mode,{count})=>Array.from({length:count},(_,i)=>({theme:`内容 ${i+1}`,idea:`创意 ${i+1}`}))});
  const request=async(path,body)=>{calls.push({path,body});if(path==='projects/templates')return projectTemplates;if(path==='projects')return operations.projects('mock');if(path==='campaigns')return operations.campaigns('mock');if(path.startsWith('campaigns/')&&body===undefined)return operations.campaign('mock',path.split('/')[1]);if(path==='projects/save')return operations.saveProject('mock',body);if(path.endsWith('/recordings'))return [];if(path==='campaigns/preview')return operations.planDraft('mock',body);if(path==='campaigns/suggest')return {entries:await operations.suggest('mock',body)};if(path==='campaigns/save')return operations.saveCampaign('mock',body);if(path==='campaigns/manage')return operations.manageCampaign('mock',body);throw Error(path);};
  let page='projects';const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  const controls=createContentControls({document,main,context:()=>({page,mode:'mock',accounts,models,zone:'UTC',mayPublish:a=>a.authStatus===20}),request,notify:()=>{},escape,upload:async input=>{const item={id:file,name:input.name,type:'image'};uploaded.set(file,item);return item;}});
  const route=()=>{const [name,id]=window.location.hash.slice(1).split('/');page=name;controls.render(name,id);};window.addEventListener('hashchange',route);route();
  await until(()=>main.textContent.includes('还没有项目'));
  main.querySelector('[data-content-action="new"]').click();
  await until(()=>document.querySelector('[data-content-form="intake"]'));
  dialogButton('manual-project').click();
  let form=document.querySelector('[data-content-form="project"]');
  form.elements.name.value='儿童洗护用品';form.elements.facts.value='产品材质由资料确定';form.elements.sellingPoints.value='方便清理';
  const upload=form.elements.referenceUpload;Object.defineProperty(upload,'files',{value:[new window.File(['ref'],'ref.jpg',{type:'image/jpeg'})]});upload.dispatchEvent(new window.Event('change',{bubbles:true}));
  await until(()=>document.querySelector('[data-project-files]').textContent.includes('ref.jpg'));
  form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await until(()=>main.querySelector('[data-content-action="new-plan"]'));
  assert.deepEqual(operations.projects('mock')[0].fileIds,[file]);main.querySelector('[data-content-action="new-plan"]').click();
  form=await until(()=>document.querySelector('[data-content-form="campaign"]'));
  assert.equal(form.elements.projectId.value,operations.projects('mock')[0].id);
  assert.equal(form.querySelectorAll('[name="accountIds"]').length,2);
  form.elements.name.value='海外产品推广';form.elements.goal.value='新品曝光';form.elements.direction.value='不同生活场景';form.elements.count.value='2';form.elements.startsAt.value='2026-12-10T08:01';form.elements.publishAt.value='09:00';form.elements.maxCredits.value='100';form.elements.totalCredits.value='350';
  form.elements.model.value='seedance-2-5-v7-261209';form.elements.model.dispatchEvent(new window.Event('change',{bubbles:true}));
  const checkboxes=form.querySelectorAll('[name="accountIds"]');checkboxes.forEach(box=>{box.checked=true;box.dispatchEvent(new window.Event('change',{bubbles:true}));});
  form.elements.accountSearch.value='德国';form.elements.accountSearch.dispatchEvent(new window.Event('input',{bubbles:true}));assert.equal(form.querySelectorAll('.content-account.is-filtered').length,1);
  assert.ok(form.querySelector('[data-content-budget]').textContent.includes('4 个账号视频排期'));
  const submit=()=>form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  submit();
  assert.equal(form.querySelector('[data-plan-step="1"]').hidden,false);
  dialogButton('plan-back').click();
  assert.equal(form.elements.name.value,'海外产品推广');
  submit();
  dialogButton('suggest').click();await until(()=>form.elements.entries.value.includes('内容 2'));
  assert.equal(calls.find(call=>call.path==='campaigns/suggest').body.accountIds.length,2);assert.equal(operations.campaigns('mock').length,0);
  submit();
  await until(()=>!form.querySelector('[data-plan-step="2"]').hidden);
  assert.ok(form.querySelector('[data-distribution-preview]').textContent.includes('2026-12-10 09:00'));
  assert.equal(operations.campaigns('mock').length,0);
  form.elements['publish-101'].value='07:00';
  form.elements['publish-101'].dispatchEvent(new window.Event('change',{bubbles:true}));
  assert.equal(form.querySelector('[data-plan-footer] [type="submit"]').disabled,true);
  dialogButton('distribution').click();
  await until(()=>form.querySelector('[data-distribution-preview]').textContent.includes('2026-12-11 07:00'));
  submit();
  await until(()=>main.querySelector('[data-content-action="enable"]'));const plan=operations.campaigns('mock')[0];assert.equal(plan.enabled,false);assert.equal(plan.totalSlots,4);
  main.querySelector('[data-content-action="enable"]').click();form=await until(()=>document.querySelector('[data-content-form="manage"]'));assert.equal(operations.campaigns('mock')[0].enabled,false);form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await until(()=>main.querySelector('[data-content-action="pause"]'));
  assert.equal(operations.campaigns('mock')[0].enabled,true);
  function dialogButton(action){return document.querySelector(`dialog [data-content-action="${action}"]`);}
});

test('a newly imported project keeps unresolved fields and quoted source evidence after confirmation',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const window=new JSDOM('<main></main>',{url:'https://example.com/#projects'}).window;
  const {document}=window,main=document.querySelector('main');
  t.after(()=>window.close());
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  const documents=new Map(),pictures=new Map(),analyses=[];
  const operations=createContentOperations(db,{automation:{},file:id=>pictures.get(id),applyIntake:(...args)=>intake.apply(...args)});
  const intake=createProjectIntake(db,{project:operations.project,file:id=>documents.get(id),
    document:file=>({name:file.name,text:'关键卖点：操作路径清晰'}),
    page:url=>({name:url,text:'产品版本：1.2'})});
  const request=async(path,body)=>{
    if(path==='projects')return operations.projects('mock');
    if(path==='campaigns')return [];
    if(path==='projects/templates')return projectTemplates;
    if(path==='projects/analyze'){analyses.push(body);return intake.analyze('mock',body);}
    if(path==='projects/save')return operations.saveProject('mock',body);
    throw Error(path);
  };
  const controls=createContentControls({document,main,context:()=>({page:'projects',mode:'mock'}),request,escape:value=>String(value??''),notify:()=>{},
    upload:async(file,kind)=>{
      const item={id:randomUUID(),name:file.name,size:file.size};
      if(kind==='document')documents.set(item.id,item);
      else pictures.set(item.id,{...item,type:'image'});
      return item;
    }});
  const route=()=>controls.render('projects',window.location.hash.split('/')[1]);
  route();window.addEventListener('hashchange',route);
  main.querySelector('[data-content-action="new"]').click();
  const source=await until(()=>document.querySelector('[data-content-form="intake"]'));
  source.elements.industry.value='software';
  source.elements.notes.value='项目名称：软件示例\n产品或服务介绍：管理多个项目和账号';
  function attachPicture(form,name){
    const input=form.elements.intakePictures;
    assert.ok(input.accept.split(',').includes('.avif'));
    Object.defineProperty(input,'files',{value:[new window.File(['image'],name,{type:'image/avif'})]});
    input.dispatchEvent(new window.Event('change',{bubbles:true}));
    return until(()=>form.querySelector('[data-intake-pictures]').textContent.includes(name));
  }
  await attachPicture(source,'界面截图.avif');
  source.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  const review=await until(()=>document.querySelector('[data-content-form="intake-review"]'));
  assert.equal(operations.projects('mock').length,0);
  assert.deepEqual([...review.querySelectorAll('[data-content-action="find-intake-field"]')].map(button=>button.textContent),['目标用户','已上线功能']);
  assert.equal(review.querySelector('details.workflow-more').open,false);
  review.querySelector('[data-content-action="find-intake-field"][data-id="audience"]').click();
  assert.equal(document.activeElement,review.elements['value-audience']);
  review.elements.name.value='手动修订的项目';
  review.elements['value-audience'].value='手动整理的受众';
  review.elements['confirm-audience'].checked=true;
  review.querySelector('[data-content-action="back-intake"]').click();
  let inputs=await until(()=>document.querySelector('dialog[open] [data-content-form="intake"]'));
  inputs.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  const resumed=await until(()=>document.querySelector('dialog[open] [data-content-form="intake-review"]'));
  assert.equal(resumed.elements.name.value,'手动修订的项目');
  assert.equal(resumed.elements['value-audience'].value,'手动整理的受众');
  assert.equal(resumed.elements['confirm-audience'].checked,true);
  resumed.querySelector('[data-content-action="back-intake"]').click();
  inputs=await until(()=>document.querySelector('dialog[open] [data-content-form="intake"]'));
  inputs.elements.notes.value+='\n目标用户：新版文档中的受众';
  inputs.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  const revisedReview=await until(()=>document.querySelector('dialog[open] [data-content-form="intake-review"]'));
  assert.equal(revisedReview.elements['value-audience'].value,'手动整理的受众');
  assert.equal(revisedReview.elements['confirm-audience'].checked,false);
  assert.match(revisedReview.textContent,/重新核对：新版文档中的受众/);
  revisedReview.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  const project=await until(()=>operations.projects('mock')[0]);
  assert.equal(project.facts,'管理多个项目和账号');
  assert.deepEqual(project.files.map(item=>[item.name,item.type]),[['界面截图.avif','image']]);
  assert.equal(project.intake.fields.find(item=>item.key==='facts').evidence[0].quote,project.facts);
  assert.equal(project.intake.fields.find(item=>item.key==='audience').status,'missing');
  await until(()=>main.textContent.includes('产品资料'));
  await until(()=>main.querySelector('[data-content-action="intake"]'));
  main.querySelector('[data-content-action="intake"]').click();
  const append=await until(()=>document.querySelector('dialog[open] [data-content-form="intake"]'));
  assert.equal(append.elements.notes.value,'');
  await attachPicture(append,'展示预览.avif');
  append.elements.notes.value='目标用户：跨境电商运营人员';
  append.elements.urls.value='https://example.com/product\nhttps://example.com/product';
  const upload=append.elements.intakeUpload;
  Object.defineProperty(upload,'files',{value:[new window.File(['资料'],'产品说明.md'),new window.File(['草稿'],'旧草稿.txt')]});
  upload.dispatchEvent(new window.Event('change',{bubbles:true}));
  await until(()=>append.querySelectorAll('[data-content-action="remove-intake-doc"]').length===2&&!upload.disabled);
  append.querySelector('[aria-label="移除 旧草稿.txt"]').click();
  assert.equal(append.querySelector('[data-intake-count]').textContent,'已添加 3 / 12 项资料');
  assert.equal(document.activeElement.getAttribute('aria-label'),'移除 产品说明.md');
  assert.ok(append.querySelector('#intake-doc-help').closest('.intake-source-card').contains(append.querySelector('[data-intake-documents]')));
  append.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  const additions=await until(()=>document.querySelector('dialog[open] [data-content-form="intake-review"]'));
  assert.deepEqual(analyses.at(-1).sources.map(item=>item.kind),['notes','document','url']);
  assert.equal(analyses.at(-1).sources[1].name,'产品说明.md');
  assert.equal(additions.elements['confirm-audience'].checked,true);
  additions.querySelector('[data-content-action="back-intake"]').click();
  const reopened=await until(()=>document.querySelector('dialog[open] [data-content-form="intake"]'));
  assert.equal(reopened.elements.notes.value,'目标用户：跨境电商运营人员');
  assert.match(reopened.elements.urls.value,/example\.com\/product/);
  assert.match(reopened.querySelector('[data-intake-documents]').textContent,/产品说明\.md/);
  reopened.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  const confirmed=await until(()=>document.querySelector('dialog[open] [data-content-form="intake-review"]'));
  confirmed.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  await until(()=>operations.projects('mock')[0].revision===2);
  const updated=operations.projects('mock')[0];
  assert.equal(updated.facts,project.facts);
  assert.equal(updated.audience,'跨境电商运营人员');
  assert.equal(updated.intake.sources.length,4);
  assert.deepEqual(updated.files.map(item=>item.name),['界面截图.avif','展示预览.avif']);
  await until(()=>main.textContent.includes('跨境电商运营人员'));
  main.querySelector('[data-content-action="rework"]').click();
  const rework=await until(()=>document.querySelector('dialog[open] [data-content-form="intake"]'));
  const sources=rework.querySelectorAll('[name="existingSource"]');
  assert.equal(sources.length,4);
  sources[0].checked=false;
  rework.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  const reworkReview=await until(()=>document.querySelector('dialog[open] [data-content-form="intake-review"]'));
  assert.equal(reworkReview.querySelectorAll('.workflow-diff').length,0);
  reworkReview.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  await until(()=>operations.projects('mock')[0].revision===3);
  assert.equal(operations.projects('mock')[0].intake.sources.length,4);
  assert.equal(operations.projects('mock')[0].facts,project.facts);
  await until(()=>!document.querySelector('dialog[open]'));
  main.querySelector('[data-content-action="intake"]').click();
  const imagesOnly=await until(()=>document.querySelector('dialog[open] [data-content-form="intake"]'));
  const previousAnalyses=analyses.length;
  await attachPicture(imagesOnly,'另一个角度.avif');
  assert.equal(imagesOnly.querySelector('[type="submit"]').textContent,'保存参考图片');
  imagesOnly.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  await until(()=>operations.projects('mock')[0].revision===4);
  assert.equal(analyses.length,previousAnalyses);
  assert.equal(operations.projects('mock')[0].files.at(-1).name,'另一个角度.avif');
});

test('automation form preserves the fixed mode and configures dynamic project-backed rules without a fixed prompt or title',async t=>{
  const window=new JSDOM('<main></main>',{url:'https://example.com/agent/#automation',pretendToBeVisual:true}).window,document=window.document,main=document.querySelector('main');t.after(()=>window.close());
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};window.HTMLDialogElement.prototype.close=function(){this.open=false;};const projectId=randomUUID(),calls=[];
  const request=async(path,body)=>{if(path==='automation')return {rules:[],runs:[]};if(path==='projects')return [{id:projectId,name:'产品项目'}];if(path==='automation/save'){calls.push(body);return {id:randomUUID(),...body};}throw Error(path);};
  const context=()=>({page:'automation',mode:'mock',zone:'UTC',accounts:[{id:'101',name:'品牌号',platform:'TikTok',authStatus:20}],models,mayPublish:a=>a.authStatus===20,chat:[]});
  const controls=createAutomationControls({document,main,context,request,notify:()=>{},escape:value=>String(value??''),formatDate:()=>'',preview:()=>{}});
  controls.render();main.querySelector('[data-automation-action="new"]').click();const form=await until(()=>document.querySelector('[data-automation-form="save"]'));
  assert.equal(form.elements.contentMode.value,'fixed');assert.equal(form.elements.prompt.disabled,false);assert.equal(form.elements.title.disabled,false);assert.equal(form.elements.projectId.disabled,true);
  form.elements.contentMode.value='dynamic';form.elements.contentMode.dispatchEvent(new window.Event('change',{bubbles:true}));assert.equal(form.elements.projectId.disabled,false);assert.equal(form.elements.prompt.disabled,true);assert.equal(form.elements.title.disabled,true);
  form.elements.name.value='每日动态创作';form.elements.projectId.value=projectId;form.elements.creativeBrief.value='突出不同使用场景';form.elements.accountId.value='101';form.elements.startsAt.value='2026-12-10T09:00';form.elements.publishAt.value='12:00';form.elements.maxCredits.value='100';
  form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await until(()=>calls.length);
  assert.equal(calls[0].contentMode,'dynamic');assert.equal(calls[0].projectId,projectId);assert.equal(calls[0].creativeBrief,'突出不同使用场景');assert.equal(calls[0].video.prompt,undefined);assert.equal(calls[0].title,undefined);
});

test('campaign step two selects an approved version and review shows that version and period-specific copy',async t=>{
  const window=new JSDOM('<main></main>',{url:'https://example.com/#projects',pretendToBeVisual:true}).window;
  t.after(()=>window.close());
  const {document}=window,main=document.querySelector('main'),db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  const accounts=[{id:'101',name:'教程频道',platform:'YouTube',country:'US',authStatus:20}];
  const account=async()=>accounts[0];
  const reference={batchId:randomUUID(),purpose:'tutorial',revision:2};
  const now=()=>Date.parse('2026-12-10T08:00Z');
  const automation=createAutomation(db,{now,account,connection:()=>['mock']});
  const operations=createContentOperations(db,{now,account,automation,aiScope:()=> 'mock',
    asset:async()=>({format:'9:16',duration:10,language:'en'})});
  const project=await operations.saveProject('mock',{name:'项目',facts:'可验证的产品资料'});
  operations.profiles.save('mock','101',{revision:0,focus:'产品',audience:'用户',market:'US',language:'en'});
  const request=async(path,body)=>{
    if(path==='projects')return [project];
    if(path==='campaigns')return [];
    if(path.endsWith('/recordings'))return [{id:reference.batchId,clips:[{purpose:'tutorial',title:'工作台教程',
      history:[{revision:1,review:{status:'rejected'}},{revision:2,review:{status:'approved'}}]}]}];
    if(path==='campaigns/preview')return operations.planDraft('mock',body);
    throw Error(path);
  };
  const ui=createContentControls({document,main,context:()=>({page:'projects',mode:'mock',accounts,models,zone:'UTC',mayPublish:()=>true}),request,
    escape:value=>String(value??'').replaceAll('"','&quot;'),notify:()=>{}});
  ui.render('projects',project.id);
  (await until(()=>main.querySelector('[data-content-action="new-plan"]'))).click();
  const form=document.querySelector('[data-content-form="campaign"]'),submit=()=>form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  for(const [key,value] of Object.entries({name:'已审核成片计划',goal:'用户教程',direction:'说明工作台操作',language:'en'}))form.elements[key].value=value;
  form.elements.accountIds.checked=true;
  submit();
  for(const [key,value] of Object.entries({count:'1',startsAt:'2026-12-11T09:00',publishAt:'18:00',entries:'第一期 | 产品演示',productionKind:'existing'}))form.elements[key].value=value;
  form.elements.productionKind.dispatchEvent(new window.Event('change',{bubbles:true}));
  form.querySelector('[data-content-action="prepare-assets"]').click();
  const picker=await until(()=>form.elements['asset-0-0']);
  assert.equal(form.querySelector('[data-plan-step="1"]').hidden,false);
  assert.deepEqual([...picker.options].map(option=>option.textContent),['选择已审核成片','工作台教程 · 第 2 版']);
  picker.selectedIndex=1;
  submit();
  await until(()=>!form.querySelector('[data-plan-step="2"]').hidden);
  assert.match(form.querySelector('[data-distribution-preview]').textContent,/工作台教程 · 第 2 版/);
  assert.equal(form.querySelector('[data-plan-footer] [type="submit"]').disabled,false);
  form.elements['copy-title-0-101'].value='第 1 期专用标题';
  form.elements['copy-title-0-101'].dispatchEvent(new window.Event('input',{bubbles:true}));
  assert.equal(form.querySelector('[data-plan-footer] [type="submit"]').disabled,true);
  form.querySelector('[data-content-action="distribution"]').click();
  await until(()=>form.querySelector('[data-distribution-preview]').textContent.includes('第 1 期专用标题'));
  assert.equal(form.elements['copy-title-0-101'].value,'第 1 期专用标题');
});
