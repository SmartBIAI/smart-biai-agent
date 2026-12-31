import { createRecordingControls } from './recording.js';
import { splitTopics, topicText } from './publication-copy.js';

const projectLabels={name:'项目名称',facts:'产品 / 服务资料',productVersion:'产品版本',featureStatus:'功能状态与对外表述',sellingPoints:'产品卖点',audience:'目标受众',brand:'品牌与风格',cta:'默认行动引导',constraints:'内容限制'};
const projectLengths={name:80,facts:8000,productVersion:80,featureStatus:1000,sellingPoints:4000,audience:1200,brand:1200,cta:500,constraints:2000};
const sources={ai:'AI 生视频',recording:'从源视频制作',existing:'使用已审核成片'};
const planLabels={name:'计划名称',projectId:'关联项目',goal:'推广目标',direction:'创作方向',language:'发布语言',count:'内容期数',frequency:'频率',zone:'时区',startsAt:'首次生成',publishAt:'发布时间',policy:'发布方式',maxCredits:'单条积分上限',totalCredits:'计划总积分上限'};
const statusLabels={active:'已启用',paused:'未启用 / 已暂停',finished:'排期已结束',pending:'等待制作',generating:'制作中',needs_material:'待调整成片',release:'准备排期',review:'准备排期',awaiting_review:'待审核',scheduled:'已排期',publishing:'发布中',completed:'发布完成',failed:'执行失败',missed:'已错过',expired:'已过期',rejected:'未通过',canceled:'已取消',unknown:'状态待确认',queued:'等待发布',submitting:'正在提交',queued_upstream:'平台处理中'};
const zones=['Asia/Shanghai','America/New_York','America/Los_Angeles','Europe/Berlin','Europe/London','Asia/Tokyo','Asia/Jakarta','Asia/Kuala_Lumpur','Asia/Kolkata','UTC'];
const topicModes={auto:'固定标签 + AI 推荐',fixed:'仅固定标签',off:'不追加标签',legacy:'沿用原话题设置'};
const budgetReasons={'single-budget':'超过单条积分上限','plan-budget':'超过计划总积分上限','wallet-budget':'视频服务余额或额度不足','retry-quote':'报价高于上次确认'};
const materialTypes={jpg:'image',jpeg:'image',png:'image',webp:'image',avif:'image',mp4:'video',mov:'video',mp3:'audio',wav:'audio'};
const projectImageFormats='.jpg,.jpeg,.png,.webp,.avif';
const materialLabels={image:'图片',video:'视频',audio:'音频',file:'文件'};
export function createContentControls({document,main,context,request,notify,escape:esc,upload,formatDate,appPath,icon=()=>'',resolveFileUrl,preparePublication}) {
  const dialog=document.createElement('dialog');dialog.className='automation-dialog content-dialog';dialog.setAttribute('aria-labelledby','content-dialog-title');document.body.append(dialog);
  const assetDialog=document.createElement('dialog');
  assetDialog.className='automation-dialog project-workflow project-asset-preview';
  assetDialog.setAttribute('aria-labelledby','project-asset-title');
  document.body.append(assetDialog);
  const recordings=appPath ? createRecordingControls({document,request,upload,escape:esc,appPath,formatDate,preparePublication}) : null;
  const staticExperience=document.documentElement.dataset.publicDemo==='true';
  let loadedMode='',page='',selection='',projects=[],campaigns=[],detail=null,busy=false,loadTicket=0,dialogData=null,files=[],sourceFiles=[];
  let campaignTab='schedule',campaignDay=0,campaignQuery='',campaignFilter='',campaignScroll=0,campaignMedia=[];
  let creationProject='',creationMode='',creationQuery='';
  let intakeForm=null,projectTab='info',projectQuery='',listScroll=0,opener,assetOpener;
  dialog.addEventListener('close',()=>{if(opener?.isConnected)opener.focus();});
  assetDialog.addEventListener('close',()=>{
    if(assetDialog.open)return;
    const player=assetDialog.querySelector('video,audio');
    if(player&&!player.paused)player.pause();
    assetDialog.replaceChildren();
    if(assetOpener?.isConnected)assetOpener.focus();
    assetOpener=null;
  });
  const option=(value,label,current)=>`<option value="${esc(value)}"${String(value)===String(current)?' selected':''}>${esc(label)}</option>`;
  const button=(action,label,id='',primary=false)=>`<button type="button" class="button${primary?' primary':''}" data-content-action="${action}" data-id="${esc(id)}">${label}</button>`;
  const input=(name,label,value='',type='text',extra='')=>`<label>${label}<input name="${name}" type="${type}" value="${esc(value??'')}" ${extra}></label>`;
  const textarea=(name,label,value='',max=3000,required=false)=>`<label>${label}<textarea name="${name}" rows="3" maxlength="${max}"${required?' required':''}>${esc(value??'')}</textarea></label>`;
  const policy=value=>value==='auto'?'自动发布':'人工审核';
  const accountName=id=>{const a=context().accounts.find(item=>item.id===id);return a?`${a.platform} · ${a.name}${a.country?' · '+a.country:''}`:`账号 ${id}`;};
  const details=rows=>`<dl class="details automation-draft-summary">${rows.filter(([,v])=>v!=null&&v!=='').map(([label,value])=>`<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`;
  const usageLabels={campaignCreated:'创建计划',campaignEdited:'编辑计划',sourcesUpdated:'更新期次资料',recordingAnalysis:'原片分析',
    productionRequested:'提交制作',analysisModel:'分析模型调用',creativeModel:'创意模型调用',copyModel:'文案模型调用',transcription:'本地转写',
    voiceSynthesis:'配音合成请求',render:'成片渲染',videoGeneration:'AI 生视频请求',distribution:'账号排期',publishResult:'发布结果',
    approve:'通过审核',reject:'退回审核',reopen:'重新审核',resubmit:'重新送审',replaceMedia:'更换成片',retry:'重试制作',retryDistribution:'重试分发',
    qualityReview:'成片质量审核',cancel:'取消',changeDestination:'更换发布账号',budgetAdjusted:'调整积分预算',budgetRetry:'按新预算重试',generationRetry:'重新制作'};
  function usageMeasures(item){
    const amounts=(values)=>Object.entries(values).map(([currency,value])=>currency+' '+value.toLocaleString(undefined,{maximumFractionDigits:6})).join('、');
    return [
      item.seconds?item.seconds.toFixed(1)+' 秒':'',item.inputTokens||item.outputTokens?`Token ${item.inputTokens} 输入 / ${item.outputTokens} 输出`:'',
      item.billedWords?item.billedWords+' 服务商计费用量':'',item.characters?item.characters+' 提交字符':'',
      item.credits?item.credits+' 报价积分':'',item.editingMinutes?item.editingMinutes+' 分钟人工':'',
      Object.keys(item.amounts).length?'金额 '+amounts(item.amounts):'',Object.keys(item.estimates).length?'估算 '+amounts(item.estimates):''
    ].filter(Boolean);
  }
  const usageNote='<p class="field-note">费用估算使用部署者设置的单价。服务商未返回金额时保留原始用量。</p>';
  function usageReport(usage){
    if(!usage||!Object.keys(usage.totals).length)return '<p class="field-note">暂无用量记录。</p>';
    const rows=totals=>Object.entries(totals).map(([kind,item])=>[usageLabels[kind]||kind,[item.count+' 次',...usageMeasures(item)].join(' · ')]);
    return `<details class="project-evidence"><summary>制作、分发和用量记录</summary>
      ${details(rows(usage.totals))}
      ${Object.entries(usage.periods).filter(([period])=>Number(period)>0).map(([period,totals])=>`<details><summary>第 ${esc(period)} 期用量</summary>${details(rows(totals))}</details>`).join('')}
      ${usageNote}</details>`;
  }
  const fileChips=items=>items?.length?`<div class="content-files">${items.map(item=>`<span class="attachment-chip">${esc(item.name||item.id)}${item.type?` · ${esc(item.type)}`:''}</span>`).join('')}</div>`:'<p class="muted">未添加素材</p>';
  function productionList(periods) {
    if (!periods?.length) return '';
    return `<div class="content-entry-list">${periods.map((groups,index)=>`<div class="content-entry"><span class="content-index">${index+1}</span><div>${groups.map(group=>`<p><strong>${esc(sources[group.kind])}</strong> · ${esc(group.format)} · ${esc(group.language)} · ${esc(group.accounts.map(a=>accountName(a.id)).join('、'))}${group.accounts.length>1?'（共用成片）':''}</p>`).join('')}</div></div>`).join('')}</div>`;
  }
  function show(title,html,layout){
    clearError();
    dialog.classList.toggle('project-workflow',Boolean(layout));
    dialog.classList.toggle('campaign-workflow',layout?.wide===true);
    dialog.classList.toggle('workflow-compact',layout?.compact===true);
    dialog.classList.toggle('project-usage-dialog',layout?.projectUsage===true);
    dialog.innerHTML=layout?`<header class="workflow-head"><div><h2 id="content-dialog-title" tabindex="-1">${title}</h2>${layout.subtitle?`<p>${esc(layout.subtitle)}</p>`:''}</div>
      <button type="button" class="button workflow-close" aria-label="关闭" data-content-action="close">×</button></header>${html}`:
      `<div class="detail-title"><h2 id="content-dialog-title">${title}</h2>${button('close','关闭')}</div>${html}${dialogError}`;
    if(!dialog.open){opener=document.activeElement;dialog.showModal();}
    if(layout)dialog.querySelector('h2').focus();
  }
  const dialogError='<p class="form-error workflow-error" data-content-error role="alert" hidden></p>';
  function error(message){const field=dialog.open&&dialog.querySelector('[data-content-error]');if(field){field.textContent=message;field.hidden=false;}else notify(message);}
  function clearError(){const field=dialog.querySelector('[data-content-error]');if(field)field.hidden=true;}
  function setBusy(value){
    busy=value;
    dialog.setAttribute('aria-busy',String(value));
    if(value)dialog.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)').forEach(el=>{el.dataset.workflowBusy='';el.disabled=true;});
    else dialog.querySelectorAll('[data-workflow-busy]').forEach(el=>{delete el.dataset.workflowBusy;el.disabled=false;});
  }
  function steps(labels,active){
    return `<ol class="workflow-steps" aria-label="操作步骤">${labels.map((label,index)=>`<li${index===active?' aria-current="step"':''} class="${index<active?'is-done':''}"><span aria-hidden="true">${index<active?'✓':index+1}</span>${label}</li>`).join('')}</ol>`;
  }
  const intakeSteps=['导入资料','核对并保存'],reworkSteps=['确认来源','核对并保存'],planSteps=['目标与账号','内容与排期','核对并保存'];
  const subtitle=p=>p.id?p.name+' · 资料第 '+p.revision+' 版':'';
  const footer=(back,actions)=>`<footer class="workflow-footer">${back}<div>${actions}</div></footer>`;
  const submitButton=label=>`<button type="submit" class="button primary">${label}</button>`;
  function materialInfo(item){
    const name=item.name||'未命名文件';
    const extension=name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase()||'';
    const type=materialTypes[extension]||'file';
    const label=[extension.toUpperCase(),materialLabels[type]].filter(Boolean).join(' ');
    return {name,type,label};
  }
  function materialUrl(item,preview=false){
    if(resolveFileUrl)return resolveFileUrl(item,preview);
    return appPath?`${appPath}api/files/${encodeURIComponent(item.id)}${preview?'/preview':''}`:'';
  }
  function materialList(items,group,removeAction){
    if(!items?.length)return `<p class="project-material-empty">${group==='recording'?'暂未添加源视频。':'暂未添加参考素材。'}</p>`;
    return `<ul class="project-material-list">${items.map(item=>{
      const {name,type,label}=materialInfo(item);
      const image=type==='image'&&materialUrl(item,true);
      return `<li class="project-material">
        <button type="button" class="project-material-open" data-content-action="preview-project-asset" data-group="${group}" data-id="${esc(item.id)}" aria-label="预览 ${esc(name)}">
          <span class="project-material-thumb" data-media-type="${type}" aria-hidden="true">${icon(type,20)}
            ${image?`<img src="${esc(image)}" alt="" loading="lazy" decoding="async" data-material-thumbnail>`:''}</span>
          <span class="project-material-name"><strong title="${esc(name)}">${esc(name)}</strong><small>${esc(label)}</small></span>
          ${icon('chevron',14)}
        </button>
        ${removeAction?`<button type="button" class="button project-material-remove" data-content-action="${removeAction}" data-id="${esc(item.id)}" aria-label="移除 ${esc(name)}">移除</button>`:''}
      </li>`;
    }).join('')}</ul>`;
  }
  function openMaterial(item,control){
    if(!item||assetDialog.open)return;
    const {name,type,label}=materialInfo(item),source=materialUrl(item,true),download=materialUrl(item);
    const kind=['image','video','audio'].includes(type)&&source?type:null;
    const player=kind==='image'?'<img data-asset-media>':kind?`<${kind} data-asset-media controls preload="metadata"${kind==='video'?' playsinline':''}></${kind}>`:'';
    assetOpener=control;
    const fallback=source?'此文件类型支持下载后查看。':'当前页面没有可预览的文件。';
    assetDialog.innerHTML=`<header class="workflow-head"><div><h2 id="project-asset-title">${esc(name)}</h2><p>${esc(label)}</p></div>
      <form method="dialog"><button type="submit" class="button workflow-close" aria-label="关闭预览" autofocus>×</button></form></header>
      <div class="workflow-body project-asset-body">${player}
        <div class="project-asset-fallback" data-asset-fallback${player?' hidden':''}>${icon(type,32)}<p role="status">${fallback}</p></div></div>
      ${download?`<footer class="workflow-footer project-asset-footer"><a class="button" href="${esc(download)}" download="${esc(name)}">下载原文件</a></footer>`:''}`;
    const media=assetDialog.querySelector('[data-asset-media]');
    if(media){
      if(kind==='image')media.alt=name;
      else media.setAttribute('aria-label',name);
      media.addEventListener('error',()=>{
        if(!media.isConnected)return;
        media.hidden=true;
        const message=assetDialog.querySelector('[data-asset-fallback]');
        message.hidden=false;
        message.querySelector('p').textContent=download?'浏览器暂时无法预览此文件。可以下载原文件查看。':'浏览器暂时无法预览此文件。';
      });
      media.src=source;
    }
    assetDialog.showModal();
  }
  for(const surface of [main,dialog]){
    surface.addEventListener('error',event=>{
      if(event.target.matches?.('[data-material-thumbnail]'))event.target.hidden=true;
    },true);
  }
  const uploadField=(name,label,accept,description='')=>`<label class="workflow-upload">${label}<input name="${name}" type="file" accept="${accept}" multiple${description?' aria-describedby="'+description+'"':''}></label>`;
  function projectMissing(project){
    if(project.intake)return project.intake.fields.filter(item=>item.core&&item.status!=='confirmed').map(item=>item.label);
    return [['facts','产品介绍'],['audience','目标用户'],['sellingPoints','关键卖点'],['cta','行动引导']].filter(([key])=>!project[key]).map(([,label])=>label);
  }
  function renderProjectRows(){
    const list=main.querySelector('#content-list');
    const matches=projects.filter(project=>project.name.toLowerCase().includes(projectQuery.trim().toLowerCase()));
    list.innerHTML=matches.length?matches.map(project=>`<button type="button" class="content-list-row${selection===project.id?' selected':''}" data-content-action="select" data-id="${esc(project.id)}" aria-pressed="${selection===project.id}">
      <span class="project-initial" aria-hidden="true">${esc(Array.from(project.name)[0]||'项')}</span><span><strong>${esc(project.name)}</strong><small>${esc(project.intake?.industryLabel||'项目资料')} · 第 ${esc(project.revision)} 版</small></span><span aria-hidden="true">›</span></button>`).join('')
      :`<p class="empty-note">${projects.length?'没有找到匹配的项目。':'还没有项目。先添加产品资料和素材。'}</p>`;
  }
  function renderProjectDetail(panel,project){
    const tabs=[['info','项目资料'],['sources','来源与素材'],['plans','推广计划']];
    const linked=campaigns.filter(plan=>plan.projectId===project.id);
    panel.innerHTML=`<header class="project-record-head">
      ${button('project-list','‹ 项目列表')}
      <div class="project-record-title"><span class="project-initial" aria-hidden="true">${esc(Array.from(project.name)[0]||'项')}</span><div>
      <h2 tabindex="-1">${esc(project.name)}</h2><p>${esc(project.intake?.industryLabel||'项目资料')} · 第 ${esc(project.revision)} 版${project.updated&&formatDate?' · '+esc(formatDate(project.updated))+' 更新':''}</p></div></div>
      <div class="detail-actions">${button('edit','编辑资料',project.id)}${button('new-plan','制定推广计划',project.id,true)}</div></header>
      <div class="project-tabs" role="tablist" aria-label="项目详情">${tabs.map(([id,label])=>
        `<button type="button" role="tab" id="project-tab-${id}" aria-selected="${projectTab===id}" tabindex="${projectTab===id?0:-1}" aria-controls="project-tab-panel" data-content-action="project-tab" data-id="${id}">${label}</button>`).join('')}</div>
      <section id="project-tab-panel" class="project-record-body" role="tabpanel" aria-labelledby="project-tab-${projectTab}">
        ${projectTab==='info'?projectIntakeSummary(project):projectTab==='sources'?`<div class="project-sources-body">
          <section class="project-source-section"><div class="detail-title"><h3>导入来源</h3>${button('intake','补充资料',project.id)}</div>
            ${sourceMarkup(project.intake?.sources,true)||'<p class="project-material-empty">还没有导入来源。</p>'}</section>
          <div class="detail-title"><h3>参考素材与源视频</h3>${button('edit','编辑资料',project.id)}</div>
          <div class="project-material-grid">
            <section class="project-source-section"><h4>参考素材</h4>${materialList(project.files,'reference')}</section>
            <section class="project-source-section"><h4>源视频</h4>${materialList(project.recordings,'recording')}</section>
          </div></div>`:
          `<div class="detail-title"><h3>关联计划</h3>${button('project-usage','查看项目用量',project.id)}</div>
          ${linked.length?linked.map(plan=>`<a class="project-linked-plan" href="#campaigns/${esc(plan.id)}"><strong>${esc(plan.name)}</strong><small>${esc(statusLabels[plan.state]||plan.state)}${plan.projectRevision?' · 使用资料第 '+esc(plan.projectRevision)+' 版':''}</small></a>`).join(''):'<p class="muted">这个项目还没有推广计划。</p>'}
          <p class="field-note">新计划使用最新资料。已保存的计划可选择更新尚未制作的期次。</p>`}
      </section>`;
  }
  function renderList(){
    const list=main.querySelector('#content-list'),panel=main.querySelector('#content-detail');if(!list||!panel)return;
    if(page==='projects'){
      renderProjectRows();
      const project=projects.find(item=>item.id===selection);
      panel.hidden=!project;
      if(project)renderProjectDetail(panel,project);
      return;
    }
    renderCampaignRows(list);
    if(!detail||detail.id!==selection){panel.innerHTML=`<p class="empty-note">${selection?'正在读取排期与执行记录…':'从计划列表选择一项，查看排期和执行进度。'}</p>`;return;}
    renderCampaignDetail(panel,detail);
  }
  function renderCampaignRows(list=main.querySelector('#content-list')){
    const query=campaignQuery.trim().toLowerCase();
    const matches=campaigns.filter(plan=>(!campaignFilter||campaignFilter===plan.state)&&
      [plan.name,plan.projectName].some(value=>String(value||'').toLowerCase().includes(query)));
    list.innerHTML=matches.length?matches.map(plan=>`<button type="button" class="content-list-row${selection===plan.id?' selected':''}"
      data-content-action="select" data-id="${esc(plan.id)}" aria-pressed="${selection===plan.id}">
      <strong>${esc(plan.name)}</strong><span>${esc(plan.projectName)} · ${esc(statusLabels[plan.state]||plan.state)}</span></button>`).join('')
      :`<p class="empty-note">${campaigns.length?'没有找到匹配的计划。':'还没有推广计划，可以根据项目资料制定第一份排期。'}</p>`;
  }
  function refreshableDays(plan){
    return [...new Set(plan.rules.map(rule=>rule.day))].filter(day=>plan.rules.filter(rule=>rule.day===day).every(rule=>rule.refreshable));
  }
  function campaignStatus(value){
    const tone={active:'green',completed:'green',awaiting_review:'orange',failed:'red',missed:'red',expired:'red',rejected:'red'}[value]||'gray';
    return `<span class="badge ${tone}">${esc(statusLabels[value]||value)}</span>`;
  }
  function plannedTime(rule){
    if(!rule.startsAt||!rule.publishAt)return '';
    const date=new Date(rule.startsAt.slice(0,10)+'T00:00Z');
    if(!Number.isFinite(date.getTime()))return '';
    if(rule.publishAt<=rule.startsAt.slice(11))date.setUTCDate(date.getUTCDate()+1);
    return date.toISOString().slice(0,10)+' '+rule.publishAt;
  }
  function campaignSource(plan,group,run){
    const project=projects.find(item=>item.id===plan.projectId);
    if(run?.replaced)return '已更换成片';
    if(group?.kind==='recording')return project?.recordings?.find(file=>file.id===group.fileId)?.name||'项目源视频';
    if(group?.kind==='existing'){
      if(!group.asset)return '成片版本待确认';
      const clip=campaignMedia.find(batch=>batch.id===group.asset.batchId)?.clips.find(item=>item.purpose===group.asset.purpose);
      const version=clip?.history?.find(item=>item.revision===group.asset.revision);
      return [version?.title||clip?.title||'已审核成片','第 '+group.asset.revision+' 版'].join(' · ');
    }
    return context().models.find(model=>model.id===plan.video?.model)?.name||plan.video?.model||'AI 生视频';
  }
  function campaignPeriods(plan,days){
    const runByRule=new Map(plan.runs.map(run=>[run.ruleId,run]));
    const updateDays=refreshableDays(plan);
    return plan.entries.map((entry,index)=>{
      const day=index+1;
      if(days&&days!==day)return '';
      const slots=plan.rules.filter(rule=>rule.day===day).map(rule=>({rule,run:runByRule.get(rule.id)}));
      const waiting=slots.filter(({run})=>run?.reviewable).length;
      const recoverable=slots.filter(({run})=>run?.recoverGeneration).length;
      const state=waiting?'awaiting_review':slots.some(({run})=>['failed','expired','missed','rejected','needs_material'].includes(run?.status))?'有排期待处理':
        slots.length&&slots.every(({run})=>run?.status==='completed')?'completed':slots.some(({run})=>run)?'部分已执行':
        slots.some(({rule})=>rule.enabled)?'等待制作':'尚未制作';
      const groups=(plan.productions?.[index]||[]).map(group=>({group,rows:slots.filter(({rule,run})=>
        group.accounts.some(account=>account.id===rule.accountId)&&!run?.replaced&&!run?.remade)})).filter(item=>item.rows.length);
      const used=new Set(groups.flatMap(item=>item.rows.map(({rule})=>rule.id)));
      const productions=groups.concat(slots.filter(({rule})=>!used.has(rule.id)).map(row=>({group:null,rows:[row]})));
      return `<article class="campaign-period">
        <header><div><p>第 ${day} 期${slots[0]?.rule.startsAt?' · 制作 '+esc(slots[0].rule.startsAt.replace('T',' ')):''}</p>
          <h4>${esc(entry.theme)}</h4></div>${campaignStatus(state)}</header>
        <details class="campaign-idea"><summary>查看创意方向</summary><p class="content-copy">${esc(entry.idea)}</p>
          ${entry.topics?.length&&plan.topicSettings?.mode!=='off'?`<p class="field-note">本期追加 ${esc(topicText(entry.topics))}</p>`:''}</details>
        ${productions.map(({group,rows})=>{
          const eligible=group?.accounts.length>1?rows.filter(({run})=>run?.reviewable&&run.productionId===group.id):[];
          return `<section class="campaign-production">
            <div class="campaign-production-head"><div><strong>${rows.length>1?'共用 1 条成片':'独立成片'}</strong>
              <small>${esc([rows[0]?.run?.remade?'重新制作':rows[0]?.run?.replaced?'已替换成片':sources[group?.kind]||'AI 生视频',group?.format||plan.video?.ratio,group?.language==='auto'?'按账号国家':group?.language].filter(Boolean).join(' · '))}</small></div>
              <div><small>内容来源</small><strong>${esc(campaignSource(plan,group,rows[0]?.run))}</strong></div>
              ${eligible.length?button('review-group',`审核本组 ${eligible.length} 个排期`,group.id,true):''}</div>
            ${rows.map(({rule,run})=>{
              const status=run?.status||(rule.enabled?'等待制作':rule.refreshable?'未启用':'missed');
              const time=run?.publishAt?formatDate?.(run.publishAt,run.zone||rule.zone):plannedTime(rule);
              return `<div class="campaign-slot"><div><strong>${esc(accountName(run?.accountId||rule.accountId))}</strong>
                ${run?.error?`<p class="form-error">${esc(run.error)}</p>`:''}
                ${run?.budgetRetries?.length?`<details><summary>制作重试记录</summary><ul class="campaign-retry-history">${run.budgetRetries.map(attempt=>`<li>${esc(formatDate?.(attempt.at,rule.zone)||'')} · ${esc(attempt.error)}</li>`).join('')}</ul></details>`:''}
                ${run?.credits!=null?`<small>${esc(run.credits)} 积分报价</small>`:''}
                ${run?.creative?.summary?`<details><summary>查看本次创意</summary><p>${esc(run.creative.summary)}</p></details>`:''}</div>
                <time>${esc(time||'待确认')}</time>${campaignStatus(status)}
                ${run?`<div class="campaign-slot-actions">${run.recoverGeneration&&!staticExperience?`<button type="button" class="text-button" data-content-action="campaign-budget" data-id="${esc(run.id)}">${run.budgetFailure?'调整并重试':'重新制作'}</button>`:''}
                  <a class="text-button" href="#automation/${esc(rule.id)}/${esc(run.id)}">${run.reviewable?'审核排期':'查看执行'}</a></div>`:''}</div>`;
            }).join('')}</section>`;
        }).join('')}
        ${updateDays.includes(day)||recoverable>1&&!staticExperience?`<div class="campaign-period-actions">${updateDays.includes(day)?button('refresh-period','更新本期',day):''}${recoverable>1&&!staticExperience?button('retry-period','重试本期失败制作',day):''}</div>`:''}
      </article>`;
    }).join('');
  }
  function campaignSettings(plan){
    const model=context().models.find(item=>item.id===plan.video?.model);
    const byId=new Map(context().accounts.map(account=>[account.id,account]));
    return `<div class="campaign-settings-grid">
      <section class="campaign-info-card" aria-labelledby="campaign-goals"><h3 id="campaign-goals">推广内容</h3>
        ${details([['推广目标',plan.goal],['创作方向',plan.direction],['发布语言',plan.language==='auto'?'按账号国家':plan.language]])}</section>
      <section class="campaign-info-card" aria-labelledby="campaign-targets"><h3 id="campaign-targets">目标账号 <small>${plan.accountIds.length} 个</small></h3>
        <ul class="campaign-targets">${plan.accountIds.map(id=>{
          const account=byId.get(id);
          return `<li><strong>${esc(account?.name||accountName(id))}</strong>${account?`<small>${esc([account.platform,account.country].filter(Boolean).join(' · '))}</small>`:''}</li>`;
        }).join('')}</ul></section>
      <section class="campaign-info-card" aria-labelledby="campaign-timing"><h3 id="campaign-timing">制作与发布</h3>
        ${details([['执行频率',plan.frequency==='daily'?'每天':'每周'],['发布方式',policy(plan.policy)],
          ['首次制作',plan.startsAt?.replace('T',' ')],['默认发布时间',plan.publishAt],['时区',plan.zone],
          ['作品话题标签',topicModes[plan.topicSettings?.mode]],['计划固定标签',plan.topicSettings?.mode!=='off'&&plan.topicSettings?.fixed?.length?topicText(plan.topicSettings.fixed):null]])}</section>
      ${plan.production||plan.video?.model||plan.maxCredits!=null||plan.totalCredits!=null?`<section class="campaign-info-card" aria-labelledby="campaign-production-settings">
        <h3 id="campaign-production-settings">视频与积分</h3>${details([['默认制作方式',sources[plan.production?.kind]],['视频模型',model?.name||plan.video?.model],
          ['单条积分上限',plan.maxCredits],['计划总积分上限',plan.totalCredits]])}</section>`:''}
    </div>`;
  }
  function usageCards(usage,metrics,scope){
    const hasUsage=usage&&Object.keys(usage.totals).length;
    const totalsList=totals=>`<ul class="campaign-usage-list">${Object.entries(totals).map(([kind,item])=>{
      const measures=usageMeasures(item);
      return `<li><div class="campaign-usage-title"><strong>${esc(usageLabels[kind]||kind)}</strong><span class="badge blue">${esc(item.count)} 次</span></div>
        ${measures.length?`<ul class="campaign-measures">${measures.map(measure=>`<li>${esc(measure)}</li>`).join('')}</ul>`:''}</li>`;
    }).join('')}</ul>`;
    const periods=Object.entries(usage?.periods||{}).filter(([period])=>Number(period)>0);
    const activity=usage?.rows.filter(row=>row.actor||row.note).slice(0,20)||[];
    return `<div class="campaign-usage">
      <section aria-labelledby="${scope}-heading"><h3 id="${scope}-heading">用量概览</h3>
        <dl class="campaign-metrics">${metrics.filter(([,value])=>value!=null)
          .map(([label,value])=>`<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>
      </section><section class="campaign-info-card" aria-labelledby="${scope}-categories"><h3 id="${scope}-categories">分类用量</h3>
        ${hasUsage?totalsList(usage.totals)+usageNote:'<p class="field-note">暂无用量记录。</p>'}</section>
      ${periods.length?`<details class="campaign-info-card campaign-usage-disclosure"><summary>分期用量 <small>${periods.length} 期</small></summary>
        <div class="campaign-usage-periods">${periods.map(([period,totals])=>`<details><summary>第 ${esc(period)} 期</summary>${totalsList(totals)}</details>`).join('')}</div></details>`:''}
      ${hasUsage?`<details class="campaign-info-card campaign-usage-disclosure"><summary>最近操作</summary>
        ${activity.length?`<ul class="campaign-usage-list campaign-activity">${activity.map(row=>`<li>
          <div class="campaign-usage-title"><strong>${esc(usageLabels[row.kind]||row.kind)}</strong><small>${esc(formatDate?.(row.at))}</small></div>
          ${row.actor||row.note?`<p>${esc([row.actor,row.note].filter(Boolean).join(' · '))}</p>`:''}</li>`).join('')}</ul>`:'<p class="field-note">暂无人工操作记录。</p>'}</details>`:''}
    </div>`;
  }
  function campaignUsage(plan){
    return usageCards(plan.usage,[['已启动排期',`${plan.executed} / ${plan.totalSlots}`],
      ['计划制作分组',plan.productionCount],['已有成片版本',plan.completedProductions],['账号分发记录',plan.distributionAttempts],
      ['视频积分预留',plan.totalCredits!=null?`${plan.reservedCredits} / ${plan.totalCredits}`:null]],'campaign-usage');
  }
  function renderCampaignDetail(panel,plan){
    const waiting=plan.runs.filter(run=>run.reviewable);
    const blocked=plan.runs.filter(run=>run.recoverGeneration);
    const updateDays=refreshableDays(plan);
    const tabs=[['schedule','期次与执行'],['settings','计划设置'],['usage','用量记录']];
    panel.innerHTML=`<header class="project-record-head">
      ${button('campaign-list','‹ 计划列表')}
      <div class="project-record-title"><div><h2 tabindex="-1">${esc(plan.name)} ${campaignStatus(plan.state)}</h2>
      <p>${esc(plan.projectName)} · 资料第 ${esc(plan.projectRevision)} 版 · ${plan.frequency==='weekly'?'每周':'每天'} · ${esc(plan.zone)}</p></div></div>
      <div class="detail-actions">
        <details class="campaign-menu"><summary class="button">更多操作</summary><div>
          ${button('copy','复制为下一阶段',plan.id)}${plan.enabled?button('pause','暂停计划',plan.id):''}
          ${!plan.enabled&&!plan.executed?button('edit','编辑计划',plan.id):''}
          ${!staticExperience&&plan.totalCredits!=null?button('campaign-budget','调整积分预算'):''}
        </div></details>
        ${updateDays.length?button('refresh-sources','更新未制作期次',plan.id):''}
        ${!plan.enabled&&plan.remaining?button('enable','启用计划',plan.id,true):''}
      </div></header>
      <div class="project-tabs" role="tablist" aria-label="计划详情">${tabs.map(([key,label])=>`<button type="button"
        role="tab" id="campaign-tab-${key}" aria-selected="${campaignTab===key}" tabindex="${campaignTab===key?0:-1}"
        aria-controls="campaign-tab-panel" data-content-action="campaign-tab" data-id="${key}">${label}</button>`).join('')}</div>
      <div class="project-record-body" id="campaign-tab-panel" role="tabpanel" aria-labelledby="campaign-tab-${campaignTab}">
        ${campaignTab==='schedule'?`${waiting.length?`<div class="workflow-notice warning"><div><strong>有 ${waiting.length} 个账号排期待审核</strong>
          <p>审核通过后，所选账号将按排期发布。</p></div>${button('campaign-pending','查看待审核',waiting[0].day||plan.rules.find(rule=>rule.id===waiting[0].ruleId)?.day,true)}</div>`:''}
          ${blocked.length&&!staticExperience?`<div class="workflow-notice warning"><div><strong>${blocked.length} 个账号排期可以重新制作</strong>
            <p>${plan.state==='finished'?'原计划已没有后续排期，仍可以处理以下失败记录。':''}选择要重试的排期，核对报价和发布时间后确认。</p></div>${button('campaign-budget','选择失败排期')}</div>`:''}
          <div class="detail-title"><h3>内容排期 <small>· ${esc(plan.count)} 期 · ${esc(plan.totalSlots)} 个账号排期</small></h3>
            <label class="campaign-period-filter">筛选期次<select data-campaign-day aria-label="筛选期次">${option(0,'全部期次',campaignDay)}${plan.entries.map((_,index)=>option(index+1,`第 ${index+1} 期`,campaignDay)).join('')}</select></label></div>
          <div data-campaign-periods>${campaignPeriods(plan,campaignDay)}</div>`:
        campaignTab==='settings'?campaignSettings(plan):campaignUsage(plan)}
      </div>`;
  }
  async function refresh(){if(!['projects','campaigns'].includes(context().page))return;const token=++loadTicket,mode=context().mode,route=page;try{
    const [p,c]=await Promise.all([request('projects',undefined,mode),request('campaigns',undefined,mode)]);if(token!==loadTicket||mode!==context().mode||route!==context().page)return;
    projects=p;campaigns=c;const rows=page==='projects'?projects:campaigns;
    if(!rows.some(x=>x.id===selection))selection=rows[0]?.id||'';
    if(page==='campaigns'&&selection){
      const result=await request(`campaigns/${selection}`,undefined,mode);
      if(token!==loadTicket||mode!==context().mode||route!==context().page)return;
      detail=result;campaignMedia=[];
      if(result.productions?.some(groups=>groups.some(group=>group.kind==='existing'))){
        const known=await request(`projects/${result.projectId}/recordings`,undefined,mode).catch(()=>[]);
        if(token!==loadTicket||mode!==context().mode||route!==context().page)return;
        campaignMedia=known;
      }
    }
    renderList();
    if(page==='projects'){main.querySelector('#content-list').scrollTop=listScroll;if(!selection)main.querySelector('.project-page').classList.add('project-list-open');}
    else{main.querySelector('#content-list').scrollTop=campaignScroll;if(!selection)main.querySelector('.campaign-page').classList.add('campaign-list-open');}
  }catch(failure){const field=main.querySelector('#content-load-error');if(field&&token===loadTicket){field.textContent=failure.message;field.hidden=false;}}}
  function render(which,id){
    if(loadedMode!==context().mode){loadedMode=context().mode;projects=[];campaigns=[];projectQuery='';listScroll=0;projectTab='info';campaignQuery='';campaignFilter='';campaignScroll=0;campaignTab='schedule';campaignDay=0;}
    const isProject=which==='projects';
    if(isProject&&(page!=='projects'||selection!==id))projectTab='info';
    if(!isProject&&(page!=='campaigns'||selection!==id)){campaignTab='schedule';campaignDay=0;}
    page=which;selection=id||'';detail=null;
    main.innerHTML=`<section class="page content-page${isProject?' project-page'+(!id?' project-list-open':''):' campaign-page'+(!id?' campaign-list-open':'')}">
      <div class="account-page-heading"><div class="page-title"><h1>${isProject?'项目管理':'推广计划'}</h1>
      <p>${isProject?'维护产品资料和素材，供内容制作与推广计划使用。':'按期次查看制作进度、账号排期和发布状态。'}</p></div>
      ${button('new',isProject?'＋ 新建项目':'新建推广计划','',true)}</div><p id="content-load-error" class="page-issue" hidden></p>
      <div class="content-layout"><section class="panel content-list-panel"><h2>${isProject?'项目列表':'推广计划列表'}</h2>
      ${isProject?`<input type="search" data-project-search aria-label="搜索项目名称" placeholder="搜索项目名称" value="${esc(projectQuery)}">`:
        `<input type="search" data-campaign-search aria-label="搜索计划名称" placeholder="搜索计划名称" value="${esc(campaignQuery)}">
        <label class="campaign-list-filter">状态<select data-campaign-filter>${option('','全部状态',campaignFilter)}${Object.entries({active:'已启用',paused:'未启用 / 已暂停',finished:'排期已结束'}).map(([key,label])=>option(key,label,campaignFilter)).join('')}</select></label>`}
      <div id="content-list" class="content-scroll"><p class="empty-note">读取中…</p></div></section>
      <section class="panel content-detail-panel" id="content-detail"><p class="empty-note">选择记录查看详情。</p></section></div></section>`;
    void refresh();
  }
  function paintFiles(){
    for(const [selector,items,group,action] of [['[data-project-files]',files,'reference','remove-file'],['[data-source-files]',sourceFiles,'recording','remove-source']]){
      const target=dialog.querySelector(selector);
      if(target)target.innerHTML=materialList(items,group,action);
    }
  }
  function editProject(project={}){
    dialogData={entity:'project',id:project.id,revision:project.revision,mode:context().mode};
    files=[...(project.files||[])];sourceFiles=[...(project.recordings||[])];
    const field=(key,label=projectLabels[key])=>textarea(key,label,project[key],projectLengths[key]);
    show(project.id?'编辑资料':'手动新建项目',`<form class="automation-form workflow-form" data-content-form="project">
      <div class="workflow-body workflow-split project-edit-body"><section>
        ${input('name','项目名称',project.name,'text','required maxlength="80"')}
        ${textarea('facts','产品介绍',project.facts,projectLengths.facts,!project.intake)}
        <div class="workflow-pair">${field('audience','目标用户')}${field('sellingPoints','关键卖点')}</div>
        <details class="workflow-more"><summary>品牌、版本与内容限制</summary>
          ${input('productVersion','产品版本',project.productVersion,'text','maxlength="80"')}
          ${field('featureStatus','已上线功能与对外表述')}${field('brand')}${field('constraints')}${field('cta')}
        </details>
      </section><aside class="workflow-aside project-edit-materials">
        <section><h3>参考素材</h3><div data-project-files></div>
          ${uploadField('referenceUpload','添加参考素材',projectImageFormats+',.mp4,.mov,.mp3,.wav')}</section>
        <section><h3>源视频</h3><div data-source-files></div>${uploadField('recordingUpload','添加源视频','.mp4,.mov')}</section>
      </aside></div>${dialogError}
      ${footer(button('close','取消'),submitButton(project.id?'保存资料':'创建项目'))}</form>`,
      {subtitle:subtitle(project)||'填写主要资料，其他内容可稍后补充。'});
    paintFiles();
  }
  const statusText={found:'已找到',confirmed:'已确认',check:'待确认',missing:'缺少'};
  function evidenceMarkup(item,sources){
    const sourceName=id=>sources.find(source=>source.id===id)?.name||'此前导入的资料';
    const evidence=[...(item.evidence||[]),...(item.alternatives||[])];
    return evidence.length?`<details class="project-evidence"><summary>查看资料来源</summary>${evidence.map(entry=>`<p><strong>${esc(entry.sourceName||sourceName(entry.source))}</strong><br>${esc(entry.quote)}${entry.value?`<br>资料中的另一说法：${esc(entry.value)}`:''}</p>`).join('')}</details>`:'';
  }
  function sourceMarkup(sources,projectView=false){
    if(projectView)return sources?.length?`<ul class="project-import-sources">${sources.map(source=>`<li>
      <span class="project-material-thumb" aria-hidden="true">${icon(source.kind==='url'?'link':'file',19)}</span>
      <div><strong>${esc(source.title||source.name)}</strong>${sourceCaption(source)}
      ${source.error?`<p class="form-error">${esc(source.error)}</p>`:source.limited?'<p class="field-note">本次只读取部分内容</p>':''}</div></li>`).join('')}</ul>`:'';
    return sources?.length?`<div class="content-files">${sources.map(source=>`<div class="inner-card"><strong>${esc(source.title||source.name)}</strong>${sourceCaption(source)}${source.error?`<p class="form-error">${esc(source.error)}</p>`:source.limited?'<p class="field-note">本次只读取部分内容</p>':''}</div>`).join('')}</div>`:'';
  }
  function sourceCaption(source){
    const caption=source.url||source.notes?.trim().split(/\r?\n/,1)[0];
    if(!caption)return '';
    const short=source.notes&&caption.length>90?caption.slice(0,89)+'…':caption;
    return `<small class="workflow-source-caption">${esc(short)}</small>`;
  }
  function projectIntakeSummary(project){
    const {fields,sources}=project.intake||{};
    const missing=projectMissing(project);
    const labels={facts:'产品介绍',audience:'目标用户',sellingPoints:'关键卖点',cta:'行动引导'};
    const rows=fields?fields.filter(item=>item.key!=='name'):Object.entries(projectLabels).filter(([key])=>key!=='name')
      .map(([key,label])=>({key,label,value:project[key]}));
    const ordered=[...Object.keys(labels).flatMap(key=>rows.filter(item=>item.key===key)),...rows.filter(item=>!Object.hasOwn(labels,item.key))];
    const row=item=>`<div class="project-read-field"><dt>${esc(labels[item.key]||item.label)}</dt><dd>
      <p>${item.value?esc(item.value):'<span class="muted">待补充</span>'}</p>${evidenceMarkup(item,sources||[])}</dd></div>`;
    return `<section class="project-intake-summary">
      ${missing.length?`<div class="workflow-notice warning"><div><strong>还有 ${missing.length} 项关键资料待补</strong><p>${esc(missing.join('、'))}</p></div>${button('intake','补充资料',project.id)}</div>`:''}
      <div class="detail-title"><h3>产品资料</h3><div class="detail-actions">
        ${!missing.length?button('intake','补充资料',project.id):''}${sources?.length?button('rework','重新整理',project.id):''}
      </div></div>
      <dl class="project-read-sheet">${ordered.slice(0,4).map(row).join('')}</dl>
      ${ordered.length>4?`<details class="workflow-more"><summary>查看全部项目资料</summary><dl class="project-read-sheet">${ordered.slice(4).map(row).join('')}</dl></details>`:''}</section>`;
  }
  async function openIntake(project={},kind=project.id?'append':'new'){
    const mode=context().mode,route=page,templates=await request('projects/templates',undefined,mode);
    if(mode!==context().mode||route!==context().page)return;
    const previous=project.intake?.sources||[];
    intakeForm={project,mode,kind,templates,industry:project.intake?.industry||'',documents:[],pictures:[],notes:'',urls:'',edits:new Map(),
      chosen:kind==='rework'?previous.map((_,index)=>index).slice(0,12):[]};
    renderIntake();
  }
  function paintIntakeTemplate(){
    const form=dialog.querySelector('[data-content-form="intake"]'),target=form?.querySelector('[data-intake-template]');
    if(!target)return;
    const template=intakeForm.templates.find(item=>item.id===form.elements.industry.value);
    target.innerHTML=template?`<details open><summary>查看示例模板</summary><dl class="intake-template-fields">${template.fields.map(item=>`<div><dt>${esc(item.label)}${item.core?' <span>关键项</span>':''}</dt><dd>${esc(item.example)}</dd></div>`).join('')}</dl></details>`:
      '<p class="field-note">也可以让系统根据资料推荐行业模板。</p>';
  }
  const intakeLinks=value=>[...new Set(value.split(/\r?\n/).map(url=>url.trim()).filter(Boolean))];
  function updateIntakeCount(form){
    const status=form.querySelector('[data-intake-count]');
    if(!status)return;
    const total=intakeForm.documents.length+intakeLinks(form.elements.urls.value).length+Number(Boolean(form.elements.notes.value.trim()));
    const label=total?`已添加 ${total} / 12 项资料`:'三种来源可一起提交';
    if(status.textContent!==label)status.textContent=label;
    const submit=form.querySelector('button[type="submit"]');
    submit.textContent=!total&&intakeForm.pictures.length?(intakeForm.kind==='append'?'保存参考图片':'填写项目资料'):
      intakeForm.kind==='append'?'整理新增资料':'整理资料';
  }
  function paintIntakePictures(){
    const target=dialog.querySelector('[data-intake-pictures]');
    target.hidden=!intakeForm.pictures.length;
    target.innerHTML=materialList(intakeForm.pictures,'intake','remove-intake-picture');
    updateIntakeCount(target.closest('form'));
  }
  function intakePictureIds(){
    const {project,pictures}=intakeForm;
    return [...(project.fileIds||project.files?.map(item=>item.id)||[]),...pictures.map(item=>item.id)];
  }
  function paintIntakeDocuments(){
    const target=dialog.querySelector('[data-intake-documents]');
    if(!target)return;
    target.hidden=!intakeForm.documents.length;
    target.innerHTML=intakeForm.documents.map(item=>{
      const ext=item.name.split('.').at(-1).toUpperCase();
      const type=ext==='MARKDOWN'?'MD':ext;
      const size=item.size>=1048576?`${(item.size/1048576).toFixed(1)} MB`:`${Math.max(1,Math.round(item.size/1024))} KB`;
      return `<li class="intake-document">
        <span class="intake-document-icon" aria-hidden="true">${esc(type)}</span>
        <span class="intake-document-name"><strong>${esc(item.name)}</strong><small>已上传${item.size?' · '+esc(size):''}</small></span>
        <button type="button" class="button intake-remove" data-content-action="remove-intake-doc" data-id="${esc(item.fileId)}" aria-label="移除 ${esc(item.name)}">移除</button>
      </li>`;
    }).join('');
    updateIntakeCount(target.closest('form'));
  }
  function renderIntake(){
    const data=intakeForm,rework=data.kind==='rework',append=data.kind==='append';
    const missing=append?projectMissing(data.project):[];
    dialogData={entity:'intake',mode:data.mode};
    show(rework?'重新整理':append?'补充资料':'新建项目',`<form class="automation-form workflow-form" data-content-form="intake">
      ${steps(rework?reworkSteps:intakeSteps,0)}
      <div class="workflow-body workflow-split"><section>
        ${rework?`<h3>选择要重新读取的来源</h3><p class="field-note">网页将读取当前公开内容，保存前可核对变化。</p><div class="workflow-source-list">
          ${data.project.intake.sources.map((source,index)=>`<label class="check-field"><input type="checkbox" name="existingSource" value="${index}"${data.chosen.includes(index)?' checked':''}><span><strong>${esc(source.title||source.name)}</strong>${sourceCaption(source)}</span></label>`).join('')}</div>`:
          `${missing.length?`<div class="workflow-notice warning"><div><strong>优先补充以下资料</strong><p>${esc(missing.join('、'))}</p></div></div>`:''}
          <div class="intake-source-heading">
            <h3>${append?'添加新资料':'导入项目资料'}</h3><span data-intake-count role="status"></span>
          </div>
          <section class="intake-source-card" aria-labelledby="intake-doc-title">
            <div class="intake-source-heading"><h4 id="intake-doc-title">上传文档</h4>
              ${uploadField('intakeUpload','选择文件','.docx,.pdf,.md,.markdown,.txt','intake-doc-help')}</div>
            <p class="field-note" id="intake-doc-help">支持 Word（.docx）、可提取文字的 PDF、Markdown 和 TXT。每份最多 12 MB，可多选。</p>
            <p class="field-note" data-intake-upload-status role="status" hidden></p>
            <ul class="intake-documents" data-intake-documents aria-label="已上传文档" hidden></ul>
          </section>
          <section class="intake-source-card" aria-labelledby="intake-url-title">
            <h4 id="intake-url-title"><label for="intake-urls">添加链接</label></h4>
            <p class="field-note" id="intake-url-help">例如官网、产品页或公开说明，每行一个链接。</p>
            <textarea id="intake-urls" name="urls" rows="2" maxlength="24000" spellcheck="false" aria-describedby="intake-url-help" placeholder="https://example.com/product">${esc(data.urls)}</textarea>
          </section>
          <section class="intake-source-card" aria-labelledby="intake-notes-title">
            <h4 id="intake-notes-title"><label for="intake-notes">粘贴文字</label></h4>
            <textarea id="intake-notes" name="notes" rows="3" maxlength="12000" placeholder="粘贴产品介绍、功能说明或其他补充资料">${esc(data.notes)}</textarea>
          </section>
          <section class="intake-source-card" aria-labelledby="intake-picture-title">
            <div class="intake-source-heading"><h4 id="intake-picture-title">参考图片</h4>${uploadField('intakePictures','添加图片',projectImageFormats,'intake-picture-help')}</div>
            <p class="field-note" id="intake-picture-help">支持 JPG、PNG、WebP 和 AVIF。随项目保存，可用于后续创作。</p>
            <div data-intake-pictures hidden></div>
          </section>`}
      </section><aside class="workflow-aside"><h3>行业模板</h3>
        <label>按行业整理<select name="industry">${option('','自动推荐',data.industry)}${data.templates.map(item=>option(item.id,item.label,data.industry)).join('')}</select></label>
        <div data-intake-template></div>
        ${rework?'<p class="field-note">确认保存前，项目原有资料仍可使用。</p>':''}
      </aside></div>${dialogError}
      ${footer(button('close','取消'),(data.kind==='new'?button('manual-project','手动填写'):'')+submitButton(rework?'整理所选来源':append?'整理新增资料':'整理资料'))}</form>`,
      {subtitle:subtitle(data.project)||'导入已有文档、网页或文字，整理后可逐项核对。'});
    paintIntakeTemplate();paintIntakeDocuments();if(!rework)paintIntakePictures();
  }
  const reviewSignature=item=>JSON.stringify([item.value,item.status,item.evidence,item.alternatives]);
  function rememberReview(form){
    const {result,initial}=dialogData;
    for(const item of result.fields){
      const name=item.key==='name'&&!intakeForm.project.id;
      const value=form.elements[name?'name':'value-'+item.key];
      if(!value)continue;
      const checked=name||form.elements['confirm-'+item.key].checked;
      const before=initial.get(item.key);
      const saved=intakeForm.edits.get(item.key);
      if(value.value!==before.value||checked!==before.checked){
        intakeForm.edits.set(item.key,{
          value:value.value,checked,signature:reviewSignature(item),
          manual:value.value!==item.value
        });
      }else if(saved&&saved.signature!==reviewSignature(item)&&checked){
        intakeForm.edits.set(item.key,{...saved,signature:reviewSignature(item)});
      }
    }
  }
  function reviewIntake(result){
    const {project,mode,kind,edits}=intakeForm;
    const initial=new Map();
    dialogData={entity:'intake-review',mode,result,initial};
    const prior=new Map((project.intake?.fields||[]).map(item=>[item.key,item.value]));
    const currentValue=item=>project[item.key]??prior.get(item.key)??'';
    const missing=result.fields.filter(item=>item.core&&item.status==='missing'&&!currentValue(item));
    const name=result.fields.find(item=>item.key==='name');
    const fields=result.fields.filter(item=>
      !(item.key==='name'&&!project.id)&&
      (!project.id||item.status==='check'||item.status==='found'&&item.value!==currentValue(item)||edits.has(item.key)));
    const optional=fields.filter(item=>!item.core&&item.status==='missing'&&!edits.has(item.key));
    const primary=fields.filter(item=>!optional.includes(item));
    const state=item=>{
      const saved=edits.get(item.key);
      const changed=saved&&saved.signature!==reviewSignature(item);
      const value=saved?.manual||saved&&!changed?saved.value:item.value;
      const checked=item.key==='name'&&!project.id|| (saved?!changed&&saved.checked:item.status==='found'&&!currentValue(item));
      initial.set(item.key,{value,checked});
      return {value,checked,changed};
    };
    const card=item=>{
      const current=currentValue(item),{value,checked,changed}=state(item);
      const accept=item.status==='found'&&!current;
      return `<section class="workflow-diff" data-review-field="${esc(item.key)}">
        <h3>${esc(item.label)} <span class="badge ${accept?'green':item.status==='check'?'orange':'gray'}">${accept?'可补齐':item.status==='check'?'需核对':item.status==='found'?'建议更新':esc(statusText[item.status])}</span></h3>
        <div class="${project.id?'workflow-pair':''}">${project.id?`<div class="workflow-before"><small>当前资料</small><p>${esc(current||'待补充')}</p></div>`:''}
        ${textarea('value-'+item.key,'整理结果',value,item.max)}</div>
        ${changed?`<p class="field-note">${edits.get(item.key).manual?'已保留你的手动修改。':''}本次整理结果有变化，请重新核对：${esc(item.value||'本次来源未提供此项。')}</p>`:''}
        ${evidenceMarkup(item,result.sources)}
        ${item.alternatives.map((alternative,index)=>button('use-intake-value','使用来源 '+(index+2)+' 的说法',item.key+'/'+index)).join('')}
        <label class="check-field"><input type="checkbox" name="confirm-${item.key}"${checked?' checked':''}>采用这项修改</label></section>`;
    };
    const nameState=name&&!project.id?state(name):null;
    show(kind==='rework'?'核对重新整理结果':kind==='append'?'核对新增资料':'核对项目资料',
      `<form class="automation-form workflow-form" data-content-form="intake-review">
      ${steps(kind==='rework'?reworkSteps:intakeSteps,1)}
      <div class="workflow-body workflow-split"><section>
        ${missing.length?`<div class="workflow-notice warning"><div><strong>还有 ${missing.length} 项关键资料待补</strong>
          <div class="workflow-missing-fields">${missing.map(item=>!project.id||fields.includes(item)?button('find-intake-field',esc(item.label),item.key):`<span>${esc(item.label)}</span>`).join('')}</div>
          <p>可以先保存，再补充这些资料。</p></div></div>`:''}
        ${!project.id?input('name','项目名称',nameState?.value,'text','required maxlength="80"')+
          (nameState?.changed?`<p class="field-note">本次整理的项目名称：${esc(name.value||'本次来源未提供名称。')}</p>`:'')+
          (name?evidenceMarkup(name,result.sources):''):''}
        ${primary.map(card).join('')}
        ${optional.length?`<details class="workflow-more"><summary>补充其他资料（${optional.length} 项）</summary>${optional.map(card).join('')}</details>`:''}
        ${project.id&&!fields.length?'<p class="field-note">这次整理没有发现需要更新的资料项。</p>':''}
      </section><aside class="workflow-aside"><h3>本次使用的来源</h3>
        ${result.industryLabel?`<p class="field-note">${esc(result.industryLabel)}</p>`:''}${sourceMarkup(result.sources)}
        ${(result.warnings||[]).map(text=>`<p class="field-note">${esc(text)}</p>`).join('')}
        ${intakeForm.pictures.length?`<h3>随项目保存的参考图片</h3>${materialList(intakeForm.pictures,'intake')}`:''}
      </aside></div>${dialogError}
      ${footer(button('back-intake','上一步'),submitButton(project.id?'保存所选修改':'创建项目'))}</form>`,
      {subtitle:project.id?'只保存你选中的修改，已有计划继续使用原资料版本。':'核对整理结果后再创建项目。'});
  }
  function modelFields(form,video={}){const model=context().models.find(m=>m.id===form.elements.model.value),field=form.querySelector('[data-content-model-fields]');if(!model){field.innerHTML='';return;}
    const durations=model.durations?.length?model.durations:Array.from({length:model.max-model.min+1},(_,i)=>model.min+i);const choices=model.autoDuration?[-1,...durations]:durations;
    field.innerHTML=`<div class="fields generation-fields"><label data-model-ratio>画幅<select name="ratio">${model.ratios.map(v=>option(v,v,video.ratio||'9:16')).join('')}</select></label>
      <label>清晰度<select name="resolution">${model.resolutions.map(v=>option(v,v,video.resolution||'720p')).join('')}</select></label>
      <label>时长<select name="duration">${choices.map(v=>option(v,v===-1?'自动':`${v} 秒`,video.duration??6)).join('')}</select></label></div>
      <label class="check-field"${model.audio?'':' hidden'}><input name="audio" type="checkbox"${video.audio&&model.audio?' checked':''}>生成声音</label>`;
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
    form.elements.sourceFile.innerHTML=option('','请选择源视频',plan.production?.fileId)+
      (current?.recordings||[]).map(file=>option(file.id,file.name,plan.production?.fileId)).join('');
  }
  function updateSource(form){
    const kind=form.elements.productionKind.value;
    form.dataset.productionKind=kind;
    form.querySelectorAll('[data-source-section]').forEach(el=>{el.hidden=!el.dataset.sourceSection.split(' ').includes(kind);});
    const canUseAI=['legacy','ai'].includes(kind)||[...form.querySelectorAll('[data-period-kind]')].some(el=>el.value==='ai');
    form.querySelector('[data-ai-fields]').hidden=!canUseAI;
    for(const name of ['model','maxCredits','totalCredits'])form.elements[name].required=canUseAI;
    budget(form);
  }
  async function configureDistribution(form,plan={}){
    const value=formPlan(form);
    value.entries=value.entries.map((entry,index)=>{
      const prior=plan.entries?.[index];
      if(prior?.theme!==entry.theme)return entry;
      const copyByAccount=Object.fromEntries(Object.entries(prior.copyByAccount||{}).filter(([id])=>value.accountIds.includes(id)));
      return {...entry,...(prior.production?{production:prior.production}:{}),...(prior.topics?{topics:prior.topics}:{}),...(Object.keys(copyByAccount).length?{copyByAccount}:{})};
    });
    for(const key of ['publishTimes','accountGuidance','accountDistribution']){
      if(plan[key])value[key]=Object.fromEntries(Object.entries(plan[key]).filter(([id])=>value.accountIds.includes(id)));
    }
    if(plan.production?.formats&&value.production)value.production.formats=Object.fromEntries(Object.entries(plan.production.formats).filter(([id])=>value.accountIds.includes(id)));
    if(!value.projectId||!value.entries.length||!value.accountIds.length)throw Error('请先选择项目、账号并填写内容排期。');
    const current=dialogData,mode=current.mode;
    const [preview,batches]=await Promise.all([request('campaigns/preview',value,mode),request(`projects/${value.projectId}/recordings`,undefined,mode)]);
    if(dialogData!==current||!dialog.open||context().mode!==mode)return;
    const revisions=batches.flatMap(batch=>batch.clips.flatMap(clip=>clip.history.filter(version=>version.review?.status==='approved')
      .map(version=>({reference:{batchId:batch.id,purpose:clip.purpose,revision:version.revision},label:`${version.title||clip.title} · 第 ${version.revision} 版`}))));
    const project=selectedProject(form);
    current.groups=preview.productions;
    current.periodThemes=value.entries.map(entry=>entry.theme);
    current.positioning=Object.fromEntries(preview.accounts.map(account=>[account.id,account.positioning.revision]));
    form.querySelector('[data-distribution]').innerHTML=value.accountIds.map(id=>{
      const settings=value.accountDistribution?.[id];
      return `<fieldset><legend>${esc(accountName(id))}</legend>${input(`publish-${id}`,'独立发布时间',value.publishTimes?.[id]||'','time')}
        ${textarea(`guidance-${id}`,'本计划内容要求',value.accountGuidance?.[id]||'',500)}
        ${value.production?`<label>该账号画幅<select name="format-${id}">${option('','沿用计划',value.production.formats?.[id])}${['9:16','16:9'].map(format=>option(format,format,value.production.formats?.[id])).join('')}</select></label>`:''}
        ${input('topics-'+id,'该账号追加的作品标签',topicText(settings?.topics||[]),'text','maxlength="185" placeholder="用空格分隔，例如 #SmartBIAI"')}
        <label>该账号封面<select name="cover-${id}">${option('inherit','沿用成片封面',settings?.coverMode)}${option('none','留空',settings?.coverMode)}${option('custom','自定义封面',settings?.coverMode)}</select></label>
        <label>上传 JPG 或 PNG<input name="cover-upload-${id}" type="file" accept="image/jpeg,image/png"></label><input name="cover-id-${id}" type="hidden" value="${esc(settings?.coverFileId||'')}">
        <span data-cover-label="${esc(id)}">${settings?.coverFileId?'已选封面':''}</span></fieldset>`;
    }).join('');
    const recordings=project?.recordings||[];
    form.querySelector('[data-period-sources]').innerHTML=value.production?value.entries.map((entry,index)=>{
      const chosen=entry.production,override=chosen?.kind||'',kind=override||value.production.kind;
      const groups=preview.productions[index]||[];
      return `<fieldset><legend>第 ${index+1} 期 · ${esc(entry.theme)}</legend>
        <label>本期制作方式<select data-period-kind name="kind-${index}">${option('','沿用计划',override)}${sourceOptions(override)}</select></label>
        <label${kind==='recording'?'':' hidden'} data-period-recording>源视频<select name="file-${index}">${option('','沿用计划',chosen?.fileId)}${recordings.map(file=>option(file.id,file.name,chosen?.fileId)).join('')}</select></label>
        <div data-period-existing${kind==='existing'?'':' hidden'}>
          ${!revisions.length?'<p class="field-note">该项目暂无已审核成片。可先在内容制作中审核成片，或改选其他制作方式。</p>':''}
          ${groups.map((group,g)=>`<label>${esc(group.accounts.map(a=>accountName(a.id)).join('、'))}<select name="asset-${index}-${g}">${option('','选择已审核成片',assetValue(group.asset))}${revisions.map(asset=>option(assetValue(asset.reference),asset.label,assetValue(group.asset))).join('')}</select></label>`).join('')}
        </div></fieldset>`;
    }).join(''):'';
    form.querySelector('[data-period-copy]').innerHTML=value.entries.map((entry,index)=>`<details class="workflow-more"><summary>第 ${index+1} 期 · ${esc(entry.theme)}</summary>
      ${staticExperience?'':input('period-topics-'+index,'本期追加的作品标签',topicText(entry.topics||[]),'text','maxlength="185" placeholder="例如 #Christmas，只应用于本期"')}
      <div class="workflow-copy-fields">${value.accountIds.map(id=>{
        const copy=entry.copyByAccount?.[id];
        const separateDescription=context().accounts.find(account=>account.id===id)?.platform==='YouTube';
        return `<fieldset><legend>${esc(accountName(id))}</legend>
          ${input(`copy-title-${index}-${id}`,separateDescription?'发布标题':'发布文案（标题）',copy?.title,'text','maxlength="100" placeholder="留空由 AI 填写"')}
          ${separateDescription?textarea(`copy-description-${index}-${id}`,'发布正文',copy?.description,1000):''}
        </fieldset>`;
      }).join('')}</div></details>`).join('');
    form.querySelector('[data-distribution-preview]').innerHTML=planPreviewMarkup(value,preview,recordings,revisions);
    updateSource(form);
    return preview;
  }
  function planPreviewMarkup(value,preview,recordings,revisions,editable=true){
    const configured=preview.productions||[];
    const plannedName=id=>{
      if(editable)return accountName(id);
      const account=preview.accounts?.find(item=>item.id===id);
      return account?`${account.platform||''} · ${account.name}`:accountName(id);
    };
    const sourceLabel=group=>{
      if(group.kind==='recording')return recordings.find(file=>file.id===group.fileId)?.name||'待选择源视频';
      if(group.kind==='existing')return revisions.find(item=>assetValue(item.reference)===assetValue(group.asset))?.label||
        (group.asset?`已选成片 · 第 ${group.asset.revision} 版`:'待选择已审核成片');
      return preview.modelName||value.video?.model;
    };
    const periodMarkup=(value.entries||[]).map((entry,index)=>{
      const period=value.production?configured[index]||[]:(value.accountIds||[]).map(id=>({kind:'ai',accounts:[{id}],format:value.video?.ratio,language:value.language}));
      const schedule=preview.schedule?.[index];
      return `<details class="workflow-preview-period"${index===0?' open':''}><summary>第 ${index+1} 期 · ${esc(entry.theme)}</summary>
      <p>${esc(entry.idea)} </p>
      <p>${period.length} 条成片 · ${period.reduce((total,group)=>total+group.accounts.length,0)} 个账号排期${schedule?' · 制作时间 '+esc(schedule.startsAt.replace('T',' ')):''}</p>
      ${staticExperience||!editable?'':`<button type="button" class="text-button" data-content-action="plan-field" data-id="period-topics-${index}">设置本期作品标签</button>`}
      <div class="workflow-schedule">${period.map((group,g)=>`<section><strong>${esc(group.accounts.length>1?'共用成片 '+(g+1):'成片 '+(g+1))}</strong>
      <small>${esc([sources[group.kind],sourceLabel(group),group.format,group.language==='auto'?'按账号国家':group.language].filter(Boolean).join(' · '))}</small>
      ${group.accounts.map(({id})=>{
        const release=schedule?.releases.find(item=>item.accountId===id);
        const copy=entry.copyByAccount?.[id];
        const topics=preview.topicPreviews?.[index]?.[id];
        const cover=value.accountDistribution?.[id];
        const time=release?.valid?`<time datetime="${esc(release.publishLocal)}">${esc(release.publishLocal.replace('T',' '))}</time>`:
          '<span class="field-note">发布时间待确认</span>';
        return `<div><span>${esc(plannedName(id))}
          ${copy?.title?`<small class="campaign-copy-preview">${esc(topics?.title??copy.title)}</small>`:''}
          ${copy?.description?`<small class="campaign-copy-preview">${esc(topics?.description??copy.description)}</small>`:''}
          ${topics?.fixed?.length?`<small class="campaign-topics">固定标签 ${esc(topicText(topics.fixed))}</small>`:''}
          ${topics?.mode==='auto'&&topics.fixed.length<5?'<small>成片后按内容与账号推荐话题</small>':''}
          ${!editable?`<small>${copy?.title?'':'文案由 AI 补齐 · '}${cover?.coverMode==='custom'?'使用所选封面':cover?.coverMode==='none'?'留空封面':'沿用成片封面'}</small>`:''}</span>
          <span class="workflow-preview-release">${time}${editable?`<button type="button" class="text-button" data-content-action="plan-field" data-id="publish-${esc(id)}">账号排期设置</button>
          <button type="button" class="text-button" data-content-action="plan-field" data-id="copy-title-${index}-${esc(id)}">编辑本期文案</button>`:''}</span></div>`;
      }).join('')}</section>`).join('')}</div></details>`;
    }).join('');
    return `<div class="workflow-preview-meta"><span>${esc(value.zone)}</span>${value.policy?`<span class="badge ${value.policy==='review'?'orange':'gray'}">${esc(policy(value.policy))}</span>`:''}</div>
      ${(preview.missing||[]).map(label=>`<p class="form-error">待补充：${esc(label)}</p>`).join('')}
      ${(preview.issues||[]).map(issue=>`<p class="form-error">${esc(issue)}</p>`).join('')}
      ${periodMarkup}${(preview.warnings||[]).map(note=>`<p class="field-note">${esc(note)}</p>`).join('')}`;
  }
  async function editPlan(plan={}){
    if(!projects.length){projects=await request('projects');if(!projects.length){notify('请先创建项目。');document.defaultView.location.hash='#projects';return;}}
    dialogData={entity:'campaign',id:plan.id,revision:plan.revision,mode:context().mode,groups:[],original:plan,step:0,periodThemes:[]};
    const selected=new Set(plan.accountIds||[]),eligible=context().accounts.filter(context().mayPublish);
    const selectedModel=plan.video?.model;
    const topicMode=plan.topicSettings?.mode||(plan.id?'legacy':'auto');
    const accountRow=a=>`<label class="check-field content-account" data-platform="${esc(a.platform||'')}" data-country="${esc(a.country||'')}"
      data-search="${esc([a.name,a.alias,a.id,a.platform,a.country,...(a.tags||[]).map(t=>t.name)].join(' ').toLowerCase())}">
      <input type="checkbox" name="accountIds" value="${esc(a.id)}"${selected.has(a.id)?' checked':''}>
      <span><strong>${esc(a.platform?a.platform+' · '+a.name:accountName(a.id))}</strong>
      <small>${esc(a.country||'未标注地区')} · ${a.platform?'已授权':'请重新核对授权'}</small></span></label>`;
    const choices=(key,label)=>`<label>${label}<select name="account-${key}">${option('','全部','')}${[...new Set(eligible.map(a=>a[key]).filter(Boolean))].sort().map(value=>option(value,value,'')).join('')}</select></label>`;
    show(plan.id?'编辑推广计划':plan.projectId?'制定推广计划':'新建推广计划',`<form class="automation-form workflow-form" data-content-form="campaign" novalidate>
      <div data-plan-steps>${steps(planSteps,0)}</div>
      <div class="workflow-body" data-plan-body>
      <div class="workflow-split" data-plan-step="0"><section>
        <h3 tabindex="-1">推广目标</h3>
        ${input('name','计划名称',plan.name,'text','required maxlength="80"')}
        <label>关联项目<select name="projectId" required>${option('','请选择项目',plan.projectId)}${projects.map(p=>option(p.id,p.name,plan.projectId)).join('')}</select></label>
        ${textarea('goal','推广目标',plan.goal,1500,true)}${textarea('direction','创作方向与要求',plan.direction,3000,true)}
        ${input('language','发布语言（auto 按账号国家）',plan.language||'auto','text','maxlength="120"')}
      </section><aside class="workflow-aside campaign-account-picker">
        <div class="detail-title"><h3>目标账号</h3><span data-account-count role="status"></span></div>
        <div class="workflow-pair">${choices('platform','平台')}${choices('country','国家 / 地区')}</div>
        <input type="search" name="accountSearch" placeholder="搜索名称或标签" aria-label="搜索目标账号">
        <div class="content-account-list">
          ${(plan.accountIds||[]).filter(id=>!eligible.some(a=>a.id===id)).map(id=>accountRow({id})).join('')}
          ${eligible.map(accountRow).join('')}
          <p class="field-note" data-no-accounts hidden>没有符合条件的账号。</p>
        </div><p class="field-note">可在社媒账号详情维护运营定位。</p>
      </aside></div>
      <div class="workflow-split campaign-production-form" data-plan-step="1" hidden><section class="campaign-form-stack">
        <section class="campaign-form-section">
          <h3 tabindex="-1">内容来源</h3>
          <div class="campaign-field-grid">
            <label>制作方式<select name="productionKind">${sourceOptions(plan.production?.kind||'legacy',!plan.production)}</select></label>
            <label data-source-section="ai recording existing">成片画幅<select name="productionFormat">${['16:9','9:16'].map(x=>option(x,x,plan.production?.format||'9:16')).join('')}</select></label>
          </div>
          <label data-source-section="recording">源视频<select name="sourceFile"></select></label>
          <div class="campaign-share-setting" data-source-section="ai recording existing">
            <label class="check-field"><input name="share" type="checkbox"${plan.production?.share?' checked':''}>符合条件的跨平台账号共用成片</label>
            <p class="field-note">市场、定位、受众、语言和画幅需匹配。同一平台的不同账号分别制作。</p>
          </div>
        </section>
        <section class="campaign-form-section" data-ai-fields>
          <h3>模型与积分预算</h3>
          <label>视频模型<select name="model">${selectedModel&&!context().models.some(m=>m.id===selectedModel)?'<option value="" selected>原模型不可用，请重新选择</option>':''}${context().models.map(m=>option(m.id,m.name,selectedModel)).join('')}</select></label>
          <div data-content-model-fields></div>
          <div class="workflow-pair">${input('maxCredits','单条生成积分上限',plan.maxCredits,'number','min="1" max="2000000000" step="1"')}${input('totalCredits','计划总积分上限',plan.totalCredits,'number','min="1" max="2000000000" step="1"')}</div>
        </section>
        <section class="campaign-form-section">
          <div class="detail-title"><h3>主题与创意</h3>${button('suggest','AI 建议排期')}</div>
          <label>内容排期 <small class="field-note">每行一期，格式为「主题 | 创意方向」。</small>
            <textarea name="entries" rows="5" required maxlength="50000">${esc(entriesText(plan.entries))}</textarea></label>
          <div class="workflow-period-actions" data-source-section="existing">
            ${button('prepare-assets','按制作分组选择成片')}
            <p class="field-note">先填写排期主题，再为每期各组选择已审核的成片版本。</p>
          </div>
          <p class="field-note" data-asset-help hidden></p><div data-period-home><div data-period-sources></div></div>
        </section>
      </section><aside class="workflow-aside campaign-schedule-settings"><h3>排期与审核</h3>
        <div class="workflow-pair">${input('count','内容期数',plan.count??7,'number','required min="1" max="30" step="1"')}
        <label>执行频率<select name="frequency">${option('daily','每天',plan.frequency)}${option('weekly','每周',plan.frequency)}</select></label></div>
        <label>时区<select name="zone">${[...new Set([plan.zone||context().zone||'Asia/Shanghai',...zones])].map(z=>option(z,z,plan.zone||context().zone)).join('')}</select></label>
        ${input('startsAt','首次制作时间',plan.startsAt,'datetime-local','required')}${input('publishAt','发布时间',plan.publishAt,'time','required')}
        <label>发布方式<select name="policy">${option('review','人工审核后发布',plan.policy)}${option('auto','到点自动发布',plan.policy)}</select></label>
        <p class="field-note">发布时间早于制作时间时，发布排在次日。</p>
        <div class="content-budget-note" data-content-budget></div>
      </aside></div>
      <section data-plan-step="2" hidden>
        <h3 tabindex="-1">制作分组与账号排期</h3>
        ${staticExperience?'':`<section class="campaign-form-section" data-topic-settings>
          <h3>作品话题标签</h3><div class="workflow-pair">
          <label>补齐方式<select name="topicMode">${Object.entries(topicModes).filter(([value])=>value!=='legacy'||topicMode==='legacy').map(([value,label])=>option(value,label,topicMode)).join('')}</select></label>
          <div data-plan-fixed-topics${['off','legacy'].includes(topicMode)?' hidden':''}>${input('planTopics','计划固定标签',topicText(plan.topicSettings?.fixed||[]),'text','maxlength="185" placeholder="例如 #SmartBIAI"')}</div></div>
          <p class="field-note">可为指定账号或期次追加标签。每条作品最多 5 个，空间不足时优先保留手写标签。</p>
        </section>`}
        <div data-distribution-preview></div>
        <details class="workflow-more"><summary>按期次选择内容来源</summary><div data-period-review></div></details>
        <details class="workflow-more"><summary>调整各账号的文案要求、话题、封面和时间</summary><p class="field-note">独立发布时间应用于当前账号的所有期次。具体某一次已创建的排期可在执行详情中改期。</p><div data-distribution></div></details>
        <details class="workflow-more"><summary>指定某一期的发布文案和标签</summary><p class="field-note">可指定本期的标签及各账号文案。留空的标题或正文由 AI 补齐。</p><div data-period-copy></div></details>
        <p class="field-note" data-preview-stale hidden>排期设置有改动，请重新预览后保存。</p>
        <div class="workflow-notice soft"><div><strong>保存后可在推广计划中核对并启用</strong><p>当前步骤只保存计划。</p></div></div>
      </section></div>${dialogError}<div data-plan-footer></div></form>`,
      {wide:true,subtitle:projects.find(p=>p.id===plan.projectId)?subtitle(projects.find(p=>p.id===plan.projectId)):'先确认目标与账号，再安排制作和发布。'});
    const form=dialog.querySelector('form');
    sourceChoices(form,plan);modelFields(form,plan.video);updateSource(form);filterAccounts(form);showPlanStep(form,0);
  }
  function filterAccounts(form){
    const search=form.elements.accountSearch.value.trim().toLowerCase(),platform=form.elements['account-platform'].value,country=form.elements['account-country'].value;
    let matches=0;
    for(const row of form.querySelectorAll('.content-account')){
      const visible=row.dataset.search.includes(search)&&(!platform||row.dataset.platform===platform)&&(!country||row.dataset.country===country);
      row.classList.toggle('is-filtered',!visible);
      if(visible)matches++;
    }
    form.querySelector('[data-no-accounts]').hidden=matches>0;
    form.querySelector('[data-account-count]').textContent='已选 '+form.querySelectorAll('[name="accountIds"]:checked').length+' 个';
  }
  function showPlanStep(form,step,focus=false){
    dialogData.step=step;clearError();
    form.querySelector('[data-plan-steps]').innerHTML=steps(planSteps,step);
    const host=form.querySelector(step===2?'[data-period-review]':'[data-period-home]');
    host.append(form.querySelector('[data-period-sources]'));
    if(step===2&&dialogData.groups.flat().some(group=>group.kind==='existing'&&!group.asset))host.closest('details').open=true;
    form.querySelectorAll('[data-plan-step]').forEach(el=>{el.hidden=Number(el.dataset.planStep)!==step;});
    form.querySelector('[data-plan-footer]').innerHTML=footer(step?button('plan-back','上一步'):button('close','取消'),
      step===0?submitButton('下一步'):step===1?submitButton('预览制作与排期'):
      button('distribution','重新预览')+`<button type="submit" class="button primary"${dialogData.reviewed?.ready?'':' disabled'}>保存推广计划</button>`);
    form.querySelector('[data-plan-body]').scrollTop=0;
    if(focus)form.querySelector('[data-plan-step="'+step+'"] h3').focus();
  }
  function invalidatePreview(form){
    dialogData.reviewed=null;
    if(dialogData.step!==2)return;
    form.querySelector('[data-preview-stale]').hidden=false;
    form.querySelector('[data-plan-footer] button[type="submit"]').disabled=true;
  }
  async function previewPlan(form,selectAssets=false){
    const data=dialogData;
    const pending=configureDistribution(form,data.original);
    setBusy(true);
    try{
      const preview=await pending;
      if(!preview||dialogData!==data)return;
      data.original={};data.reviewed=preview;
      if(selectAssets){
        const help=form.querySelector('[data-asset-help]');
        help.hidden=false;
        help.textContent=preview.productions.some(groups=>groups.length)?'已列出各期制作分组。选择成片后，点击底部「预览制作与排期」。':'暂未找到可选分组，请检查目标账号及其运营定位。';
        form.querySelector('[data-period-sources] select[name^="asset-"]')?.focus();
        return;
      }
      form.querySelector('[data-preview-stale]').hidden=true;
      showPlanStep(form,2,true);
    }finally{setBusy(false);}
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
      if(dialogData.periodThemes[index]!==entry.theme)return entry;
      const topics=splitTopics(v[`period-topics-${index}`]);
      if(topics.length)entry.topics=topics;
      const copyByAccount=Object.fromEntries(accountIds.flatMap(id=>{
        const title=v[`copy-title-${index}-${id}`]?.trim(),description=v[`copy-description-${index}-${id}`]?.trim();
        return title||description?[[id,{...(title?{title}:{}),...(description?{description}:{})}]]:[];
      }));
      if(Object.keys(copyByAccount).length)entry.copyByAccount=copyByAccount;
      if(!production)return entry;
      const kind=v[`kind-${index}`]||production.kind;
      const assets=kind==='existing'?(dialogData.groups?.[index]||[]).map((group,g)=>v[`asset-${index}-${g}`]?{...JSON.parse(v[`asset-${index}-${g}`]),accountIds:group.accounts.map(item=>item.id)}:null):[];
      const fileId=kind==='recording'?(v[`file-${index}`]||production.fileId):undefined;
      if(v[`kind-${index}`]||kind==='recording'&&fileId!==production.fileId||assets.some(Boolean))entry.production={...production,kind,fileId,assets};
      return entry;
    });
    const publishTimes=Object.fromEntries(accountIds.filter(id=>v[`publish-${id}`]).map(id=>[id,v[`publish-${id}`]]));
    const accountGuidance=Object.fromEntries(accountIds.filter(id=>v[`guidance-${id}`]?.trim()).map(id=>[id,v[`guidance-${id}`]]));
    const accountDistribution=Object.fromEntries(accountIds.filter(id=>v['cover-'+id]&&v['cover-'+id]!=='inherit'||v['topics-'+id])
      .map(id=>[id,{topics:splitTopics(v['topics-'+id]),coverMode:v['cover-'+id]||'inherit',coverFileId:v['cover-id-'+id]}]));
    return {name:v.name,projectId:v.projectId,goal:v.goal,direction:v.direction,language:v.language,accountIds,count:Number(v.count),frequency:v.frequency,zone:v.zone,startsAt:v.startsAt,publishAt:v.publishAt,policy:v.policy,
      ...(v.maxCredits?{maxCredits:Number(v.maxCredits)}:{}),...(v.totalCredits?{totalCredits:Number(v.totalCredits)}:{}),
      ...(v.model?{video:{model:v.model,ratio:production?.kind==='ai'?production.format:v.ratio,resolution:v.resolution,duration:Number(v.duration),audio:v.audio==='on'}}:{}),
      ...(production?{production}:{}),...(v.topicMode&&v.topicMode!=='legacy'?{topicSettings:{mode:v.topicMode,fixed:splitTopics(v.planTopics)}}:{}),
      publishTimes,accountGuidance,accountDistribution,entries};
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
  function confirmManage(plan,action){
    const enable=action==='enable';
    dialogData={entity:'manage',id:plan.id,revision:plan.revision,action,mode:context().mode};
    show(enable?'启用推广计划':'暂停推广计划',`<form class="automation-form workflow-form" data-content-form="manage">
      <div class="workflow-body"><div class="workflow-notice soft"><div><strong>${esc(plan.name)}</strong><p>${enable
        ? plan.policy==='auto'?'启用后会按期制作，到点自动发布。':'启用后会按期制作。成片排期后，待人工审核通过再发布。'
        : '暂停后停止尚未开始的制作。已经提交的生成、排期和审核仍可单独处理。'}</p></div></div>
      ${details([['剩余账号排期',plan.remaining],['已预留 / 总积分',plan.totalCredits!=null?`${plan.reservedCredits} / ${plan.totalCredits}`:null],['发布方式',policy(plan.policy)],['账号',plan.accountIds.map(accountName).join('、')]])}</div>
      ${dialogError}${footer(button('close','取消'),submitButton(enable?'确认启用':'确认暂停'))}</form>`,{subtitle:plan.projectName,compact:true});
  }
  function openCampaignBudget(plan,selectedIds=[],previous){
    const eligible=plan.runs.filter(run=>run.recoverGeneration);
    const selected=new Set(previous?.runIds??selectedIds);
    const maxCredits=previous?.maxCredits??plan.maxCredits,totalCredits=previous?.totalCredits??plan.totalCredits;
    dialogData={entity:'campaign-budget-preview',plan,mode:context().mode};
    show(selected.size?'重新制作所选排期':'预算与制作重试',`<form class="automation-form workflow-form"><div class="workflow-body workflow-split">
      <section><h3>视频生成预算</h3>
        ${input('maxCredits','单条生成积分上限',maxCredits,'number','required min="1" max="2000000000" step="1"')}
        ${input('totalCredits','计划总积分上限',totalCredits,'number','required min="1" max="2000000000" step="1"')}
        <p class="field-note">当前已预留 ${esc(plan.reservedCredits??0)} 积分。先前已提交的生成仍计入计划预算。新上限应用于后续生成。</p>
        ${eligible.length?input('planned',`新的发布时间（${plan.zone}，可选）`,previous?.planned,'datetime-local'):''}
        ${eligible.length?'<p class="field-note">留空沿用各账号的原排期。原时间已过时，请为本次所选项填写新的未来时间。</p>':''}
      </section><aside class="workflow-aside"><h3>选择要重试的排期</h3>
        ${eligible.length?`<div class="campaign-budget-runs">${eligible.map(run=>`<label class="campaign-budget-run">
          <input name="runIds" type="checkbox" value="${esc(run.id)}"${selected.has(run.id)?' checked':''}>
          <span><strong>第 ${esc(run.day)} 期 · ${esc(accountName(run.accountId))}</strong>
            <small>${esc(budgetReasons[run.budgetFailure]||run.error)}${run.credits!=null?' · 上次报价 '+esc(run.credits)+' 积分':''}</small>
            <small>原定发布 ${esc(formatDate?.(run.publishAt,run.zone)||'待确认')}</small></span></label>`).join('')}</div>`
          :'<p class="field-note">当前没有可重新提交制作的排期。</p>'}
        <p class="field-note">可以只保存预算。勾选排期后会重新获取报价，再由你确认。</p>
      </aside></div>${dialogError}${footer(button('close','取消'),submitButton('预览调整'))}</form>`,{subtitle:plan.name,wide:true});
  }
  function reviewCampaignBudget(data,body,preview){
    dialogData={...data,entity:'campaign-budget-save',body,preview};
    const groups=new Map();
    for(const item of preview.items){
      if(!groups.has(item.groupId))groups.set(item.groupId,[]);
      groups.get(item.groupId).push(item);
    }
    show('确认预算与重试范围',`<form class="automation-form workflow-form"><div class="workflow-body">
      ${details([['单条积分上限',`${preview.before.maxCredits} → ${preview.limits.maxCredits}`],
        ['计划总积分上限',`${preview.before.totalCredits} → ${preview.limits.totalCredits}`],['当前已预留',preview.reserved+' 积分'],
        ['本次重试报价',preview.credits+' 积分'],['预计合计',preview.reserved+preview.credits+' 积分']])}
      ${preview.issues.map(issue=>`<p class="form-error">${esc(issue)}</p>`).join('')}
      ${groups.size?`<h3>所选账号排期</h3><div class="campaign-budget-groups">${[...groups.values()].map(items=>`<section class="campaign-form-section">
        <div class="detail-title"><h3>第 ${esc(items[0].day)} 期 · ${esc(items[0].theme)}</h3>
        <span class="badge blue">${items[0].reuse?'复用已有生成 · 0 积分':esc(items[0].credits)+' 积分 · '+items.length+' 个排期'}</span></div>
        <ul class="campaign-budget-destinations">${items.map(item=>`<li><strong>${esc(accountName(item.accountId))}</strong>
          <span>${esc(formatDate?.(item.publishAt,item.zone)||'待确认')} · ${esc(policy(item.policy))}</span></li>`).join('')}</ul></section>`).join('')}</div>
        <p class="field-note">提交前会再次报价。报价高于本次确认金额时，排期会等待重新确认。重试后按原发布方式处理，请核对各账号的时间和审核要求。</p>`:'<p class="field-note">本次只更新预算。</p>'}
      </div>${dialogError}${footer(button('campaign-budget-back','返回调整'),preview.token?submitButton(groups.size?'确认并重试所选排期':'保存预算'):'')}</form>`,
    {subtitle:data.plan.name,wide:true});
  }
  function openGroupReview(id,chosen=[]){
    const selected=detail.runs.filter(run=>run.productionId===id&&run.reviewable&&!run.replaced&&!run.remade);
    if(!selected.length)return;
    const {recording,generationId,theme}=selected[0];
    const mode=context().mode;
    dialogData={entity:'group-review',id:detail.id,mode,productionId:id,selected};
    const url=recording&&appPath?`${appPath}api/recordings/${recording.batchId}/${recording.purpose}/video?mode=${mode}&v=${recording.revision}`:
      (generationId&&context().video?.(generationId)?.url);
    show('审核共用成片与账号排期',`<form class="automation-form workflow-form">
      <div class="workflow-body workflow-split"><section><h3>核对成片</h3>
      ${url?`<video class="campaign-review-video" controls playsinline preload="metadata" src="${esc(url)}"></video>${recording?`<p class="field-note">第 ${esc(recording.revision)} 版</p>`:''}`:
        generationId?`<a href="#tasks/${esc(selected[0].publicationId)}" data-content-action="close" class="button">在发布任务中预览视频</a>`:'<p class="field-note">暂无可预览的成片。</p>'}</section>
      <aside class="workflow-aside"><div class="detail-title"><h3>选择要通过的账号</h3><span data-group-selected role="status">已选 ${chosen.length} 个</span></div>
      ${selected.map(run=>`<article class="campaign-review-account"><label class="check-field"><input name="reviewIds" value="${esc(run.id)}" type="checkbox"${chosen.includes(run.id)?' checked':''}><strong>${esc(accountName(run.accountId))}</strong></label>
        <small>${esc(formatDate?.(run.publishAt,run.zone)||'时间待查')} · ${context().accounts.some(account=>account.id===run.accountId&&context().mayPublish(account))?'已授权':'请核对账号授权'}</small>
        <p><strong>${esc(run.publishedCopy?.title??run.title)}</strong></p>
        ${(run.publishedCopy?.description??run.description)?`<p class="content-copy">${esc(run.publishedCopy?.description??run.description)}</p>`:''}
        ${run.topicNote?`<p class="field-note">${esc(run.topicNote)}</p>`:''}
        ${run.coverUrl?`<img src="${esc(run.coverUrl)}" alt="该账号的封面" width="80" loading="lazy">`:''}
        <a href="#automation/${esc(run.ruleId)}/${esc(run.id)}" data-content-action="close" class="text-button">单独编辑、改期或退回</a></article>`).join('')}
      <p class="field-note">未勾选的账号继续待审。</p></aside></div>
      ${dialogError}${footer(button('close','取消'),`<button type="submit" class="button primary"${chosen.length?'':' disabled'}>核对通过范围</button>`)}</form>`,
      {subtitle:`${selected[0].day?'第 '+selected[0].day+' 期 · ':''}${theme}`,wide:true});
  }
  function confirmGroupReview(data,chosen){
    const approved=data.selected.filter(run=>chosen.includes(run.id));
    dialogData={...data,entity:'approve-group',chosen};
    show('确认通过所选排期',`<form class="automation-form workflow-form"><div class="workflow-body">
      <div class="workflow-notice soft"><div><strong>${approved.length} 个账号将按所列时间发布</strong><p>未选的账号继续待审。</p></div></div>
      ${approved.map(run=>`<div class="campaign-review-account"><strong>${esc(accountName(run.accountId))}</strong>
        <p>${esc(formatDate?.(run.publishAt,run.zone)||'时间待查')} · ${esc(run.zone)}</p></div>`).join('')}</div>
      ${dialogError}${footer(button('group-review-back','返回审核'),submitButton('通过所选排期'))}</form>`,
      {subtitle:approved[0].theme,compact:true});
  }
  function openSourceUpdate(plan,initialDay=0,previous){
    const project=projects.find(item=>item.id===plan.projectId),days=refreshableDays(plan);
    const chosen=previous?.days||[initialDay];
    dialogData={entity:'source-update',mode:context().mode,plan,days};
    show('更新未制作期次',`<form class="automation-form workflow-form"><div class="workflow-body workflow-split"><section>
      <h3>选择更新范围</h3>
      ${days.map(day=>`<fieldset class="campaign-review-account"><legend>第 ${day} 期 · ${esc(plan.entries[day-1].theme)}</legend>
        <label class="check-field"><input name="days" value="${day}" type="checkbox"${chosen.includes(day)?' checked':''}>更新本期</label>
        ${plan.productions?.[day-1]?.some(group=>group.kind==='recording')?`<label>源视频<select name="file-${day}">${option('','沿用原片',previous?.files?.[day])}${(project?.recordings||[]).map(file=>option(file.id,file.name,previous?.files?.[day])).join('')}</select></label>`:''}
      </fieldset>`).join('')}
      ${!days.length?'<p class="field-note">暂无可更新的期次。</p>':'<p class="field-note">已开始制作的期次继续使用原资料。</p>'}
      </section><aside class="workflow-aside"><h3>应用新版资料</h3>
      <label class="check-field"><input type="checkbox" name="project"${previous?.project!==false?' checked':''}>使用最新项目资料</label>
      ${plan.productions?`<label class="check-field"><input type="checkbox" name="positioning"${previous?.positioning!==false?' checked':''}>使用最新账号定位</label>`:''}
      </aside></div>
      ${dialogError}${footer(button('close','取消'),days.length?submitButton('预览更新范围'):'')}</form>`,
      {subtitle:plan.name,wide:true});
  }
  async function confirmSourceUpdate(body,preview,projectId){
    const mode=context().mode,hasAssets=preview.changes.some(item=>item.groups.some(group=>group.kind==='existing'));
    const batches=hasAssets?await request('projects/'+projectId+'/recordings',undefined,mode):[];
    if(mode!==context().mode)return;
    const versions=batches.flatMap(batch=>batch.clips.flatMap(clip=>clip.history.filter(version=>version.review?.status==='approved')
      .map(version=>({value:assetValue({batchId:batch.id,purpose:clip.purpose,revision:version.revision}),label:`${version.title||clip.title} · 第 ${version.revision} 版`}))));
    dialogData={entity:'apply-source-update',mode,projectId,preview,body:{...body,token:preview.token}};
    show('核对更新范围',`<form class="automation-form workflow-form"><div class="workflow-body">
      <p class="field-note">本次只更新所选期次，发布时间沿用计划。</p>
      ${preview.changes.map(item=>`<section class="campaign-update-card">
      <h3>第 ${item.day} 期 · ${esc(item.theme)}</h3>
      <div class="workflow-pair"><div class="workflow-before"><small>当前项目资料</small><p>第 ${item.from} 版</p></div>
        <div class="workflow-before campaign-new-version"><small>应用后</small><p>第 ${item.to} 版</p></div></div>
      ${item.fields.length?`<p>更新资料：${esc(item.fields.join('、'))}</p>`:''}
      ${item.accounts.length?`<p>更新定位：${esc(item.accounts.join('、'))}</p>`:''}
      ${(item.warnings||[]).map(note=>`<p class="field-note">${esc(note)}</p>`).join('')}
      ${item.issue?`<p class="form-error">${esc(item.issue)}</p>`:''}
      ${item.groups.filter(group=>group.kind==='existing').map(group=>{
        const ids=group.accounts.map(account=>account.id).sort(),value=assetValue(group.asset);
        return `<label>${esc(ids.map(accountName).join('、'))} · 成片版本<select name="refresh-asset-${item.day}-${ids.join(',')}">
          ${option('','请选择已审核成片',value)}${versions.map(version=>option(version.value,version.label,value)).join('')}</select></label>`;
      }).join('')}
      ${productionList([item.groups])}</section>`).join('')}</div>
      ${dialogError}${footer(button('source-update-back','上一步'),
        (hasAssets?'<button type="submit" name="refreshAction" value="preview" class="button">重新预览成片</button>':'')+
        (preview.ready?'<button type="submit" name="refreshAction" value="confirm" class="button primary">确认更新所选期次</button>':''))}</form>`,
      {subtitle:detail?.name||'',wide:true});
  }
  function renderAgentCard(card,index,active){
    if(!card)return '';
    const isProject=card.entity==='project',label=isProject?'项目':'推广计划',route=isProject?'projects':'campaigns';
    const panel=(title,body)=>`<div class="inner-card automation-chat-card"><h3>${esc(title)}</h3>${body}</div>`;
    const confirm=text=>card.ready?`<button type="button" class="button primary" data-action="content-confirm" data-id="${index}">${esc(text)}</button>`:'';
    if(card.kind==='saved')return panel(card.name,`<a class="text-button" href="#${route}/${esc(card.id)}">查看${label}</a>`);
    if(card.kind==='list')return panel(label+'列表',`${card.items.map(item=>`<div class="automation-chat-row">
      <a class="text-button" href="#${route}/${esc(item.id)}">${esc(item.name)}</a>${item.state?` · ${esc(statusLabels[item.state]||item.state)}`:''}
      ${item.facts?`<p class="content-copy">${esc(item.facts)}</p>`:''}
      ${item.intake?details([['资料来源',item.intake.sources.map(source=>source.name).join('、')],
        ['待补或待核对',item.intake.fields.filter(field=>['missing','check'].includes(field.status)).map(field=>field.label).join('、')]]):''}
      ${item.usage?usageReport(item.usage):''}
      ${(item.runs||[]).map(run=>{
        const next=run.recoverGeneration?'可重做视频':run.retryable?'可重试分发':run.canReplaceMedia?'可换片':run.status==='unknown'?'先核对原任务':'';
        return `<p><a class="text-button" href="#automation/${esc(run.ruleId)}/${esc(run.id)}">${esc(run.theme)} · ${esc(accountName(run.accountId))} · ${esc(statusLabels[run.status]||run.status)}</a>
          ${next?`<small> · ${esc(next)}</small>`:''}${run.error?`<br>${esc(run.error)}`:''}</p>`;
      }).join('')}${item.runCount>item.runs?.length?`<p class="field-note">共 ${esc(item.runCount)} 条匹配，当前显示最近 ${item.runs.length} 条。</p>`:''}</div>`).join('')}
      <a class="text-button" href="#${route}">查看全部</a>`);
    if(!active)return '';
    const messages=(items=[],css='field-note')=>items.map(item=>`<p class="${css}">${esc(item)}</p>`).join('');
    if(card.kind==='intake'){
      const fieldStatus={found:'已提取',missing:'待补充',check:'有冲突，待核对'};
      return panel(card.action==='append'?'补充项目资料':card.action==='rework'?'重新整理项目资料':'导入项目资料',`<div data-agent-intake>
        ${details([['项目',card.name],['行业模板',card.industryLabel]])}
        ${card.sources?.length?`<details><summary>资料来源（${card.sources.length}）</summary>${card.sources.map(source=>`<p>${esc(source.name)}${source.error?' · '+esc(source.error):source.limited?' · 已读取部分内容':''}</p>`).join('')}</details>`:''}
        ${messages(card.warnings)}${messages(card.missing)}
        ${(card.fields||[]).map(field=>`<details class="project-evidence" data-agent-intake-field="${esc(field.key)}"${field.key==='name'||field.status==='check'?' open':''}>
          <summary>${esc(field.label)} · ${esc(fieldStatus[field.status]||field.status)}</summary>
          ${field.before&&field.before!==field.value?`<p>当前资料 ${esc(field.before)}</p>`:''}
          <label class="check-field"><input type="checkbox"${field.selected?' checked':''}>保存此项</label>
          ${textarea('value','核对后的内容',field.value,field.max)}
          ${[...(field.evidence||[]),...(field.alternatives||[])].map(item=>`<p class="field-note">${esc(item.sourceName||'原文')} · ${esc(item.quote||item.value)}</p>`).join('')}
        </details>`).join('')}${confirm('确认保存所选资料')}</div>`);
    }
    if(card.kind==='action'){
      const preview=card.preview;
      if(card.action==='budget'){
        return panel('核对预算与重试范围',`<p>${esc(card.name)}</p>${details([['单条积分上限',`${preview.before.maxCredits} → ${preview.limits.maxCredits}`],
          ['计划总积分上限',`${preview.before.totalCredits} → ${preview.limits.totalCredits}`],['已预留积分',preview.reserved],['本次重试报价',preview.credits]])}
          ${messages(preview.issues,'form-error')}
          ${preview.items.map(item=>`<p>第 ${esc(item.day)} 期 · ${esc(accountName(item.accountId))} · ${esc(formatDate?.(item.publishAt,item.zone)||'待确认')} · ${esc(policy(item.policy))}</p>`).join('')}
          ${preview.items.length?'<p class="field-note">提交前会再次核对报价。重试沿用各账号的发布审核方式。</p>':''}
          ${confirm(preview.items.length?'确认并重试所选排期':'确认更新预算')}`);
      }
      if(card.action==='refresh'){
        return panel('核对未制作期次',`<p>${esc(card.name)}</p>${preview.changes.map(item=>`<section class="campaign-update-card">
          <h4>第 ${esc(item.day)} 期 · ${esc(item.theme)}</h4>${details([['项目资料版次',`${item.from} → ${item.to}`],
          ['更新资料',item.fields.join('、')],['更新定位',item.accounts.join('、')]])}
          ${productionList([item.groups])}${messages(item.warnings)}${item.issue?messages([item.issue],'form-error'):''}</section>`).join('')}
          ${confirm('确认更新所选期次')}`);
      }
      const action=card.action==='enable'?'启用':'暂停';
      return panel(action+'推广计划',`<p>${esc(card.name)}</p>${details([['剩余排期',card.remaining],['总积分上限',card.totalCredits],['发布方式',policy(card.policy)],['账号',card.accountIds?.map(accountName).join('、')]])}
        <p class="field-note">${card.action==='enable'?(card.policy==='auto'?'启用后按计划制作并自动提交发布。':'启用后按计划制作，发布前仍需人工审核。'):'已开始的执行可在任务记录中管理。'}</p>${confirm('确认'+action)}`);
    }
    const p=card.proposal||{};
    if(isProject){
      return panel('项目草稿',`${details(Object.entries(projectLabels).map(([key,name])=>[name,p[key]]))}
        ${fileChips(card.files)}${card.recordings?.length?'<h4>源视频</h4>'+fileChips(card.recordings):''}
        ${messages(card.missing)}${messages(card.issues,'form-error')}${confirm('确认保存项目')}`);
    }
    const rows=Object.entries(planLabels).map(([key,name])=>[name,key==='projectId'?card.projectName||p[key]:
      key==='language'&&p[key]==='auto'?'按账号国家':key==='frequency'&&p[key]?p[key]==='daily'?'每天':'每周':key==='policy'&&p[key]?policy(p[key]):p[key]]);
    return panel(card.action==='copy'?'下一阶段推广计划草稿':'推广计划草稿',`${details([...rows,
      ['目标账号',(card.accounts||[]).map(a=>`${a.platform||''} · ${a.name}`).join('、')],['视频模型',card.modelName||p.video?.model],
      ['AI 视频规格',p.video?.model?[p.video.ratio,p.video.resolution,p.video.duration===-1?'自动时长':p.video.duration&&p.video.duration+' 秒'].filter(Boolean).join(' · '):''],
      ['账号排期数',card.slots],['制作数',card.productions?.length?card.productions.flat().length:card.slots],
      ['话题设置',topicModes[p.topicSettings?.mode]]])}
      ${planPreviewMarkup(p,card,card.recordings||[],card.versions||[],false)}${confirm('确认保存推广计划')}`);
  }
  document.addEventListener('click',async event=>{const control=event.target.closest('[data-content-action]');if(!control||busy||control.disabled)return;const {contentAction:action,id}=control.dataset;try{
    if(action==='close'){dialog.close();return;}
    if(action==='preview-project-asset'){
      const recording=control.dataset.group==='recording';
      const project=projects.find(item=>item.id===selection);
      const items=control.dataset.group==='intake'?intakeForm?.pictures:
        dialog.contains(control)?(recording?sourceFiles:files):(recording?project?.recordings:project?.files);
      openMaterial(items?.find(item=>item.id===id),control);return;
    }
    if(action==='remove-file'||action==='remove-source'){
      const recording=action==='remove-source',items=recording?sourceFiles:files,index=items.findIndex(item=>item.id===id);
      if(index<0)return;
      items.splice(index,1);paintFiles();
      const next=dialog.querySelectorAll(`[data-content-action="${action}"]`);
      (next[Math.min(index,next.length-1)]||dialog.querySelector(`[name="${recording?'recordingUpload':'referenceUpload'}"]`))?.focus();
      return;
    }
    if(action==='positioning'){await editPositioning(id);return;}
    if(action==='review-group'){openGroupReview(id);return;}
    if(action==='campaign-budget'){if(detail)openCampaignBudget(detail,id?[id]:[]);return;}
    if(action==='retry-period'){if(detail)openCampaignBudget(detail,detail.runs.filter(run=>run.day===Number(id)&&run.recoverGeneration).map(run=>run.id));return;}
    if(action==='campaign-budget-back'){openCampaignBudget(dialogData.plan,[],dialogData.body);return;}
    if(action==='group-review-back'){openGroupReview(dialogData.productionId,dialogData.chosen);return;}
    if(action==='source-update-back'){openSourceUpdate(detail,0,dialogData.body);return;}
    if(action==='refresh-sources'||action==='refresh-period'){openSourceUpdate(detail,Number(id)||0);return;}
    if(action==='campaign-list'){
      main.querySelector('.campaign-page').classList.add('campaign-list-open');
      main.querySelector('#content-list').scrollTop=campaignScroll;
      (main.querySelector('.content-list-row.selected')||main.querySelector('[data-campaign-search]')).focus();return;
    }
    if(action==='campaign-tab'||action==='campaign-pending'){
      campaignTab=action==='campaign-tab'?id:'schedule';
      if(action==='campaign-pending')campaignDay=Number(id)||0;
      renderCampaignDetail(main.querySelector('#content-detail'),detail);
      main.querySelector(action==='campaign-tab'?'#campaign-tab-'+id:'[data-campaign-day]')?.focus();return;
    }
    if(action==='project-usage'){
      const mode=context().mode;
      const project=projects.find(item=>item.id===id);
      if(!project)return;
      control.setAttribute('aria-busy','true');
      control.disabled=true;
      try{
        const usage=await request('campaigns/usage?projectId='+encodeURIComponent(id),undefined,mode);
        if(mode!==context().mode||context().page!=='projects'||!control.isConnected)return;
        const totals=usage.totals;
        const metrics=[['关联计划',campaigns.filter(plan=>plan.projectId===id).length],
          ['原片分析',totals.recordingAnalysis?.count??0],['成片渲染',totals.render?.count??0],['账号排期',totals.distribution?.count??0]];
        control.disabled=false;
        show('项目用量',`<div class="workflow-body">${usageCards(usage,metrics,'project-usage')}</div>`,
          {subtitle:project.name,projectUsage:true});
        opener=control;
      }finally{
        control.disabled=false;
        control.removeAttribute('aria-busy');
      }
      return;
    }
    if(action==='copy'){
      const {id:previousId,revision,startsAt,...plan}=detail;
      await editPlan({...plan,name:`${plan.name.slice(0,70)} · 下一阶段`,startsAt:''});return;
    }
    if(action==='distribution'||action==='prepare-assets'){await previewPlan(dialog.querySelector('form'),action==='prepare-assets');return;}
    if(action==='plan-field'){
      const field=dialog.querySelector('form').elements.namedItem(id);
      if(!field)return;
      for(let section=field.closest('details');section;section=section.parentElement.closest('details'))section.open=true;
      field.focus();return;
    }
    if(action==='plan-back'){
      const form=dialog.querySelector('form');showPlanStep(form,dialogData.step-1,true);return;
    }
    if(action==='project-tab'){
      projectTab=id;
      renderProjectDetail(main.querySelector('#content-detail'),projects.find(project=>project.id===selection));
      main.querySelector('#project-tab-'+id).focus();return;
    }
    if(action==='project-list'){
      main.querySelector('.project-page').classList.add('project-list-open');
      main.querySelector('#content-list').scrollTop=listScroll;
      (main.querySelector('.content-list-row.selected')||main.querySelector('[data-project-search]')).focus();return;
    }
    if(action==='select'){
      if(page==='projects'){
        listScroll=main.querySelector('#content-list').scrollTop;
        main.querySelector('.project-page').classList.remove('project-list-open');
        if(document.defaultView.location.hash===`#projects/${id}`){main.querySelector('#content-detail h2')?.focus();return;}
        projectTab='info';
      }
      if(page==='campaigns'){
        campaignScroll=main.querySelector('#content-list').scrollTop;
        main.querySelector('.campaign-page').classList.remove('campaign-list-open');
        if(document.defaultView.location.hash===`#campaigns/${id}`){main.querySelector('#content-detail h2')?.focus();return;}
        campaignDay=0;campaignTab='schedule';
      }
      selection=id;detail=null;loadTicket++;document.defaultView.location.hash=`#${page}/${id}`;return;
    }
    if(action==='new'){if(page==='projects')await openIntake();else await editPlan();return;}
    if(action==='intake'||action==='rework'){const project=projects.find(item=>item.id===id);await openIntake(project,action==='rework'?'rework':'append');return;}
    if(action==='manual-project'){editProject({...intakeForm.project,files:[...(intakeForm.project.files||[]),...intakeForm.pictures]});return;}
    if(action==='remove-intake-picture'){
      intakeForm.pictures=intakeForm.pictures.filter(item=>item.id!==id);
      paintIntakePictures();dialog.querySelector('[name="intakePictures"]').focus();return;
    }
    if(action==='remove-intake-doc'){
      const index=intakeForm.documents.findIndex(item=>item.fileId===id);
      intakeForm.documents=intakeForm.documents.filter(item=>item.fileId!==id);
      paintIntakeDocuments();
      const buttons=dialog.querySelectorAll('[data-content-action="remove-intake-doc"]');
      (buttons[Math.min(index,buttons.length-1)]||dialog.querySelector('[name="intakeUpload"]')).focus();return;
    }
    if(action==='use-intake-value'){
      const [key,index]=id.split('/');
      const item=dialogData.result.fields.find(field=>field.key===key);
      const form=dialog.querySelector('form');
      form.elements['value-'+key].value=item.alternatives[Number(index)].value;
      form.elements['confirm-'+key].checked=true;
      return;
    }
    if(action==='find-intake-field'){
      const fields=dialog.querySelector('form').elements;
      const field=fields['value-'+id]||(id==='name'?fields.name:null);
      const more=field?.closest('details');if(more)more.open=true;
      field?.focus();return;
    }
    if(action==='back-intake'){rememberReview(dialog.querySelector('form'));renderIntake();return;}
    if(action==='new-plan'){await editPlan({projectId:id});return;}
    if(action==='creation-list'){
      main.querySelector('.creation-page').classList.add('creation-list-open');
      main.querySelector('[data-creation-search]').focus();return;
    }
    if(action==='creation-select'){
      const panel=main.querySelector('.creation-page');
      if(id===creationProject){panel.classList.remove('creation-list-open');panel.querySelector('[data-creation-heading]').focus();}
      else document.defaultView.location.hash=`#creation/${id}`;
      return;
    }
    if(action==='creation-new'){
      main.querySelector('.creation-page').classList.remove('creation-list-open');
      recordings?.newSource();return;
    }
    if(action==='recording'){recordings?.open(projects.find(p=>p.id===id),context().mode);return;}
    if(action==='edit'){if(page==='projects')editProject(projects.find(p=>p.id===id));else await editPlan(detail);return;}
    if(['enable','pause'].includes(action)){const plan=detail?.id===id?detail:await request(`campaigns/${id}`);confirmManage(plan,action);return;}
    if(action==='suggest'){const form=dialog.querySelector('form'),value=formPlan(form);if(!value.projectId||!value.goal||!value.direction||!value.count){error('请先填写项目、推广目标、创作方向和期数。');return;}setBusy(true);try{const result=await request('campaigns/suggest',{projectId:value.projectId,goal:value.goal,direction:value.direction,language:value.language,count:value.count,...(value.accountIds.length?{accountIds:value.accountIds}:{})},dialogData.mode);form.elements.entries.value=entriesText(result.entries);invalidatePreview(form);notify('已制定内容排期，请检查并按需编辑。');}finally{setBusy(false);}return;}
  }catch(failure){error(failure.message);}});
  main.addEventListener('input',event=>{
    if(event.target.matches('[data-creation-search]')){
      creationQuery=event.target.value;renderCreationRows();
    }
    if(event.target.matches('[data-project-search]')){
      projectQuery=event.target.value;listScroll=0;renderProjectRows();main.querySelector('#content-list').scrollTop=0;
    }
    if(event.target.matches('[data-campaign-search]')){
      campaignQuery=event.target.value;campaignScroll=0;renderCampaignRows();main.querySelector('#content-list').scrollTop=0;
    }
  });
  main.addEventListener('change',event=>{
    if(event.target.matches('[data-campaign-filter]')){
      campaignFilter=event.target.value;campaignScroll=0;renderCampaignRows();main.querySelector('#content-list').scrollTop=0;
    }
    if(event.target.matches('[data-campaign-day]')&&detail){
      campaignDay=Number(event.target.value);
      main.querySelector('[data-campaign-periods]').innerHTML=campaignPeriods(detail,campaignDay);
    }
  });
  main.addEventListener('keydown',event=>{
    if(!event.target.matches('.project-tabs [data-content-action][role="tab"]'))return;
    const tabs=[...event.target.parentElement.children],index=tabs.indexOf(event.target);
    const next={ArrowLeft:(index+tabs.length-1)%tabs.length,ArrowRight:(index+1)%tabs.length,Home:0,End:tabs.length-1}[event.key];
    if(next!=null){event.preventDefault();tabs[next].click();}
  });
  dialog.addEventListener('input',event=>{
    const field=event.target,form=field.form;
    if(form?.dataset.contentForm==='intake'&&['urls','notes'].includes(field.name))updateIntakeCount(form);
    if(form?.dataset.contentForm!=='campaign')return;
    if(field.name==='accountSearch')filterAccounts(form);
    else if(!field.name.startsWith('account-'))invalidatePreview(form);
    budget(form);
  });
  dialog.addEventListener('change',async event=>{
    const field=event.target,form=field.form;
    if(field.name==='topicMode'&&form?.dataset.contentForm==='campaign')form.querySelector('[data-plan-fixed-topics]').hidden=['off','legacy'].includes(field.value);
    if(field.name==='reviewIds'&&dialogData?.entity==='group-review'){
      const count=form.querySelectorAll('[name="reviewIds"]:checked').length;
      form.querySelector('[data-group-selected]').textContent='已选 '+count+' 个';
      form.querySelector('button[type="submit"]').disabled=!count;
    }
    if(field.name.startsWith('refresh-asset-')&&dialogData?.entity==='apply-source-update'){
      dialogData.assetChanged=true;
      const confirm=form.querySelector('[name="refreshAction"][value="confirm"]');
      if(confirm)confirm.disabled=true;
    }
    if(form?.dataset.contentForm==='intake'){
      if(field.name==='industry')paintIntakeTemplate();
      if(field.name==='intakePictures'&&field.files?.length){
        const items=Array.from(field.files);
        field.value='';
        if(items.length+intakePictureIds().length>9){error('每个项目最多添加 9 个参考素材。');return;}
        if(items.some(item=>materialInfo(item).type!=='image')){error('请选择 JPG、PNG、WebP 或 AVIF 图片。');return;}
        clearError();setBusy(true);
        const current=intakeForm,failures=[];
        try{
          for(const item of items){
            try{current.pictures.push(await upload(item,'media','project-reference',current.project.id));}
            catch(failure){failures.push(item.name+'：'+failure.message);}
          }
          if(current!==intakeForm||!form.isConnected)return;
          paintIntakePictures();
          if(failures.length)error(failures.join('；'));
        }finally{setBusy(false);}
      }
      if(field.name==='intakeUpload'&&field.files?.length){
        const items=Array.from(field.files);
        field.value='';
        if(items.length+intakeForm.documents.length>10){error('每次最多添加 10 份文档。');return;}
        clearError();
        const status=form.querySelector('[data-intake-upload-status]'),data=intakeForm,failures=[];
        status.hidden=false;
        setBusy(true);
        try{
          for(const [index,item] of items.entries()){
            status.textContent=`正在上传 ${index+1} / ${items.length}`;
            try{
              const file=await upload(item,'document','project-document',data.project.id);
              data.documents.push({kind:'document',fileId:file.id,name:file.name,size:file.size??item.size});
            }catch(failure){failures.push(item.name+'：'+failure.message);}
            if(data===intakeForm&&form.isConnected)paintIntakeDocuments();
          }
          if(failures.length)error(failures.join('；'));
        }finally{status.hidden=true;setBusy(false);}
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
          const result=await upload(file,'media','campaign-cover',dialogData.original?.id);
          form.elements['cover-id-'+id].value=result.id;form.elements['cover-'+id].value='custom';
          form.querySelector('[data-cover-label="'+id+'"]').textContent=result.name;
          invalidatePreview(form);
        }catch(failure){error(failure.message);}finally{setBusy(false);}
        return;
      }
      if(field.name==='model')modelFields(form);
      if(['accountIds','account-platform','account-country'].includes(field.name))filterAccounts(form);
      if(field.name==='projectId'){
        sourceChoices(form);form.querySelector('[data-distribution]').replaceChildren();
        form.querySelector('[data-period-sources]').replaceChildren();form.querySelector('[data-period-copy]').replaceChildren();
        form.querySelector('[data-asset-help]').hidden=true;
        dialogData.original={};dialogData.groups=[];dialogData.periodThemes=[];
      }
      if(!field.name.startsWith('account-'))invalidatePreview(form);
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
    const source=field.name==='recordingUpload'?'project-recording':'project-reference';
    try{for(const file of incoming)target.push(await upload(file,'media',source,dialogData.original?.id||dialogData.id));}
    catch(failure){error(failure.message);}finally{paintFiles();setBusy(false);}
  });
  dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  dialog.addEventListener('submit',async event=>{event.preventDefault();if(busy||!dialogData||dialogData.mode!==context().mode)return;const data=dialogData,form=event.target;let route,body;
    if(data.entity==='campaign'&&data.step<2){
      clearError();
      const panel=form.querySelector('[data-plan-step="'+data.step+'"]');
      const invalid=[...panel.querySelectorAll('input,select,textarea')].find(field=>!field.closest('[hidden]')&&!field.checkValidity());
      if(invalid){invalid.closest('details')?.setAttribute('open','');invalid.reportValidity();return;}
      if(!data.step){
        const selected=form.querySelectorAll('[name="accountIds"]:checked').length;
        if(!selected||selected>20){error('请选择 1～20 个目标账号。');return;}
        showPlanStep(form,1,true);return;
      }
      try{await previewPlan(form);}catch(failure){error(failure.message);}
      return;
    }
    if(data.entity==='intake'){
      clearError();
      const fields=new document.defaultView.FormData(form);
      const {kind,project,documents}=intakeForm;
      const industry=fields.get('industry'),notes=fields.get('notes')||'',urlText=fields.get('urls')||'';
      const chosen=fields.getAll('existingSource').map(Number);
      Object.assign(intakeForm,{industry,notes,urls:urlText,chosen});
      const urls=intakeLinks(urlText);
      const sources=kind==='rework'?chosen.map(index=>project.intake.sources[index]).filter(Boolean):
        [...(notes.trim()?[{kind:'notes',notes}]:[]),...documents,...urls.map(url=>({kind:'url',url}))];
      if(!sources.length&&intakeForm.pictures.length){
        if(!project.id){editProject({...project,files:intakeForm.pictures});return;}
        setBusy(true);
        try{
          await request('projects/save',{id:project.id,revision:project.revision,fileIds:intakePictureIds()},data.mode);
          dialog.close();notify('参考图片已保存。');await refresh();
        }catch(failure){error(failure.message);}finally{setBusy(false);}
        return;
      }
      if(!sources.length||sources.length>12){error('请添加 1～12 份文档、链接或粘贴文字。');return;}
      const {id,revision}=intakeForm.project;
      const key=JSON.stringify([industry,sources]);
      if(intakeForm.review?.key===key&&Date.now()-intakeForm.review.created<120_000){reviewIntake(intakeForm.review.result);return;}
      setBusy(true);
      const submit=form.querySelector('button[type="submit"]');
      const label=submit.textContent;
      submit.textContent='正在整理资料…';
      try {
        const result=await request('projects/analyze',{id,revision,sources,industry,preserveSources:Boolean(id)},data.mode);
        if(dialogData===data&&data.mode===context().mode&&dialog.open){
          intakeForm.review={key,created:Date.now(),result};reviewIntake(result);
        }
      }catch(failure){error(failure.message);}
      finally{submit.textContent=label;setBusy(false);}
      return;
    }
    if(data.entity==='group-review'){
      const chosen=new document.defaultView.FormData(form).getAll('reviewIds');
      if(!chosen.length){error('请先勾选要通过的排期。');return;}
      confirmGroupReview(data,chosen);return;
    }
    if(data.entity==='approve-group'){
      const items=data.selected.filter(run=>data.chosen.includes(run.id)).map(run=>({id:run.id,publicationId:run.publicationId}));
      setBusy(true);
      try{await request('campaigns/approve-group',{id:data.id,productionId:data.productionId,items},data.mode);dialog.close();await refresh();notify('所选账号排期已通过审核。');}
      catch(failure){error(failure.message);}finally{setBusy(false);}
      return;
    }
    if(data.entity==='campaign-budget-preview'||data.entity==='campaign-budget-save'){
      clearError();
      const values=new document.defaultView.FormData(form);
      setBusy(true);
      try {
        if(data.entity==='campaign-budget-preview'){
          const body={id:data.plan.id,revision:data.plan.revision,maxCredits:Number(values.get('maxCredits')),
            totalCredits:Number(values.get('totalCredits')),runIds:values.getAll('runIds'),planned:values.get('planned')||null};
          const preview=await request('campaigns/budget-preview',body,data.mode);
          if(dialogData===data&&dialog.open&&context().mode===data.mode)reviewCampaignBudget(data,body,preview);
        }else if(data.preview.token){
          await request('campaigns/budget',{id:data.plan.id,token:data.preview.token},data.mode);
          dialog.close();
          await refresh();
          notify(data.preview.items.length?'预算已更新，所选排期已进入重试队列。':'积分预算已更新。');
        }
      }catch(failure){error(failure.message);}finally{setBusy(false);}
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
      const confirmedFields={};
      if(formFields.has('name'))confirmedFields.name=formFields.get('name').trim();
      for(const item of data.result.fields)if(formFields.has('confirm-'+item.key))confirmedFields[item.key]=formFields.get('value-'+item.key);
      const {id,revision}=intakeForm.project;
      route='projects/save';
      body={id,revision,intakeId:data.result.id,confirmedFields};
      if(intakeForm.pictures.length)body.fileIds=intakePictureIds();
    }
    else if(data.entity==='project'){route='projects/save';body={...Object.fromEntries(new document.defaultView.FormData(form)),fileIds:files.map(f=>f.id),recordingFileIds:sourceFiles.map(f=>f.id),id:data.id,revision:data.revision};delete body.referenceUpload;delete body.recordingUpload;}
    else if(data.entity==='campaign'){
      if(!data.reviewed?.ready){error('请先预览并核对制作分组与账号排期。');return;}
      route='campaigns/save';body={...formPlan(form),id:data.id,revision:data.revision,expectedProjectRevision:data.reviewed.projectRevision??selectedProject(form)?.revision,expectedPositioning:data.positioning};
    }
    else{route='campaigns/manage';body={id:data.id,revision:data.revision,action:data.action};}
    setBusy(true);try{const saved=await request(route,body,data.mode);dialog.close();notify(data.entity==='campaign'?'推广计划已保存，请单独确认启用。':'已保存。');const destination=['project','intake-review'].includes(data.entity)?'projects':'campaigns';selection=saved.id;if(context().page!==destination||document.defaultView.location.hash!==`#${destination}/${saved.id}`)document.defaultView.location.hash=`#${destination}/${saved.id}`;else await refresh();}catch(failure){error(failure.message);}finally{setBusy(false);}
  });
  async function openRecording(projectId, batchId) {
    const mode = context().mode;
    const project = await request(`projects/${projectId}`, undefined, mode);
    if (mode === context().mode) return recordings?.open(project, mode, batchId);
  }
  function renderCreationRows(){
    const list=main.querySelector('[data-creation-projects]');
    if(!list)return;
    const query=creationQuery.trim().toLowerCase();
    const matches=projects.filter(project=>project.name.toLowerCase().includes(query));
    list.innerHTML=matches.length?matches.map(project=>`<button type="button" class="content-list-row${creationProject===project.id?' selected':''}"
      aria-pressed="${creationProject===project.id}" data-content-action="creation-select" data-id="${esc(project.id)}"><strong>${esc(project.name)}</strong>
      <small>${project.recordings?.length ? `${project.recordings.length} 段源视频` : '可上传源视频'}</small></button>`).join('')
      :`<p class="empty-note">${projects.length?'没有找到匹配的项目。':'创建项目后即可开始制作。'}</p>${projects.length?'':'<a class="button" href="#projects">打开项目管理</a>'}`;
  }
  async function renderCreation(){
    const mode=context().mode,token=++loadTicket;
    if(creationMode!==mode){creationMode=mode;creationProject='';creationQuery='';}
    const [,requested,batchId]=document.defaultView.location.hash.slice(1).split('/');
    recordings?.unmount();
    main.innerHTML=`<section class="page content-page creation-page${requested?'':' creation-list-open'}">
      <div class="page-title account-page-heading"><div><h1>内容制作</h1><p>用商品实拍、软件录屏、服务演示或游戏实机视频制作短片。</p></div></div>
      <div class="content-layout">
        <aside class="panel content-list-panel"><h2>制作项目</h2>
          <input type="search" aria-label="查找项目" placeholder="查找项目" data-creation-search value="${esc(creationQuery)}"><div class="content-scroll" data-creation-projects><p class="loading">正在读取项目…</p></div></aside>
        <section class="panel content-detail-panel" data-creation-detail><p class="empty-note">正在读取项目…</p></section>
      </div>
    </section>`;
    const panel=main.querySelector('[data-creation-detail]');
    try{
      const result=await request('projects',undefined,mode);
      if(token!==loadTicket||mode!==context().mode||context().page!=='creation')return;
      projects=result;
      const project=projects.find(item=>item.id===(requested||creationProject))||projects[0];
      creationProject=project?.id||'';
      renderCreationRows();
      if(!project){panel.innerHTML='<p class="empty-note recording-empty">还没有项目。<a href="#projects">创建项目</a>后即可开始制作。</p>';return;}
      panel.innerHTML=`<header class="project-record-head">${button('creation-list','‹ 制作项目')}
        <div class="project-record-title"><div><h2 tabindex="-1" data-creation-heading>${esc(project.name)}</h2><p>素材成片</p></div></div>
        ${button('creation-new','新建成片',project.id,true)}</header><div class="recording-board" data-creation-board></div>`;
      void recordings?.mount(panel.querySelector('[data-creation-board]'),project,mode,requested===project.id?batchId:undefined);
    }catch(error){
      if(panel.isConnected){
        panel.innerHTML=`<p class="form-error recording-empty" role="alert">${esc(error.message)}</p>`;
        main.querySelector('[data-creation-projects]').textContent=error.message;
      }
    }
  }
  return {render,renderCreation,leaveCreation:()=>recordings?.unmount(),refresh,renderAgentCard,openRecording,isBusy:()=>busy||recordings?.isBusy(),close:()=>{if(assetDialog.open)assetDialog.close();if(dialog.open)dialog.close();recordings?.close();}};
}
