import { platformCopy, publicationTopics, splitTopics, topicText } from './publication-copy.js';

const frequencyLabels = { once: '单次', daily: '每天', weekly: '每周' };
const statusLabels = {
  pending: '等待生成', generating: '生成中', review: '准备待审排期', release: '准备排期', awaiting_review: '已排期 · 待审核', scheduled: '已排期',
  queued: '等待发布', submitting: '正在发送', queued_upstream: '平台处理中', publishing: '发布中',
  completed: '发布完成', failed: '失败', expired: '素材已过期', missed: '已错过', rejected: '审核未通过',
  canceled: '已取消', unknown: '状态待确认', needs_material: '待调整成片', superseded:'已由新版排期替换'
};
const actionLabels = { enable: '启用规则', pause: '暂停规则', run: '立即执行一次' };
const zones = ['Asia/Shanghai', 'Asia/Tokyo', 'Asia/Jakarta', 'Asia/Kuala_Lumpur', 'Asia/Kolkata', 'America/New_York', 'America/Los_Angeles', 'Europe/London', 'Europe/Berlin', 'UTC'];

export function createAutomationControls({ document, main, context, request, notify, escape, formatDate, preview, recordingUrl, openRecording,upload }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'automation-dialog';
  dialog.setAttribute('aria-labelledby', 'automation-dialog-title');
  document.body.append(dialog);
  const esc = escape;
  let dashboard = { rules: [], runs: [] };
  let displayed = '';
  let filter = '';
  let activeRun = '';
  let loading;
  let busy = false;
  let dialogData;
  const time = (value, zone) => value ? formatDate(value, zone) : '—';
  const policy = value => value === 'auto' ? '自动发布' : '人工审核';
  const status = value => statusLabels[value] ?? value;
  const account = id => context().accounts.find(item => item.id === id);
  const accountName = id => {
    const item = account(id);
    return item ? `${item.platform} · ${item.name}` : `账号 ${id}`;
  };
  const option = (value, label, selected) => `<option value="${esc(value)}"${String(value) === String(selected) ? ' selected' : ''}>${esc(label)}</option>`;
  const button = (action, label, id = '', styling = '') => `<button type="button" class="button${styling ? ' ' + styling : ''}" data-automation-action="${action}" data-id="${esc(id)}">${label}</button>`;
  const link = (id, label) => `<a class="text-button" href="#automation/${String(id).split('/').map(encodeURIComponent).join('/')}">${label}</a>`;

  function paint() {
    const ruleList = main.querySelector('#automation-rules');
    const runList = main.querySelector('#automation-runs');
    if (!ruleList || !runList) return;
    const rules = dashboard.rules.filter(rule => filter ? rule.id === filter : !rule.content?.campaignId);
    const runs = dashboard.runs.filter(run => !filter || run.ruleId === filter);
    const rulesHTML = rules.length ? rules.map(rule => `<article class="automation-rule">
      <div class="detail-title"><h3>${esc(rule.name)}</h3><span class="badge ${rule.enabled ? 'green' : 'gray'}">${rule.enabled ? '已启用' : '未启用'}</span></div>
      <p>${esc(accountName(rule.accountId))} · ${frequencyLabels[rule.frequency]} · ${policy(rule.policy)} · ${rule.content?.campaignId?'推广计划':rule.content?'AI 动态创作':'固定提示词'}</p>
      <p>下次生成 ${esc(time(rule.nextAt, rule.zone))} · 发布时刻 ${esc(rule.publishAt)}（${esc(rule.zone)}）</p>
      <div class="detail-actions">${rule.content?.campaignId ? `<a class="text-button" href="#campaigns/${esc(rule.content.campaignId)}">查看所属推广计划</a>` : `${rule.enabled ? button('pause', '暂停', rule.id) : button('edit', '编辑', rule.id) + button('enable', '启用', rule.id)}${button('run', '执行一次', rule.id)}${filter ? '' : link(rule.id, '查看执行记录')}`}</div>
    </article>`).join('') : '<p class="empty-note">还没有任务规则。新建规则后可先检查设置，再启用。</p>';
    const runsHTML = runs.length ? runs.map(run => `<article class="automation-run"${run.id === activeRun ? ' data-highlight' : ''}>
      <div class="detail-title"><h3>${esc(run.name)}</h3><span class="badge ${run.reviewable ? 'orange' : run.status === 'completed' ? 'green' : ['failed','expired','missed','rejected'].includes(run.status) ? 'red' : 'gray'}">${esc(status(run.status))}</span></div>
      <p>${esc(accountName(run.accountId))} · ${policy(run.policy)}${run.credits != null ? ` · ${esc(run.credits)} 积分报价` : ''}</p>
      <p>生成 ${esc(time(run.scheduledAt, run.zone))} · 计划发布 ${esc(time(run.publishAt, run.zone))}（${esc(run.zone)}）</p>
      ${run.theme?`<p>内容主题：${esc(run.theme)}</p>`:''}${run.creative?`<details class="automation-draft-prompt"><summary>查看本次 AI 创意与提示词</summary><p>${esc(run.creative.summary||'')}</p><p>${esc(run.creative.prompt)}</p></details>`:''}
      ${run.reviewable && run.publishAt <= Date.now() ? '<p class="field-note">原发布时间已过，请在审核时选择新的时间。</p>' : ''}
      ${run.error ? `<p class="form-error automation-error">${esc(run.error)}</p>` : ''}
      ${run.reviewNote?`<p class="field-note">审核意见 · ${esc(run.reviewNote)}</p>`:''}
      <div class="detail-actions">${run.generationId && run.videoStatus === 'completed' ? button('preview', '预览视频', run.id) : ''}
      ${run.recording && recordingUrl ? `<a class="button" href="${esc(recordingUrl(run.recording))}" target="_blank" rel="noopener">预览成片</a>` : ''}
      ${run.recordingBatchId && openRecording ? button('open-recording','查看原片与选段',run.id) : ''}
      ${run.status === 'needs_material' && run.recordingBatchId ? button('retry-recording','重试此账号排期',run.id) : ''}
      ${run.canReplaceMedia ? button('replace-recording','选择其他成片',run.id) : ''}
      ${run.productionKind&&(run.reviewable||run.resubmittable||run.reopenable)?button('change-destination','更换发布账号',run.id):''}
      ${run.resubmittable ? button('resubmit','编辑并重新送审',run.id) : ''}
      ${run.reopenable ? button('reopen','修改并重新审核',run.id) : ''}
      ${run.retryable ? button('retryDistribution','重试此账号分发',run.id) : ''}
      ${run.recoverGeneration&&run.campaignId?`<a class="button" href="#campaigns/${esc(run.campaignId)}">到推广计划调整并重试</a>`:''}
      ${run.reviewable ? button('review', '审核排期', run.id, 'primary') : ''}
      ${run.cancelable && !run.reviewable ? button('cancel', '取消本次任务', run.id) : ''}
      ${run.publicationId ? `<a class="text-button" href="#tasks/${encodeURIComponent(run.publicationId)}">查看发布任务</a>` : ''}
      ${(run.previousPublications||[]).map((id,index)=>`<a class="text-button" href="#tasks/${encodeURIComponent(id)}">查看第 ${index+1} 次排期</a>`).join('')}</div>
    </article>`).join('') : '<p class="empty-note">生成、审核及发布进度会显示在这里。</p>';
    const view = rulesHTML + runsHTML;
    if (view !== displayed) { ruleList.innerHTML = rulesHTML; runList.innerHTML = runsHTML; displayed = view; }
  }

  async function refresh() {
    if (context().page !== 'automation') return;
    const mode = context().mode;
    const route = filter;
    if (loading?.mode === mode && loading?.route === route) return;
    const ticket = { mode, route };
    loading = ticket;
    const stillHere = () => loading === ticket && context().page === 'automation' && context().mode === mode && filter === route;
    try {
      const result = await request(route ? `automation/rules/${encodeURIComponent(route)}` : 'automation', undefined, mode);
      if (!stillHere()) return;
      dashboard = result;
      paint();
      const error = main.querySelector('#automation-load-error');
      if (error) error.hidden = true;
      if (activeRun) main.querySelector('[data-highlight]')?.scrollIntoView?.({ block: 'nearest' });
      activeRun = '';
    } catch (error) {
      if (!stillHere()) return;
      const field = main.querySelector('#automation-load-error');
      if (field) { field.hidden = false; field.textContent = error.message; }
    } finally { if (loading === ticket) loading = null; }
  }

  function render(id, runId) {
    filter = id || '';
    activeRun = runId || '';
    displayed = '';
    dashboard = { rules: [], runs: [] };
    main.innerHTML = `<section class="page automation-page"><div class="account-page-heading">
      <div class="page-title"><h1>自动化任务</h1><p>按规则生成视频，再审核或按计划发布。</p></div>
      ${button('new', '新建规则', '', 'primary')}</div>
      <p id="automation-load-error" class="page-issue" role="alert" hidden></p>
      <div class="automation-layout"><section class="panel automation-panel"><div class="detail-title"><h2>任务规则</h2>
      ${filter ? '<a class="text-button" href="#automation">查看全部</a>' : ''}</div><div id="automation-rules" class="automation-scroll"><p class="empty-note">正在读取规则…</p></div></section>
      <section class="panel automation-panel"><div class="detail-title"><h2>执行记录</h2><span class="muted">最近 100 条</span></div>
      <div id="automation-runs" class="automation-scroll"><p class="empty-note">正在读取执行记录…</p></div></section></div></section>`;
    void refresh();
  }

  function show(title, content) {
    dialog.innerHTML = `<div class="detail-title"><h2 id="automation-dialog-title">${title}</h2>
      ${button('close', '关闭')}</div>${content}<p class="form-error" data-automation-error role="alert" hidden></p>`;
    if (!dialog.open) dialog.showModal();
  }

  const fields = (name, label, type, value, attributes = '') => `<label>${label}<input name="${name}" type="${type}" value="${esc(value ?? '')}" ${attributes}></label>`;
  function modelsHTML(form, video = {}) {
    const model = context().models.find(item => item.id === form.elements.model.value);
    const opts = (values, value, labelFor = item => item) => values.map(item => option(item, labelFor(item), value)).join('');
    const target = form.querySelector('[data-model-fields]');
    if (!model) { target.replaceChildren(); return; }
    const durations = model.durations?.length ? model.durations : Array.from({ length: model.max - model.min + 1 }, (_, index) => model.min + index);
    const choices = model.autoDuration ? [-1, ...durations] : durations;
    target.innerHTML = `<div class="fields generation-fields">
      <label>画幅<select name="ratio">${opts(model.ratios, video.ratio ?? '9:16')}</select></label>
      <label>清晰度<select name="resolution">${opts(model.resolutions, video.resolution ?? '720p')}</select></label>
      <label>时长<select name="duration">${opts(choices, video.duration ?? 6, value => value === -1 ? '自动' : `${value} 秒`)}</select></label>
      </div><label class="check-field"${model.audio ? '' : ' hidden'}><input type="checkbox" name="audio"${model.audio && video.audio ? ' checked' : ''}>生成声音</label>`;
  }
  function setContentMode(form) {
    const dynamic=form.elements.contentMode.value==='dynamic';
    for(const group of form.querySelectorAll('[data-rule-content]')) {
      group.hidden=group.dataset.ruleContent!==(dynamic?'dynamic':'fixed');
      for(const field of group.querySelectorAll('input,select,textarea'))field.disabled=group.hidden;
    }
  }
  async function editRule(proposal = {}, original = null) {
    if (original?.enabled) { notify('请先暂停规则，再编辑。'); return; }
    dialogData = { type: 'save', id: original?.id, revision: original?.revision, mode: context().mode };
    const mode=context().mode;
    const value = { ...original, ...proposal, video: { ...original?.video, ...proposal.video } };
    value.contentMode=proposal.contentMode||(original?.content?'dynamic':'fixed');
    const projects=await request('projects',undefined,mode).catch(()=>[]);
    if(context().mode!==mode)return;
    const zone = value.zone || context().zone || 'Asia/Shanghai';
    const available = context().accounts.filter(context().mayPublish);
    const accounts = available.map(item => option(item.id, accountName(item.id), value.accountId)).join('');
    const models = context().models.map(item => option(item.id, item.name, value.video.model)).join('');
    show(original ? '编辑任务规则' : '新建任务规则', `<form data-automation-form="save" class="automation-form">
      ${fields('name','规则名称','text',value.name,'required maxlength="80"')}
      <label>内容生成模式<select name="contentMode">${option('fixed','固定提示词',value.contentMode)}${option('dynamic','AI 动态创作',value.contentMode)}</select></label>
      <div data-rule-content="fixed"><label>视频提示词<textarea name="prompt" rows="3" maxlength="20000" required>${esc(value.video.prompt || '')}</textarea></label></div>
      <div data-rule-content="dynamic"><label>关联项目<select name="projectId" required>${option('','请选择已保存项目',value.projectId||value.content?.project?.id)}${projects.map(project=>option(project.id,project.name,value.projectId||value.content?.project?.id)).join('')}</select></label><label>创作要求<textarea name="creativeBrief" required maxlength="3000" rows="3">${esc(value.creativeBrief||value.content?.brief||'')}</textarea></label>${fields('language','发布语言（auto 按账号国家）','text',value.language||value.content?.language||'auto','maxlength="120"')}<p class="field-note">每次执行根据已确认的项目资料及近期创意生成不同提示词和发布文案。</p></div>
      <label>视频模型<select name="model" required>${value.video.model && !context().models.some(model => model.id === value.video.model) ? '<option value="" selected>原模型不可用，请重新选择</option>' : ''}${models || '<option value="">请在连接设置开通视频模型</option>'}</select></label>
      <div data-model-fields></div><section class="automation-form-group"><h3>运行时间与发布方式</h3>
      <div class="fields schedule-fields"><label>执行频率<select name="frequency">${Object.entries(frequencyLabels).map(([key,label]) => option(key,label,value.frequency)).join('')}</select></label>
      <label>时区<select name="zone">${[...new Set([zone, ...zones])].map(item => option(item,item,zone)).join('')}</select></label>
      ${fields('startsAt','首次生成时间','datetime-local',value.startsAt,'required')}
      ${fields('publishAt','发布时间','time',value.publishAt,'required')}</div>
      <p class="field-note">每周任务沿用首次生成的星期。发布时间早于生成时间时，安排在次日。</p>
      <div class="fields schedule-fields"><label>发布方式<select name="policy">${option('review','人工审核',value.policy)}${option('auto','自动发布',value.policy)}</select></label>
      ${fields('maxCredits',context().mode === 'live' ? '单次生成积分上限' : '单次模拟积分上限','number',value.maxCredits,'required min="1" max="2000000000" step="1"')}</div>
      <label>目标账号<select name="accountId" required>${option('', '请选择已授权账号', value.accountId)}${accounts}</select></label>
      <div data-rule-content="fixed">${fields('title','发布标题','text',value.title,'required maxlength="100"')}
      <label>视频描述（可选）<textarea name="description" rows="2" maxlength="1000">${esc(value.description || '')}</textarea></label></div>
      </section><p class="field-note">保存后到规则列表启用。每次生成先获取报价，超过积分上限时结束本次任务。</p>
      <div class="dialog-actions"><button class="button primary" type="submit">保存规则</button></div></form>`);
    const form = dialog.querySelector('form');
    modelsHTML(form, value.video);
    setContentMode(form);
  }

  function confirmRule(rule, action) {
    dialogData = { type: 'manage', id: rule.id, revision: rule.revision, action, mode: context().mode };
    const detail = action === 'pause' ? '暂停后停止安排新的执行。已经开始的任务可在执行记录中单独取消。'
      : action === 'run' ? '立即开始一次生成，并按规则安排下一次到达的发布时刻。已有定时计划继续执行。'
      : '启用后将自动按设置生成视频。';
    show(actionLabels[action], `<form data-automation-form="manage" class="automation-form"><h3>${esc(rule.name)}</h3>
      <p>${detail}</p><p>${esc(accountName(rule.accountId))} · ${policy(rule.policy)} · 单次最多 ${esc(rule.maxCredits)} 积分</p>
      ${rule.policy === 'auto' && action !== 'pause' ? '<p class="field-note">视频完成后，工作台将按计划自动发布到上述账号。</p>' : ''}
      ${action === 'enable' ? `<p class="field-note">${frequencyLabels[rule.frequency]} · 首次生成 ${esc(rule.startsAt.replace('T',' '))} · 发布时刻 ${esc(rule.publishAt)}（${esc(rule.zone)}）</p>` : ''}
      <div class="dialog-actions"><button class="button primary" type="submit">确认${actionLabels[action]}</button></div></form>`);
  }
  function reviewRun(run) {
    if (!run.reviewable && !run.resubmittable&&!run.reopenable&&!run.retryable) { notify('此执行记录当前无需审核。'); return; }
    const action=run.resubmittable?'resubmit':run.reopenable?'reopen':run.retryable?'retryDistribution':'approve';
    const labels={resubmit:'重新送审',reopen:'修改并重新审核',retryDistribution:'重试此账号分发',approve:'审核视频与发布排期'};
    dialogData = { type: 'review', id: run.id, mode: context().mode,publicationId:run.publicationId,coverFileId:run.coverFileId,platform:run.platform };
    show(labels[action], `<form data-automation-form="review" class="automation-form">
      <h3>${esc(run.name)}</h3><p>${esc(accountName(run.accountId))} · 计划发布 ${esc(time(run.publishAt, run.zone))}（${esc(run.zone)}）</p>
      ${run.generationId && run.videoStatus === 'completed' ? `<div>${button('preview-review', '预览视频', run.generationId)}</div>` : ''}
      ${run.recording && recordingUrl ? `<video class="recording-preview" controls playsinline preload="metadata" src="${esc(recordingUrl(run.recording))}"></video>` : ''}
      ${fields('title',run.platform&&run.platform!=='YouTube'?'发布文案':'发布标题','text',run.title,'required maxlength="100"')}
      ${!run.platform||run.platform==='YouTube'?`<label>视频描述（可选）<textarea name="description" maxlength="1000" rows="2">${esc(run.description || '')}</textarea></label>`:''}
      ${run.productionKind||run.distribution?`<label>作品话题标签（用空格分隔）<input name="topics" value="${esc(topicText(run.topics||[]))}" maxlength="185"></label>
        <section class="campaign-review-copy" aria-labelledby="automation-copy-preview"><h4 id="automation-copy-preview">最终发布文案预览</h4>
          <div data-publication-copy-preview aria-live="polite"></div>${run.topicNote?`<p class="field-note">${esc(run.topicNote)}</p>`:''}</section>
        <label>封面<select name="coverMode">${option('inherit','沿用成片封面',run.coverMode)}${option('none','留空',run.coverMode)}${option('custom','自定义封面',run.coverMode)}</select></label>
        ${run.coverUrl?`<img src="${esc(run.coverUrl)}" alt="当前封面" width="100">`:''}
        ${upload?'<label>更换封面（JPG 或 PNG）<input name="coverUpload" type="file" accept="image/jpeg,image/png"></label><p class="field-note" data-cover-name></p>':''}
        <label>审核意见或退回原因<textarea name="note" rows="2" maxlength="500"></textarea></label>
        ${fields('editingMinutes','本次人工处理耗时（分钟，可选）','number','','min="0" max="1440" step="0.1"')}`:''}
      ${fields('planned',`改期（${esc(run.zone)}，可选）`,'datetime-local','')}
      ${run.resubmittable && run.recordingBatchId ? '<label class="check-field"><input name="refreshMedia" type="checkbox">使用该批次的最新成片</label>' : ''}
      <p class="field-note">通过审核后按排期发布。改期留空则沿用原时间，原时间已过时请选择新的未来时间。</p>
      <div class="dialog-actions">${run.reviewable?'<button class="button" type="submit" name="action" value="reject" formnovalidate>退回</button>':''}
        <button class="button primary" type="submit" name="action" value="${action}">${action==='approve'?'通过并确认发布':'确认'+labels[action]}</button></div></form>`);
    updateCopyPreview(dialog.querySelector('form'));
  }

  function updateCopyPreview(form) {
    const preview=form.querySelector('[data-publication-copy-preview]');
    if(!preview)return true;
    try {
      const topics=publicationTopics(splitTopics(form.elements.topics.value));
      const copy=platformCopy(dialogData.platform,{title:form.elements.title.value.trim(),
        description:form.elements.description?.value.trim()??'',topics});
      preview.innerHTML=`<strong>${esc(copy.title)}</strong>${copy.description?`<p>${esc(copy.description)}</p>`:''}`;
      return true;
    } catch(error) {
      preview.innerHTML=`<p class="form-error">${esc(error.message)}</p>`;
      return false;
    }
  }

  function renderAgentCard(card, index, activeDraft) {
    if (!card || typeof card !== 'object') return '';
    if (card.kind === 'saved') {
      return `<div class="inner-card automation-chat-card"><h3>${esc(card.name)}</h3>${link(card.id, '查看规则')}</div>`;
    }
    if (card.kind === 'draft') {
      if (!activeDraft) return '';
      const rule = card.proposal || {}, video = rule.video || {};
      const values = [
        ['规则名称', rule.name],['创作模式',rule.contentMode==='dynamic'?'AI 动态创作':'固定提示词'],['关联项目',card.projectName||rule.projectId],['创作要求',rule.creativeBrief],['发布语言',rule.language], ['执行频率', frequencyLabels[rule.frequency]], ['时区', rule.zone],
        ['首次生成', rule.startsAt?.replace('T', ' ')], ['发布时间', rule.publishAt],
        ['发布方式', rule.policy && policy(rule.policy)], ['目标账号', card.accountName || rule.accountId],
        ['发布标题', rule.title], ['视频描述', rule.description],
        ['模型', card.modelName || video.model], ['画幅', video.ratio], ['清晰度', video.resolution],
        ['时长', video.duration === -1 ? '自动' : video.duration ? `${video.duration} 秒` : ''],
        ['声音', video.model ? video.audio ? '生成声音' : '无声音' : ''],
        ['单次生成上限', rule.maxCredits != null ? `${rule.maxCredits} 积分` : '']
      ];
      const missing = Array.isArray(card.missing) ? card.missing : [];
      const issues = Array.isArray(card.issues) ? card.issues : [];
      return `<div class="inner-card automation-chat-card"><h3>自动化任务草稿</h3>
        <dl class="details automation-draft-summary">${values.filter(([,value]) => value).map(([label,value]) => `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>
        ${video.prompt ? `<div class="automation-draft-prompt"><strong>视频提示词</strong><p>${esc(video.prompt)}</p></div>` : ''}
        ${missing.length ? `<p class="field-note">待补充 ${esc(missing.join('、'))}</p>` : ''}
        ${issues.map(issue => `<p class="form-error">${esc(issue)}</p>`).join('')}
        ${card.ready ? `<button type="button" class="button primary" data-action="automation-confirm-draft" data-id="${index}">确认任务草稿</button>` : ''}</div>`;
    }
    if (card.kind === 'create' || card.kind === 'edit') return `<div class="inner-card automation-chat-card"><h3>${card.kind === 'create' ? '任务规则草稿' : '规则修改草稿'}</h3>
      <p>${esc(card.proposal?.name || card.name || '请补齐规则设置')}</p>${button('chat-edit', '打开草稿', index)}</div>`;
    if (card.kind === 'action') return `<div class="inner-card automation-chat-card"><h3>${actionLabels[card.action] || '规则操作'}</h3>
      <p>${esc(card.name)}</p>${button('chat-action', '查看并确认', index)}</div>`;
    if (card.kind === 'review') return `<div class="inner-card automation-chat-card"><h3>待审核任务</h3><p>${esc(card.name)}</p>
      ${button('chat-review', '打开审核', index)} ${link(card.id + '/' + card.runId,'查看执行记录')}</div>`;
    if (card.kind === 'list') {
      const rules = Array.isArray(card.rules) ? card.rules : [];
      const runs = Array.isArray(card.runs) ? card.runs : [];
      return `<div class="inner-card automation-chat-card"><h3>自动化任务</h3>
        ${rules.map(rule => `<div class="automation-chat-row">${esc(rule.name)} <span class="muted">${rule.enabled ? '已启用' : '未启用'}</span> ${link(String(rule.id),'查看规则')}</div>`).join('')}
        ${runs.map(run => `<div class="automation-chat-row">${esc(run.name)} · ${esc(status(run.status))} ${link(String(run.ruleId) + '/' + String(run.id),'查看记录')}</div>`).join('')}
        <a class="text-button" href="#automation">打开任务模块</a></div>`;
    }
    return '';
  }

  async function inspect(kind, id, action) {
    const mode = context().mode;
    const current = await request(`automation/${kind === 'review' ? 'runs' : 'rules'}/${encodeURIComponent(id)}`, undefined, mode);
    if (context().mode !== mode) return;
    if (kind === 'review') {
      reviewRun(current);
      return;
    }
    const rule = current.rules.find(item => item.id === id);
    if (!rule) throw Error('找不到任务规则。');
    if (kind === 'edit') await editRule(action || {}, rule);
    else confirmRule(rule, action);
  }

  document.addEventListener('click', async event => {
    const control = event.target.closest('[data-automation-action]');
    if (!control || busy || control.disabled) return;
    const { automationAction: action, id } = control.dataset;
    if (action === 'close') { dialog.close(); return; }
    if (action === 'new') { await editRule(); return; }
    const run = dashboard.runs.find(item => item.id === id);
    if (action === 'preview' && run?.generationId) { await preview(run.generationId); return; }
    if (action === 'preview-review') { await preview(id); return; }
    if(action==='change-destination'&&run){
      const accounts=context().accounts.filter(item=>item.id!==run.accountId&&item.platform===run.platform&&context().mayPublish(item));
      if(!accounts.length){notify('没有可选的同平台授权账号。');return;}
      dialogData={type:'change-destination',id,mode:context().mode};
      show('更换账号并重新审核',`<form class="automation-form"><p class="field-note">更换后的账号须有相同的市场、定位、受众和语言。系统将为新账号准备文案和待审核排期。</p>
        <label>目标账号<select name="accountId" required>${option('','请选择授权账号','')}${accounts.map(item=>option(item.id,accountName(item.id),'')).join('')}</select></label>
        ${fields('planned',`改期（${esc(run.zone)}，可选）`,'datetime-local','')}
        <button type="submit" class="button primary">确认更换并送审</button></form>`);
      return;
    }
    if (action === 'open-recording' && run?.recordingBatchId) {
      try { await openRecording(run.projectId, run.recordingBatchId); } catch (error) { notify(error.message); }
      return;
    }
    if (action === 'retry-recording' && run?.status === 'needs_material') {
      dialogData={type:'retry-recording',id,mode:context().mode};
      show('重试此账号排期',`<form class="automation-form"><p class="field-note">请先确认已修正成片草稿，并检查发布时间。</p>
        ${fields('planned',`发布时间（${esc(run.zone)}）`,'datetime-local','',run.publishAt>Date.now()?'':'required')}
        <button type="submit" class="button primary">确认重试</button></form>`);
      return;
    }
    if (action === 'replace-recording' && run) {
      const mode=context().mode;
      try{
        const batches=await request(`projects/${run.projectId}/recordings`,undefined,mode);
        if(context().mode!==mode)return;
        const choices=batches.flatMap(batch=>batch.clips.flatMap(clip=>clip.history.filter(version=>version.review?.status==='approved')
          .map(version=>option(JSON.stringify({batchId:batch.id,purpose:clip.purpose,revision:version.revision}),`${clip.title} · 第 ${version.revision} 版`,''))));
        if(!choices.length){notify('该项目还没有通过质量审核的已有成片。');return;}
        dialogData={type:'replace-recording',id:run.id,mode};
        show('替换账号成片',`<form class="automation-form"><label>已审核成片<select name="recording" required>${option('','请选择成片','')}${choices.join('')}</select></label>
          ${fields('planned',`发布时间（${esc(run.zone)}）`,'datetime-local','',run.publishAt>Date.now()?'':'required')}
          <p class="field-note">原发布时间仍有效时可留空。换片后将按原发布方式处理，已有发布排期的作品会重新送审。</p>
          <button type="submit" class="button primary">确认替换并重新排期</button></form>`);
      }catch(error){notify(error.message);}
      return;
    }
    control.disabled = true;
    try {
      if (action === 'edit') await inspect('edit', id);
      else if (Object.hasOwn(actionLabels, action)) await inspect('manage', id, action);
      else if (['review','resubmit','reopen','retryDistribution'].includes(action)) await inspect('review', id);
      else if (action === 'cancel') {
        dialogData = { type: 'review', id, mode: context().mode };
        show('取消本次任务', '<form data-automation-form="review" class="automation-form"><p>本次任务将停止后续安排。已提交的生成请求可能继续完成。</p><div class="dialog-actions"><button class="button primary" type="submit" name="action" value="cancel">确认取消</button></div></form>');
      } else if (action.startsWith('chat-')) {
        const card = context().chat[Number(id)]?.automation;
        if (card?.kind === 'create' && action === 'chat-edit') await editRule(card.proposal);
        if (card?.kind === 'edit' && action === 'chat-edit') await inspect('edit', card.id, card.proposal);
        if (card?.kind === 'action' && action === 'chat-action' && Object.hasOwn(actionLabels, card.action)) await inspect('manage', card.id, card.action);
        if (card?.kind === 'review' && action === 'chat-review') await inspect('review', card.runId);
      }
    } catch (error) { notify(error.message); }
    finally { control.disabled = false; }
  });
  dialog.addEventListener('input',event=>{
    if(event.target.form?.dataset.automationForm==='review'&&['title','description','topics'].includes(event.target.name))updateCopyPreview(event.target.form);
  });
  dialog.addEventListener('change',async event=>{
    const field=event.target;
    if(field.name==='model')modelsHTML(field.form);
    if(field.name==='contentMode')setContentMode(field.form);
    if(field.name!=='coverUpload'||!field.files?.[0]||!upload||busy)return;
    const file=field.files[0],error=dialog.querySelector('[data-automation-error]');
    busy=true;
    try{
      if(file.size>10*1024*1024)throw Error('封面最多 10 MB。');
      const result=await upload(file,'media','automation-cover',dialogData.id);
      dialogData.coverFileId=result.id;
      field.form.elements.coverMode.value='custom';
      field.form.querySelector('[data-cover-name]').textContent=result.name;
      error.hidden=true;
    }catch(failure){error.hidden=false;error.textContent=failure.message;}
    finally{busy=false;}
  });
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  dialog.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !dialogData || dialogData.mode !== context().mode) return;
    const form = event.target;
    const values = Object.fromEntries(new document.defaultView.FormData(form, event.submitter || undefined));
    const { type, id, revision, action, mode } = dialogData;
    let body;
    if (type === 'save') {
      const { model, prompt, ratio, resolution, duration, audio, maxCredits, ...rest } = values;
      body = { ...rest, id, revision, maxCredits: Number(maxCredits), video: { model, prompt, ratio, resolution, duration: Number(duration), audio: audio === 'on' } };
    } else if (type === 'manage') body = { id, revision, action };
    else if (type === 'replace-recording') body={id,recording:JSON.parse(values.recording),planned:values.planned||null};
    else if (type === 'retry-recording') body={id,action:'retry',planned:values.planned||null};
    else if (type === 'change-destination') body={id,accountId:values.accountId,planned:values.planned||null};
    else {
      if (!['approve','reject','cancel','resubmit','reopen','retryDistribution'].includes(values.action)) return;
      if(!['reject','cancel'].includes(values.action)&&!updateCopyPreview(form))return;
      body = { id,publicationId:dialogData.publicationId,action: values.action, title: values.title, description: values.description, planned: values.planned || null,
        note:values.note,editingMinutes:values.editingMinutes?Number(values.editingMinutes):undefined,
        ...(values.coverMode?{coverMode:values.coverMode,coverFileId:dialogData.coverFileId,topics:splitTopics(values.topics)}:{}),
        ...(values.refreshMedia==='on'?{refreshMedia:true}:{}) };
    }
    busy = true;
    for (const item of dialog.querySelectorAll('button')) item.disabled = true;
    const error = dialog.querySelector('[data-automation-error]');
    error.hidden = true;
    try {
      await request(`automation/${type==='retry-recording'?'review':type}`, body, mode);
      dialog.close();
      notify(type === 'save' ? '规则已保存，可在任务模块启用。' : '任务已更新。');
      if (context().page === 'automation') await refresh();
      else if (type !== 'review') document.defaultView.location.hash = '#automation';
    } catch (failure) { error.textContent = failure.message; error.hidden = false; }
    finally { busy = false; for (const item of dialog.querySelectorAll('button')) item.disabled = false; }
  });
  return { render, refresh, renderAgentCard, isBusy: () => busy, close: () => { if (dialog.open) dialog.close(); } };
}
