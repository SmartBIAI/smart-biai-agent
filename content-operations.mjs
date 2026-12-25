import { createHash, randomUUID } from 'node:crypto';
import { wallTime } from './automation.mjs';
import { videoParameters, validateVideoReferences } from './generation-models.js';
import { accountPositioning, campaignSchedule, campaignTopics, defaultWorkspace, distributionFields, duplicateMedia, plannedProductions, platformCopy, platformFit, productionIds, productionSpec } from './campaign-production.mjs';
import { publicationTopics } from './web/publication-copy.js';

const fail = (status,message) => { throw Object.assign(new Error(message),{status}); };
const uuid = value => typeof value === 'string' && /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(value);
const obj = value => value && typeof value === 'object' && !Array.isArray(value);
const str = (value,max,label,required=true) => {
  if (typeof value !== 'string' || (required && !value.trim()) || value.trim().length>max) fail(400,`请检查${label}。`);
  return value.trim();
};
const int = (value,min,max,label) => { if(!Number.isSafeInteger(value)||value<min||value>max) fail(400,`请检查${label}（${min}～${max}）。`); return value; };
const unique = value => [...new Set(value)];
const same = value => String(value||'').normalize('NFKC').replace(/\s+/g,'').toLowerCase();
const projectFields = {name:[80,'项目名称'],facts:[8000,'产品/服务资料'],sellingPoints:[4000,'产品卖点'],audience:[1200,'目标受众'],brand:[1200,'品牌与风格'],constraints:[2000,'内容限制']};
Object.assign(projectFields, { productVersion: [80,'产品版本'], featureStatus: [1000,'功能状态与对外表述'], cta: [500,'默认行动引导'] });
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
function entryValue(item) {
  const result={theme:str(item?.theme,100,'内容主题'),idea:str(item?.idea,500,'创意方向'),
    ...(item?.production?{production:productionSpec(item.production)}:{})};
  if(Object.hasOwn(item,'topics'))result.topics=publicationTopics(item.topics);
  if(item?.copyByAccount!==undefined){
    if(!obj(item.copyByAccount))fail(400,'请检查本期发布文案。');
    const ids=Object.keys(item.copyByAccount);
    if(ids.length)targetIds(ids);
    result.copyByAccount=Object.fromEntries(ids.map(id=>[id,fieldsPatch(item.copyByAccount[id],{
      title:[100,'本期发布标题'],description:[1000,'本期发布正文']
    })]));
  }
  return result;
}
function entriesValue(value,count) {
  if(!Array.isArray(value)||value.length!==count) fail(400,`内容排期需要 ${count} 个主题。`);
  const entries=value.map(entryValue);
  if(unique(entries.map(item=>same(item.theme))).length!==count) fail(400,'各次排期的内容主题不能完全重复。');
  return entries;
}
export function projectPatch(input) {
  const result=fieldsPatch(input,projectFields);
  if(Object.hasOwn(input,'fileIds')) result.fileIds=fileIds(input.fileIds);
  if(Object.hasOwn(input,'recordingFileIds')) result.recordingFileIds=fileIds(input.recordingFileIds);
  return result;
}
export function planPatch(input) {
  const result=fieldsPatch(input,planFields);
  for(const [key,max] of [['count',30],['maxCredits',2000000000],['totalCredits',2000000000]]) if(Object.hasOwn(input,key)) result[key]=int(input[key],1,max,key==='count'?'内容期数':key==='maxCredits'?'单条积分上限':'总积分上限');
  if(Object.hasOwn(input,'accountIds')) result.accountIds=targetIds(input.accountIds);
  if(Object.hasOwn(input,'production')) result.production=productionSpec(input.production);
  if(Object.hasOwn(input,'topicSettings')){
    const settings=input.topicSettings;
    if(!obj(settings)||!['auto','fixed','off'].includes(settings.mode))fail(400,'请选择作品话题标签的补齐方式。');
    result.topicSettings={mode:settings.mode,fixed:publicationTopics(settings.fixed??[])};
  }
  if(Object.hasOwn(input,'publishTimes')) {
    if(!obj(input.publishTimes)||Object.keys(input.publishTimes).length>20)fail(400,'请检查账号发布时间。');
    const ids=Object.keys(input.publishTimes);if(ids.length)targetIds(ids);
    result.publishTimes=Object.fromEntries(Object.entries(input.publishTimes).map(([id,time])=>{
      if(typeof time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/u.test(time))fail(400,'请检查账号发布时间。');
      return [id,time];
    }));
  }
  if(Object.hasOwn(input,'accountGuidance')){
    if(!obj(input.accountGuidance)||Object.keys(input.accountGuidance).length>20)fail(400,'请检查账号的本期内容要求。');
    const ids=Object.keys(input.accountGuidance);if(ids.length)targetIds(ids);
    result.accountGuidance=Object.fromEntries(ids.map(id=>[id,str(input.accountGuidance[id],500,'账号的本计划内容要求',false)]));
  }
  if(Object.hasOwn(input,'accountDistribution')){
    if(!obj(input.accountDistribution)||Object.keys(input.accountDistribution).length>20)fail(400,'请检查各账号的话题和封面。');
    const ids=Object.keys(input.accountDistribution);if(ids.length)targetIds(ids);
    result.accountDistribution=Object.fromEntries(ids.map(id=>{
      if(!obj(input.accountDistribution[id]))fail(400,'请检查账号分发设置。');
      return [id,distributionFields(input.accountDistribution[id])];
    }));
  }
  if(Object.hasOwn(input,'entries')) {
    if(!Array.isArray(input.entries)||input.entries.length>30) fail(400,'请提供有效内容排期。');
    result.entries=input.entries.map(entryValue);
  }
  if(Object.hasOwn(input,'video')) {
    if(!obj(input.video)) fail(400,'请提供视频参数。');
    result.video=fieldsPatch(input.video,{model:[180,'视频模型'],ratio:[16,'画幅'],resolution:[20,'清晰度']});
    if(Object.hasOwn(input.video,'duration')) result.video.duration=int(input.video.duration,-1,600,'时长');
    if(Object.hasOwn(input.video,'audio')) {if(typeof input.video.audio!=='boolean') fail(400,'请选择声音设置。');result.video.audio=input.video.audio;}
  }
  return result;
}

function mergeCampaignDraft(previous, changes, periods) {
  if (!obj(changes)) fail(400,'请提供有效参数。');
  const mergeAccounts = (before, after, fields = false) => {
    if (!obj(after)) fail(400,'请提供有效的账号设置。');
    const merged = { ...before };
    for (const [id, value] of Object.entries(after)) {
      if (!/^[1-9]\d{0,18}$/.test(id)) fail(400,'请选择有效的目标账号。');
      if (value === null) delete merged[id];
      else merged[id] = fields && obj(value) ? { ...merged[id], ...value } : value;
    }
    return merged;
  };
  const mergeProduction = (before, after) => {
    if (!obj(after)) fail(400,'请选择视频制作方式。');
    const inherited = { ...before };
    if (after.kind && after.kind !== inherited.kind) {
      delete inherited.assets;
      delete inherited.fileId;
    }
    return { ...inherited, ...after,
      ...(Object.hasOwn(after,'formats') ? { formats:mergeAccounts(inherited.formats,after.formats) } : {}) };
  };
  const patch = { ...changes };
  for (const key of ['publishTimes','accountGuidance','accountDistribution']) {
    if (Object.hasOwn(patch,key)) patch[key] = mergeAccounts(previous[key],patch[key],key==='accountDistribution');
  }
  if (obj(patch.topicSettings)) patch.topicSettings = { ...previous.topicSettings, ...patch.topicSettings };
  if (Object.hasOwn(patch,'production')) patch.production = mergeProduction(previous.production,patch.production);
  if (periods !== undefined) {
    if (!Array.isArray(periods) || !periods.length || periods.length>30 ||
        periods.some(item=>!obj(item)||!Number.isInteger(item.period)||item.period<1) ||
        unique(periods.map(item=>item.period)).length!==periods.length) fail(400,'请选择要修改的期次。');
    if (Object.hasOwn(patch,'entries')) fail(400,'请分别提交完整排期与指定期次修改。');
    const entries = [...(previous.entries||[])];
    for (const {period,...update} of periods) {
      const before = entries[period-1];
      if (!before) fail(400,`第 ${period} 期还没有主题，请先制定内容排期。`);
      entries[period-1] = { ...before, ...update,
        ...(Object.hasOwn(update,'copyByAccount') ? {copyByAccount:mergeAccounts(before.copyByAccount,update.copyByAccount,true)} : {}),
        ...(Object.hasOwn(update,'production') ? {production:mergeProduction(before.production||patch.production||previous.production,update.production)} : {}) };
    }
    patch.entries = entries;
  }
  if (Array.isArray(patch.accountIds)) {
    const retained = new Set(patch.accountIds);
    const onlySelected = value => Object.fromEntries(Object.entries(value).filter(([id])=>retained.has(id)));
    const trimProduction = value => ({...value,...(value.formats?{formats:onlySelected(value.formats)}:{})});
    for (const key of ['publishTimes','accountGuidance','accountDistribution']) {
      const value = patch[key]??previous[key];
      if (obj(value)) patch[key] = onlySelected(value);
    }
    const production = patch.production??previous.production;
    if (obj(production)) patch.production = trimProduction(production);
    const entries = patch.entries??previous.entries;
    if (Array.isArray(entries)) patch.entries = entries.map(entry=>({...entry,
      ...(obj(entry?.copyByAccount)?{copyByAccount:onlySelected(entry.copyByAccount)}:{}),
      ...(obj(entry?.production)?{production:trimProduction(entry.production)}:{})}));
  }
  return patch;
}

export function createContentOperations(db,deps) {
  const now=deps.now||Date.now;
  const budgetPreviews=new Map();
  const budgetPreviewMs=5*60_000;
  db.exec(`CREATE TABLE IF NOT EXISTS content_project (id TEXT PRIMARY KEY,mode TEXT NOT NULL,revision INTEGER NOT NULL,spec TEXT NOT NULL,updated INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS content_campaign (id TEXT PRIMARY KEY,mode TEXT NOT NULL,revision INTEGER NOT NULL,spec TEXT NOT NULL,enabled INTEGER NOT NULL,updated INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS content_project_mode ON content_project(mode,updated DESC);
    CREATE INDEX IF NOT EXISTS content_campaign_mode ON content_campaign(mode,updated DESC);`);
  for (const table of ['content_project','content_campaign']) if(!db.prepare(`PRAGMA table_info(${table})`).all().some(column=>column.name==='workspace_id')) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN workspace_id TEXT NOT NULL DEFAULT 'default'`);
  }
  const profiles = accountPositioning(db, deps.accountScope || (mode => mode));
  const view=row=>({id:row.id,revision:row.revision,updated:row.updated,workspaceId:row.workspace_id,...JSON.parse(row.spec)});
  const get=(table,mode,id)=>{if(!uuid(id))fail(400,'请选择明确的记录。');const row=db.prepare(`SELECT * FROM ${table} WHERE workspace_id=? AND mode=? AND id=?`).get(defaultWorkspace,mode,id);if(!row)fail(404,'找不到当前模式下的记录。');return row;};
  const project=(mode,id)=>view(get('content_project',mode,id));
  function creativeProject(mode,id){
    const {intake,...source}=project(mode,id);
    return {...source,facts:source.facts||'',...(intake?.details?{industryDetails:intake.details}:{})};
  }
  const projects=mode=>db.prepare('SELECT * FROM content_project WHERE workspace_id=? AND mode=? ORDER BY updated DESC').all(defaultWorkspace,mode).map(view);
  const campaign=(mode,id,detail=true)=>{
    const row=get('content_campaign',mode,id), plan=view(row), state=deps.automation.campaignState(mode,id);
    const executed=new Set(state.runs.map(run=>run.ruleId));
    const pending=state.rules.filter(rule=>!executed.has(rule.id));
    const future=pending.filter(rule=>rule.enabled||wallTime(rule.startsAt,rule.zone)>now());
    const latestProjectRevision=project(mode,plan.projectId).revision;
    return {...plan,latestProjectRevision,enabled:Boolean(row.enabled)&&state.rules.some(rule=>rule.enabled),
      state:state.rules.some(rule=>rule.enabled)?'active':!future.length?'finished':'paused',
      totalSlots:state.rules.length,remaining:future.length,skipped:pending.length-future.length,reservedCredits:state.reservedCredits,executed:state.runs.length,
      ...(plan.productions?{productionCount:plan.productions.flat().length,completedProductions:state.completedProductions,distributionAttempts:state.distributionAttempts}:{}),
      ...(detail?{usage:deps.usage?.summary(mode,id),rules:state.rules.map(({content,...rule})=>({...rule,theme:content.theme,day:content.day,projectRevision:content.project.revision,
        positioningRevision:content.target?.positioning?.revision,currentPositioningRevision:profiles.get(mode,rule.accountId).revision,
        refreshable:!executed.has(rule.id)&&wallTime(rule.startsAt,rule.zone)>now()})),runs:state.runs}: {})};
  };
  const campaigns=mode=>db.prepare('SELECT id FROM content_campaign WHERE workspace_id=? AND mode=? ORDER BY updated DESC').all(defaultWorkspace,mode).map(({id})=>campaign(mode,id,false));
  function transaction(work){db.exec('BEGIN IMMEDIATE');try{const result=work();db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}}
  function revision(row,value){if(row&&row.revision!==value)fail(409,'记录已有更新，请刷新后重试。');}
  async function projectDraft(mode,changes,previous={}) {
    const proposal={...previous,...projectPatch(changes)};
    const missing=(previous.intake?['name']:['name','facts']).filter(key=>!proposal[key]).map(key=>projectLabels[key]);
    const files=[]; const issues=[];
    for(const id of proposal.fileIds||[]) {try{files.push(await deps.file(id));}catch(error){issues.push(error.message||'参考素材不存在。');}}
    const recordings=[];
    for(const id of proposal.recordingFileIds||[]){try{const file=await deps.file(id);if(file.type!=='video'||!/\.(mp4|mov)$/iu.test(file.name))fail(422,'源视频须为 MP4 或 MOV。');recordings.push(file);}catch(error){issues.push(error.message);}}
    return {proposal:{...proposal,fileIds:proposal.fileIds||[]},missing,issues,files,recordings,ready:!missing.length&&!issues.length};
  }
  async function saveProject(mode,body,confirmation) {
    const prior=body.id?get('content_project',mode,body.id):null;revision(prior,body.revision);
    const previous=prior?JSON.parse(prior.spec):{};
    const imported=body.intakeId?deps.applyIntake(mode,body,prior?view(prior):null):null;
    const draft=await projectDraft(mode,imported?{...imported.patch,...projectPatch(body)}:body,
      imported?{...previous,intake:imported.intake}:previous);
    if(!draft.ready)fail(400,[...draft.missing,...draft.issues].join('；'));
    const spec={...draft.proposal,files:draft.files.map(({id,name,type})=>({id,name,type})),recordings:draft.recordings.map(({id,name})=>({id,name}))};
    if(spec.intake)spec.intake={...spec.intake,fields:spec.intake.fields.map(item=>{
      if(typeof spec[item.key]!=='string'||item.value===spec[item.key])return item;
      const value=spec[item.key];
      return {...item,value,status:value?'confirmed':'missing',evidence:[],alternatives:[]};
    })};
    return transaction(()=>{
      confirmation?.check(); if(prior)revision(get('content_project',mode,prior.id),body.revision);
      imported?.consume();
      const id=prior?.id||confirmation?.recordId||randomUUID();
      if(prior)db.prepare('UPDATE content_project SET revision=revision+1,spec=?,updated=? WHERE id=?').run(JSON.stringify(spec),now(),id);
      else db.prepare('INSERT INTO content_project(id,mode,revision,spec,updated) VALUES(?,?,1,?,?)').run(id,mode,JSON.stringify(spec),now());
      const result=project(mode,id);confirmation?.record(result);return result;
    });
  }
  async function suggest(mode,body) {
    const spec=planPatch(body);
    const source=creativeProject(mode,spec.projectId);
    if(!source.facts)fail(422,'请先在项目中补充产品或服务介绍，再请 AI 制定排期。');
    const count=int(spec.count,1,30,'内容期数');
    str(spec.goal,1500,'推广目标');str(spec.direction,3000,'创作方向');
    const accounts=[];
    for(const id of spec.accountIds||[]){const account=await deps.account(mode,id);accounts.push({id,name:account.name,platform:account.platform,country:account.country});}
    const entries=await deps.suggest(mode,{project:source,goal:spec.goal,direction:spec.direction,language:spec.language||'auto',count,accounts});
    return entriesValue(entries,count);
  }
  async function planDraft(mode,changes,previous={},options={}) {
    const patch=planPatch(options.partial ? mergeCampaignDraft(previous,changes,options.periods) : changes);
    const invalidate=Object.keys(patch).some(key=>['projectId','goal','direction','count','language','accountIds'].includes(key)&&JSON.stringify(patch[key])!==JSON.stringify(previous[key]));
    const proposal={...previous,...patch,video:{audio:false,...previous.video,...patch.video},zone:patch.zone||previous.zone||options.zone||'Asia/Shanghai',language:patch.language||previous.language||'auto'};
    if(!options.partial&&invalidate&&!Object.hasOwn(patch,'entries'))delete proposal.entries;
    if(!proposal.production&&proposal.entries?.some(entry=>entry.production))proposal.production=productionSpec({kind:'ai',
      format:proposal.video.ratio==='16:9'?'16:9':'9:16'});
    const missing=[]; const issues=[];
    for(const key of ['name','projectId','goal','direction','frequency','startsAt','publishAt','policy']) if(!proposal[key])missing.push(planLabels[key]);
    const defaultKind=proposal.production?.kind||'ai';
    const needsAI=proposal.entries?.length?proposal.entries.some(entry=>(entry.production?.kind||defaultKind)==='ai'):defaultKind==='ai';
    for(const [key,label] of [['count','内容期数'],['accountIds','目标账号'],...(needsAI?[['maxCredits','单条积分上限'],['totalCredits','计划总积分上限']]:[])])if(proposal[key]==null)missing.push(label);
    if(needsAI&&!proposal.video.model)missing.push('视频模型');
    let source, modelName;const accountNames=[];
    try{if(proposal.projectId)source=project(mode,proposal.projectId);}catch(error){issues.push(error.message);}
    if(source&&!source.facts)issues.push('请先在项目中补充产品或服务介绍。');
    if(proposal.frequency&&!['daily','weekly'].includes(proposal.frequency))issues.push('请选择每天或每周发布。');
    if(proposal.policy&&!['review','auto'].includes(proposal.policy))issues.push('请选择人工审核或自动发布。');
    if(proposal.count&&proposal.accountIds&&proposal.count*proposal.accountIds.length>300)issues.push('单个计划最多 300 个账号排期，请缩短周期或减少账号。');
    if(proposal.maxCredits&&proposal.totalCredits&&proposal.totalCredits<proposal.maxCredits)issues.push('总积分上限不得小于单条上限。');
    try{new Intl.DateTimeFormat('en',{timeZone:proposal.zone});if(proposal.startsAt&&(!(wallTime(proposal.startsAt,proposal.zone)>now())))issues.push('首次生成时间须有效且晚于当前时间。');}catch{issues.push('请选择有效时区。');}
    if(proposal.publishAt&&(!/^([01]\d|2[0-3]):[0-5]\d$/.test(proposal.publishAt)||proposal.publishAt===proposal.startsAt?.slice(11)))issues.push('请选择与生成时间不同的有效发布时刻。');
    if(needsAI&&proposal.video.model){try{
      const catalog=await deps.models(mode);const model=catalog.find(item=>item.id===proposal.video.model);
      if(!model)fail(400,'当前没有授权所选视频模型。');modelName=model.name;
      const video=proposal.video;
      video.ratio||=model.ratios.includes('9:16')?'9:16':model.ratios[0];video.resolution||=model.resolutions.includes('720p')?'720p':model.resolutions[0];
      video.duration??=(model.min<=6&&model.max>=6&&(!model.durations.length||model.durations.includes(6)))?6:model.durations[0]||model.min;
      videoParameters({...video,prompt:'依据确认的推广计划及项目资料生成有差异的产品视频创意。'},[model],true);
      if(source)validateVideoReferences((source.files||[]).map(({type})=>({type})),model,video.ratio);
    }catch(error){issues.push(error.message);}}
    if(proposal.accountIds){for(const id of proposal.accountIds){try{
      const account=await deps.account(mode,id),positioning=profiles.get(mode,id);
      accountNames.push({id,name:account.name||id,platform:account.platform,country:account.country,positioning,campaignGuidance:proposal.accountGuidance?.[id]});
      if(proposal.production&&(!positioning.focus||!positioning.audience||!positioning.language))issues.push(`请补充「${account.name||id}」的定位、受众和语言。`);
    }catch(error){issues.push(`账号 ${id}：${error.message}`);}}}
    if(Object.keys(proposal.publishTimes||{}).some(id=>!proposal.accountIds?.includes(id)))issues.push('账号发布时间只能设置给本计划的目标账号。');
    if(Object.keys(proposal.accountGuidance||{}).some(id=>!proposal.accountIds?.includes(id)))issues.push('账号内容要求只能设置给本计划的目标账号。');
    for(const [id,distribution] of Object.entries(proposal.accountDistribution||{})){
      if(!proposal.accountIds?.includes(id)){issues.push('分发设置只能用于本计划的目标账号。');continue;}
      try{deps.cover?.(distribution,mode);}catch(error){issues.push('账号 '+id+'：'+error.message);}
    }
    const {schedule,issues:scheduleIssues}=campaignSchedule(proposal,accountNames,wallTime);
    issues.push(...scheduleIssues);
    if(options.generate&&source&&proposal.count&&proposal.goal&&proposal.direction){try{
      const suggested=await suggest(mode,proposal);
      proposal.entries=options.partial?suggested.map((item,index)=>({...proposal.entries?.[index],...item})):suggested;
    }catch(error){issues.push(error.message||'AI 排期制定失败，请重试。');}}
    if(!proposal.entries?.length)missing.push('内容排期（可由 AI 制定）');
    else if(proposal.count){try{proposal.entries=entriesValue(proposal.entries,proposal.count);}catch(error){issues.push(error.message);}}
    const topicPreviews=[];
    for(const [index,entry] of (proposal.entries||[]).entries()){
      const byAccount={};
      if(Object.keys(entry.copyByAccount||{}).some(id=>!proposal.accountIds?.includes(id)))issues.push(`第 ${index+1} 期的文案只能设置给本计划的目标账号。`);
      for(const account of accountNames){
        const id=account.id,copy=entry.copyByAccount?.[id];
        const accountTopics=proposal.accountDistribution?.[id]?.topics;
        if(!copy&&!proposal.topicSettings&&!entry.topics?.length&&!accountTopics?.length)continue;
        if(copy?.description&&account.platform!=='YouTube'){
          issues.push(`第 ${index+1} 期「${account.name}」请在发布标题中填写文案，该账号无需单独填写正文。`);continue;
        }
        try{
          const settings=campaignTopics(proposal.topicSettings,accountTopics,entry.topics);
          const fixed=settings?.fixed??accountTopics??[];
          const example={title:copy?.title||'…',description:copy?.description||''};
          const combined=platformCopy(account.platform,{...example,topics:fixed});
          byAccount[id]={fixed,mode:settings?.mode||(fixed.length?'fixed':undefined),
            ...(copy?.title?{title:combined.title}:{}),...(copy?.description?{description:combined.description}:{})};
        }catch(error){issues.push(`第 ${index+1} 期「${account.name}」：${error.message}`);}
      }
      topicPreviews.push(byAccount);
    }
    const productions=proposal.entries?.length&&source ? plannedProductions(proposal,accountNames) : [];
    const warnings=[];
    const assets=new Map();
    for(const [index,groups] of productions.entries()){
      try{warnings.push(...await checkProductions(mode,source,groups,proposal.video,assets));}
      catch(error){issues.push('第 '+(index+1)+' 期：'+error.message);}
    }
    try{if(mode==='live')deps.aiScope(mode);}catch(error){issues.push(error.message);}
    return {proposal,missing,issues,warnings:unique(warnings),ready:!missing.length&&!issues.length,projectName:source?.name,projectRevision:source?.revision,modelName,accounts:accountNames,productions,schedule,topicPreviews,slots:proposal.count&&proposal.accountIds?.length?proposal.count*proposal.accountIds.length:0};
  }
  async function checkProductions(mode,source,groups,video,assets=new Map()){
      const seen=new Map(),warnings=[];
      for(const group of groups){
        if(group.kind==='recording'&&!source.recordingFileIds?.includes(group.fileId))fail(422,'请选择项目内的源视频。');
        if(group.kind==='recording'&&!/^(?:auto|zh(?:-[a-z\d]+)*|en(?:-[a-z\d]+)*)$/iu.test(group.language))fail(422,'从源视频自动制作支持中文或英文旁白，其他语言请选择已有成片。');
        let duration=group.kind==='ai'?video?.duration:null;
        if(group.kind==='existing'){
          if(!group.asset)fail(422,'请给每条制作安排选择成片版本。');
          const key=JSON.stringify(group.asset);
          if(!assets.has(key))assets.set(key,await deps.asset(mode,source.id,group.asset));
          const asset=assets.get(key);
          duration=asset.duration;
          if(asset.format!==group.format)fail(422,'已有成片的画幅与计划不一致。');
          if(asset.language&&asset.language!=='auto'&&group.language!=='auto'&&
            asset.language.split('-')[0].toLowerCase()!==group.language.split('-')[0].toLowerCase())fail(422,'已有成片的旁白语言与计划不一致。');
          for(const account of group.accounts){
            const previous=seen.get(account.platform)||[];
            if(previous.some(other=>duplicateMedia(asset,other)))fail(422,'同平台不同账号需要选择有实际内容差异的成片。');
            seen.set(account.platform,[...previous,asset]);
          }
        }
        for(const account of group.accounts){
          const fit=platformFit(account.platform,{format:group.format,duration});
          if(fit.error)fail(422,fit.error);
          if(fit.note)warnings.push(fit.note);
        }
      }
      return warnings;
  }
  async function saveCampaign(mode,body,confirmation) {
    const prior=body.id?get('content_campaign',mode,body.id):null;revision(prior,body.revision);
    if(prior?.enabled||prior&&deps.automation.campaignState(mode,prior.id).runs.length)fail(409,'已启用或执行的计划请保留历史，另建下一阶段计划。');
    const draft=await planDraft(mode,body,prior?JSON.parse(prior.spec):{});
    if(!draft.ready)fail(400,[...draft.missing,...draft.issues].join('；'));
    const spec=draft.proposal,source=creativeProject(mode,spec.projectId),id=prior?.id||confirmation?.recordId||randomUUID(),aiScope=deps.aiScope(mode);
    if(body.expectedProjectRevision!=null&&body.expectedProjectRevision!==source.revision)fail(409,'项目资料已有更新，请重新检查推广计划。');
    if(body.expectedPositioning&&draft.accounts.some(account=>account.positioning.revision!==body.expectedPositioning[account.id]))
      fail(409,'账号运营定位已有更新，请重新查看制作分组。');
    for(const fileId of source.fileIds||[])await deps.file(fileId);
    const productions=productionIds(draft.productions);
    const batch=[];
    for(const [index,{startsAt,releases}] of draft.schedule.entries()){
      const entry=spec.entries[index];
      for(const {accountId,publishAt} of releases){
        const period=productions[index];
        const group=period?.find(item=>item.accounts.some(account=>account.id===accountId));
        const target=group?.accounts.find(account=>account.id===accountId)||draft.accounts.find(account=>account.id===accountId);
        const peers=group?period.filter(other=>other.id!==group.id&&other.accounts.some(account=>account.platform===target.platform)):[];
        const brief=[spec.direction,spec.accountGuidance?.[accountId]].filter(Boolean).join('\n');
        batch.push({name:`${spec.name.slice(0,50)} · ${index+1} · ${entry.theme.slice(0,18)}`,zone:spec.zone,startsAt,frequency:'once',publishAt,policy:spec.policy,accountId,maxCredits:spec.maxCredits??1,title:entry.theme.slice(0,100),description:'',video:group?.kind==='ai'?{...spec.video,ratio:group.format}:spec.video,
          content:{kind:'campaign',campaignId:id,totalCredits:spec.totalCredits,project:source,goal:spec.goal,brief,baseBrief:spec.direction,language:group?.language||spec.language,theme:entry.theme,idea:entry.idea,day:index+1,aiScope,
            distribution:spec.accountDistribution?.[accountId],
            copy:entry.copyByAccount?.[accountId],target,
            topicSettings:campaignTopics(spec.topicSettings,spec.accountDistribution?.[accountId]?.topics,entry.topics)??undefined,
            topicDefaults:campaignTopics(spec.topicSettings,[],entry.topics)??undefined,
            ...(group ? {production:group,peers:peers.map(other=>other.id),
              earlierPeers:peers.filter(other=>period.indexOf(other)<period.indexOf(group)).map(other=>other.id)} : {})}});
      }
    }
    const prepared=await deps.automation.prepareBatch(mode,batch);
    return transaction(()=>{
      confirmation?.check(); if(project(mode,source.id).revision!==source.revision)fail(409,'项目资料已有更新，请重新确认计划。');
      if(deps.aiScope(mode)!==aiScope)fail(409,'对话 AI 连接已变化，请重新确认。');
      if(draft.accounts.some(account=>account.positioning.revision!==profiles.get(mode,account.id).revision))
        fail(409,'账号运营定位已有更新，请重新查看制作分组。');
      const saved={...spec,...(productions.length?{productions}:{}),projectName:source.name,projectRevision:source.revision};
      if(prior){revision(get('content_campaign',mode,id),body.revision);deps.automation.removeUnstartedBatch(mode,id);db.prepare('UPDATE content_campaign SET revision=revision+1,spec=?,enabled=0,updated=? WHERE id=?').run(JSON.stringify(saved),now(),id);}
      else db.prepare('INSERT INTO content_campaign(id,mode,revision,spec,enabled,updated) VALUES(?,?,1,?,0,?)').run(id,mode,JSON.stringify(saved),now());
      deps.automation.installBatch(mode,prepared);
      deps.usage?.record(mode,prior?'campaignEdited':'campaignCreated',{campaignId:id,project:source},{actor:body.actor});
      const result=campaign(mode,id);confirmation?.record(result);return result;
    });
  }
  function manageCampaign(mode,body,confirmation) {
    if(!['enable','pause'].includes(body.action))fail(400,'请选择启用或暂停计划。');
    return transaction(()=>{
      confirmation?.check(); const row=get('content_campaign',mode,body.id);revision(row,body.revision);
      const state=deps.automation.campaignState(mode,row.id);
      const started=new Set(state.runs.map(run=>run.ruleId));
      if(body.action==='enable'&&state.rules.some(rule=>!started.has(rule.id)&&wallTime(rule.startsAt,rule.zone)>now()&&rule.content.aiScope!==deps.aiScope(mode)))fail(409,'AI 连接已变更，请先更新未制作期次。');
      deps.automation.controlBatch(mode,row.id,body.action);
      db.prepare('UPDATE content_campaign SET enabled=?,revision=revision+1,updated=? WHERE id=?').run(Number(body.action==='enable'),now(),row.id);
      const result=campaign(mode,row.id);confirmation?.record(result);return result;
    });
  }
  function campaignBudget(mode,id) {
    const {maxCredits,totalCredits}=JSON.parse(get('content_campaign',mode,id).spec);
    return maxCredits!=null&&totalCredits!=null?{maxCredits,totalCredits}:null;
  }
  async function previewCampaignBudget(mode,body) {
    const row=get('content_campaign',mode,body.id);
    revision(row,body.revision);
    const before=campaignBudget(mode,row.id);
    if(!before)fail(422,'该计划没有 AI 生视频积分预算。');
    const maxCredits=int(body.maxCredits,1,2_000_000_000,'单条生成积分上限');
    const totalCredits=int(body.totalCredits,maxCredits,2_000_000_000,'计划总积分上限');
    const runIds=body.runIds??[],planned=body.planned||null;
    if(!Array.isArray(runIds)||runIds.length>300||runIds.some(id=>!uuid(id))||unique(runIds).length!==runIds.length)
      fail(400,'请选择有效且互不重复的失败排期。');
    const retries=await deps.automation.previewBudgetRetries(mode,row.id,runIds,planned);
    revision(get('content_campaign',mode,row.id),row.revision);
    const issues=[];
    if(retries.items.some(item=>item.credits>maxCredits))issues.push('有制作分组的新报价超过单条上限。');
    if(retries.reserved+retries.credits>totalCredits)issues.push('已预留积分加上本次报价会超过计划总上限。');
    if(!runIds.length&&maxCredits===before.maxCredits&&totalCredits===before.totalCredits)issues.push('请调整预算或选择要重试的排期。');
    const token=issues.length?null:randomUUID();
    const preview={id:row.id,revision:row.revision,limits:{maxCredits,totalCredits},before,planned,...retries};
    if(token){
      for(const [key,value] of budgetPreviews)if(value.expires<=now())budgetPreviews.delete(key);
      if(budgetPreviews.size>=100)budgetPreviews.delete(budgetPreviews.keys().next().value);
      budgetPreviews.set(token,{mode,expires:now()+budgetPreviewMs,preview});
    }
    return {...preview,issues,token};
  }
  async function confirmCampaignBudget(mode,body,confirmation) {
    const entry=budgetPreviews.get(body.token);
    if(!entry||entry.expires<=now()||entry.mode!==mode||entry.preview.id!==body.id)fail(409,'预算预览已过期，请重新预览。');
    const {preview}=entry;
    const accounts=unique(preview.items.map(item=>item.accountId));
    for(let index=0;index<accounts.length;index+=6){
      await Promise.all(accounts.slice(index,index+6).map(id=>deps.account(mode,id)));
    }
    const saved=transaction(()=>{
      confirmation?.check();
      const row=get('content_campaign',mode,body.id);
      revision(row,preview.revision);
      if(entry.expires<=now())fail(409,'预算预览已过期，请重新预览。');
      deps.automation.applyCampaignBudget(mode,row.id,preview.limits,preview);
      const updated={...JSON.parse(row.spec),...preview.limits};
      db.prepare('UPDATE content_campaign SET spec=?,revision=revision+1,updated=? WHERE id=?')
        .run(JSON.stringify(updated),now(),row.id);
      const scope={campaignId:row.id,projectId:updated.projectId};
      if(preview.before.maxCredits!==preview.limits.maxCredits||preview.before.totalCredits!==preview.limits.totalCredits)
        deps.usage?.record(mode,'budgetAdjusted',scope,{actor:body.actor,before:preview.before,limits:preview.limits});
      for(const item of preview.items)deps.usage?.record(mode,item.recovery==='budget'?'budgetRetry':'generationRetry',{...scope,day:item.day,runId:item.id,productionId:item.groupId},
        {actor:body.actor,estimatedCredits:item.credits,previousFailure:item.reason,planned:item.publishAt});
      const result=campaign(mode,row.id);
      confirmation?.record(result);
      return result;
    });
    budgetPreviews.delete(body.token);
    return saved;
  }
  async function refreshCampaign(mode,body,confirm=false,confirmation){
    const row=get('content_campaign',mode,body.id);
    revision(row,body.revision);
    const plan=view(row),state=deps.automation.campaignState(mode,row.id);
    const selected=body.days;
    if(!Array.isArray(selected)||!selected.length||selected.some(day=>!Number.isInteger(day)||day<1||day>plan.count)||unique(selected).length!==selected.length)
      fail(400,'请选择要更新的未制作期次。');
    if(body.project!==true&&body.positioning!==true)fail(400,'请选择要应用的资料。');
    const latest=creativeProject(mode,plan.projectId);
    const started=new Set(state.runs.map(run=>run.ruleId));
    const include=new Set(selected);
    const changes=[], replacements=[], snapshots=[];
    const productions=[...(plan.productions||[])], entries=[...plan.entries];
    const refreshedAccounts=new Map();
    if(body.positioning)for(const id of plan.accountIds){
      const account=await deps.account(mode,id);
      refreshedAccounts.set(id,{id,name:account.name||id,platform:account.platform,country:account.country,
        positioning:profiles.get(mode,id),campaignGuidance:plan.accountGuidance?.[id]});
    }
    for(const day of [...include].sort((a,b)=>a-b)){
      const rules=state.rules.filter(rule=>rule.content.day===day);
      if(!rules.length||rules.some(rule=>started.has(rule.id)||wallTime(rule.startsAt,rule.zone)<=now()))fail(409,'第 '+day+' 期已开始或制作时间已过。');
      const first=rules[0].content;
      const source=body.project?latest:first.project;
      if(!source.facts)fail(422,'请补充项目的产品或服务介绍。');
      const index=day-1,entry=entries[index];
      if(body.files?.[day]&&plan.production){
        const config={...plan.production,...entry.production};
        if(config.kind!=='recording')fail(422,'只有从源视频制作的期次可以更换源视频。');
        entry.production=productionSpec({...config,fileId:body.files[day]});
      }
      let groups=productions[index]||[];
      const old=groups;
      if(plan.production){
        const targets=plan.accountIds.map(id=>refreshedAccounts.get(id)||rules.find(rule=>rule.accountId===id)?.content.target);
        if(targets.some(account=>!account?.positioning?.focus||!account.positioning.audience||!account.positioning.language))
          fail(422,'请先补齐所选账号的定位、受众和语言。');
        [groups]=plannedProductions({...plan,entries:[entry]},targets);
        if(groups.some(group=>group.kind==='existing')){
          const selection=body.assets?.[day];
          const key=group=>group.accounts.map(account=>account.id).sort().join(',');
          if(selection!==undefined&&!obj(selection))fail(400,'请检查已有成片版本选择。');
          for(const group of groups){
            const groupKey=key(group);
            const explicit=selection&&Object.hasOwn(selection,groupKey);
            const asset=explicit?selection[groupKey]:old.find(item=>key(item)===groupKey)?.asset;
            group.asset=asset?productionSpec({kind:'existing',assets:[{...asset,accountIds:group.accounts.map(item=>item.id)}]}).assets[0]:undefined;
          }
          entry.production=productionSpec({...plan.production,...entry.production,assets:groups.map(group=>group.asset||null)});
        }
      }
      let warnings=[],issue;
      try{warnings=await checkProductions(mode,source,groups,plan.video);}
      catch(error){if(confirm)throw error;issue=error.message;}
      const fields=Object.keys(projectFields).filter(key=>source[key]!==first.project[key]).map(key=>projectLabels[key]);
      if(JSON.stringify(source.recordingFileIds||[])!==JSON.stringify(first.project.recordingFileIds||[]))fields.push('源视频');
      if(JSON.stringify(source.fileIds||[])!==JSON.stringify(first.project.fileIds||[]))fields.push('参考素材');
      if(source.industryDetails!==first.project.industryDetails)fields.push('行业资料');
      const accounts=rules.filter(rule=>refreshedAccounts.has(rule.accountId)&&
        refreshedAccounts.get(rule.accountId).positioning.revision!==rule.content.target?.positioning?.revision).map(rule=>refreshedAccounts.get(rule.accountId).name);
      changes.push({day,theme:entry.theme,from:first.project.revision,to:source.revision,fields,accounts,groups,warnings,issue});
      snapshots.push({day,sourceRevision:source.revision,profiles:groups.flatMap(group=>group.accounts.map(account=>[account.id,account.positioning.revision])),groups,
        rules:rules.map(rule=>[rule.id,rule.revision])});
      const [identified]=productionIds([groups]);
      if(plan.production)productions[index]=identified;
      for(const rule of rules){
        const group=identified.find(item=>item.accounts.some(account=>account.id===rule.accountId));
        const target=group?.accounts.find(account=>account.id===rule.accountId);
        const peers=group?identified.filter(other=>other.id!==group.id&&other.accounts.some(account=>account.platform===target.platform)):[];
        replacements.push({...rule,video:group?.kind==='ai'?{...plan.video,ratio:group.format}:rule.video,
          content:{...rule.content,project:source,aiScope:deps.aiScope(mode),baseBrief:plan.direction,
            brief:[plan.direction,plan.accountGuidance?.[rule.accountId]].filter(Boolean).join('\n'),...(group?{production:group,target,language:group.language,
            peers:peers.map(peer=>peer.id),earlierPeers:peers.filter(peer=>identified.indexOf(peer)<identified.indexOf(group)).map(peer=>peer.id)}:{})}});
      }
    }
    const token=createHash('sha256').update(JSON.stringify([row.id,row.revision,snapshots])).digest('hex');
    if(!confirm)return {token,changes,ready:changes.every(change=>!change.issue)};
    if(body.token!==token)fail(409,'资料或排期已有变化，请重新预览更新范围。');
    const prepared=await deps.automation.prepareBatch(mode,replacements);
    return transaction(()=>{
      confirmation?.check();
      revision(get('content_campaign',mode,row.id),row.revision);
      if(body.project&&project(mode,plan.projectId).revision!==latest.revision)fail(409,'项目资料已有更新，请重新预览。');
      if([...refreshedAccounts.values()].some(account=>profiles.get(mode,account.id).revision!==account.positioning.revision))fail(409,'账号定位已有更新，请重新预览。');
      deps.automation.replaceFutureBatch(mode,row.id,prepared);
      const {id,revision:ignored,updated,workspaceId,...spec}=plan;
      const next={...spec,entries,...(plan.productions?{productions}:{})};
      db.prepare('UPDATE content_campaign SET spec=?,revision=revision+1,updated=? WHERE id=?').run(JSON.stringify(next),now(),id);
      deps.usage?.record(mode,'sourcesUpdated',{campaignId:id,project:latest},{actor:body.actor,days:selected,projectRevision:latest.revision});
      const result=campaign(mode,id);
      confirmation?.record(result);
      return result;
    });
  }
  async function resolveContent(mode,body) {
    const source=creativeProject(mode,body.projectId||body.content?.project?.id);
    if(!source.facts)fail(422,'请先在项目中补充产品或服务介绍，再配置动态创作。');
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
    const result=await deps.compose(mode,{project:content.project,goal:content.goal,direction:content.brief,theme:content.theme,idea:content.idea,language:content.language,account:{id:account.id,name:account.name,platform:account.platform,country:account.country,positioning:content.target?.positioning},video:{model:rule.video.model,ratio:rule.video.ratio,resolution:rule.video.resolution,duration:rule.video.duration,audio:rule.video.audio},history:history.slice(0,15).map(({prompt,title,summary,theme,accountId})=>({prompt:prompt?.slice(0,500),title,summary,theme,accountId})),scheduledAt},
      detail=>deps.usage?.record(mode,'creativeModel',content,detail));
    if(deps.aiScope(mode)!==content.aiScope)fail(409,'对话 AI 连接已有变化，请重新确认。');
    const creative={prompt:str(result?.prompt,20000,'本次视频提示词'),title:str(result?.title,100,'本次发布标题'),description:str(result?.description??'',1000,'本次发布描述',false),summary:str(result?.summary??'',500,'本次创意摘要',false)};
    if(history.some(item=>same(item.prompt)===same(creative.prompt)))fail(422,'AI 返回了重复的视频创意，请调整推广方向后再试。');
    return creative;
  }
  return {projects,project,campaigns,campaign,projectDraft,planDraft,suggest,saveProject,saveCampaign,manageCampaign,refreshCampaign,
    campaignBudget,previewCampaignBudget,confirmCampaignBudget,resolveContent,compose,profiles};
}
