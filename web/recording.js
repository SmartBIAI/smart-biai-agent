const labels = { draft: '待确认', queued: '等待处理', working: '制作中', completed: '已完成', failed: '制作失败' };
const analysisLabels = { queued: '等待分析', analyzing: '分析中', ready: '分析完成', failed: '分析失败' };
const analyzing = batch => batch?.stage === 'queued' || batch?.stage === 'analyzing';
const pending = batch => analyzing(batch) || batch?.clips.some(clip => ['queued', 'working'].includes(clip.status));
const manualVoice = ':manual';

function timecode(seconds) {
  const ms = Math.round(seconds * 1000);
  const minutes = String(Math.floor(ms / 60000)).padStart(2, '0');
  const remainder = String(Math.floor(ms / 1000) % 60).padStart(2, '0');
  return `${minutes}:${remainder}.${String(ms % 1000).padStart(3, '0')}`;
}

function readTimecode(value) {
  const text = value.trim();
  if (/^\d{1,3}(?:\.\d{1,3})?$/.test(text)) return Number(text);
  const parts = /^(\d{1,2}):([0-5]\d(?:\.\d{1,3})?)$/.exec(text);
  return parts ? Number(parts[1]) * 60 + Number(parts[2]) : NaN;
}

export function createRecordingControls({ document, request, upload, escape: esc, appPath, formatDate, preparePublication }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'automation-dialog recording-dialog';
  dialog.setAttribute('aria-labelledby', 'recording-title');
  const editor = document.createElement('dialog');
  editor.className = 'automation-dialog recording-editor project-workflow recording-workflow';
  editor.setAttribute('aria-labelledby', 'recording-editor-title');
  const reviewer = document.createElement('dialog');
  reviewer.className = 'automation-dialog recording-dialog project-workflow recording-workflow';
  reviewer.setAttribute('aria-labelledby', 'recording-review-title');
  const sourceDialog = document.createElement('dialog');
  sourceDialog.className = 'automation-dialog project-workflow recording-workflow';
  sourceDialog.setAttribute('aria-labelledby', 'recording-source-title');
  const redoDialog = document.createElement('dialog');
  redoDialog.className = sourceDialog.className;
  redoDialog.setAttribute('aria-labelledby', 'recording-redo-title');
  document.body.append(dialog, editor, reviewer, sourceDialog, redoDialog);
  let state;
  let editing;
  let timer;
  let busy = false;
  const submissions = new WeakMap();

  const visible = (current = state) => state === current && Boolean(current
    && (current.surface === dialog ? dialog.open : current.surface.isConnected));
  const activeBatch = () => state?.batches.find(batch => batch.id === state.selected);

  function error(message, surface = state?.surface) {
    const target = surface?.querySelector('[data-recording-error]');
    if (!target) return;
    target.hidden = !message;
    target.textContent = message;
  }

  function mediaUrl(batch, clip, type = 'video', revision = clip.result.revision) {
    return `${appPath}api/recordings/${batch.id}/${clip.purpose}/${type}?mode=${encodeURIComponent(state.mode)}&v=${revision}`;
  }

  const sourceUrl = (batchId, mode, fileId) => `${appPath}api/recordings/${batchId}/source?mode=${encodeURIComponent(mode)}${fileId ? '&file=' + encodeURIComponent(fileId) : ''}`;
  const sourceOptions = (files, selected) => files.map(item => `<option value="${esc(item.id)}"${item.id === selected ? ' selected' : ''}>${esc(item.name)}</option>`).join('');

  function downloads(batch, clip, revision, available = []) {
    return [['video', 'MP4'], ...[['cover', '封面'], ['subtitles', 'SRT 字幕'], ['copy', '发布文案']].filter(([type]) => available.includes(type)), ['report', '审核记录']]
      .map(([type, label]) => `<a class="button quiet" href="${esc(mediaUrl(batch, clip, type, revision) + '&download=1')}">下载 ${label}</a>`).join('');
  }

  function renderProgress(surface, batch) {
    const status = surface.querySelector('[data-recording-progress]');
    const refresh = surface.querySelector('[data-recording-refresh]');
    refresh.hidden = !batch && !state.historyError;
    refresh.disabled = state.loading || Boolean(state.reading);
    const progress = batch?.analysisProgress;
    const files = batch?.sources ?? [];
    const count = files.length || 1;
    const draftCount = batch?.clips.filter(clip => clip.status === 'draft').length ?? 0;
    const step = progress?.phase === 'source' ? `正在分析第 ${progress.completed + 1}/${count} 段原片 · ${files[progress.completed]?.name ?? batch.fileName}`
      : { checking: '正在检查源视频。', drafts: '原片识别完成，正在整理选段和旁白。', saving: '正在保存分析结果。' }[progress?.phase] ?? '正在识别原片口述、字幕和画面。';
    const inProgress = analyzing(batch);
    const message = state.loading ? '正在读取制作批次…'
      : !batch && state.historyError ? '暂时无法读取制作批次，请刷新状态。'
      : batch?.stage === 'queued' ? `已收到 ${count} 段原片，正在等待服务器处理。`
      : batch?.stage === 'analyzing' ? step
      : batch?.stage === 'failed' ? batch.analysisError || '未能完成原片分析，请检查源视频后重试。'
      : pending(batch) ? '正在制作已确认的成片。'
      : batch?.analysisError || (draftCount ? `已准备 ${draftCount} 条成片草稿，可在「成片与草稿」核对后制作。`
        : batch?.stage === 'ready' && !batch.clips.length ? '可添加自定义草稿并手动选段。' : '');
    const title = inProgress || batch?.stage === 'failed' || batch?.stage === 'ready' && message && !pending(batch) ? analysisLabels[batch.stage] : '';
    const markup = `${title ? `<strong>${esc(title)}</strong>` : ''}${message ? `<p>${esc(message)}</p>` : ''}
      ${inProgress ? `<span class="recording-progress-track" aria-hidden="true"></span><p>可离开此页，处理会继续。回到同一项目可查看结果，草稿准备好后会自动显示。</p>` : ''}
      ${state.refreshIssue ? '<p>暂时无法刷新，正在重试。页面显示的是上次读到的状态。</p>' : ''}`;
    status.hidden = !message && !state.refreshIssue;
    status.dataset.stage = batch?.stage ?? '';
    if (state.progressMarkup !== markup) {
      status.innerHTML = markup;
      state.progressMarkup = markup;
    }
    const details = surface.querySelector('[data-recording-batch-info]');
    details.hidden = !batch;
    details.querySelector('[data-recording-batch-id]').textContent = batch?.id ?? '';
    details.querySelector('[data-recording-progress-time]').textContent = progress?.updatedAt ? ` · 进度更新于 ${formatDate(progress.updatedAt)}` : '';
  }

  function render() {
    if (!visible()) return;
    const {surface} = state;
    const board = surface !== dialog;
    const active = activeBatch();
    const select = surface.querySelector('[data-recording-select]');
    const options = state.batches.map(batch => `<option value="${esc(batch.id)}">${esc(batch.fileName)}${batch.sources?.length > 1 ? ` 等 ${batch.sources.length} 段` : ''} · ${esc(formatDate(batch.created))}${analysisLabels[batch.stage] ? ` · ${analysisLabels[batch.stage]}` : ''}</option>`).join('');
    if (select.innerHTML !== options) select.innerHTML = options;
    select.hidden = state.batches.length === 0;
    if (active) select.value = active.id;
    const content = surface.querySelector('[data-recording-clips]');
    const drafts = active?.clips.filter(clip => clip.status === 'draft') ?? [];
    const clips = active?.clips.filter(clip => {
      if (state.filter === 'processing') return ['queued', 'working'].includes(clip.status);
      if (state.filter === 'unreviewed') return clip.status === 'completed' && !clip.review;
      if (state.filter === 'approved') return clip.review?.status === 'approved' && clip.status === 'completed';
      return !state.filter || state.filter === clip.status;
    }) ?? [];
    const card = clip => {
      const ready = Boolean(clip.result);
      const actions = ready ? `<button class="button" type="button" data-preview="${esc(clip.purpose)}">预览</button><a class="button quiet" href="${esc(mediaUrl(active, clip) + '&download=1')}">下载 MP4</a><button class="button quiet" type="button" data-review-recording="${esc(clip.purpose)}">审核与导出</button>` : '';
      const redo = ['completed', 'failed'].includes(clip.status) ? `<button class="button quiet" type="button" data-redo="${esc(clip.purpose)}">${ready ? '单条重做' : '重试这条'}</button>` : '';
      const edit = clip.editable ? `<button class="button" type="button" data-edit-recording="${esc(clip.purpose)}">${clip.status === 'draft' ? '查看与修改草稿' : ready ? '查看原片片段与改片' : '手动选段并制作'}</button>` : '';
      const voice = clip.result?.voiceProvider === 'doubao' ? '豆包 2.0 配音与字幕' : clip.result?.voiced === clip.result?.shotCount ? '中文配音与字幕' : '含字幕，部分或全部无配音';
      const reviewStatus = { approved: '审核通过', changes_requested: '待修改' }[clip.review?.status] || '待审核';
      const specs = ready ? `${clip.result.headline ? `<p>${esc(clip.result.headline)}</p>` : ''}<p class="field-note">第 ${clip.result.revision} 版 · ${Math.round(clip.result.duration)} 秒 · ${esc(clip.result.format || '9:16')} · ${voice} · ${reviewStatus}</p>` : '';
      const choice = clip.status === 'draft' ? `<label class="recording-choice"><input type="checkbox" aria-label="选择 ${esc(clip.title)}" data-draft-choice="${esc(clip.purpose)}" ${clip.draftReady ? (state.choices.get(clip.purpose) === false ? '' : 'checked') : 'disabled'}><span>${clip.draftReady ? `原片选段 ${Math.round(clip.plannedDuration)} 秒 · ${esc(clip.format)}` : '请先添加选段和旁白'}</span></label>` : '';
      const status = esc(labels[clip.status] || clip.status);
      const cover = board ? `<div class="recording-cover" aria-hidden="true">${ready && clip.result.exports?.includes('cover') ? `<img alt="" loading="lazy" src="${esc(mediaUrl(active, clip, 'cover'))}">` : `<span>${status}</span>`}</div>` : '';
      return `<article class="panel recording-clip">${cover}<div class="recording-clip-detail"><div class="detail-title"><h3>${esc(clip.title)}</h3><span class="badge ${clip.status === 'completed' ? 'green' : clip.status === 'failed' ? 'red' : 'gray'}">${status}</span></div>${clip.goal ? `<p class="field-note">${esc(clip.goal)}</p>` : ''}${choice}${specs}${clip.error ? `<p class="form-error">${esc(clip.error)}</p>` : ''}<div class="detail-actions">${actions}${edit}${redo}</div></div></article>`;
    };
    const cards = board ? clips.filter(clip => clip.status !== 'draft').map(card).join('') : clips.map(card).join('');
    const visibleDrafts = board ? clips.filter(clip => clip.status === 'draft').map(card).join('') : '';
    const summary = drafts.length ? `<div class="recording-draft-heading"><h3>确认成片草稿</h3><p class="field-note">勾选要制作的草稿，也可以先核对选段和旁白。</p></div>` : '';
    const visibleCount = state.selected && active ? `<h3 class="recording-board-count">成片与草稿 <small>· ${clips.length} 条</small></h3>` : '';
    const footer = active?.stage === 'ready' ? `<div class="detail-actions recording-draft-actions">${active.clips.length < 5 ? '<button class="button" type="button" data-add-draft>添加自定义草稿</button>' : ''}${drafts.length ? '<span class="field-note" data-recording-selected aria-live="polite"></span><button class="button primary" type="button" data-confirm-recordings>制作所选视频</button>' : ''}${active.clips.some(clip => clip.result || clip.status === 'failed') ? `<a class="button quiet" href="${appPath}api/recordings/${esc(active.id)}/review-sheet?mode=${encodeURIComponent(state.mode)}">下载批次审核表</a>` : ''}</div>` : '';
    if (board) {
      const tab = state.tab === 'source';
      surface.querySelector('[data-recording-source]').hidden = !tab;
      content.hidden = tab;
      surface.querySelector('[data-recording-filter]').hidden = tab || !active?.clips.length;
      const reanalyze = surface.querySelector('[data-recording-reanalyze]');
      reanalyze.hidden = !active?.sourceFileId || analyzing(active);
      reanalyze.textContent = active?.stage === 'failed' ? '重试原片分析' : '重新分析原片';
      surface.querySelector('[data-recording-batch-label]').hidden = !active;
      surface.querySelectorAll('[data-recording-tab]').forEach(button => {
        const activeTab = state.tab === button.dataset.recordingTab;
        button.setAttribute('aria-selected', String(activeTab));
        button.tabIndex = activeTab ? 0 : -1;
      });
      if (tab) renderSource(surface, active);
    }
    if (!content.hidden) {
      const markup = !active ? (state.loading || state.historyError ? '' : '<p class="empty-note recording-empty">还没有制作记录。选用项目里的源视频，或上传新视频开始制作。</p>')
        : `${board && clips.length ? visibleCount : board ? '' : summary}${cards}${visibleDrafts ? summary + visibleDrafts : ''}${!clips.length && state.filter ? '<p class="empty-note recording-empty">当前批次没有符合此状态的成片。</p>' : ''}${footer}`;
      if (state.clipMarkup !== markup) {
        content.innerHTML = markup;
        state.clipMarkup = markup;
      }
    }
    updateDraftCount();
    renderProgress(surface, active);
    const signal = active?.evidence;
    const sources = signal ? [signal.speech === 'used' && '原片口述', signal.subtitles > 0 && '视频内字幕', signal.captions > 0 && '画面文字',
      signal.changes > 0 && '画面切换', signal.frames > 0 && '原片截图'].filter(Boolean) : [];
    const sourceNote = surface.querySelector('[data-recording-evidence]');
    const speechNote = signal?.speech === 'not-configured' ? '原片含音轨，启用口述转写后可把旁白纳入分析。' :
      signal?.speech === 'unavailable' ? '本次口述转写失败，可检查转写配置后重新分析。' :
      signal?.speech === 'disabled' ? '当前部署已关闭口述转写。' : '';
    if (sourceNote) sourceNote.textContent = [sources.length ? `本次分析参考了${sources.join('、')}。` : '', speechNote].filter(Boolean).join(' ');
    clearTimeout(timer);
    if (!state.reading && (pending(active) || state.refreshIssue)) {
      timer = setTimeout(() => void refreshSelected(), state.refreshIssue ? 5000 : 2500);
    }
  }

  function updateDraftCount() {
    const surface = state.surface;
    const confirm = surface.querySelector('[data-confirm-recordings]');
    if (!confirm) return;
    const selected = activeBatch()?.clips.filter(clip =>
      clip.status === 'draft' && clip.draftReady && state.choices.get(clip.purpose) !== false).length || 0;
    confirm.disabled = busy || !selected;
    surface.querySelector('[data-recording-selected]').textContent = `已选 ${selected} 条`;
  }

  function remember(current, batch) {
    const index = current.batches.findIndex(item => item.id === batch.id);
    if (index === -1) current.batches.unshift(batch);
    else {
      const previous = current.batches[index];
      const order = { draft: 0, queued: 1, working: 2, completed: 3, failed: 3 };
      const stale = previous.clips.some(item => {
        const next = batch.clips.find(clip => clip.purpose === item.purpose);
        return !next || next.revision < item.revision || (next.draftRevision ?? 0) < (item.draftRevision ?? 0) ||
          next.revision === item.revision && order[next.status] < order[item.status] ||
          next.result?.revision === item.result?.revision && (next.review?.updated ?? 0) < (item.review?.updated ?? 0);
      });
      if (!stale && !(previous.analyzed && !batch.analyzed) && !(previous.stage === 'failed' && analyzing(batch))) current.batches[index] = batch;
    }
  }

  async function refreshSelected() {
    const current = state;
    const id = current?.selected;
    if (!visible(current) || current.reading === id) return;
    if (!id) return loadHistory(current);
    clearTimeout(timer);
    current.reading = id;
    renderProgress(current.surface, activeBatch());
    try {
      const batch = await request(`recordings/${id}`, undefined, current.mode);
      if (visible(current) && current.selected === id) {
        remember(current, batch);
        current.refreshIssue = false;
      }
    } catch {
      if (visible(current) && current.selected === id) current.refreshIssue = true;
    } finally {
      if (current.reading === id) current.reading = null;
      if (visible(current) && current.selected === id) render();
    }
  }

  function renderSource(surface, batch) {
    const panel = surface.querySelector('[data-recording-source]');
    const files = batch?.sources ?? [];
    const multi = files.length > 1;
    const selected = files.find(item => item.id === state.sourceId) ?? files[0];
    const url = batch && sourceUrl(batch.id, state.mode, multi ? selected.id : null);
    const scenes = batch?.scenes?.map((scene, index) => ({ ...scene, index })).filter(scene => !multi || scene.sourceId === selected.id) ?? [];
    const markup = batch ? `<h3>原片与分析</h3>
      ${multi ? `<label>查看源视频<select data-source-file-view>${sourceOptions(files, selected.id)}</select></label>` : ''}
      <p>${esc(selected?.name ?? batch.fileName)}${Number.isFinite(selected?.duration ?? batch.sourceDuration) ? ` · ${timecode(selected?.duration ?? batch.sourceDuration)}` : ''}</p>
      <div class="recording-source-player"><video controls playsinline preload="none" aria-label="原片" src="${esc(url)}"></video></div>
      <div class="detail-actions"><a class="button quiet" href="${esc(url + '&download=1')}">下载原片</a></div>
      ${scenes.length ? `<h4>识别步骤</h4><ol class="recording-source-scenes">${scenes.map(scene => `<li><button type="button" class="text-button" data-source-scene="${scene.index}">${timecode(scene.start)}–${timecode(scene.end)}</button><span>${esc(scene.label)}</span></li>`).join('')}</ol>` : batch.analyzed ? '<p class="field-note">这段原片暂无可展示的识别步骤。</p>' : ''}`
      : '<p class="empty-note recording-empty">选择制作批次后查看原片。</p>';
    if (state.sourceMarkup !== markup) {
      pauseMedia(panel);
      panel.innerHTML = markup;
      state.sourceMarkup = markup;
      panel.querySelector('video')?.addEventListener('timeupdate', event => {
        if (state?.sourceStop != null && event.target.currentTime >= state.sourceStop) {
          event.target.pause();
          state.sourceStop = null;
        }
      });
    }
  }

  function pauseMedia(surface) {
    surface?.querySelectorAll('video[src], audio[src]').forEach(media => {
      if (!media.paused) media.pause();
    });
  }

  const sharedStatus = `<p class="form-error" data-recording-error role="alert" hidden></p><div class="recording-progress" role="status" data-recording-progress hidden></div><p class="field-note" data-recording-evidence></p><details class="field-note recording-batch-info" data-recording-batch-info hidden><summary>批次信息</summary><code data-recording-batch-id></code><span data-recording-progress-time></span></details>`;
  const refreshButton = '<button class="button quiet" type="button" data-recording-refresh hidden>刷新状态</button>';
  const player = `<div class="recording-player" data-recording-player hidden><h3></h3><video playsinline controls preload="metadata"></video></div>`;
  const sourceVideoSummary = '选择商品实拍、软件录屏、服务演示或游戏实机视频，按用途准备短片。';
  function sourceFields(project, batch) {
    const files = [...(project.recordings ?? [])];
    const previous = batch?.sources ?? (batch?.sourceFileId ? [{id:batch.sourceFileId,name:batch.fileName}] : []);
    for (const source of previous) if (!files.some(file => file.id === source.id)) files.push(source);
    return `${files.length ? `<label>主原片<select name="projectFile"><option value="">从本地上传</option>${sourceOptions(files, previous[0]?.id)}</select></label>
      <details class="recording-optional"${previous.length > 1 ? ' open' : ''}><summary>从项目中补充源视频</summary>
        ${files.map(file => `<label class="recording-choice"><input type="checkbox" name="extraProjectFile" value="${esc(file.id)}"${previous.slice(1).some(item => item.id === file.id) ? ' checked' : ''}>${esc(file.name)}</label>`).join('')}</details>` : ''}
      <label data-recording-upload>上传源视频<input type="file" name="recording" multiple accept="video/mp4,video/quicktime,.mp4,.mov"><small class="field-note">可合用最多 5 段 MP4 或 MOV，每段最多 100 MB、总时长最多 6 分钟。单段原片至少 15 秒，多段时每段至少 1 秒。</small></label>
      <label>成片用途（可选）<textarea name="goals" rows="2" maxlength="600" placeholder="例如：用产品全貌、操作过程和效果特写制作一条产品介绍">${esc(batch?.goals ?? '')}</textarea><small class="field-note">多段原片推荐一条合辑。单段原片可每行填写一个用途。</small></label>
      <label>旁白语言<select name="language">${[['auto','跟随原片'],['zh-CN','简体中文'],['en','英语']].map(([key, label]) => `<option value="${key}" ${key === batch?.language ? 'selected' : ''}>${label}</option>`).join('')}</select></label>`;
  }

  function newSource(batch) {
    if (!visible() || state.surface === dialog || sourceDialog.open || busy || analyzing(batch)) return;
    sourceDialog.innerHTML = `<header class="workflow-head"><div><h2 id="recording-source-title">${batch ? '重新分析原片' : '新建成片'}</h2><p>${esc(state.project.name)}</p></div><button class="button workflow-close" type="button" data-source-close aria-label="关闭">×</button></header>
      <form class="automation-form workflow-form" data-recording-form>
        <ol class="workflow-steps" aria-label="素材成片流程"><li class="current" aria-current="step"><span>1</span>选择源视频</li><li><span>2</span>核对成片草稿</li><li><span>3</span>制作所选视频</li></ol>
        <div class="workflow-body workflow-split"><section>${sourceFields(state.project, batch)}<p class="form-error" data-recording-error role="alert" hidden></p></section>
        <aside class="workflow-aside"><h3>素材成片</h3><p class="field-note">${sourceVideoSummary}</p><p class="field-note">AI 根据口述、字幕和画面推荐选段和旁白。你可以回看原片、调整画幅和文案，确认后再制作。</p>
        ${batch ? `<p class="field-note">${esc(batch.fileName)}${Number.isFinite(batch.sourceDuration) ? ' · '+timecode(batch.sourceDuration) : ''}</p>` : ''}</aside></div>
        <footer class="workflow-footer"><button class="button" type="button" data-source-close>取消</button><button class="button primary" type="submit">分析源视频</button></footer>
      </form>`;
    sourceDialog.showModal();
  }

  async function loadHistory(current) {
    if (current.loading) return;
    current.loading = true;
    renderProgress(current.surface, activeBatch());
    try {
      const batches = await request(`projects/${current.project.id}/recordings`, undefined, current.mode);
      if (!visible(current)) return;
      for (const batch of batches.slice().reverse()) {
        if (!current.batches.some(item => item.id === batch.id)) current.batches.unshift(batch);
      }
      if (!current.batches.some(batch => batch.id === current.selected)) current.selected = batches[0]?.id ?? '';
      current.historyError = false;
    } catch {
      current.historyError = true;
    } finally {
      current.loading = false;
      if (visible(current)) render();
    }
  }

  function activate(surface, project, mode, batchId) {
    clearTimeout(timer);
    return state = { project, mode, surface, batches: [], selected: batchId, choices: new Map(), tab: 'clips', filter: '' };
  }

  async function open(project, mode, batchId = '') {
    if (!project) return;
    pauseMedia(state?.surface);
    const current = activate(dialog, project, mode, batchId);
    dialog.innerHTML = `<div class="detail-title"><h2 id="recording-title">素材成片</h2><button class="button quiet" data-recording-close>关闭</button></div><p class="field-note">${esc(project.name)} · ${sourceVideoSummary}</p>
      <form class="automation-form" data-recording-form>${sourceFields(project)}<div><button class="button primary" type="submit">分析源视频</button></div></form>
      <div class="detail-actions"><select aria-label="制作批次" data-recording-select hidden></select>${refreshButton}</div>${sharedStatus}
      <div class="recording-clips" data-recording-clips></div>${player}`;
    if (!dialog.open) dialog.showModal();
    return loadHistory(current);
  }

  function mount(surface, project, mode, batchId = '') {
    if (state?.surface !== dialog) pauseMedia(state?.surface);
    const current = activate(surface, project, mode, batchId);
    surface.innerHTML = `<div class="recording-toolbar"><label data-recording-batch-label hidden>制作批次<select data-recording-select aria-label="制作批次" hidden></select></label>
      ${refreshButton}<button class="button quiet" type="button" data-recording-reanalyze hidden>重新分析原片</button></div>
      <div class="project-tabs" role="tablist" aria-label="素材成片内容">
        <button type="button" id="recording-tab-clips" role="tab" aria-selected="true" aria-controls="recording-board-clips" data-recording-tab="clips">成片与草稿</button>
        <button type="button" id="recording-tab-source" role="tab" aria-selected="false" tabindex="-1" aria-controls="recording-board-source" data-recording-tab="source">原片与分析</button>
      </div><div class="recording-board-body">${sharedStatus}
      <label class="recording-filter" data-recording-filter hidden>成片状态<select aria-label="成片状态"><option value="">全部状态</option><option value="draft">待确认</option><option value="processing">制作中</option><option value="completed">已完成</option><option value="unreviewed">待审核</option><option value="approved">审核通过</option><option value="failed">制作失败</option></select></label>
      <div class="recording-clips" id="recording-board-clips" role="tabpanel" aria-labelledby="recording-tab-clips" data-recording-clips></div>
      <div id="recording-board-source" role="tabpanel" aria-labelledby="recording-tab-source" data-recording-source hidden></div></div>`;
    bindSurface(surface);
    surface.addEventListener('keydown', event => {
      if (!event.target.matches('[data-recording-tab]') || !['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
      event.preventDefault();
      const tab = event.key === 'Home' || (event.key !== 'End' && current.tab === 'source') ? 'clips' : 'source';
      surface.querySelector(`[data-recording-tab="${tab}"]`).click();
      surface.querySelector(`[data-recording-tab="${tab}"]`).focus();
    });
    return loadHistory(current);
  }

  function unmount() {
    if (!state || state.surface === dialog) return;
    pauseMedia(state.surface);
    clearTimeout(timer);
    if (sourceDialog.open) sourceDialog.close();
    if (redoDialog.open) redoDialog.close();
    if (editor.open) editor.close();
    if (reviewer.open) reviewer.close();
    state = null;
  }

  async function submitSource(event) {
    if (!event.target.matches('[data-recording-form]')) return;
    event.preventDefault();
    if (busy || !state) return;
    const form = event.target;
    const surface = event.currentTarget;
    const files = [...form.elements.recording.files];
    const primary = form.elements.projectFile?.value;
    const additional = [...form.querySelectorAll('[name=extraProjectFile]:checked')].map(input => input.value).filter(id => id !== primary);
    const goals = form.elements.goals.value;
    const language = form.elements.language.value;
    const count = Number(Boolean(primary)) + additional.length + files.length;
    if (count < 1 || count > 5) { error('请选择 1 至 5 段源视频。', surface); return; }
    if (files.some(file => !file.size || file.size > 100 * 1024 * 1024)) { error('每段源视频须为 100 MB 以内的有效文件。', surface); return; }
    const current = state;
    busy = true;
    error('', surface);
    form.elements.recording.disabled = true;
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    submit.textContent = files.length ? '正在上传…' : '正在提交…';
    try {
      const key = JSON.stringify([primary, additional, goals, language]);
      let submission = submissions.get(form);
      if (!submission || submission.key !== key || files.length !== submission.files.length || files.some((file, index) => file !== submission.files[index])) {
        const uploaded = [];
        for (const [index, file] of files.entries()) {
          submit.textContent = `正在上传 ${index + 1}/${files.length}…`;
          uploaded.push((await upload(file,'media','creation-recording',current.project.id)).id);
        }
        const ids = primary ? [primary, ...additional, ...uploaded] : [...uploaded.slice(0, 1), ...additional, ...uploaded.slice(1)];
        submission = { key, files, body: { id: crypto.randomUUID(), projectId: current.project.id,
          ...(ids.length === 1 ? {fileId:ids[0]} : {fileIds:ids}), goals, language } };
        submissions.set(form, submission);
      }
      submit.textContent = '正在提交分析…';
      const batch = await request('recordings', submission.body, current.mode);
      submissions.delete(form);
      if (visible(current)) {
        remember(current, batch);
        current.selected = batch.id;
        current.tab = 'clips';
        current.refreshIssue = false;
        resetBatchOptions(current);
        form.reset();
        if (surface === sourceDialog) sourceDialog.close();
      }
    } catch (failure) { if (visible(current)) error(failure.message, surface); }
    finally {
      busy = false;
      form.elements.recording.disabled = false;
      submit.disabled = false;
      submit.textContent = '分析源视频';
      if (visible(current)) render();
    }
  }

  function resetBatchOptions(current) {
    current.filter = '';
    current.sourceId = null;
    current.sourceStop = null;
    current.choices.clear();
    current.clipMarkup = undefined;
    const select = current.surface.querySelector('[data-recording-filter] select');
    if (select) select.value = '';
    pauseMedia(current.surface);
  }

  for (const surface of [dialog, sourceDialog]) {
    surface.addEventListener('submit', submitSource);
    surface.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  }
  sourceDialog.addEventListener('click', event => {
    if (event.target.closest('[data-source-close]') && !busy) sourceDialog.close();
  });

  function stopPreview() {
    const player = state?.surface.querySelector('[data-recording-player]');
    if (player && !player.hidden) {
      const video = player.querySelector('video');
      video.pause();
      video.removeAttribute('src');
      player.hidden = true;
    }
  }

  function editError(message) {
    const target = editor.querySelector('[data-editor-error]');
    target.hidden = !message;
    target.textContent = message;
  }

  function selectedVoice(record) {
    const select = editor.querySelector('[data-voice-choice]');
    const value = select?.value || '';
    return value === manualVoice ? editor.querySelector('[data-voice-id]').value.trim() : value;
  }

  function fillVoiceChoices(record, current) {
    const select = editor.querySelector('[data-voice-choice]');
    const manual = editor.querySelector('[data-manual-voice]');
    const input = editor.querySelector('[data-voice-id]');
    const preferred = record.recommendations?.recommended ?? [];
    const labels = new Map(record.voices.map(item => [item.id, item]));
    const option = id => {
      const item = labels.get(id);
      return `<option value="${esc(id)}">${esc(item?.name || id)}${item?.verified ? ' · 已验证' : ''}</option>`;
    };
    select.innerHTML = `<option value="">按当前内容推荐</option>${preferred.length ? `<optgroup label="推荐音色">${preferred.map(item => option(item.id)).join('')}</optgroup>` : ''}` +
      (record.voices.length ? `<optgroup label="音色目录">${record.voices.filter(item => !preferred.some(candidate => candidate.id === item.id)).map(item => option(item.id)).join('')}</optgroup>` : '') +
      '<option value=":manual">输入音色 ID</option>';
    select.value = current ? labels.has(current) || preferred.some(item => item.id === current) ? current : manualVoice : '';
    if (select.value === manualVoice) input.value = current;
    manual.hidden = select.value !== manualVoice;
    voiceNote(record);
  }

  function voiceNote(record) {
    const control = editor.querySelector('[data-voice-choice]');
    const list = record.recommendations?.recommended ?? [];
    const id = selectedVoice(record) || list[0]?.id;
    const reasons = list.find(item => item.id === id)?.reason;
    const label = record.voices.find(item => item.id === id)?.name || id || '';
    editor.querySelector('[data-voice-reason]').textContent = control.value === manualVoice ?
      (id ? `手动指定 · ${id}` : '填写豆包语音控制台里的音色 ID。') :
      (label ? `${control.value ? '已选' : '推荐'} ${label}${reasons ? ` · ${reasons}` : ''}` : '当前旁白没有匹配推荐，可从目录选择。');
  }

  function clearPreview() {
    const player = editor.querySelector('[data-voice-audio]');
    if (player && !player.hidden) { player.pause(); player.removeAttribute('src'); player.hidden = true; }
    const note = editor.querySelector('[data-voice-status]');
    if (note) note.textContent = '';
  }

  async function voiceAction(button, record) {
    const status = editor.querySelector('[data-voice-status]');
    const input = [...editor.querySelectorAll('[data-narration]')].map(field => field.value.trim()).filter(Boolean);
    clearPreview();
    button.disabled = true;
    try {
      if (button.matches('[data-voice-recommend]')) {
        const next = await request('recordings/voices/recommend', { projectId: record.current.project.id,
          title: editor.querySelector('[data-title]').value.trim(), goal: editor.querySelector('[data-goal]').value.trim(), text: input.join(' ').slice(0, 640) }, record.current.mode);
        if (editing !== record || !editor.open) return;
        const current = selectedVoice(record);
        record.recommendations = next;
        fillVoiceChoices(record, current);
        status.textContent = '推荐已按当前旁白更新。';
      } else {
        const id = selectedVoice(record) || (editor.querySelector('[data-voice-choice]').value === '' ? record.recommendations?.recommended[0]?.id : '');
        if (!id) throw new Error('请选择音色或输入音色 ID。');
        const text = input[0]?.slice(0, 60);
        if (!text) throw new Error('填写第一段旁白后即可试听。');
        status.textContent = '正在合成试听…';
        const preview = await request('recordings/voices/preview', { voiceId: id, text }, record.current.mode);
        if (editing !== record || !editor.open) return;
        if (!/^[a-f\d]{64}$/.test(preview?.id)) throw new Error('未能读取试听音频。');
        const player = editor.querySelector('[data-voice-audio]');
        player.src = `${appPath}api/recordings/voices/previews/${preview.id}`;
        player.hidden = false;
        status.textContent = '试听已生成，点击播放。';
      }
    } catch (failure) { if (editing === record && editor.open) status.textContent = failure.message; }
    finally { button.disabled = false; }
  }

  function sceneOptions(plan, fileId) {
    return '<option value="">选择一个来源片段</option>' + plan.scenes.map((scene, index) =>
      !fileId || scene.sourceId === fileId ? `<option value="${index}">${esc(scene.label)} · ${timecode(scene.start)}–${timecode(scene.end)}</option>` : '').join('');
  }

  function shotFields(shot, index, plan) {
    const multi = plan.sources?.length > 1;
    const sourceId = multi ? shot.sourceId || plan.sources[0].id : null;
    return `<fieldset class="recording-shot" data-shot><legend>片段 ${index + 1}</legend>
      ${multi ? `<label>来源文件<select data-shot-source>${sourceOptions(plan.sources, sourceId)}</select></label>` : ''}
      ${plan.scenes.length ? `<label>从识别步骤中选段<select data-scene>${sceneOptions(plan, sourceId)}</select></label>` : ''}
      <div class="recording-time-fields"><label>开始时间<input data-start required value="${shot.start == null ? '' : timecode(shot.start)}" maxlength="12"></label><label>结束时间<input data-end required value="${shot.end == null ? '' : timecode(shot.end)}" maxlength="12"></label></div>
      <div class="detail-actions"><button type="button" class="button quiet" data-play-shot>播放这一段</button><button type="button" class="text-button" data-use-position="start">设为开始</button><button type="button" class="text-button" data-use-position="end">设为结束</button></div>
      <label>旁白<textarea data-narration rows="2" maxlength="80" required>${esc(shot.text)}</textarea></label>
      ${plan.layouts ? `<details ${shot.focus ? 'open' : ''}><summary>画面取景</summary><label class="recording-choice"><input type="checkbox" data-focus-enabled ${shot.focus ? 'checked' : ''}>局部放大</label>
        <div data-focus-values ${shot.focus ? '' : 'hidden'}><div class="recording-focus-fields"><label>水平位置 %<input type="number" data-focus-x min="0" max="100" step="any" value="${shot.focus?.x ?? 50}"></label><label>垂直位置 %<input type="number" data-focus-y min="0" max="100" step="any" value="${shot.focus?.y ?? 50}"></label><label>放大倍数<input type="number" data-focus-zoom min="1" max="4" step="any" value="${shot.focus?.zoom ?? 1.6}"></label></div>
        <label>横向保留比例 %（可选）<input type="number" data-focus-width min="24" max="100" step="any" value="${shot.focus?.fitWidth ?? ''}" placeholder="留空按成片画幅取景"></label>
        <button type="button" class="button quiet" data-preview-focus>查看取景范围</button></div></details><button type="button" class="text-button" data-remove-shot>移除此片段</button>` : ''}</fieldset>`;
  }

  function updateShotControls(form, index = editing.activeShot || 0) {
    const shots = Array.from(form.querySelectorAll('[data-shot]'));
    const active = editing.activeShot = Math.max(0, Math.min(index, shots.length - 1));
    shots.forEach((row, number) => {
      row.hidden = number !== active;
      row.querySelector('legend').textContent = `片段 ${number + 1}`;
      const remove = row.querySelector('[data-remove-shot]');
      if (remove) remove.disabled = shots.length < 2;
    });
    const add = form.querySelector('[data-add-shot]');
    if (add) add.disabled = shots.length >= 8;
    for (const button of form.querySelectorAll('[data-move-shot]')) {
      button.disabled = Number(button.dataset.moveShot) < 0 ? active === 0 : active === shots.length - 1;
    }
    const nav = form.querySelector('[data-shot-navigation]');
    nav.innerHTML = shots.map((row, number) => {
      const start = row.querySelector('[data-start]').value;
      const end = row.querySelector('[data-end]').value;
      const file = row.querySelector('[data-shot-source]')?.selectedOptions[0]?.textContent;
      return `<button class="button quiet" type="button" data-select-shot="${number}" draggable="${Boolean(editing.plan.layouts && shots.length > 1)}" aria-pressed="${number === active}">片段 ${number + 1}
        ${file ? `<small title="${esc(file)}">${esc(file)}</small>` : ''}${start && end ? `<small>${esc(start)}–${esc(end)}</small>` : ''}</button>`;
    }).join('');
  }

  function settlePosition(video, seconds, record) {
    if (!video.readyState) {
      const source = video.getAttribute('src');
      video.addEventListener('loadedmetadata', () => {
        if (editing === record && video.getAttribute('src') === source) settlePosition(video, seconds, record);
      }, {once: true});
      return;
    }
    video.pause();
    record.playback = null;
    video.currentTime = seconds;
  }

  function selectEditorSource(record, fileId) {
    if (!(record.plan.sources?.length > 1) || !fileId) return;
    const file = record.plan.sources.find(item => item.id === fileId);
    if (!file || record.sourceId === fileId) return;
    const video = editor.querySelector('video');
    const url = sourceUrl(record.batch.id, record.current.mode, fileId);
    video.pause();
    record.sourceId = fileId;
    record.sourceDuration = file.duration;
    record.playback = null;
    record.focused = null;
    showFocus(null);
    video.src = url;
    editor.querySelector('[data-source-error]').hidden = true;
    editor.querySelector('[data-source-range]').max = file.duration;
    editor.querySelector('[data-source-range]').value = 0;
    editor.querySelector('[data-source-clock]').textContent = `00:00.000 / ${timecode(file.duration)}`;
    editor.querySelector('[data-source-name]').textContent = file.name;
    editor.querySelector('[data-editor-download]').href = url + '&download=1';
  }

  function moveShot(form, from, to) {
    const list = form.querySelector('[data-shot-list]');
    const rows = [...list.children];
    if (from === to || !rows[from] || !rows[to]) return;
    list.insertBefore(rows[from], from < to ? rows[to].nextSibling : rows[to]);
    updateShotControls(form, to);
    form.querySelector(`[data-select-shot="${to}"]`).click();
  }

  editor.addEventListener('dragstart', event => {
    const button = event.target.closest('[data-select-shot][draggable=true]');
    if (!button || !editing?.plan || !event.dataTransfer) return;
    editing.dragShot = Number(button.dataset.selectShot);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(editing.dragShot));
  });
  editor.addEventListener('dragover', event => {
    if (editing?.dragShot == null || !event.target.closest('[data-select-shot]')) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  });
  editor.addEventListener('drop', event => {
    const button = event.target.closest('[data-select-shot]');
    if (!button || editing?.dragShot == null) return;
    event.preventDefault();
    const from = editing.dragShot;
    editing.dragShot = null;
    moveShot(button.form, from, Number(button.dataset.selectShot));
  });
  editor.addEventListener('dragend', () => { if (editing) editing.dragShot = null; });

  function readFocus(row) {
    if (!row.querySelector('[data-focus-enabled]')?.checked) return null;
    const [x, y, zoom] = ['x', 'y', 'zoom'].map(field => row.querySelector(`[data-focus-${field}]`).valueAsNumber);
    if (![x, y, zoom].every(Number.isFinite) || x < 0 || x > 100 || y < 0 || y > 100 || zoom < 1 || zoom > 4) {
      throw new Error('取景位置须在 0–100% 内，放大倍数须在 1–4 内。');
    }
    const field = row.querySelector('[data-focus-width]');
    const fitWidth = field.value ? field.valueAsNumber : null;
    if (fitWidth !== null && (!Number.isFinite(fitWidth) || fitWidth < 24 || fitWidth > 100)) throw new Error('横向保留比例须在 24–100% 内。');
    return { x, y, zoom, ...(fitWidth !== null ? { fitWidth } : {}) };
  }

  function showFocus(row, scroll = false) {
    const video = editor.querySelector('video');
    const marker = editor.querySelector('[data-focus-marker]');
    const focus = row && readFocus(row);
    marker.hidden = !focus || !video.videoWidth;
    if (marker.hidden) return;
    const frame = editing.plan.layouts[editor.querySelector('[data-format]').value];
    const zoom = Math.min(video.offsetWidth / video.videoWidth, video.offsetHeight / video.videoHeight);
    const width = video.videoWidth * zoom, height = video.videoHeight * zoom, ratio = frame.frameWidth / frame.frameHeight;
    const cropWidth = (focus.fitWidth ? width * focus.fitWidth / 100 : Math.min(width, height * ratio)) / focus.zoom;
    const cropHeight = focus.fitWidth ? height / focus.zoom : cropWidth / ratio;
    const x = (video.offsetWidth - width) / 2 + Math.max(0, Math.min(width - cropWidth, width * focus.x / 100 - cropWidth / 2));
    const y = (video.offsetHeight - height) / 2 + Math.max(0, Math.min(height - cropHeight, height * focus.y / 100 - cropHeight / 2));
    Object.assign(marker.style, { left: `${x}px`, top: `${y}px`, width: `${cropWidth}px`, height: `${cropHeight}px` });
    if (scroll) video.scrollIntoView({ block: 'nearest' });
  }

  async function openEditor(current, batch, clip) {
    stopPreview();
    const draft = clip.status === 'draft';
    const record = editing = { current, batch, purpose: clip.purpose, draft, saving: false, playback: null, focused: null };
    editor.innerHTML = `<header class="workflow-head"><div><h2 id="recording-editor-title">${draft ? '编辑成片草稿' : '查看原片与改片'}</h2><p>${esc(clip.title)}</p></div><button class="button workflow-close" type="button" data-editor-close aria-label="关闭">×</button></header>
      <p class="form-error workflow-error" data-editor-error role="alert" hidden></p><div class="workflow-body" data-editor-content><p class="field-note" role="status">正在读取原片片段…</p></div>`;
    editor.showModal();
    const content = editor.querySelector('[data-editor-content]');
    try {
      const plan = await request(`recordings/${batch.id}/${clip.purpose}/edit`, undefined, current.mode);
      if (editing !== record || !editor.open) return;
      record.plan = plan;
      if (plan.layouts) {
        const catalog = await request('recordings/voices', undefined, current.mode).catch(() => ({}));
        if (editing !== record || !editor.open) return;
        record.voices = Array.isArray(catalog.voices) ? catalog.voices : [];
        record.recommendations = plan.recommendations;
      }
      const multi = plan.sources?.length > 1;
      const first = plan.sources?.find(item => item.id === plan.shots[0]?.sourceId) ?? plan.sources?.[0];
      const source = sourceUrl(batch.id, current.mode, multi ? first.id : null);
      record.sourceId = multi ? first.id : null;
      record.sourceDuration = first?.duration ?? plan.sourceDuration;
      content.innerHTML = `<div class="recording-editor-grid"><div class="recording-source">
        <div class="detail-title"><h3>原片与时间码</h3><output data-source-clock>00:00.000 / ${timecode(record.sourceDuration)}</output></div><div class="recording-source-image"><video controls playsinline preload="metadata" src="${esc(source)}" aria-label="原片预览"></video><span data-focus-marker hidden aria-hidden="true"></span></div>
        <label class="recording-scrub">在原片中定位<input type="range" data-source-range min="0" max="${record.sourceDuration}" value="0" step="0.001"></label>
        ${plan.scenes.length ? `<details class="recording-step-list"><summary>查看识别到的步骤</summary><ol class="recording-source-scenes">${plan.scenes.map((scene, index) => `<li><button type="button" class="text-button" data-editor-scene="${index}">${timecode(scene.start)}–${timecode(scene.end)}</button><span>${multi ? esc(plan.sources.find(item => item.id === scene.sourceId)?.name) + ' · ' : ''}${esc(scene.label)}</span></li>`).join('')}</ol></details>` : ''}
        <p class="field-note"><span data-source-name>${esc(first?.name ?? batch.fileName)}</span> <a href="${esc(source + '&download=1')}" class="text-button" data-editor-download>下载原片</a></p><p class="form-error" data-source-error role="status" hidden>浏览器无法播放这份原片，可下载后按时间码核对。</p>
        </div><form id="recording-edit-form" data-edit-form novalidate><p class="field-note">${plan.retryDraft ? '这里显示上次提交的调整，可继续修改后重试。' : '时间用分:秒.毫秒填写，也可以直接输入秒数。'}</p>
        ${plan.layouts ? `<div class="recording-draft-fields"><label>成片标题<input data-title required maxlength="58" value="${esc(plan.title)}"></label><label>用途<input data-goal maxlength="140" value="${esc(plan.goal)}"></label>
        <label>画幅<select data-format><option value="16:9">16:9 横屏</option><option value="9:16">9:16 竖屏</option></select></label>
        <details class="recording-optional"><summary>发布文案与片尾提示</summary><label>发布文案（可选）<textarea data-description maxlength="800" rows="2">${esc(plan.description || '')}</textarea></label>
        <label>片尾行动提示（可选）<input data-cta maxlength="64" value="${esc(plan.cta || '')}" placeholder="例如：打开在线体验"></label></details></div>
        <fieldset class="recording-shot recording-voice"><legend>配音</legend><label>豆包 2.0 音色<select data-voice-choice></select></label>
        <div data-manual-voice hidden><label>音色 ID<input data-voice-id maxlength="128" autocomplete="off" placeholder="输入豆包音色 ID"></label></div><p class="field-note" data-voice-reason></p>
        <div class="detail-actions"><button type="button" class="button quiet" data-voice-recommend>更新推荐</button><button type="button" class="button quiet" data-voice-preview ${plan.voiceReady ? '' : 'disabled'}>试听第一段旁白</button></div>
        <p class="field-note">${plan.voiceReady ? '试听会发送第一段旁白的前 60 个字符，可能产生合成用量。' : '真实模式下配置豆包语音密钥后可试听。'}</p>
        <p class="field-note" role="status" data-voice-status></p><audio controls preload="metadata" aria-label="音色试听" data-voice-audio hidden></audio></fieldset>` : ''}
        <h3 class="recording-shot-heading">选段与旁白</h3><div class="recording-shot-navigation" data-shot-navigation aria-label="成片片段"></div>
        ${plan.layouts ? '<div class="detail-actions recording-order"><span class="field-note">可拖动片段调整顺序</span><button type="button" class="text-button" data-move-shot="-1">前移</button><button type="button" class="text-button" data-move-shot="1">后移</button></div>' : ''}
        <div data-shot-list>${plan.shots.map((shot, index) => shotFields(shot, index, plan)).join('')}</div>
        <div class="detail-actions">${plan.layouts ? '<button class="button" type="button" data-add-shot>添加片段</button>' : ''}</div></form></div>`;
      editor.insertAdjacentHTML('beforeend', `<footer class="workflow-footer"><button class="button" type="button" data-editor-close>取消</button>
        <button class="button primary" type="submit" form="recording-edit-form">${draft ? '保存成片草稿' : clip.result ? '保存并重做这一条' : '保存并制作这一条'}</button></footer>`);
      updateShotControls(content.querySelector('form'));
      if (plan.layouts) {
        content.querySelector('[data-format]').value = plan.format;
        fillVoiceChoices(record, plan.voiceId || '');
      }
      const video = content.querySelector('video');
      const range = content.querySelector('[data-source-range]');
      const clock = content.querySelector('[data-source-clock]');
      range.addEventListener('input', () => settlePosition(video, range.valueAsNumber, record));
      video.addEventListener('error', () => { content.querySelector('[data-source-error]').hidden = false; });
      video.addEventListener('timeupdate', () => {
        range.value = video.currentTime;
        clock.textContent = `${timecode(video.currentTime)} / ${timecode(record.sourceDuration)}`;
        if (record.playback !== null && video.currentTime >= record.playback) {
          video.pause();
          video.currentTime = record.playback;
          record.playback = null;
        }
      });
    } catch (failure) {
      if (editing === record && editor.open) { content.innerHTML = ''; editError(failure.message); }
    }
  }

  function readShot(row) {
    const start = readTimecode(row.querySelector('[data-start]').value);
    const end = readTimecode(row.querySelector('[data-end]').value);
    const sourceId = row.querySelector('[data-shot-source]')?.value;
    const duration = sourceId ? editing.plan.sources.find(item => item.id === sourceId)?.duration : editing.plan.sourceDuration;
    if (!Number.isFinite(duration) || !Number.isFinite(start) || !Number.isFinite(end) || end > Math.round(duration * 1000) / 1000 || end - start < .099999) {
      throw new Error(`${row.querySelector('legend').textContent}的起止时间须在原片范围内，且至少保留 0.1 秒。`);
    }
    const focus = readFocus(row);
    return { start, end, text: row.querySelector('[data-narration]').value.trim(), ...(sourceId ? { sourceId } : {}), ...(focus ? { focus } : {}) };
  }

  editor.addEventListener('change', event => {
    const select = event.target;
    if (!editing?.plan) return;
    if (select.matches('[data-shot-source]')) {
      const row = select.closest('[data-shot]');
      row.querySelector('[data-start]').value = row.querySelector('[data-end]').value = '';
      const scenes = row.querySelector('[data-scene]');
      if (scenes) scenes.innerHTML = sceneOptions(editing.plan, select.value);
      row.querySelector('[data-focus-enabled]').checked = false;
      row.querySelector('[data-focus-values]').hidden = true;
      selectEditorSource(editing, select.value);
      updateShotControls(select.form);
      editError('');
      return;
    }
    if (select.matches('[data-voice-choice], [data-voice-id]')) {
      editor.querySelector('[data-manual-voice]').hidden = editor.querySelector('[data-voice-choice]').value !== manualVoice;
      clearPreview();
      voiceNote(editing);
      return;
    }
    if (select.matches('[data-focus-enabled], [data-format], [data-focus-x], [data-focus-y], [data-focus-zoom], [data-focus-width]')) {
      const row = select.closest('[data-shot]');
      if (select.matches('[data-focus-enabled]')) row.querySelector('[data-focus-values]').hidden = !select.checked;
      if (row) editing.focused = row;
      try { showFocus(editing.focused); } catch (failure) { editError(failure.message); }
      return;
    }
    if (select.matches('[data-start], [data-end]')) { updateShotControls(select.form); return; }
    if (!select.matches('[data-scene]') || select.value === '') return;
    const scene = editing.plan.scenes[Number(select.value)];
    const row = select.closest('[data-shot]');
    row.querySelector('[data-start]').value = timecode(scene.start);
    row.querySelector('[data-end]').value = timecode(scene.end);
    selectEditorSource(editing, scene.sourceId);
    select.value = '';
    updateShotControls(select.form);
    editError('');
  });

  editor.addEventListener('click', async event => {
    if (event.target.closest('[data-editor-close]')) { if (!editing?.saving) editor.close(); return; }
    const voiceButton = event.target.closest('[data-voice-recommend], [data-voice-preview]');
    if (voiceButton && editing?.plan) { void voiceAction(voiceButton, editing); return; }
    const shotButton = event.target.closest('[data-select-shot], [data-editor-scene]');
    if (shotButton && editing?.plan) {
      const video = editor.querySelector('video');
      if (shotButton.matches('[data-editor-scene]')) {
        const scene = editing.plan.scenes[Number(shotButton.dataset.editorScene)];
        selectEditorSource(editing, scene.sourceId);
        settlePosition(video, scene.start, editing);
      } else {
        const index = Number(shotButton.dataset.selectShot);
        const form = editor.querySelector('form');
        updateShotControls(form, index);
        form.querySelector(`[data-select-shot="${index}"]`).focus();
        const row = form.querySelectorAll('[data-shot]')[index];
        selectEditorSource(editing, row.querySelector('[data-shot-source]')?.value);
        const start = readTimecode(row.querySelector('[data-start]').value);
        if (Number.isFinite(start)) settlePosition(video, start, editing);
        showFocus(null);
      }
      return;
    }
    const move = event.target.closest('[data-move-shot]');
    if (move && editing?.plan) {
      moveShot(move.form, editing.activeShot, editing.activeShot + Number(move.dataset.moveShot));
      return;
    }
    const button = event.target.closest('[data-play-shot], [data-use-position], [data-add-shot], [data-remove-shot], [data-preview-focus]');
    if (!button || !editing?.plan) return;
    const record = editing;
    const video = editor.querySelector('video');
    const row = button.closest('[data-shot]');
    editError('');
    try {
      if (button.matches('[data-add-shot]')) {
        const form = editor.querySelector('form');
        form.querySelector('[data-shot-list]').insertAdjacentHTML('beforeend', shotFields({ text: '', sourceId: record.sourceId }, form.querySelectorAll('[data-shot]').length, record.plan));
        updateShotControls(form, form.querySelectorAll('[data-shot]').length - 1);
        form.querySelector('[data-shot]:not([hidden]) [data-start]').focus();
      } else if (button.matches('[data-remove-shot]')) {
        row.remove();
        const form = editor.querySelector('form');
        updateShotControls(form);
        if (record.plan.sources?.length > 1) form.querySelector(`[data-select-shot="${record.activeShot}"]`).click();
        if (record.focused === row) { record.focused = null; showFocus(null); }
      } else if (button.matches('[data-preview-focus]')) {
        selectEditorSource(record, row.querySelector('[data-shot-source]')?.value);
        if (!video.readyState) throw new Error('请先载入原片。');
        video.pause();
        const start = readTimecode(row.querySelector('[data-start]').value);
        if (Number.isFinite(start)) video.currentTime = start;
        record.focused = row;
        showFocus(row, true);
      } else if (button.dataset.usePosition) {
        const fileId = row.querySelector('[data-shot-source]')?.value;
        if (fileId && record.sourceId !== fileId) throw new Error('请先打开这个片段的来源文件，再使用当前时间。');
        if (!video.readyState) throw new Error('请先载入原片，再使用当前播放位置。');
        const field = button.dataset.usePosition === 'start' ? '[data-start]' : '[data-end]';
        row.querySelector(field).value = timecode(video.currentTime);
        updateShotControls(button.form);
      } else {
        const shot = readShot(row);
        selectEditorSource(record, shot.sourceId);
        video.currentTime = shot.start;
        record.playback = shot.end;
        if (record.plan.layouts) { record.focused = row; showFocus(row); }
        video.scrollIntoView({ block: 'nearest' });
        try { await video.play(); } catch { throw new Error('浏览器暂时无法播放原片，可下载后按时间码核对。'); }
      }
    } catch (failure) { if (editing === record) editError(failure.message); }
  });

  editor.addEventListener('submit', async event => {
    if (!event.target.matches('[data-edit-form]')) return;
    event.preventDefault();
    const record = editing;
    if (!record?.plan || record.saving) return;
    const form = event.target;
    const submit = editor.querySelector('[type="submit"]');
    editError('');
    try {
      const invalid = [...form.elements].find(field =>
        field.willValidate && !field.closest('[data-focus-values][hidden]') && !field.validity.valid);
      const rows = [...form.querySelectorAll('[data-shot]')];
      if (invalid) {
        const index = rows.indexOf(invalid.closest('[data-shot]'));
        if (index !== -1) updateShotControls(form, index);
        if (invalid.closest('details')) invalid.closest('details').open = true;
        invalid.reportValidity();
        return;
      }
      const shots = rows.map((row, index) => {
        try { return readShot(row); }
        catch (failure) { updateShotControls(form, index); throw failure; }
      });
      if (shots.some(shot => !shot.text)) throw new Error('请为每个片段填写旁白。');
      record.saving = true;
      submit.disabled = true;
      const details = record.plan.layouts ? { title: event.target.querySelector('[data-title]').value.trim(),
        goal: event.target.querySelector('[data-goal]').value.trim(), format: event.target.querySelector('[data-format]').value,
        description: event.target.querySelector('[data-description]').value.trim(), cta: event.target.querySelector('[data-cta]').value.trim(),
        voiceId: selectedVoice(record) } : {};
      if (details.voiceId === '' && event.target.querySelector('[data-voice-choice]')?.value === manualVoice) throw new Error('请填写豆包音色 ID。');
      const next = await request(`recordings/${record.batch.id}/${record.purpose}/${record.draft ? 'draft' : 'redo'}`,
        { revision: record.plan.revision, shots, ...details }, record.current.mode);
      if (visible(record.current)) { remember(state, next); render(); }
      if (editing === record && editor.open) editor.close();
    } catch (failure) { if (editing === record) editError(failure.message); }
    finally { record.saving = false; submit.disabled = false; }
  });

  editor.addEventListener('cancel', event => { if (editing?.saving) event.preventDefault(); });
  editor.addEventListener('close', () => { if (!editor.open) { pauseMedia(editor); clearPreview(); editor.innerHTML = ''; editing = null; } });

  const scoring = { accuracy: '事实与来源', purpose: '用途清晰', alignment: '镜头与口播', readability: '手机可读性', pace: '节奏与完成度' };
  let reviewSelection;
  async function openReview(batch, clip, revision = clip.result.revision, previewOnly = false) {
    if (!visible()) return;
    stopPreview();
    pauseMedia(state.surface);
    pauseMedia(reviewer);
    const selection = reviewSelection = { batch, clip, revision, current: state, previewOnly };
    const history = clip.history?.length ? clip.history : [{ revision, exports: clip.result.exports }];
    const entry = history.find(item => item.revision === revision);
    reviewer.innerHTML = `<header class="workflow-head"><div><h2 id="recording-review-title">${previewOnly ? '预览成片' : '审核与导出'}</h2><p>${esc(clip.title)}</p></div><button class="button workflow-close" type="button" data-review-close aria-label="关闭">×</button></header>
      <p class="form-error workflow-error" hidden role="alert" data-review-error></p>
      <div class="workflow-body recording-review-grid"><section>
        <h3>成片预览</h3><div class="recording-player"><video controls playsinline preload="metadata" data-format="${esc(clip.result.format || '9:16')}" src="${esc(mediaUrl(batch, clip, 'video', revision))}" aria-label="当前版本成片" ${entry?.exports?.includes('cover') ? `poster="${esc(mediaUrl(batch, clip, 'cover', revision))}"` : ''}></video></div>
        <p class="field-note" data-review-media></p>
        ${previewOnly ? '' : `<div class="detail-actions recording-downloads">${downloads(batch, clip, revision, entry?.exports)}</div><div data-review-original></div>`}
      </section><aside class="workflow-aside">
        <label>成片版本<select data-review-version>${history.map(item => `<option value="${item.revision}" ${item.revision === revision ? 'selected' : ''}>第 ${item.revision} 版${item.revision === clip.result.revision ? ' · 当前成片' : ' · 历史'}</option>`).join('')}</select></label>
        <div data-review-detail><p class="field-note" role="status">正在读取版本信息…</p></div>
      </aside></div><footer class="workflow-footer" data-review-footer><button class="button" type="button" data-review-close>关闭</button>
        ${previewOnly ? '<button class="button primary" type="button" data-open-full-review>审核与导出</button>' : ''}</footer>`;
    if (!reviewer.open) reviewer.showModal();
    try {
      const report = await request(`recordings/${batch.id}/${clip.purpose}/report?mode=${encodeURIComponent(state.mode)}&v=${revision}`, undefined, state.mode);
      if (!reviewer.open || selection !== reviewSelection) return;
      selection.report = report;
      reviewer.querySelector('video').dataset.format = report.format || '9:16';
      const previous = report.review;
      const canReview = clip.status === 'completed' && clip.revision === revision;
      reviewer.querySelector('[data-review-media]').textContent = [report.title, Number.isFinite(report.duration) && `${Math.round(report.duration)} 秒`,
        report.format, {en: '英语', 'zh-CN': '简体中文', auto: '语言跟随原片'}[report.language]].filter(Boolean).join(' · ');
      const qualityStatus = previous ? `${previous.status === 'approved' ? '审核通过' : '待修改'} · ${previous.total}/10` : '待审核';
      if (previewOnly) {
        reviewer.querySelector('[data-review-detail]').innerHTML = `<p>${esc(qualityStatus)}</p>${clip.editable ? '<button type="button" class="button quiet" data-review-edit>查看原片片段与改片</button>' : ''}`;
        return;
      }
      const ranges = report.shots.map((shot, index) => `<li><button class="text-button" type="button" data-review-seek="${index}">${shot.sourceName ? esc(shot.sourceName) + ' · ' : ''}${timecode(shot.start)}–${timecode(shot.end)}</button> ${esc(shot.text || '')}</li>`).join('');
      const checked = report.quality?.decoded ? `已通过解码检查。${report.quality.warnings?.length ? '请查看：' + report.quality.warnings.join('、') : '未检测到长黑屏或过长的无声区间。'}` : '此版本可预览和手动审核。';
      reviewer.querySelector('[data-review-original]').innerHTML = `<details class="recording-step-list"><summary>核对原片片段</summary><ol>${ranges}</ol>
        <div class="recording-player" data-review-source hidden><video controls playsinline preload="none" aria-label="对应原片片段"></video></div></details>`;
      reviewer.querySelector('[data-review-detail]').innerHTML = `<h3>成片质量</h3><p class="field-note">${esc(checked)}</p>
        <p>${esc(qualityStatus)}${previous?.notes ? ' · '+esc(previous.notes) : ''}</p>
        ${canReview ? `<form id="recording-review-form" class="automation-form" data-review-form><div class="recording-draft-fields">${Object.entries(scoring).map(([key, label]) => `<label>${label}<select name="${key}" required><option value="">请选择</option>${['0 分 · 需重做','1 分 · 需微调','2 分 · 可发布'].map((text, score) => `<option value="${score}" ${previous?.scores?.[key] === score ? 'selected' : ''}>${text}</option>`).join('')}</select></label>`).join('')}
        <label>人工处理耗时（分钟，可选）<input type="number" name="minutes" min="0" max="1440" step="0.1" value="${previous?.editingMinutes ?? ''}"></label>
        <label>成本（元，可选）<input type="number" name="cost" min="0" max="100000" step="0.01" value="${previous?.cost ?? ''}"></label></div>
        <label class="check-field"><input type="checkbox" name="blocker" ${previous?.blocker ? 'checked' : ''}> 存在事实、隐私或真实性问题</label>
        <label>审核备注<textarea name="notes" maxlength="1200" rows="2">${esc(previous?.notes || '')}</textarea></label>
        </form>` : '<p class="field-note">当前版本可以查看和导出。制作完成的最新版本可以提交审核。</p>'}`;
      if (canReview) reviewer.querySelector('[data-review-footer]').insertAdjacentHTML('beforeend', `<div>
        ${previous?.status === 'approved' && preparePublication ? '<button class="button" type="button" data-publish-recording>准备发布</button>' : ''}
        <button class="button" type="submit" form="recording-review-form" value="changes_requested">退回修改</button>
        <button class="button primary" type="submit" form="recording-review-form" value="approved">通过审核</button></div>`);
      const sourceVideo = reviewer.querySelector('[data-review-source] video');
      sourceVideo.addEventListener('timeupdate', () => {
        if (selection.stopAt && sourceVideo.currentTime >= selection.stopAt) { sourceVideo.pause(); selection.stopAt = null; }
      });
    } catch (failure) { if (selection === reviewSelection && reviewer.open) reviewError(failure); }
  }

  function reviewError(failure) {
    const target = reviewer.querySelector('[data-review-error]');
    target.textContent = failure.message;
    target.hidden = false;
  }

  reviewer.addEventListener('click', event => {
    if (event.target.closest('[data-review-close]')) return reviewer.close();
    const selection = reviewSelection;
    if (!selection || !visible(selection.current)) return;
    if (event.target.closest('[data-open-full-review]')) {
      void openReview(selection.batch, selection.clip, selection.revision);
      return;
    }
    if (event.target.closest('[data-review-edit]')) {
      reviewer.close();
      void openEditor(selection.current, selection.batch, selection.clip);
      return;
    }
    const seek = event.target.closest('[data-review-seek]');
    if (seek && reviewSelection?.report) {
      const shot = reviewSelection.report.shots[Number(seek.dataset.reviewSeek)];
      if (!shot) return;
      const source = reviewer.querySelector('[data-review-source]');
      const video = source.querySelector('video');
      reviewer.querySelector('video').pause();
      source.hidden = false;
      const url = sourceUrl(selection.batch.id, selection.current.mode, shot.sourceId);
      if (video.getAttribute('src') !== url) {
        video.pause();
        video.setAttribute('src', url);
      }
      video.currentTime = shot.start;
      reviewSelection.stopAt = shot.end;
      void video.play().catch(() => reviewError(new Error('暂时无法播放原片。可在改片页面下载原片核对。')));
      return;
    }
    if (!event.target.closest('[data-publish-recording]') || !reviewSelection) return;
    const { batch, clip, revision } = reviewSelection;
    if (preparePublication({ batchId: batch.id, purpose: clip.purpose, revision }, { ...clip.result, title: clip.result.title || clip.title }) === false) return;
    reviewer.close();
    if (dialog.open) dialog.close();
  });
  reviewer.addEventListener('change', event => {
    if (event.target.matches('[data-review-version]') && reviewSelection) {
      void openReview(reviewSelection.batch, reviewSelection.clip, Number(event.target.value), reviewSelection.previewOnly);
    }
  });
  reviewer.addEventListener('close', () => {
    if (reviewer.open) return;
    pauseMedia(reviewer);
    reviewSelection = null;
    reviewer.innerHTML = '';
  });
  reviewer.addEventListener('submit', async event => {
    if (!event.target.matches('[data-review-form]') || !reviewSelection?.report) return;
    event.preventDefault();
    const selected = reviewSelection;
    const values = new document.defaultView.FormData(event.target);
    const scores = Object.fromEntries(Object.keys(scoring).map(key => [key, Number(values.get(key))]));
    const { batch, clip, revision, current, report } = selected;
    const button = event.submitter;
    if (!button) return;
    const controls = [...reviewer.querySelectorAll('[form="recording-review-form"], [data-publish-recording]')];
    controls.forEach(control => { control.disabled = true; });
    try {
      const next = await request(`recordings/${batch.id}/${clip.purpose}/review`, { revision, status: button.value, scores,
        previous: report.review?.updated, notes: values.get('notes'), blocker: values.has('blocker'),
        editingMinutes: values.get('minutes') ? Number(values.get('minutes')) : null, cost: values.get('cost') ? Number(values.get('cost')) : null }, current.mode);
      if (selected !== reviewSelection || !visible(current)) return;
      remember(current, next);
      render();
      void openReview(next, next.clips.find(item => item.purpose === clip.purpose), revision);
    } catch (failure) { if (selected === reviewSelection) reviewError(failure); }
    finally { controls.forEach(control => { control.disabled = false; }); }
  });

  function changeSurface(event) {
    if (!visible() || state.surface !== event.currentTarget) return;
    const {surface} = state;
    if (event.target.matches('[data-source-file-view]')) {
      state.sourceId = event.target.value;
      state.sourceStop = null;
      renderSource(surface, activeBatch());
      surface.querySelector('[data-source-file-view]')?.focus();
      return;
    }
    if (event.target.matches('[data-recording-filter] select')) {
      state.filter = event.target.value;
      render();
      return;
    }
    if (event.target.matches('[data-draft-choice]')) {
      state.choices.set(event.target.dataset.draftChoice, event.target.checked);
      updateDraftCount();
      return;
    }
    if (!event.target.matches('[data-recording-select]')) return;
    state.selected = event.target.value;
    state.refreshIssue = false;
    error('');
    stopPreview();
    resetBatchOptions(state);
    render();
    void refreshSelected();
  }

  async function clickSurface(event) {
    if (event.target.closest('[data-recording-close]')) { if (!busy) dialog.close(); return; }
    const current = state;
    if (!visible(current) || current.surface !== event.currentTarget) return;
    const batch = activeBatch();
    if (event.target.closest('[data-recording-refresh]')) return refreshSelected();
    const tab = event.target.closest('[data-recording-tab]');
    if (tab) {
      current.tab = tab.dataset.recordingTab;
      pauseMedia(current.surface);
      render();
      return;
    }
    if (event.target.closest('[data-recording-reanalyze]') && batch?.sourceFileId) return newSource(batch);
    const scene = event.target.closest('[data-source-scene]');
    if (scene && batch) {
      const {start, end} = batch.scenes[Number(scene.dataset.sourceScene)];
      const video = current.surface.querySelector('[data-recording-source] video');
      video.currentTime = start;
      current.sourceStop = end;
      void video.play().catch(() => error('暂时无法播放原片，可下载后按时间码查看。'));
      return;
    }
    const submitDrafts = event.target.closest('[data-confirm-recordings], [data-add-draft]');
    if (submitDrafts) {
      if (!batch || busy || submitDrafts.disabled) return;
      const add = submitDrafts.matches('[data-add-draft]');
      const selected = batch.clips.filter(clip => clip.status === 'draft' && clip.draftReady && current.choices.get(clip.purpose) !== false)
        .map(clip => ({ purpose: clip.purpose, revision: clip.draftRevision }));
      if (!add && !selected.length) return;
      busy = true;
      error('');
      submitDrafts.disabled = true;
      let newDraft;
      try {
        const result = await request(`recordings/${batch.id}/${add ? 'drafts' : 'confirm'}`, add ? {} : { selected }, current.mode);
        if (visible(current)) {
          remember(current, add ? result.batch : result);
          if (add) newDraft = result.batch.clips.find(clip => clip.purpose === result.purpose);
        }
      } catch (failure) { if (visible(current)) error(failure.message); }
      finally {
        busy = false;
        if (visible(current)) {
          render();
          if (newDraft && current.selected === batch.id) void openEditor(current, batch, newDraft);
        }
      }
      return;
    }
    const editButton = event.target.closest('[data-edit-recording]');
    if (editButton) {
      const clip = batch?.clips.find(item => item.purpose === editButton.dataset.editRecording);
      if (clip?.editable && !editor.open) void openEditor(current, batch, clip);
      return;
    }
    const button = event.target.closest('[data-preview], [data-redo], [data-review-recording]');
    const clip = batch?.clips.find(item => item.purpose === (button?.dataset.preview || button?.dataset.redo || button?.dataset.reviewRecording));
    if (!clip) return;
    if (button.dataset.reviewRecording && clip.result) { stopPreview(); void openReview(batch, clip); return; }
    if (button.dataset.preview && clip.result) {
      if (current.surface !== dialog) {
        pauseMedia(current.surface);
        void openReview(batch, clip, clip.result.revision, true);
        return;
      }
      const player = dialog.querySelector('[data-recording-player]');
      player.querySelector('h3').textContent = clip.title;
      const video = player.querySelector('video');
      video.dataset.format = clip.result.format || '9:16';
      video.src = mediaUrl(batch, clip);
      player.hidden = false;
      player.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (!button.dataset.redo || button.disabled) return;
    redoDialog.innerHTML = `<header class="workflow-head"><h2 id="recording-redo-title">${clip.result ? '单条重做' : '重试制作'}</h2><button class="button workflow-close" type="button" data-redo-close aria-label="关闭">×</button></header>
      <div class="workflow-body"><p>${esc(clip.title)}</p><p class="field-note">沿用这条成片当前的选段、旁白与音色。${clip.result ? '已有版本仍可预览和下载。' : ''}</p><p class="form-error" data-recording-error role="alert" hidden></p></div>
      <footer class="workflow-footer"><button class="button" type="button" data-redo-close>取消</button><button class="button primary" type="button" data-redo-confirm>确认制作</button></footer>`;
    redoSelection = {current, batch, clip};
    redoDialog.showModal();
  }

  let redoSelection;
  redoDialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  redoDialog.addEventListener('click', async event => {
    if (busy) return;
    if (event.target.closest('[data-redo-close]')) return redoDialog.close();
    const button = event.target.closest('[data-redo-confirm]');
    if (!button || !redoSelection) return;
    const {current, batch, clip} = redoSelection;
    if (!visible(current)) return redoDialog.close();
    busy = true;
    button.disabled = true;
    error('');
    try {
      const next = await request(`recordings/${batch.id}/${clip.purpose}/redo`, { revision: clip.revision }, current.mode);
      if (visible(current)) { remember(current, next); redoDialog.close(); }
    } catch (failure) {
      if (visible(current)) error(failure.message, redoDialog);
    } finally {
      busy = false;
      button.disabled = false;
      if (visible(current)) render();
    }
  });

  function bindSurface(surface) {
    surface.addEventListener('change', changeSurface);
    surface.addEventListener('click', clickSurface);
  }

  bindSurface(dialog);
  dialog.addEventListener('close', () => { if (!dialog.open && state?.surface === dialog) unmountDialog(); });
  function unmountDialog() {
    if (editor.open) editor.close();
    if (reviewer.open) reviewer.close();
    if (redoDialog.open) redoDialog.close();
    clearTimeout(timer);
    stopPreview();
    state = null;
  }
  return { open, mount, unmount, newSource, close: () => {
    if (dialog.open && !busy && !editing?.saving) { dialog.close(); unmountDialog(); }
    else if (!busy && !editing?.saving) unmount();
  }, isBusy: () => busy || Boolean(editing?.saving) };
}
