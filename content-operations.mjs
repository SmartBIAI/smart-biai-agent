import { randomUUID } from 'node:crypto';
import { wallTime } from './automation.mjs';
import { videoParameters, validateVideoReferences } from './generation-models.js';

const fail = (status,message) => { throw Object.assign(new Error(message),{status}); };
const uuid = value => typeof value === 'string' && /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(value);
const obj = value => value && typeof value === 'object' && !Array.isArray(value);
const str = (value,max,label,required=true) => {
  if (typeof value !== 'string' || (required && !value.trim()) || value.trim().length>max) fail(400,`请检查${label}。`);
  return value.trim();
};
const int = (value,min,max,label) => { if(!Number.isSafeInteger(value)||value<min||value>max) fail(400,`请检查${label}（${min}～${max}）。`); return value; };
const unique = value => [...new Set(value)];
const dateOffset = (date,offset) => new Date(Date.parse(date+'T00:00Z')+offset*86400000).toISOString().slice(0,10);
const same = value => String(value||'').normalize('NFKC').replace(/\s+/g,'').toLowerCase();
const projectFields = {name:[80,'项目名称'],facts:[8000,'产品/服务资料'],sellingPoints:[4000,'产品卖点'],audience:[1200,'目标受众'],brand:[1200,'品牌与风格'],constraints:[2000,'内容限制']};
const planFields = {name:[80,'推广计划名称'],projectId:[36,'关联项目'],goal:[1500,'推广目标'],direction:[3000,'创作方向'],language:[120,'发布语言'],zone:[80,'时区'],startsAt:[16,'首次生成时间'],publishAt:[5,'发布时刻'],frequency:[10,'频率'],policy:[10,'发布方式']};
export const projectLabels=Object.fromEntries(Object.entries(projectFields).map(([key,[,label]])=>[key,label]));
export const planLabels=Object.fromEntries(Object.entries(planFields).map(([key,[,label]])=>[key,label]));

function fieldsPatch(input,fields) {
  if(!obj(input)) fail(400,'请提供有效参数。');
  return Object.fromEntries(Object.entries(fields).filter(([key])=>Object.hasOwn(input,key)).map(([key,[max,label]])=>[key,str(input[key],max,label,false)]));
}
function fileIds(value) {
  if(!Array.isArray(value)||value.length>9||value.some(id=>!uuid(id))) fail(400,'参考素材最多 9 个，请使用有效的上传文件。');
  return unique(value);
}
function targetIds(value) {
  if(!Array.isArray(value)||!value.length||value.length>20||value.some(id=>typeof id!=='string'||!/^[1-9]\d{0,18}$/.test(id))) fail(400,'请选择 1～20 个已授权的账号。');
  return unique(value);
}
function entriesValue(value,count) {
  if(!Array.isArray(value)||value.length!==count) fail(400,`内容排期需要 ${count} 个主题。`);
  const entries=value.map(item=>({theme:str(item?.theme,100,'内容主题'),idea:str(item?.idea,500,'创意方向')}));
  if(unique(entries.map(item=>same(item.theme))).length!==count) fail(400,'各次排期的内容主题不能完全重复。');
  return entries;
}
export function projectPatch(input) {
  const result=fieldsPatch(input,projectFields);
  if(Object.hasOwn(input,'fileIds')) result.fileIds=fileIds(input.fileIds);
  return result;
}
export function planPatch(input) {
  const result=fieldsPatch(input,planFields);
  for(const [key,max] of [['count',30],['maxCredits',2000000000],['totalCredits',2000000000]]) if(Object.hasOwn(input,key)) result[key]=int(input[key],1,max,key==='count'?'内容期数':key==='maxCredits'?'单条积分上限':'总积分上限');
  if(Object.hasOwn(input,'accountIds')) result.accountIds=targetIds(input.accountIds);
  if(Object.hasOwn(input,'entries')) {
    if(!Array.isArray(input.entries)||input.entries.length>30) fail(400,'请提供有效内容排期。');
    result.entries=input.entries.map(item=>({theme:str(item?.theme,100,'内容主题'),idea:str(item?.idea,500,'创意方向')}));
  }
  if(Object.hasOwn(input,'video')) {
    if(!obj(input.video)) fail(400,'请提供视频参数。');
    result.video=fieldsPatch(input.video,{model:[180,'视频模型'],ratio:[16,'画幅'],resolution:[20,'清晰度']});
    if(Object.hasOwn(input.video,'duration')) result.video.duration=int(input.video.duration,-1,600,'时长');
    if(Object.hasOwn(input.video,'audio')) {if(typeof input.video.audio!=='boolean') fail(400,'请选择声音设置。');result.video.audio=input.video.audio;}
  }
  return result;
}

export function createContentOperations(db,deps) {
  const now=deps.now||Date.now;
  db.exec(`CREATE TABLE IF NOT EXISTS content_project (id TEXT PRIMARY KEY,mode TEXT NOT NULL,revision INTEGER NOT NULL,spec TEXT NOT NULL,updated INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS content_campaign (id TEXT PRIMARY KEY,mode TEXT NOT NULL,revision INTEGER NOT NULL,spec TEXT NOT NULL,enabled INTEGER NOT NULL,updated INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS content_project_mode ON content_project(mode,updated DESC);
    CREATE INDEX IF NOT EXISTS content_campaign_mode ON content_campaign(mode,updated DESC);`);
  const view=row=>({id:row.id,revision:row.revision,updated:row.updated,...JSON.parse(row.spec)});
  const get=(table,mode,id)=>{if(!uuid(id))fail(400,'请选择明确的记录。');const row=db.prepare(`SELECT * FROM ${table} WHERE mode=? AND id=?`).get(mode,id);if(!row)fail(404,'找不到当前模式下的记录。');return row;};
  const project=(mode,id)=>view(get('content_project',mode,id));
  const projects=mode=>db.prepare('SELECT * FROM content_project WHERE mode=? ORDER BY updated DESC').all(mode).map(view);
  const campaign=(mode,id,detail=true)=>{
    const row=get('content_campaign',mode,id), plan=view(row), state=deps.automation.campaignState(mode,id);
    const executed=new Set(state.runs.map(run=>run.ruleId));
    const pending=state.rules.filter(rule=>!executed.has(rule.id));
    const future=pending.filter(rule=>rule.enabled||wallTime(rule.startsAt,rule.zone)>now());
    return {...plan,enabled:Boolean(row.enabled)&&state.rules.some(rule=>rule.enabled),
      state:state.rules.some(rule=>rule.enabled)?'active':!future.length?'finished':'paused',
      totalSlots:state.rules.length,remaining:future.length,skipped:pending.length-future.length,reservedCredits:state.reservedCredits,executed:state.runs.length,
      ...(detail?{rules:state.rules.map(({content,...rule})=>({...rule,theme:content.theme,day:content.day})),runs:state.runs}: {})};
  };
  const campaigns=mode=>db.prepare('SELECT id FROM content_campaign WHERE mode=? ORDER BY updated DESC').all(mode).map(({id})=>campaign(mode,id,false));
  function transaction(work){db.exec('BEGIN IMMEDIATE');try{const result=work();db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}}
  function revision(row,value){if(row&&row.revision!==value)fail(409,'记录已有更新，请刷新后重试。');}
  async function projectDraft(mode,changes,previous={}) {
    const proposal={...previous,...projectPatch(changes)};
    const missing=['name','facts'].filter(key=>!proposal[key]).map(key=>projectLabels[key]);
    const files=[]; const issues=[];
    for(const id of proposal.fileIds||[]) {try{files.push(await deps.file(id));}catch(error){issues.push(error.message||'参考素材不存在。');}}
    return {proposal:{...proposal,fileIds:proposal.fileIds||[]},missing,issues,files,ready:!missing.length&&!issues.length};
  }
  async function saveProject(mode,body,confirmation) {
    const prior=body.id?get('content_project',mode,body.id):null;revision(prior,body.revision);
    const draft=await projectDraft(mode,body,prior?JSON.parse(prior.spec):{});
    if(!draft.ready)fail(400,[...draft.missing,...draft.issues].join('；'));
    const spec={...draft.proposal,files:draft.files.map(({id,name,type})=>({id,name,type}))};
    return transaction(()=>{
      confirmation?.check(); if(prior)revision(get('content_project',mode,prior.id),body.revision);
      const id=prior?.id||confirmation?.recordId||randomUUID();
      if(prior)db.prepare('UPDATE content_project SET revision=revision+1,spec=?,updated=? WHERE id=?').run(JSON.stringify(spec),now(),id);
      else db.prepare('INSERT INTO content_project VALUES(?,?,1,?,?)').run(id,mode,JSON.stringify(spec),now());
      const result=project(mode,id);confirmation?.record(result);return result;
    });
  }
  async function suggest(mode,body) {
    const spec=planPatch(body);
    const source=project(mode,spec.projectId);
    const count=int(spec.count,1,30,'内容期数');
    str(spec.goal,1500,'推广目标');str(spec.direction,3000,'创作方向');
    const accounts=[];
    for(const id of spec.accountIds||[]){const account=await deps.account(mode,id);accounts.push({id,name:account.name,platform:account.platform,country:account.country});}
    const entries=await deps.suggest(mode,{project:source,goal:spec.goal,direction:spec.direction,language:spec.language||'auto',count,accounts});
    return entriesValue(entries,count);
  }
  async function planDraft(mode,changes,previous={},options={}) {
    const patch=planPatch(changes);
    const invalidate=Object.keys(patch).some(key=>['projectId','goal','direction','count','language','accountIds'].includes(key)&&JSON.stringify(patch[key])!==JSON.stringify(previous[key]));
    const proposal={...previous,...patch,video:{audio:false,...previous.video,...patch.video},zone:patch.zone||previous.zone||options.zone||'Asia/Shanghai',language:patch.language||previous.language||'auto'};
    if(invalidate&&!Object.hasOwn(patch,'entries'))delete proposal.entries;
    const missing=[]; const issues=[];
    for(const key of ['name','projectId','goal','direction','frequency','startsAt','publishAt','policy']) if(!proposal[key])missing.push(planLabels[key]);
    for(const [key,label] of [['count','内容期数'],['accountIds','目标账号'],['maxCredits','单条积分上限'],['totalCredits','计划总积分上限']])if(proposal[key]==null)missing.push(label);
    if(!proposal.video.model)missing.push('视频模型');
    let source, modelName;const accountNames=[];
    try{if(proposal.projectId)source=project(mode,proposal.projectId);}catch(error){issues.push(error.message);}
    if(proposal.frequency&&!['daily','weekly'].includes(proposal.frequency))issues.push('请选择每天或每周发布。');
    if(proposal.policy&&!['review','auto'].includes(proposal.policy))issues.push('请选择人工审核或自动发布。');
    if(proposal.count&&proposal.accountIds&&proposal.count*proposal.accountIds.length>300)issues.push('单个计划最多 300 个账号排期，请缩短周期或减少账号。');
    if(proposal.maxCredits&&proposal.totalCredits&&proposal.totalCredits<proposal.maxCredits)issues.push('总积分上限不得小于单条上限。');
    try{new Intl.DateTimeFormat('en',{timeZone:proposal.zone});if(proposal.startsAt&&(!(wallTime(proposal.startsAt,proposal.zone)>now())))issues.push('首次生成时间须有效且晚于当前时间。');}catch{issues.push('请选择有效时区。');}
    if(proposal.publishAt&&(!/^([01]\d|2[0-3]):[0-5]\d$/.test(proposal.publishAt)||proposal.publishAt===proposal.startsAt?.slice(11)))issues.push('请选择与生成时间不同的有效发布时刻。');
    if(proposal.video.model){try{
      const catalog=await deps.models(mode);const model=catalog.find(item=>item.id===proposal.video.model);
      if(!model)fail(400,'当前没有授权所选视频模型。');modelName=model.name;
      const video=proposal.video;
      video.ratio||=model.ratios.includes('9:16')?'9:16':model.ratios[0];video.resolution||=model.resolutions.includes('720p')?'720p':model.resolutions[0];
      video.duration??=(model.min<=6&&model.max>=6&&(!model.durations.length||model.durations.includes(6)))?6:model.durations[0]||model.min;
      videoParameters({...video,prompt:'依据确认的推广计划及项目资料生成有差异的产品视频创意。'},[model],true);
      if(source)validateVideoReferences((source.files||[]).map(({type})=>({type})),model,video.ratio);
    }catch(error){issues.push(error.message);}}
    if(proposal.accountIds){for(const id of proposal.accountIds){try{const account=await deps.account(mode,id);accountNames.push({id,name:account.name||id,platform:account.platform,country:account.country});}catch(error){issues.push(`账号 ${id}：${error.message}`);}}}
    if(options.generate&&source&&proposal.count&&proposal.goal&&proposal.direction){try{proposal.entries=await suggest(mode,proposal);}catch(error){issues.push(error.message||'AI 排期制定失败，请重试。');}}
    if(!proposal.entries?.length)missing.push('内容排期（可由 AI 制定）');
    else if(proposal.count){try{proposal.entries=entriesValue(proposal.entries,proposal.count);}catch(error){issues.push(error.message);}}
    try{if(mode==='live')deps.aiScope(mode);}catch(error){issues.push(error.message);}
    return {proposal,missing,issues,ready:!missing.length&&!issues.length,projectName:source?.name,projectRevision:source?.revision,modelName,accounts:accountNames,slots:proposal.count&&proposal.accountIds?.length?proposal.count*proposal.accountIds.length:0};
  }
  async function saveCampaign(mode,body,confirmation) {
    const prior=body.id?get('content_campaign',mode,body.id):null;revision(prior,body.revision);
    if(prior?.enabled||prior&&deps.automation.campaignState(mode,prior.id).runs.length)fail(409,'已启用或执行的计划请保留历史，另建下一阶段计划。');
    const draft=await planDraft(mode,body,prior?JSON.parse(prior.spec):{});
    if(!draft.ready)fail(400,[...draft.missing,...draft.issues].join('；'));
    const spec=draft.proposal,source=project(mode,spec.projectId),id=prior?.id||confirmation?.recordId||randomUUID(),aiScope=deps.aiScope(mode);
    if(body.expectedProjectRevision!=null&&body.expectedProjectRevision!==source.revision)fail(409,'项目资料已有更新，请重新检查推广计划。');
    for(const fileId of source.fileIds||[])await deps.file(fileId);
    const batch=[];
    for(let index=0;index<spec.count;index++){
      const day=dateOffset(spec.startsAt.slice(0,10),index*(spec.frequency==='weekly'?7:1));
      const entry=spec.entries[index];const startsAt=day+spec.startsAt.slice(10);
      if(wallTime(startsAt,spec.zone)===null)fail(400,`第 ${index+1} 次生成时间处于时区切换，请调整。`);
      const publishDay=dateOffset(day,Number(spec.publishAt<=spec.startsAt.slice(11)));
      if(wallTime(`${publishDay}T${spec.publishAt}`,spec.zone)===null)fail(400,`第 ${index+1} 次发布时间处于时区切换，请调整。`);
      for(const accountId of spec.accountIds){batch.push({name:`${spec.name.slice(0,50)} · ${index+1} · ${entry.theme.slice(0,18)}`,zone:spec.zone,startsAt,frequency:'once',publishAt:spec.publishAt,policy:spec.policy,accountId,maxCredits:spec.maxCredits,title:entry.theme.slice(0,100),description:'',video:spec.video,
        content:{kind:'campaign',campaignId:id,totalCredits:spec.totalCredits,project:source,goal:spec.goal,brief:spec.direction,language:spec.language,theme:entry.theme,idea:entry.idea,day:index+1,aiScope}});}
    }
    const prepared=await deps.automation.prepareBatch(mode,batch);
    return transaction(()=>{
      confirmation?.check(); if(project(mode,source.id).revision!==source.revision)fail(409,'项目资料已有更新，请重新确认计划。');
      if(deps.aiScope(mode)!==aiScope)fail(409,'对话 AI 连接已变化，请重新确认。');
      if(prior){revision(get('content_campaign',mode,id),body.revision);deps.automation.removeUnstartedBatch(mode,id);db.prepare('UPDATE content_campaign SET revision=revision+1,spec=?,enabled=0,updated=? WHERE id=?').run(JSON.stringify({...spec,projectName:source.name,projectRevision:source.revision}),now(),id);}
      else db.prepare('INSERT INTO content_campaign VALUES(?,?,1,?,0,?)').run(id,mode,JSON.stringify({...spec,projectName:source.name,projectRevision:source.revision}),now());
      deps.automation.installBatch(mode,prepared);const result=campaign(mode,id);confirmation?.record(result);return result;
    });
  }
  function manageCampaign(mode,body,confirmation) {
    if(!['enable','pause'].includes(body.action))fail(400,'请选择启用或暂停计划。');
    return transaction(()=>{
      confirmation?.check(); const row=get('content_campaign',mode,body.id);revision(row,body.revision);
      const state=deps.automation.campaignState(mode,row.id);
      if(body.action==='enable'&&state.rules.some(rule=>rule.content.aiScope!==deps.aiScope(mode)))fail(409,'AI 连接已变更，请重新制定计划。');
      deps.automation.controlBatch(mode,row.id,body.action);
      db.prepare('UPDATE content_campaign SET enabled=?,revision=revision+1,updated=? WHERE id=?').run(Number(body.action==='enable'),now(),row.id);
      const result=campaign(mode,row.id);confirmation?.record(result);return result;
    });
  }
  async function resolveContent(mode,body) {
    const source=project(mode,body.projectId||body.content?.project?.id);
    const brief=str(body.creativeBrief??body.video?.prompt,3000,'动态创作要求');
    const model=(await deps.models(mode)).find(item=>item.id===body.video?.model);
    if(!model)fail(400,'当前没有授权所选视频模型。');
    validateVideoReferences((source.files||[]).map(({type})=>({type})),model,body.video?.ratio);
    for(const id of source.fileIds||[])await deps.file(id);
    return {kind:'dynamic',project:source,brief,goal:brief,language:str(body.language||'auto',120,'发布语言'),aiScope:deps.aiScope(mode)};
  }
  async function compose(mode,{rule,account,history,scheduledAt}) {
    const {content}=rule;
    if(deps.aiScope(mode)!==content.aiScope)fail(409,'对话 AI 连接已有变化，请重新确认内容计划。');
    const result=await deps.compose(mode,{project:content.project,goal:content.goal,direction:content.brief,theme:content.theme,idea:content.idea,language:content.language,account:{id:account.id,name:account.name,platform:account.platform,country:account.country},video:{model:rule.video.model,ratio:rule.video.ratio,resolution:rule.video.resolution,duration:rule.video.duration,audio:rule.video.audio},history:history.slice(0,15).map(({prompt,title,summary,theme,accountId})=>({prompt:prompt?.slice(0,500),title,summary,theme,accountId})),scheduledAt});
    if(deps.aiScope(mode)!==content.aiScope)fail(409,'对话 AI 连接已有变化，请重新确认。');
    const creative={prompt:str(result?.prompt,20000,'本次视频提示词'),title:str(result?.title,100,'本次发布标题'),description:str(result?.description??'',1000,'本次发布描述',false),summary:str(result?.summary??'',500,'本次创意摘要',false)};
    if(history.some(item=>same(item.prompt)===same(creative.prompt)))fail(422,'AI 返回了重复的视频创意，请调整推广方向后再试。');
    return creative;
  }
  return {projects,project,campaigns,campaign,projectDraft,planDraft,suggest,saveProject,saveCampaign,manageCampaign,resolveContent,compose};
}
