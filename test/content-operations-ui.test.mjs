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
import {models,videoParameters} from '../generation-models.js';

async function until(check){for(let i=0;i<100;i++){const result=check();if(result)return result;await wait(15);}throw Error('UI timeout');}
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
  const request=async(path,body)=>{calls.push({path,body});if(path==='projects')return operations.projects('mock');if(path==='campaigns')return operations.campaigns('mock');if(path.startsWith('campaigns/')&&body===undefined)return operations.campaign('mock',path.split('/')[1]);if(path==='projects/save')return operations.saveProject('mock',body);if(path==='campaigns/suggest')return {entries:await operations.suggest('mock',body)};if(path==='campaigns/save')return operations.saveCampaign('mock',body);if(path==='campaigns/manage')return operations.manageCampaign('mock',body);throw Error(path);};
  let page='projects';const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  const controls=createContentControls({document,main,context:()=>({page,mode:'mock',accounts,models,zone:'UTC',mayPublish:a=>a.authStatus===20}),request,notify:()=>{},escape,upload:async input=>{const item={id:file,name:input.name,type:'image'};uploaded.set(file,item);return item;}});
  const route=()=>{const [name,id]=window.location.hash.slice(1).split('/');page=name;controls.render(name,id);};window.addEventListener('hashchange',route);route();
  await until(()=>main.textContent.includes('还没有项目'));
  main.querySelector('[data-content-action="new"]').click();let form=document.querySelector('[data-content-form="project"]');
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
  dialogButton('suggest').click();await until(()=>form.elements.entries.value.includes('内容 2'));
  assert.equal(calls.find(call=>call.path==='campaigns/suggest').body.accountIds.length,2);assert.equal(operations.campaigns('mock').length,0);
  form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  await until(()=>main.querySelector('[data-content-action="enable"]'));const plan=operations.campaigns('mock')[0];assert.equal(plan.enabled,false);assert.equal(plan.totalSlots,4);
  main.querySelector('[data-content-action="enable"]').click();form=await until(()=>document.querySelector('[data-content-form="manage"]'));assert.equal(operations.campaigns('mock')[0].enabled,false);form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await until(()=>main.querySelector('[data-content-action="pause"]'));
  assert.equal(operations.campaigns('mock')[0].enabled,true);
  function dialogButton(action){return document.querySelector(`dialog [data-content-action="${action}"]`);}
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
