import { createRecordingControls } from './recording.js';

const projectLabels={name:'项目名称',facts:'产品 / 服务资料',productVersion:'产品版本',featureStatus:'功能状态与对外表述',sellingPoints:'产品卖点',audience:'目标受众',brand:'品牌与风格',cta:'默认行动引导',constraints:'内容限制'};
const projectLengths={name:80,facts:8000,productVersion:80,featureStatus:1000,sellingPoints:4000,audience:1200,brand:1200,cta:500,constraints:2000};
const sources={ai:'AI 生视频',recording:'从录屏制作',existing:'使用已有成片'};
const planLabels={name:'计划名称',projectId:'关联项目',goal:'推广目标',direction:'创作方向',language:'发布语言',count:'内容期数',frequency:'频率',zone:'时区',startsAt:'首次生成',publishAt:'发布时间',policy:'发布方式',maxCredits:'单条积分上限',totalCredits:'计划总积分上限'};
const statusLabels={active:'已启用',paused:'未启用 / 已暂停',finished:'排期已结束',pending:'等待制作',generating:'制作中',needs_material:'待调整成片',release:'准备排期',review:'准备排期',awaiting_review:'待审核',scheduled:'已排期',publishing:'发布中',completed:'发布完成',failed:'执行失败',missed:'已错过',expired:'已过期',rejected:'未通过',canceled:'已取消',unknown:'状态待确认',queued:'等待发布',submitting:'正在提交',queued_upstream:'平台处理中'};
const zones=['Asia/Shanghai','America/New_York','America/Los_Angeles','Europe/Berlin','Europe/London','Asia/Tokyo','Asia/Jakarta','Asia/Kuala_Lumpur','Asia/Kolkata','UTC'];
export function createContentControls({document,main,context,request,notify,escape:esc,upload,formatDate,appPath,preparePublication}) {
  const dialog=document.createElement('dialog');dialog.className='automation-dialog content-dialog';dialog.setAttribute('aria-labelledby','content-dialog-title');document.body.append(dialog);
  const recordings=appPath ? createRecordingControls({document,request,upload,escape:esc,appPath,formatDate,preparePublication}) : null;
  let loadedMode='',page='',selection='',projects=[],campaigns=[],detail=null,busy=false,loadTicket=0,dialogData=null,files=[],sourceFiles=[];
  let intakeForm=null;
  const option=(value,label,current)=>`<option value="${esc(value)}"${String(value)===String(current)?' selected':''}>${esc(label)}</option>`;
  const button=(action,label,id='',primary=false)=>`<button type="button" class="button${primary?' primary':''}" data-content-action="${action}" data-id="${esc(id)}">${label}</button>`;
  const input=(name,label,value='',type='text',extra='')=>`<label>${label}<input name="${name}" type="${type}" value="${esc(value??'')}" ${extra}></label>`;
  const textarea=(name,label,value='',max=3000,required=false)=>`<label>${label}<textarea name="${name}" rows="3" maxlength="${max}"${required?' required':''}>${esc(value??'')}</textarea></label>`;
  const policy=value=>value==='auto'?'自动发布':'人工审核';
  const accountName=id=>{const a=context().accounts.find(item=>item.id===id);return a?`${a.platform} · ${a.name}${a.country?' · '+a.country:''}`:`账号 ${id}`;};
  const displayEntries=entries=>`<div class="content-entry-list">${(entries||[]).map((item,i)=>`<div class="content-entry"><span class="content-index">${i+1}</span><div><strong>${esc(item.theme)}</strong><p>${esc(item.idea)}</p></div></div>`).join('')}</div>`;
  const details=rows=>`<dl class="details automation-draft-summary">${rows.filter(([,v])=>v!=null&&v!=='').map(([label,value])=>`<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`;
  const usageLabels={campaignCreated:'创建计划',campaignEdited:'编辑计划',sourcesUpdated:'更新期次资料',recordingAnalysis:'录屏分析',
    productionRequested:'提交制作',analysisModel:'分析模型调用',creativeModel:'创意模型调用',copyModel:'文案模型调用',transcription:'本地转写',
    voiceSynthesis:'配音合成请求',render:'成片渲染',videoGeneration:'AI 生视频请求',distribution:'账号排期',publishResult:'发布结果',
    approve:'通过审核',reject:'退回审核',reopen:'重新审核',resubmit:'重新送审',replaceMedia:'更换成片',retry:'重试制作',retryDistribution:'重试分发',
    qualityReview:'成片质量审核',cancel:'取消',changeDestination:'更换发布账号'};
  function usageReport(usage,showRows=true){
    if(!usage||!Object.keys(usage.totals).length)return '<p class="field-note">暂无用量记录。</p>';
    const amounts=(values)=>Object.entries(values).map(([currency,value])=>currency+' '+value.toLocaleString(undefined,{maximumFractionDigits:6})).join('、');
    const rows=totals=>Object.entries(totals).map(([kind,item])=>[usageLabels[kind]||kind,[
      item.count+' 次',item.seconds?item.seconds.toFixed(1)+' 秒':'',item.inputTokens||item.outputTokens?`Token ${item.inputTokens} 输入 / ${item.outputTokens} 输出`:'',
      item.billedWords?item.billedWords+' 服务商计费用量':'',item.characters?item.characters+' 提交字符':'',
      item.credits?item.credits+' 报价积分':'',item.editingMinutes?item.editingMinutes+' 分钟人工':'',
      Object.keys(item.amounts).length?'金额 '+amounts(item.amounts):'',Object.keys(item.estimates).length?'估算 '+amounts(item.estimates):''
    ].filter(Boolean).join(' · ')]);
    return `<details class="project-evidence"><summary>制作、分发和用量记录</summary>
      ${details(rows(usage.totals))}
      ${Object.entries(usage.periods).filter(([period])=>Number(period)>0).map(([period,totals])=>`<details><summary>第 ${esc(period)} 期用量</summary>${details(rows(totals))}</details>`).join('')}
      ${showRows?`<details><summary>最近操作</summary>${usage.rows.filter(row=>row.actor||row.note).slice(0,20).map(row=>`<p>${esc(usageLabels[row.kind]||row.kind)} · ${esc(row.actor||'')} · ${esc(formatDate(row.at))}${row.note?` · ${esc(row.note)}`:''}</p>`).join('')||'<p class="field-note">暂无人工操作记录。</p>'}</details>`:''}
      <p class="field-note">费用估算使用部署者设置的单价。服务商未返回金额时保留原始用量。</p></details>`;
  }
  const fileChips=items=>items?.length?`<div class="content-files">${items.map(item=>`<span class="attachment-chip">${esc(item.name||item.id)}${item.type?` · ${esc(item.type)}`:''}</span>`).join('')}</div>`:'<p class="muted">未添加素材</p>';
  function productionList(periods) {
    if (!periods?.length) return '';
    return `<div class="content-entry-list">${periods.map((groups,index)=>`<div class="content-entry"><span class="content-index">${index+1}</span><div>${groups.map(group=>`<p><strong>${esc(sources[group.kind])}</strong> · ${esc(group.format)} · ${esc(group.language)} · ${esc(group.accounts.map(a=>accountName(a.id)).join('、'))}${group.accounts.length>1?'（共用成片）':''}</p>`).join('')}</div></div>`).join('')}</div>`;
  }
  function show(title,html){dialog.innerHTML=`<div class="detail-title"><h2 id="content-dialog-title">${esc(title)}</h2>${button('close','关闭')}</div>${html}<p class="form-error" data-content-error role="alert" hidden></p>`;if(!dialog.open)dialog.showModal();}
  function error(message){const field=dialog.querySelector('[data-content-error]');if(field){field.textContent=message;field.hidden=false;}else notify(message);}
  function setBusy(value){busy=value;dialog.querySelectorAll('button,input,select,textarea').forEach(el=>el.disabled=value);}
  function renderList(){
    const list=main.querySelector('#content-list'),panel=main.querySelector('#content-detail');if(!list||!panel)return;
    const rows=page==='projects'?projects:campaigns;
    list.innerHTML=rows.length?rows.map(item=>`<button class="content-list-row${selection===item.id?' selected':''}" data-content-action="select" data-id="${esc(item.id)}"><strong>${esc(item.name)}</strong><span>${page==='projects'?`${item.fileIds?.length||0} 个素材`:`${esc(item.projectName)} · ${esc(statusLabels[item.state]||item.state)}`}</span></button>`).join(''):`<p class="empty-note">${page==='projects'?'还没有项目。先添加产品资料和素材。':'还没有推广计划。根据已保存的项目制定第一份内容排期。'}</p>`;
    const current=rows.find(item=>item.id===selection);
    if(!current){panel.innerHTML='<p class="empty-note">从左侧选择记录，查看详细信息。</p>';return;}
    if(page==='projects'){
      panel.innerHTML=`<div class="detail-title"><h2>${esc(current.name)}</h2><div class="detail-actions">${current.intake?'':button('intake','导入项目资料',current.id)}${button('edit','编辑资料',current.id)}</div></div>
        <p class="field-note">新计划使用最新项目资料，已有计划保留确认时的版本。</p>
        ${current.intake?projectIntakeSummary(current):Object.entries(projectLabels).filter(([key])=>key!=='name').map(([key,label])=>`<h3 class="content-label">${label}</h3><p class="content-copy">${esc(current[key]||'暂未填写')}</p>`).join('')}
        <h3 class="content-label">参考素材</h3>${fileChips(current.files)}<h3 class="content-label">源录屏</h3>${fileChips(current.recordings)}
        <div class="detail-actions">${button('new-plan','制定推广计划',current.id,true)}${button('project-usage','查看项目用量',current.id)}</div>`;
      return;
    }
    if(!detail||detail.id!==selection){panel.innerHTML='<p class="empty-note">正在读取排期与执行记录…</p>';return;}
    const plan=detail;
    const canRefresh=plan.rules.some(rule=>rule.refreshable&&(rule.projectRevision<plan.latestProjectRevision||
      rule.positioningRevision!=null&&rule.positioningRevision!==rule.currentPositioningRevision));
    panel.innerHTML=`<div class="detail-title"><h2>${esc(plan.name)}</h2><span class="badge ${plan.enabled?'green':'gray'}">${esc(statusLabels[plan.state]||plan.state)}</span></div>
      <p class="content-copy">${esc(plan.goal)}</p>${canRefresh?'<p class="field-note">有新资料可用，可选择要更新的未制作期次。</p>':''}<div class="content-metrics"><div><small>账号排期</small><strong>${plan.executed} / ${plan.totalSlots}</strong></div><div><small>视频积分预留</small><strong>${plan.totalCredits!=null?plan.reservedCredits+' / '+plan.totalCredits:'—'}</strong></div><div><small>发布方式</small><strong>${policy(plan.policy)}</strong></div></div>
      ${details([['项目',`${plan.projectName}（资料版本 ${plan.projectRevision}）`],['创作方向',plan.direction],['目标账号',(plan.accountIds||[]).map(accountName).join('、')],['发布语言',plan.language==='auto'?'按账号国家':plan.language],['执行频率',plan.frequency==='daily'?'每天':'每周'],['生成 / 发布',`${plan.startsAt?.replace('T',' ')} / ${plan.publishAt} · ${plan.zone}`],['视频模型',context().models.find(m=>m.id===plan.video?.model)?.name||plan.video?.model],['单条上限',plan.maxCredits?`${plan.maxCredits} 积分`:null]])}
      <div class="detail-actions">${plan.enabled?button('pause','暂停计划',plan.id):plan.remaining?button('enable','启用计划',plan.id,true):''}${!plan.enabled&&!plan.executed?button('edit','编辑计划',plan.id):''}${plan.rules.some(rule=>rule.refreshable)?button('refresh-sources','更新未制作期次',plan.id):''}${button('copy','复制为下一阶段',plan.id)}</div>
      ${plan.productions?details([['已有成片版本',plan.completedProductions],['计划制作分组',plan.productionCount],['账号排期记录',plan.distributionAttempts]]):''}${usageReport(plan.usage)}
      <h3 class="content-label">内容排期 · ${plan.count} 期</h3>${displayEntries(plan.entries)}${productionList(plan.productions)}
      ${(plan.productions||[]).flat().filter(group=>group.accounts.length>1&&plan.runs.some(run=>run.productionId===group.id&&run.reviewable&&!run.replaced))
        .map(group=>button('review-group',`审核共用成片与账号排期（${group.accounts.length} 个账号）`,group.id)).join('')}
      <h3 class="content-label">账号执行进度</h3><div class="content-executions">${plan.rules.map(rule=>{const run=plan.runs.find(item=>item.ruleId===rule.id);const status=run?statusLabels[run.status]||run.status:rule.enabled?'等待执行':'未启用 / 已错过';return `<article class="content-entry"><span class="content-index">${rule.day}</span><div><strong>${esc(rule.theme)} · ${esc(accountName(run?.accountId||rule.accountId))}</strong><p>${esc(rule.startsAt.replace('T',' '))} · ${esc(status)}${run?.credits!=null?` · ${run.credits} 积分报价`:''}</p>${run?.creative?.summary?`<p>${esc(run.creative.summary)}</p>`:''}${run?.error?`<p class="form-error">${esc(run.error)}</p>`:''}${run?`<a class="text-button" href="#automation/${esc(rule.id)}/${esc(run.id)}">查看执行、审核与视频</a>`:''}</div></article>`;}).join('')}</div>`;
  }
  async function refresh(){if(!['projects','campaigns'].includes(context().page))return;const token=++loadTicket,mode=context().mode,route=page;try{
    const [p,c]=await Promise.all([request('projects',undefined,mode),request('campaigns',undefined,mode)]);if(token!==loadTicket||mode!==context().mode||route!==context().page)return;
    projects=p;campaigns=c;const rows=page==='projects'?projects:campaigns;
    if(!rows.some(x=>x.id===selection))selection=rows[0]?.id||'';
    if(page==='campaigns'&&selection){const result=await request(`campaigns/${selection}`,undefined,mode);if(token!==loadTicket||mode!==context().mode||route!==context().page)return;detail=result;}
    renderList();
  }catch(failure){const field=main.querySelector('#content-load-error');if(field&&token===loadTicket){field.textContent=failure.message;field.hidden=false;}}}
  function render(which,id){if(loadedMode!==context().mode){loadedMode=context().mode;projects=[];campaigns=[];}page=which;selection=id||'';detail=null;main.innerHTML=`<section class="page content-page"><div class="account-page-heading"><div class="page-title"><h1>${which==='projects'?'项目管理':'推广计划'}</h1><p>${which==='projects'?'维护可复用的产品资料、品牌规范和参考素材。':'选择制作方式、目标账号和发布规则，查看从制作到分发的进度。'}</p></div>${button('new',which==='projects'?'新建项目':'新建推广计划','',true)}</div><p id="content-load-error" class="page-issue" hidden></p><div class="content-layout"><section class="panel content-list-panel"><h2>${which==='projects'?'项目列表':'推广计划列表'}</h2><div id="content-list" class="content-scroll"><p class="empty-note">读取中…</p></div></section><section class="panel content-detail-panel" id="content-detail"><p class="empty-note">选择记录查看详情。</p></section></div></section>`;void refresh();}
  function paintFiles(){
    for(const [selector,items,action] of [['[data-project-files]',files,'remove-file'],['[data-source-files]',sourceFiles,'remove-source']]){
      const target=dialog.querySelector(selector);
      if(target)target.innerHTML=items.map(item=>`<div class="content-entry"><span>${esc(item.name)}</span>${button(action,'移除',item.id)}</div>`).join('')||'<p class="muted">未添加文件</p>';
    }
  }
  function editProject(project={}){
    dialogData={entity:'project',id:project.id,revision:project.revision,mode:context().mode};
    files=[...(project.files||[])];sourceFiles=[...(project.recordings||[])];
    show(project.id?'编辑项目':'新建项目',`<form class="automation-form" data-content-form="project">${input('name','项目名称',project.name,'text','required maxlength="80"')}${Object.entries(projectLabels).filter(([key])=>key!=='name').map(([key,label])=>key==='productVersion'?input(key,label,project[key],'text','maxlength="80"'):textarea(key,label,project[key],projectLengths[key],key==='facts')).join('')}
      <h3>参考素材</h3><div data-project-files></div><label>添加参考素材<input type="file" name="referenceUpload" accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime,audio/*" multiple></label>
      <h3>源录屏</h3><div data-source-files></div><label>添加源录屏<input type="file" name="recordingUpload" accept=".mp4,.mov" multiple></label>
      <div class="dialog-actions"><button type="submit" class="button primary">确认保存项目</button></div></form>`);
    paintFiles();
  }
  const statusText={found:'已找到',confirmed:'已确认',check:'待确认',missing:'缺少'};
  function evidenceMarkup(item,sources){
    const sourceName=id=>sources.find(source=>source.id===id)?.name||'此前导入的资料';
    const evidence=[...(item.evidence||[]),...(item.alternatives||[])];
    return evidence.length?`<details class="project-evidence"><summary>查看资料来源</summary>${evidence.map(entry=>`<p><strong>${esc(entry.sourceName||sourceName(entry.source))}</strong><br>${esc(entry.quote)}${entry.value?`<br>资料中的另一说法：${esc(entry.value)}`:''}</p>`).join('')}</details>`:'';
  }
  function sourceMarkup(sources){
    return sources?.length?`<div class="content-files">${sources.map(source=>`<div class="inner-card"><strong>${esc(source.title||source.name)}</strong>${source.url?`<p class="content-copy">${esc(source.url)}</p>`:''}${source.error?`<p class="form-error">${esc(source.error)}</p>`:source.limited?'<p class="field-note">本次只读取部分内容</p>':''}</div>`).join('')}</div>`:'';
  }
  function projectIntakeSummary(project){
    if(!project.intake)return '';
    const {fields,sources,industryLabel}=project.intake;
    const missing=fields.filter(item=>item.core&&item.status!=='confirmed');
    return `<section class="project-intake-summary"><div class="detail-title"><h3>整理后的项目资料</h3>${button('intake','补充资料 / 重新整理',project.id)}</div>
      ${industryLabel?`<p class="field-note">${esc(industryLabel)}</p>`:''}
      ${missing.length?`<p class="field-note">待补充：${esc(missing.map(item=>item.label).join('、'))}</p>`:'<p class="field-note">行业模板中的基础资料已补齐。</p>'}
      <div class="content-entry-list">${fields.map(item=>`<article class="inner-card"><strong>${esc(item.label)}</strong> <span class="badge ${item.status==='confirmed'?'green':'orange'}">${esc(statusText[item.status]||item.status)}</span>
        ${item.value?`<p class="content-copy">${esc(item.value)}</p>`:''}${evidenceMarkup(item,sources)}</article>`).join('')}</div>
      <h3 class="content-label">导入来源</h3>${sourceMarkup(sources)}</section>`;
  }
  async function openIntake(project={}){
    const mode=context().mode,templates=await request('projects/templates',undefined,mode);
    if(mode!==context().mode)return;
    const sources=project.intake?.sources||[];
    intakeForm={project,mode,templates,industry:project.intake?.industry||'',documents:sources.filter(item=>item.kind==='document'),
      notes:sources.filter(item=>item.kind==='notes').map(item=>item.notes||'').join('\n\n').slice(0,12000),
      urls:sources.filter(item=>item.kind==='url').map(item=>item.url).join('\n')};
    renderIntake();
  }
  function paintIntakeTemplate(){
    const form=dialog.querySelector('[data-content-form="intake"]'),target=form?.querySelector('[data-intake-template]');
    if(!target)return;
    const template=intakeForm.templates.find(item=>item.id===form.elements.industry.value);
    target.innerHTML=template?`<details><summary>查看${esc(template.label)}示例模板</summary><dl class="details">${template.fields.map(item=>`<div><dt>${esc(item.label)}${item.core?'（关键项）':''}</dt><dd>${esc(item.example)}</dd></div>`).join('')}</dl></details>`:'<p class="field-note">可以先提交资料，由系统建议适合的行业模板。</p>';
  }
  function paintIntakeDocuments(){
    const target=dialog.querySelector('[data-intake-documents]');
    if(target)target.innerHTML=intakeForm.documents.map(item=>`<div class="content-entry"><span>${esc(item.name)}</span>${button('remove-intake-doc','移除',item.fileId)}</div>`).join('');
  }
  function renderIntake(){
    const data=intakeForm;
    dialogData={entity:'intake',mode:data.mode};
    show(data.project.id?'补充项目资料':'新建项目',`<form class="automation-form" data-content-form="intake">
      <label>行业模板<select name="industry">${option('','自动推荐',data.industry)}${data.templates.map(item=>option(item.id,item.label,data.industry)).join('')}</select></label>
      <div data-intake-template></div>
      <label>上传文档<input type="file" name="intakeUpload" accept=".docx,.pdf,.md,.markdown,.txt" multiple></label><div data-intake-documents></div>
      ${textarea('urls','公开链接（每行一个）',data.urls,24000)}
      ${textarea('notes','粘贴产品资料（可选）',data.notes,12000)}
      <p class="field-note">支持 Word（.docx）、可提取文字的 PDF、Markdown 和 TXT。真实模式会使用已配置的对话 AI 整理本次资料。</p>
      <div class="dialog-actions">${button('manual-project','手动编辑资料')}<button type="submit" class="button primary">整理资料</button></div></form>`);
    paintIntakeTemplate();paintIntakeDocuments();
  }
  function reviewIntake(result){
    const {project,mode}=intakeForm;
    dialogData={entity:'intake-review',mode,result};
    const prior=new Map((project.intake?.fields||[]).map(item=>[item.key,item.value]));
    const missing=result.fields.filter(item=>item.core&&item.status==='missing'&&!project[item.key]&&!prior.get(item.key));
    const name=result.fields.find(item=>item.key==='name');
    show('核对项目资料',`<form class="automation-form" data-content-form="intake-review">
      ${input('name','项目名称',project.name||name?.value,'text','required maxlength="80"')}
      ${name?evidenceMarkup(name,result.sources):''}
      ${result.industryLabel?`<p class="field-note">行业模板 · ${esc(result.industryLabel)}</p>`:''}
      ${result.origin==='local'?'<p class="field-note">本次使用本地识别，适合带字段名称的资料和模板。</p>':''}
      ${result.warnings.map(text=>`<p class="field-note">${esc(text)}</p>`).join('')}
      ${missing.length?`<p class="field-note">待补充：${esc(missing.map(item=>item.label).join('、'))}。可以先保存项目。</p>`:''}
      <details><summary>查看本次导入的资料</summary>${sourceMarkup(result.sources)}</details>
      ${result.fields.filter(item=>item.key!=='name').map(item=>{
        const current=project[item.key]??prior.get(item.key);
        const accept=item.status==='found'&&!current;
        return `<section class="inner-card">
          <div class="detail-title"><strong>${esc(item.label)}</strong><span class="badge ${item.status==='found'?'green':'orange'}">${esc(statusText[item.status])}</span></div>
          ${current?`<p class="field-note">当前资料 · ${esc(current)}</p>`:''}
          ${textarea('value-'+item.key,'整理结果',item.value,item.max)}
          ${evidenceMarkup(item,result.sources)}
          ${item.alternatives.map((alternative,index)=>button('use-intake-value','使用来源 '+(index+2)+' 的说法',item.key+'/'+index)).join('')}
          <label class="check-field"><input type="checkbox" name="confirm-${item.key}"${accept?' checked':''}>保存此项</label>
        </section>`;
      }).join('')}
      <div class="dialog-actions">${button('back-intake','返回调整来源')}<button type="submit" class="button primary">确认保存项目</button></div></form>`);
  }
  function modelFields(form,video={}){const model=context().models.find(m=>m.id===form.elements.model.value),field=form.querySelector('[data-content-model-fields]');if(!model){field.innerHTML='';return;}
    const durations=model.durations?.length?model.durations:Array.from({length:model.max-model.min+1},(_,i)=>model.min+i);const choices=model.autoDuration?[-1,...durations]:durations;
    field.innerHTML=`<div class="fields generation-fields"><label>画幅<select name="ratio">${model.ratios.map(v=>option(v,v,video.ratio||'9:16')).join('')}</select></label><label>清晰度<select name="resolution">${model.resolutions.map(v=>option(v,v,video.resolution||'720p')).join('')}</select></label><label>时长<select name="duration">${choices.map(v=>option(v,v===-1?'自动':`${v} 秒`,video.duration??6)).join('')}</select></label></div><label class="check-field"${model.audio?'':' hidden'}><input name="audio" type="checkbox"${video.audio&&model.audio?' checked':''}>生成声音</label>`;
  }
  function entriesText(entries){return (entries||[]).map(item=>`${item.theme} | ${item.idea.replace(/[\r\n]+/g,' ')}`).join('\n');}
  function parseEntries(value){return String(value||'').split(/\r?\n/).filter(x=>x.trim()).map(line=>{const at=line.indexOf('|');return {theme:(at<0?line:line.slice(0,at)).trim(),idea:(at<0?line:line.slice(at+1)).trim()};});}
  const sourceOptions=(current,legacy=false)=>
    (legacy?option('legacy','AI 生视频 · 各账号分别制作',current):'')+
    Object.entries(sources).map(([key,label])=>option(key,label,current)).join('');
  const assetValue=asset=>asset?JSON.stringify({batchId:asset.batchId,purpose:asset.purpose,revision:asset.revision}):'';
  function selectedProject(form){return projects.find(p=>p.id===form.elements.projectId.value);}
  function sourceChoices(form,plan={}){
    const current=selectedProject(form);
    form.elements.sourceFile.innerHTML=option('','请选择源录屏',plan.production?.fileId)+
      (current?.recordings||[]).map(file=>option(file.id,file.name,plan.production?.fileId)).join('');
  }
  function updateSource(form){
    const kind=form.elements.productionKind.value;
    form.querySelectorAll('[data-source-section]').forEach(el=>{el.hidden=!el.dataset.sourceSection.split(' ').includes(kind);});
    const canUseAI=['legacy','ai'].includes(kind)||[...form.querySelectorAll('[data-period-kind]')].some(el=>el.value==='ai');
    form.querySelector('[data-ai-fields]').hidden=!canUseAI;
    for(const name of ['model','maxCredits','totalCredits'])form.elements[name].required=canUseAI;
    budget(form);
  }
  async function configureDistribution(form,plan={}){
    const value=formPlan(form);
    if(plan.entries?.length)value.entries=value.entries.map((entry,index)=>plan.entries[index]?.production?{...entry,production:plan.entries[index].production}:entry);
    if(plan.publishTimes)value.publishTimes=plan.publishTimes;
    if(plan.accountGuidance)value.accountGuidance=plan.accountGuidance;
    if(plan.accountDistribution)value.accountDistribution=plan.accountDistribution;
    if(plan.production?.formats&&value.production)value.production.formats=plan.production.formats;
    if(!value.projectId||!value.entries.length||!value.accountIds.length)throw Error('请先选择项目、账号并填写内容排期。');
    const mode=dialogData.mode;
    const [preview,batches]=await Promise.all([request('campaigns/preview',value,mode),request(`projects/${value.projectId}/recordings`,undefined,mode)]);
    const revisions=batches.flatMap(batch=>batch.clips.flatMap(clip=>clip.history.filter(version=>version.review?.status==='approved')
      .map(version=>({reference:{batchId:batch.id,purpose:clip.purpose,revision:version.revision},label:`${clip.title} · 第 ${version.revision} 版`}))));
    const start=selectedProject(form);
    dialogData.groups=preview.productions;
    dialogData.positioning=Object.fromEntries(preview.accounts.map(account=>[account.id,account.positioning.revision]));
    form.querySelector('[data-distribution]').innerHTML=`
      ${value.accountIds.map(id=>{
        const settings=value.accountDistribution?.[id];
        return `<fieldset><legend>${esc(accountName(id))}</legend>${input(`publish-${id}`,'独立发布时间',value.publishTimes?.[id]||'','time')}
          ${textarea(`guidance-${id}`,'本计划内容要求',value.accountGuidance?.[id]||'',500)}
          ${value.production?`<label>该账号画幅<select name="format-${id}">${option('','沿用计划',value.production.formats?.[id])}${['9:16','16:9'].map(format=>option(format,format,value.production.formats?.[id])).join('')}</select></label>
          ${input('topics-'+id,'该账号的话题（用空格分隔）',settings?.topics?.join(' ')||'','text','maxlength="185"')}
          <label>该账号封面<select name="cover-${id}">${option('inherit','沿用成片封面',settings?.coverMode)}${option('none','留空',settings?.coverMode)}${option('custom','自定义封面',settings?.coverMode)}</select></label>
          <label>上传 JPG 或 PNG<input name="cover-upload-${id}" type="file" accept="image/jpeg,image/png"></label><input name="cover-id-${id}" type="hidden" value="${esc(settings?.coverFileId||'')}">
          <span data-cover-label="${esc(id)}">${settings?.coverFileId?'已选封面':''}</span>`:''}</fieldset>`;
      }).join('')}
      ${value.production ? value.entries.map((entry,index)=>{
        const chosen=entry.production;
        const override=chosen?.kind||'';
        const kind=override||value.production.kind;
        const groups=preview.productions[index]||[];
        return `<fieldset><legend>第 ${index+1} 期 · ${esc(entry.theme)}</legend>
          <label>本期制作方式<select data-period-kind name="kind-${index}">${option('','沿用计划',override)}${sourceOptions(override)}</select></label>
          <label${kind==='recording'?'':' hidden'} data-period-recording>源录屏<select name="file-${index}">${option('','沿用计划',chosen?.fileId)}${(start?.recordings||[]).map(file=>option(file.id,file.name,chosen?.fileId)).join('')}</select></label>
          ${groups.map((group,g)=>`<label${kind==='existing'?'':' hidden'} data-period-existing>${esc(group.accounts.map(a=>accountName(a.id)).join('、'))}<select name="asset-${index}-${g}">${option('','选择已通过审核的成片',assetValue(group.asset))}${revisions.map(asset=>option(assetValue(asset.reference),asset.label,assetValue(group.asset))).join('')}</select></label>`).join('')}
        </fieldset>`;
      }).join(''):''}`;
    const content=form.querySelector('[data-distribution-preview]');
    content.innerHTML=productionList(preview.productions)+(preview.issues||[]).map(issue=>`<p class="form-error">${esc(issue)}</p>`).join('')+
      (preview.warnings||[]).map(note=>`<p class="field-note">${esc(note)}</p>`).join('');
    updateSource(form);
  }
  async function editPlan(plan={}){if(!projects.length){projects=await request('projects');if(!projects.length){notify('请先创建项目。');document.defaultView.location.hash='#projects';return;}}
    dialogData={entity:'campaign',id:plan.id,revision:plan.revision,mode:context().mode,groups:plan.productions||[]};
    const selected=new Set(plan.accountIds||[]);const eligible=context().accounts.filter(context().mayPublish);const selectedModel=plan.video?.model;
    show(plan.id?'编辑推广计划':'新建推广计划',`<form class="automation-form" data-content-form="campaign">${input('name','计划名称',plan.name,'text','required maxlength="80"')}<label>关联项目<select name="projectId" required>${option('','请选择项目',plan.projectId)}${projects.map(p=>option(p.id,p.name,plan.projectId)).join('')}</select></label>${textarea('goal','推广目标',plan.goal,1500,true)}${textarea('direction','创作方向与要求',plan.direction,3000,true)}${input('language','发布语言（auto 按账号国家）',plan.language||'auto','text','maxlength="120"')}
      <h3>目标账号</h3><p class="field-note">按名称、平台、国家或标签查找账号。可在社媒账号详情维护运营定位。</p><input type="search" name="accountSearch" placeholder="搜索名称 / 平台 / 国家 / 标签" aria-label="搜索目标账号"><div class="content-account-list">${(plan.accountIds||[]).filter(id=>!eligible.some(a=>a.id===id)).map(id=>`<label class="check-field content-account" data-search="${esc(id)}"><input type="checkbox" name="accountIds" value="${esc(id)}" checked>${esc(accountName(id))}（请重新核对授权）</label>`).join('')}${eligible.map(a=>`<label class="check-field content-account" data-search="${esc([a.name,a.alias,a.platform,a.country,...(a.tags||[]).map(t=>t.name)].join(' ').toLowerCase())}"><input type="checkbox" name="accountIds" value="${esc(a.id)}"${selected.has(a.id)?' checked':''}>${esc(accountName(a.id))}</label>`).join('')||'<p class="field-note">暂无已授权账号。</p>'}</div>
      <h3>内容与发布时间</h3><div class="fields schedule-fields">${input('count','内容期数',plan.count??7,'number','required min="1" max="30" step="1"')}<label>执行频率<select name="frequency">${option('daily','每天',plan.frequency)}${option('weekly','每周',plan.frequency)}</select></label><label>时区<select name="zone">${[...new Set([plan.zone||context().zone||'Asia/Shanghai',...zones])].map(z=>option(z,z,plan.zone||context().zone)).join('')}</select></label>${input('startsAt','首次生成时间',plan.startsAt,'datetime-local','required')}${input('publishAt','发布时间',plan.publishAt,'time','required')}</div>
      <p class="field-note">发布时间早于制作时刻，安排在次日。展开制作分组可为账号设置独立发布时间。</p>
      <label>制作方式<select name="productionKind">${sourceOptions(plan.production?.kind||'legacy',!plan.production)}</select></label>
      <label class="check-field" data-source-section="ai recording existing"><input name="share" type="checkbox"${plan.production?.share?' checked':''}>市场、定位、受众和语言一致时，跨平台共用成片</label>
      <label data-source-section="ai recording existing">成片画幅<select name="productionFormat">${['16:9','9:16'].map(x=>option(x,x,plan.production?.format||'9:16')).join('')}</select></label>
      <label data-source-section="recording">源录屏<select name="sourceFile"></select></label>
      <div data-ai-fields><label>视频模型<select name="model">${selectedModel&&!context().models.some(m=>m.id===selectedModel)?'<option value="" selected>原模型不可用，请重新选择</option>':''}${context().models.map(m=>option(m.id,m.name,selectedModel)).join('')}</select></label><div data-content-model-fields></div>
      <div class="fields schedule-fields">${input('maxCredits','单条生成积分上限',plan.maxCredits,'number','min="1" max="2000000000" step="1"')}${input('totalCredits','计划总积分上限',plan.totalCredits,'number','min="1" max="2000000000" step="1"')}</div></div>
      <label>发布方式<select name="policy">${option('review','人工审核',plan.policy)}${option('auto','自动发布',plan.policy)}</select></label>
      <div class="content-budget-note" data-content-budget></div><div class="detail-title"><h3>主题与创意排期</h3>${button('suggest','AI 制定排期','',true)}</div><p class="field-note">每行一期，格式为「主题 | 创意方向」。保存后单独确认启用。</p><label>内容排期<textarea name="entries" rows="8" required maxlength="50000">${esc(entriesText(plan.entries))}</textarea></label>
      ${button('distribution','查看制作分组与账号排期')}<div data-distribution></div><div data-distribution-preview></div><div class="dialog-actions"><button type="submit" class="button primary">确认保存计划</button></div></form>`);
    const form=dialog.querySelector('form');sourceChoices(form,plan);modelFields(form,plan.video);updateSource(form);
    if((plan.id||plan.entries?.length)&&plan.production)await configureDistribution(form,plan);
  }
  function budget(form){
    const n=Number(form.elements.count.value||0),accounts=form.querySelectorAll('[name="accountIds"]:checked').length,total=Number(form.elements.totalCredits.value||0);
    const target=form.querySelector('[data-content-budget]');
    if(target)target.textContent=`预计 ${n*accounts} 个账号视频排期。${form.querySelector('[data-ai-fields]').hidden?'':`AI 生视频总上限 ${total} 积分。`}AI 文案及配音按所用服务计费。`;
  }
  function formPlan(form){
    const values=new document.defaultView.FormData(form),v=Object.fromEntries(values),accountIds=values.getAll('accountIds');
    const formats=Object.fromEntries(accountIds.filter(id=>v['format-'+id]).map(id=>[id,v['format-'+id]]));
    const production=v.productionKind==='legacy'?undefined:{kind:v.productionKind,share:v.share==='on',format:v.productionFormat,fileId:v.sourceFile,formats};
    const entries=parseEntries(v.entries).map((entry,index)=>{
      if(!production)return entry;
      const kind=v[`kind-${index}`]||production.kind;
      const assets=(dialogData.groups?.[index]||[]).map((group,g)=>v[`asset-${index}-${g}`]?{...JSON.parse(v[`asset-${index}-${g}`]),accountIds:group.accounts.map(item=>item.id)}:null);
      const fileId=v[`file-${index}`]||production.fileId;
      return v[`kind-${index}`]||fileId!==production.fileId||kind==='existing'&&assets.some(Boolean)
        ? {...entry,production:{...production,kind,fileId,assets}} : entry;
    });
    const publishTimes=Object.fromEntries(accountIds.filter(id=>v[`publish-${id}`]).map(id=>[id,v[`publish-${id}`]]));
    const accountGuidance=Object.fromEntries(accountIds.filter(id=>v[`guidance-${id}`]?.trim()).map(id=>[id,v[`guidance-${id}`]]));
    const accountDistribution=Object.fromEntries(accountIds.filter(id=>production&&(v['cover-'+id]&&v['cover-'+id]!=='inherit'||v['topics-'+id]))
      .map(id=>[id,{topics:(v['topics-'+id]||'').split(/[、,，\s]+/u).filter(Boolean),coverMode:v['cover-'+id]||'inherit',coverFileId:v['cover-id-'+id]}]));
    return {name:v.name,projectId:v.projectId,goal:v.goal,direction:v.direction,language:v.language,accountIds,count:Number(v.count),frequency:v.frequency,zone:v.zone,startsAt:v.startsAt,publishAt:v.publishAt,policy:v.policy,
      ...(v.maxCredits?{maxCredits:Number(v.maxCredits)}:{}),...(v.totalCredits?{totalCredits:Number(v.totalCredits)}:{}),
      ...(v.model?{video:{model:v.model,ratio:production?.kind==='ai'?production.format:v.ratio,resolution:v.resolution,duration:Number(v.duration),audio:v.audio==='on'}}:{}),
      ...(production?{production}:{}),publishTimes,accountGuidance,accountDistribution,entries};
  }
  async function editPositioning(id){
    const mode=context().mode,profile=await request(`accounts/${id}/positioning`,undefined,mode);
    if(mode!==context().mode)return;
    dialogData={entity:'positioning',id,revision:profile.revision,mode};
    show('账号运营定位',`<form class="automation-form" data-content-form="positioning"><h3>${esc(accountName(id))}</h3>
      ${input('market','目标市场（留空沿用账号国家）',profile.market,'text','maxlength="80"')}
      ${input('focus','账号定位',profile.focus,'text','required maxlength="180"')}
      ${input('audience','受众',profile.audience,'text','required maxlength="180"')}
      ${input('language','默认语言（例如 zh-CN 或 en）',profile.language,'text','required maxlength="24"')}
      ${textarea('guidance','长期内容要求',profile.guidance,500)}
      <div class="dialog-actions"><button type="submit" class="button primary">保存定位</button></div></form>`);
  }
  function confirmManage(plan,action){dialogData={entity:'manage',id:plan.id,revision:plan.revision,action,mode:context().mode};show(action==='enable'?'确认启用推广计划':'确认暂停推广计划',`<form class="automation-form" data-content-form="manage"><h3>${esc(plan.name)}</h3><p>${action==='enable'?'启用后自动执行尚未开始的未来排期。':'暂停后不会创建新的生成任务；已提交的生成、排期和审核任务仍需在执行记录中单独管理。'}</p>${details([['剩余账号排期',plan.remaining],['已预留 / 总积分',`${plan.reservedCredits} / ${plan.totalCredits}`],['发布方式',policy(plan.policy)],['账号',plan.accountIds.map(accountName).join('、')]])}<div class="dialog-actions"><button type="submit" class="button primary">确认${action==='enable'?'启用':'暂停'}</button></div></form>`);}
  function openGroupReview(id){
    const selected=detail.runs.filter(run=>run.productionId===id&&run.reviewable&&!run.replaced);
    if(!selected.length)return;
    const {recording,generationId,theme}=selected[0];
    dialogData={entity:'group-review',id:detail.id,mode:context().mode,productionId:id,selected};
    const url=recording&&appPath?`${appPath}api/recordings/${recording.batchId}/${recording.purpose}/video?mode=${context().mode}&v=${recording.revision}`:null;
    show('审核共用成片',`<form class="automation-form"><h3>${esc(theme)}</h3>
      ${url?`<video controls playsinline preload="metadata" style="max-width:100%;max-height:45vh" src="${esc(url)}"></video>`:
      generationId?`<a href="#tasks/${esc(selected[0].publicationId)}" data-content-action="close" class="text-button">打开任务预览视频</a>`:''}
      ${selected.map(run=>`<div class="inner-card"><label class="check-field"><input name="reviewIds" value="${esc(run.id)}" type="checkbox">${esc(accountName(run.accountId))}</label>
        <p><strong>${esc(run.title)}</strong></p><p>${esc(run.description)}</p>${run.topics?.length?`<p>${esc(run.topics.map(topic=>'#'+topic).join(' '))}</p>`:''}
        ${run.coverUrl?`<img src="${esc(run.coverUrl)}" alt="该账号的封面" width="80" loading="lazy">`:''}<p>${esc(formatDate(run.publishAt,run.zone))} · ${esc(context().accounts.find(account=>account.id===run.accountId)?.authorization||'授权状态待查')}</p>
        <a href="#automation/${esc(run.ruleId)}/${esc(run.id)}" data-content-action="close" class="text-button">单独编辑、改期或退回</a></div>`).join('')}
      <div class="dialog-actions"><button type="submit" class="button primary">通过所选排期并确认发布</button></div></form>`);
  }
  function openSourceUpdate(plan){
    const project=projects.find(item=>item.id===plan.projectId);
    const days=[...new Set(plan.rules.map(rule=>rule.day))].filter(day=>plan.rules.filter(rule=>rule.day===day).every(rule=>rule.refreshable));
    dialogData={entity:'source-update',mode:context().mode,plan,days};
    show('更新未制作期次',`<form class="automation-form"><label class="check-field"><input type="checkbox" name="project" checked>使用最新项目资料</label>
      ${plan.productions?'<label class="check-field"><input type="checkbox" name="positioning" checked>使用最新账号定位</label>':''}
      ${days.map(day=>`<fieldset><legend>第 ${day} 期 · ${esc(plan.entries[day-1].theme)}</legend>
        <label class="check-field"><input name="days" value="${day}" type="checkbox">更新本期</label>
        ${plan.productions?.[day-1]?.some(group=>group.kind==='recording')?`<label>源录屏<select name="file-${day}">${option('','沿用原录屏','')}${(project?.recordings||[]).map(file=>option(file.id,file.name,'')).join('')}</select></label>`:''}
      </fieldset>`).join('')}
      <div class="dialog-actions"><button type="submit" class="button primary">预览更新范围</button></div></form>`);
  }
  async function confirmSourceUpdate(body,preview,projectId){
    const mode=context().mode,hasAssets=preview.changes.some(item=>item.groups.some(group=>group.kind==='existing'));
    const batches=hasAssets?await request('projects/'+projectId+'/recordings',undefined,mode):[];
    if(mode!==context().mode)return;
    const versions=batches.flatMap(batch=>batch.clips.flatMap(clip=>clip.history.filter(version=>version.review?.status==='approved')
      .map(version=>({value:assetValue({batchId:batch.id,purpose:clip.purpose,revision:version.revision}),label:`${clip.title} · 第 ${version.revision} 版`}))));
    dialogData={entity:'apply-source-update',mode,projectId,preview,body:{...body,token:preview.token}};
    show('确认应用新版资料',`<form class="automation-form">${preview.changes.map(item=>`<section class="inner-card">
      <strong>第 ${item.day} 期 · ${esc(item.theme)}</strong><p>项目资料第 ${item.from} 版 → 第 ${item.to} 版</p>
      ${item.fields.length?`<p>更新资料：${esc(item.fields.join('、'))}</p>`:''}
      ${item.accounts.length?`<p>更新定位：${esc(item.accounts.join('、'))}</p>`:''}
      ${(item.warnings||[]).map(note=>`<p class="field-note">${esc(note)}</p>`).join('')}
      ${item.issue?`<p class="form-error">${esc(item.issue)}</p>`:''}
      ${item.groups.filter(group=>group.kind==='existing').map(group=>{
        const ids=group.accounts.map(account=>account.id).sort();
        return `<label>${esc(ids.map(accountName).join('、'))} · 成片版本<select name="refresh-asset-${item.day}-${ids.join(',')}">
          ${option('','请选择已审核成片',assetValue(group.asset))}${versions.map(version=>option(version.value,version.label,assetValue(group.asset))).join('')}</select></label>`;
      }).join('')}
      ${productionList([item.groups])}</section>`).join('')}
      <div class="dialog-actions">${hasAssets?'<button type="submit" name="refreshAction" value="preview" class="button">重新预览成片</button>':''}
        ${preview.ready?'<button type="submit" name="refreshAction" value="confirm" class="button primary">确认更新所选期次</button>':''}</div></form>`);
  }
  function renderAgentCard(card,index,active){if(!card)return '';const entity=card.entity, label=entity==='project'?'项目':'推广计划';if(card.kind==='saved')return `<div class="inner-card automation-chat-card"><h3>${esc(card.name)}</h3><a class="text-button" href="#${entity==='project'?'projects':'campaigns'}/${esc(card.id)}">查看${label}</a></div>`;
    if(card.kind==='list')return `<div class="inner-card automation-chat-card"><h3>${label}列表</h3>${card.items.map(item=>`<div class="automation-chat-row"><a class="text-button" href="#${entity==='project'?'projects':'campaigns'}/${esc(item.id)}">${esc(item.name)}</a>${item.state?` · ${esc(statusLabels[item.state]||item.state)}`:''}${item.facts?`<p class="content-copy">${esc(item.facts)}</p>`:''}
      ${(item.runs||[]).map(run=>`<p><a class="text-button" href="#automation/${esc(run.ruleId)}/${esc(run.id)}">${esc(run.theme)} · ${esc(accountName(run.accountId))} · ${esc(statusLabels[run.status]||run.status)}</a>${run.error?`<br>${esc(run.error)}`:''}</p>`).join('')}</div>`).join('')}<a class="text-button" href="#${entity==='project'?'projects':'campaigns'}">查看全部</a></div>`;
    if(!active)return '';
    if(card.kind==='action')return `<div class="inner-card automation-chat-card"><h3>${card.action==='enable'?'启用':'暂停'}推广计划</h3><p>${esc(card.name)}</p>${details([['剩余排期',card.remaining],['总积分上限',card.totalCredits],['发布方式',policy(card.policy)],['账号',card.accountIds?.map(accountName).join('、')]])}<p class="field-note">${card.action==='enable'?'启用即授权后续自动生成；自动发布模式无需逐条发布确认。':'已开始的执行仍可在任务记录中取消。'}</p><button class="button primary" data-action="content-confirm" data-id="${index}">确认${card.action==='enable'?'启用':'暂停'}</button></div>`;
    const p=card.proposal||{};const rows=entity==='project'?Object.entries(projectLabels).map(([key,label])=>[label,p[key]]):Object.entries(planLabels).map(([key,label])=>[label,key==='projectId'?card.projectName||p[key]:key==='language'?(p[key]==='auto'?'按账号国家':p[key]):key==='frequency'?(p[key]?p[key]==='daily'?'每天':'每周':''):key==='policy'?(p[key]?policy(p[key]):''):p[key]]);
    return `<div class="inner-card automation-chat-card"><h3>${label}草稿</h3>${details(rows)}${entity==='project'?`${fileChips(card.files)}${card.recordings?.length?'<h4>源录屏</h4>'+fileChips(card.recordings):''}`:`${details([['目标账号',(card.accounts||[]).map(a=>`${a.platform||''} · ${a.name}`).join('、')],['模型',card.modelName||p.video?.model],['画幅 / 清晰度 / 时长',p.video?.model?`${p.video.ratio||'—'} · ${p.video.resolution||'—'} · ${p.video.duration===-1?'自动':p.video.duration?`${p.video.duration} 秒`:'—'}`:''],['账号排期数',card.slots],['制作数',card.productions?.length?card.productions.flat().length:card.slots]])}${displayEntries(p.entries)}${productionList(card.productions)}`}${card.missing?.length?`<p class="field-note">待补充：${esc(card.missing.join('、'))}</p>`:''}${(card.issues||[]).map(x=>`<p class="form-error">${esc(x)}</p>`).join('')}${card.ready?`<button class="button primary" data-action="content-confirm" data-id="${index}">确认保存${label}</button>`:''}</div>`;
  }
  document.addEventListener('click',async event=>{const control=event.target.closest('[data-content-action]');if(!control||busy||control.disabled)return;const {contentAction:action,id}=control.dataset;try{
    if(action==='close'){dialog.close();return;}
    if(action==='remove-file'){files=files.filter(f=>f.id!==id);paintFiles();return;}
    if(action==='remove-source'){sourceFiles=sourceFiles.filter(f=>f.id!==id);paintFiles();return;}
    if(action==='positioning'){await editPositioning(id);return;}
    if(action==='review-group'){openGroupReview(id);return;}
    if(action==='refresh-sources'){openSourceUpdate(detail);return;}
    if(action==='project-usage'){
      const mode=context().mode;
      const usage=await request('campaigns/usage?projectId='+encodeURIComponent(id),undefined,mode);
      if(mode===context().mode)show('项目用量',usageReport(usage));
      return;
    }
    if(action==='copy'){
      const {id:previousId,revision,startsAt,...plan}=detail;
      await editPlan({...plan,name:`${plan.name.slice(0,70)} · 下一阶段`,startsAt:''});return;
    }
    if(action==='distribution'){const form=dialog.querySelector('form');await configureDistribution(form);return;}
    if(action==='select'){selection=id;detail=null;loadTicket++;document.defaultView.location.hash=`#${page}/${id}`;return;}
    if(action==='new'){if(page==='projects')await openIntake();else await editPlan();return;}
    if(action==='intake'){await openIntake(projects.find(item=>item.id===id));return;}
    if(action==='manual-project'){editProject(intakeForm.project);return;}
    if(action==='remove-intake-doc'){intakeForm.documents=intakeForm.documents.filter(item=>item.fileId!==id);paintIntakeDocuments();return;}
    if(action==='use-intake-value'){
      const [key,index]=id.split('/');
      const item=dialogData.result.fields.find(field=>field.key===key);
      const form=dialog.querySelector('form');
      form.elements['value-'+key].value=item.alternatives[Number(index)].value;
      form.elements['confirm-'+key].checked=true;
      return;
    }
    if(action==='back-intake'){renderIntake();return;}
    if(action==='new-plan'){await editPlan({projectId:id});return;}
    if(action==='recording'){recordings?.open(projects.find(p=>p.id===id),context().mode);return;}
    if(action==='edit'){if(page==='projects')editProject(projects.find(p=>p.id===id));else await editPlan(detail);return;}
    if(['enable','pause'].includes(action)){const plan=detail?.id===id?detail:await request(`campaigns/${id}`);confirmManage(plan,action);return;}
    if(action==='suggest'){const form=dialog.querySelector('form'),value=formPlan(form);if(!value.projectId||!value.goal||!value.direction||!value.count){error('请先填写项目、推广目标、创作方向和期数。');return;}setBusy(true);try{const result=await request('campaigns/suggest',{projectId:value.projectId,goal:value.goal,direction:value.direction,language:value.language,count:value.count,...(value.accountIds.length?{accountIds:value.accountIds}:{})},dialogData.mode);form.elements.entries.value=entriesText(result.entries);notify('已制定内容排期，请检查并按需编辑。');}finally{setBusy(false);}return;}
  }catch(failure){error(failure.message);}});
  dialog.addEventListener('input',event=>{const form=event.target.form;if(event.target.name==='accountSearch'){const value=event.target.value.toLowerCase();form.querySelectorAll('.content-account').forEach(el=>el.classList.toggle('is-filtered',!el.dataset.search.includes(value)));}if(form?.dataset.contentForm==='campaign')budget(form);});
  dialog.addEventListener('change',async event=>{
    const field=event.target,form=field.form;
    if(field.name.startsWith('refresh-asset-')&&dialogData?.entity==='apply-source-update'){
      dialogData.assetChanged=true;
      const confirm=form.querySelector('[name="refreshAction"][value="confirm"]');
      if(confirm)confirm.disabled=true;
    }
    if(form?.dataset.contentForm==='intake'){
      if(field.name==='industry')paintIntakeTemplate();
      if(field.name==='intakeUpload'&&field.files?.length){
        const items=Array.from(field.files);
        field.value='';
        if(items.length+intakeForm.documents.length>10){error('每次最多添加 10 份文档。');return;}
        setBusy(true);
        try{for(const item of items){const file=await upload(item,'document');intakeForm.documents.push({kind:'document',fileId:file.id,name:file.name});}}
        catch(failure){error(failure.message);}
        finally{paintIntakeDocuments();setBusy(false);}
      }
      return;
    }
    if(form?.dataset.contentForm==='intake-review'&&field.name.startsWith('value-')){
      form.elements['confirm-'+field.name.slice(6)].checked=true;
    }
    if(form?.dataset.contentForm==='campaign'){
      if(field.name.startsWith('cover-upload-')&&field.files?.[0]){
        const id=field.name.slice('cover-upload-'.length),file=field.files[0];
        field.value='';
        if(file.size>10*1024*1024){error('封面最多 10 MB。');return;}
        setBusy(true);
        try{
          const result=await upload(file);
          form.elements['cover-id-'+id].value=result.id;form.elements['cover-'+id].value='custom';
          form.querySelector('[data-cover-label="'+id+'"]').textContent=result.name;
        }catch(failure){error(failure.message);}finally{setBusy(false);}
        return;
      }
      if(field.name==='model')modelFields(form);
      if(field.name==='projectId')sourceChoices(form);
      if(['projectId','accountIds','productionKind','share','language','entries'].includes(field.name)){
        form.querySelector('[data-distribution]').replaceChildren();
        form.querySelector('[data-distribution-preview]').replaceChildren();
        dialogData.groups=[];
        delete dialogData.positioning;
      }
      if(field.hasAttribute('data-period-kind')){
        const kind=field.value||form.elements.productionKind.value,box=field.closest('fieldset');
        box.querySelector('[data-period-recording]').hidden=kind!=='recording';
        box.querySelectorAll('[data-period-existing]').forEach(el=>el.hidden=kind!=='existing');
      }
      updateSource(form);
    }
    if(!['referenceUpload','recordingUpload'].includes(field.name)||!field.files?.length)return;
    const incoming=Array.from(field.files),target=field.name==='recordingUpload'?sourceFiles:files;
    field.value='';
    if(target.length+incoming.length>9){error('每类素材最多添加 9 个文件。');return;}
    setBusy(true);
    try{for(const file of incoming)target.push(await upload(file));paintFiles();}
    catch(failure){error(failure.message);}finally{setBusy(false);}
  });
  dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  dialog.addEventListener('submit',async event=>{event.preventDefault();if(busy||!dialogData||dialogData.mode!==context().mode)return;const data=dialogData,form=event.target;let route,body;
    if(data.entity==='intake'){
      const fields=Object.fromEntries(new document.defaultView.FormData(form));
      Object.assign(intakeForm,fields);
      const urls=[...new Set(fields.urls.split(/\r?\n/).map(url=>url.trim()).filter(Boolean))];
      const sources=[...(fields.notes.trim()?[{kind:'notes',notes:fields.notes}]:[]),...intakeForm.documents,...urls.map(url=>({kind:'url',url}))];
      if(!sources.length||sources.length>12){error('请添加 1～12 份文档、链接或粘贴文字。');return;}
      const {id,revision}=intakeForm.project;
      setBusy(true);
      const submit=form.querySelector('button[type="submit"]');
      submit.textContent='正在整理资料…';
      try{reviewIntake(await request('projects/analyze',{id,revision,sources,industry:fields.industry},data.mode));}
      catch(failure){error(failure.message);}
      finally{submit.textContent='整理资料';setBusy(false);}
      return;
    }
    if(data.entity==='group-review'){
      const chosen=new document.defaultView.FormData(form).getAll('reviewIds');
      if(!chosen.length){error('请先勾选要通过的排期。');return;}
      const items=data.selected.filter(run=>chosen.includes(run.id)).map(run=>({id:run.id,publicationId:run.publicationId}));
      setBusy(true);
      try{await request('campaigns/approve-group',{id:data.id,productionId:data.productionId,items},data.mode);dialog.close();await refresh();notify('所选账号排期已通过审核。');}
      catch(failure){error(failure.message);}finally{setBusy(false);}
      return;
    }
    if(data.entity==='source-update'||data.entity==='apply-source-update'){
      setBusy(true);
      try{
        if(data.entity==='source-update'){
          setBusy(false);
          const values=new document.defaultView.FormData(form);
          const days=values.getAll('days').map(Number);
          const body={id:data.plan.id,revision:data.plan.revision,days,project:values.has('project'),positioning:values.has('positioning'),
            files:Object.fromEntries(days.filter(day=>values.get('file-'+day)).map(day=>[day,values.get('file-'+day)]))};
          setBusy(true);
          await confirmSourceUpdate(body,await request('campaigns/refresh-preview',body,data.mode),data.plan.projectId);
        }else if(event.submitter?.value==='preview'){
          setBusy(false);
          const values=new document.defaultView.FormData(form),assets={};
          for(const item of data.preview.changes){
            assets[item.day]={};
            for(const group of item.groups.filter(value=>value.kind==='existing')){
              const ids=group.accounts.map(account=>account.id).sort().join(',');
              const value=values.get('refresh-asset-'+item.day+'-'+ids);
              assets[item.day][ids]=value?JSON.parse(value):null;
            }
          }
          setBusy(true);
          const body={...data.body,assets};
          await confirmSourceUpdate(body,await request('campaigns/refresh-preview',body,data.mode),data.projectId);
        }else{
          if(data.assetChanged){error('请先重新预览成片选择。');return;}
          await request('campaigns/refresh',data.body,data.mode);dialog.close();await refresh();notify('所选期次已更新。');
        }
      }catch(failure){error(failure.message);}finally{setBusy(false);}
      return;
    }
    if(data.entity==='positioning'){
      const fields=Object.fromEntries(new document.defaultView.FormData(form));
      setBusy(true);
      try{await request(`accounts/${data.id}/positioning`,{...fields,revision:data.revision},data.mode);dialog.close();notify('已保存运营定位。');}
      catch(failure){error(failure.message);}finally{setBusy(false);}
      return;
    }
    if(data.entity==='intake-review'){
      const formFields=new document.defaultView.FormData(form);
      const name=formFields.get('name').trim();
      const confirmedFields={name};
      for(const item of data.result.fields)if(item.key!=='name'&&formFields.has('confirm-'+item.key))confirmedFields[item.key]=formFields.get('value-'+item.key);
      const {id,revision}=intakeForm.project;
      route='projects/save';
      body={id,revision,intakeId:data.result.id,confirmedFields};
    }
    else if(data.entity==='project'){route='projects/save';body={...Object.fromEntries(new document.defaultView.FormData(form)),fileIds:files.map(f=>f.id),recordingFileIds:sourceFiles.map(f=>f.id),id:data.id,revision:data.revision};delete body.referenceUpload;delete body.recordingUpload;}
    else if(data.entity==='campaign'){route='campaigns/save';body={...formPlan(form),id:data.id,revision:data.revision,expectedProjectRevision:projects.find(p=>p.id===form.elements.projectId.value)?.revision,expectedPositioning:data.positioning};}
    else{route='campaigns/manage';body={id:data.id,revision:data.revision,action:data.action};}
    setBusy(true);try{const saved=await request(route,body,data.mode);dialog.close();notify(data.entity==='campaign'?'推广计划已保存，请单独确认启用。':'已保存。');const destination=['project','intake-review'].includes(data.entity)?'projects':'campaigns';selection=saved.id;if(context().page!==destination||document.defaultView.location.hash!==`#${destination}/${saved.id}`)document.defaultView.location.hash=`#${destination}/${saved.id}`;else await refresh();}catch(failure){error(failure.message);}finally{setBusy(false);}
  });
  async function openRecording(projectId, batchId) {
    const mode = context().mode;
    const project = await request(`projects/${projectId}`, undefined, mode);
    if (mode === context().mode) return recordings?.open(project, mode, batchId);
  }
  async function renderCreation(){
    const mode=context().mode,token=++loadTicket;
    main.innerHTML='<section class="page content-page"><div class="page-title"><h1>内容制作</h1><p>从项目录屏制作短视频，查看原片选段、成片和历史版本。</p></div><section class="panel content-detail-panel" data-creation-projects><p class="loading">正在读取项目…</p></section></section>';
    const panel=main.querySelector('[data-creation-projects]');
    try{
      const result=await request('projects',undefined,mode);
      if(token!==loadTicket||mode!==context().mode||context().page!=='creation')return;
      projects=result;
      panel.innerHTML=projects.length?projects.map(p=>`<article class="content-entry"><div><strong>${esc(p.name)}</strong><p>${p.recordings?.length||0} 段项目录屏</p></div>${button('recording','打开录屏成片',p.id)}</article>`).join('')
        :'<p class="empty-note">创建项目后即可开始制作。</p><a class="button" href="#projects">打开项目管理</a>';
    }catch(error){if(panel.isConnected)panel.textContent=error.message;}
  }
  return {render,renderCreation,refresh,renderAgentCard,openRecording,isBusy:()=>busy||recordings?.isBusy(),close:()=>{if(dialog.open)dialog.close();recordings?.close();}};
}
