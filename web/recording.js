const labels = { draft: '待确认', queued: '等待处理', working: '制作中', completed: '已完成', failed: '制作失败' };
const pending = batch => ['queued', 'analyzing'].includes(batch?.stage) || batch?.clips.some(clip => ['queued', 'working'].includes(clip.status));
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
  editor.className = 'automation-dialog recording-editor';
  editor.setAttribute('aria-labelledby', 'recording-editor-title');
  const reviewer = document.createElement('dialog');
  reviewer.className = 'automation-dialog recording-dialog';
  reviewer.setAttribute('aria-labelledby', 'recording-review-title');
  document.body.append(dialog, editor, reviewer);
  let state;
  let editing;
  let timer;
  let busy = false;

  function error(message) {
    const target = dialog.querySelector('[data-recording-error]');
    if (!target) return;
    target.hidden = !message;
    target.textContent = message;
  }

  function mediaUrl(batch, clip, type = 'video', revision = clip.result.revision) {
    return `${appPath}api/recordings/${batch.id}/${clip.purpose}/${type}?mode=${encodeURIComponent(state.mode)}&v=${revision}`;
  }

  function downloads(batch, clip, revision, available = []) {
    return [['video', 'MP4'], ...[['cover', '封面'], ['subtitles', 'SRT 字幕'], ['copy', '发布文案']].filter(([type]) => available.includes(type)), ['report', '审核记录']]
      .map(([type, label]) => `<a class="button quiet" href="${esc(mediaUrl(batch, clip, type, revision) + '&download=1')}">下载 ${label}</a>`).join('');
  }

  function render() {
    const active = state.batches.find(batch => batch.id === state.selected);
    const select = dialog.querySelector('[data-recording-select]');
    select.innerHTML = state.batches.map(batch => `<option value="${esc(batch.id)}">${esc(batch.fileName)} · ${esc(formatDate(batch.created))}</option>`).join('');
    select.hidden = state.batches.length === 0;
    if (active) select.value = active.id;
    const content = dialog.querySelector('[data-recording-clips]');
    const drafts = active?.clips.filter(clip => clip.status === 'draft') ?? [];
    const cards = active ? active.clips.map(clip => {
      const ready = Boolean(clip.result);
      const actions = ready ? `<button class="button" type="button" data-preview="${esc(clip.purpose)}">预览</button><a class="button quiet" href="${esc(mediaUrl(active, clip) + '&download=1')}">下载 MP4</a><button class="button quiet" type="button" data-review-recording="${esc(clip.purpose)}">审核与导出</button>` : '';
      const redo = ['completed', 'failed'].includes(clip.status) ? `<button class="button quiet" type="button" data-redo="${esc(clip.purpose)}">${ready ? '单条重做' : '重试这条'}</button>` : '';
      const edit = clip.editable ? `<button class="button" type="button" data-edit-recording="${esc(clip.purpose)}">${clip.status === 'draft' ? '查看与修改草稿' : ready ? '查看原片片段与改片' : '手动选段并制作'}</button>` : '';
      const voice = clip.result?.voiceProvider === 'doubao' ? '豆包 2.0 配音与字幕' : clip.result?.voiced === clip.result?.shotCount ? '中文配音与字幕' : '含字幕，部分或全部无配音';
      const reviewStatus = { approved: '审核通过', changes_requested: '待修改' }[clip.review?.status] || '待审核';
      const specs = ready ? `${clip.result.headline ? `<p>${esc(clip.result.headline)}</p>` : ''}<p class="field-note">第 ${clip.result.revision} 版 · ${Math.round(clip.result.duration)} 秒 · ${esc(clip.result.format || '9:16')} · ${voice} · ${reviewStatus}</p>` : '';
      const choice = clip.status === 'draft' ? `<label class="recording-choice"><input type="checkbox" aria-label="选择 ${esc(clip.title)}" data-draft-choice="${esc(clip.purpose)}" ${clip.draftReady ? (state.choices.get(clip.purpose) === false ? '' : 'checked') : 'disabled'}><span>${clip.draftReady ? `原片选段 ${Math.round(clip.plannedDuration)} 秒 · ${esc(clip.format)}` : '请先添加选段和旁白'}</span></label>` : '';
      return `<article class="panel recording-clip"><div class="detail-title"><h3>${esc(clip.title)}</h3><span class="badge ${clip.status === 'completed' ? 'green' : clip.status === 'failed' ? 'red' : 'gray'}">${esc(labels[clip.status])}</span></div>${clip.goal ? `<p class="field-note">${esc(clip.goal)}</p>` : ''}${choice}${specs}${clip.error ? `<p class="form-error">${esc(clip.error)}</p>` : ''}<div class="detail-actions">${actions}${edit}${redo}</div></article>`;
    }).join('') : '';
    const summary = drafts.length ? '<h3>确认成片草稿</h3><p class="field-note">可以直接勾选已有草稿制作，也可以先预览、调整选段与旁白。</p>' : '';
    const footer = active?.stage === 'ready' ? `<div class="detail-actions recording-draft-actions">${active.clips.length < 5 ? '<button class="button" type="button" data-add-draft>添加自定义草稿</button>' : ''}${drafts.length ? '<button class="button primary" type="button" data-confirm-recordings>制作所选视频</button>' : ''}${active.clips.some(clip => clip.result || clip.status === 'failed') ? `<a class="button quiet" href="${appPath}api/recordings/${esc(active.id)}/review-sheet?mode=${encodeURIComponent(state.mode)}">下载批次审核表</a>` : ''}</div>` : '';
    content.innerHTML = !active ? '<p class="empty-note">选择文件后开始分析。</p>' : `${summary}${cards}${footer}`;
    const confirm = content.querySelector('[data-confirm-recordings]');
    if (confirm) confirm.disabled = busy || !content.querySelector('[data-draft-choice]:checked:not(:disabled)');
    dialog.querySelector('[data-recording-progress]').textContent = pending(active) ?
      active.analyzed ? '正在剪辑成片，可关闭窗口，稍后回来查看。' : '正在分析原片口述、画面文字和画面变化，可关闭窗口。' :
      active?.analysisError || (active?.stage === 'ready' && !active.clips.length ? '原片已分析，可以添加自定义草稿选段。' : '');
    const signal = active?.evidence;
    const sources = signal ? [signal.speech === 'used' && '原片口述', signal.subtitles > 0 && '视频内字幕', signal.captions > 0 && '画面文字',
      signal.changes > 0 && '画面切换', signal.frames > 0 && '原片截图'].filter(Boolean) : [];
    const sourceNote = dialog.querySelector('[data-recording-evidence]');
    const speechNote = signal?.speech === 'not-configured' ? '原片含音轨，启用口述转写后可把旁白纳入分析。' :
      signal?.speech === 'unavailable' ? '本次口述转写失败，可检查转写配置后重新分析。' :
      signal?.speech === 'disabled' ? '当前部署已关闭口述转写。' : '';
    if (sourceNote) sourceNote.textContent = [sources.length ? `本次分析参考了${sources.join('、')}。` : '', speechNote].filter(Boolean).join(' ');
    clearTimeout(timer);
    if (pending(active)) timer = setTimeout(() => void refreshSelected(), 1800);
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
      if (!stale && !(previous.analyzed && !batch.analyzed)) current.batches[index] = batch;
    }
  }

  async function refreshSelected() {
    const current = state;
    const id = current?.selected;
    if (!id) return;
    try {
      const batch = await request(`recordings/${id}`, undefined, current.mode);
      if (state === current && dialog.open && current.selected === id) {
        remember(current, batch);
        render();
      }
    } catch (failure) {
      if (state !== current || !dialog.open || current.selected !== id) return;
      error(failure.message);
      timer = setTimeout(() => void refreshSelected(), 5000);
    }
  }

  async function open(project, mode, batchId = '') {
    if (!project) return;
    const current = state = { project, mode, batches: [], selected: batchId, choices: new Map() };
    dialog.innerHTML = `<div class="detail-title"><h2 id="recording-title">录屏成片</h2><button class="button quiet" data-recording-close>关闭</button></div><p class="field-note">${esc(project.name)} · 上传 MP4 或 MOV 录屏。可自动提取操作步骤、选段和旁白，也可手动修改。</p>
      <form class="automation-form" data-recording-form>${project.recordings?.length?`<label>项目源录屏<select name="projectFile"><option value="">上传新录屏</option>${project.recordings.map(file=>`<option value="${esc(file.id)}">${esc(file.name)}</option>`).join('')}</select></label>`:''}<label>选择录屏<input ${project.recordings?.length?'':'required'} type="file" name="recording" accept="video/mp4,video/quicktime,.mp4,.mov"></label><label>想制作的用途（可选，每行一个）<textarea name="goals" rows="2" maxlength="600" placeholder="例如：完整操作教程"></textarea></label><label>旁白语言<select name="language"><option value="auto">跟随原片</option><option value="zh-CN">简体中文</option><option value="en">英语</option></select></label><div><button class="button primary" type="submit">分析录屏</button></div></form>
      <p class="form-error" data-recording-error role="alert" hidden></p><p class="field-note" role="status" data-recording-progress></p><p class="field-note" data-recording-evidence></p><select aria-label="录屏制作批次" data-recording-select hidden></select>
      <div class="recording-clips" data-recording-clips></div><div class="recording-player" data-recording-player hidden><h3></h3><video playsinline controls preload="metadata"></video></div>`;
    dialog.showModal();
    const progress = dialog.querySelector('[data-recording-progress]');
    progress.textContent = '读取录屏制作记录…';
    try {
      const batches = await request(`projects/${project.id}/recordings`, undefined, mode);
      if (current !== state || !dialog.open) return;
      for (const batch of batches.slice().reverse()) {
        if (!current.batches.some(item => item.id === batch.id)) current.batches.unshift(batch);
      }
      if (!batches.some(batch => batch.id === current.selected)) current.selected = batches[0]?.id ?? '';
      render();
    } catch (failure) {
      if (current === state && dialog.open) { progress.textContent = ''; error(failure.message); }
    }
  }

  dialog.addEventListener('submit', async event => {
    if (!event.target.matches('[data-recording-form]')) return;
    event.preventDefault();
    if (busy || !state) return;
    const form = event.target;
    const file = form.elements.recording.files[0];
    const projectFile=form.elements.projectFile?.value;
    if (!projectFile&&!file) {error('请选择已有源录屏或上传新录屏。');return;}
    if (!projectFile&&file.size > 100 * 1024 * 1024) { error(`录屏为 ${(file.size / 1024 / 1024).toFixed(1)} MB，请压缩到 100 MB 以内后重新选择。`); return; }
    const current = state;
    busy = true;
    error('');
    form.elements.recording.disabled = true;
    const submit = form.querySelector('button');
    submit.disabled = true;
    submit.textContent = projectFile?'正在提交…':'正在上传…';
    try {
      const fileId = projectFile || (await upload(file)).id;
      const batch = await request('recordings', { id: crypto.randomUUID(), projectId: current.project.id, fileId, goals: form.elements.goals.value, language: form.elements.language.value }, current.mode);
      if (current === state && dialog.open) {
        remember(current, batch);
        current.selected = batch.id;
        form.reset();
        render();
      }
    } catch (failure) { if (current === state && dialog.open) error(failure.message); }
    finally {
      busy = false;
      form.elements.recording.disabled = false;
      submit.disabled = false;
      submit.textContent = '分析录屏';
    }
  });

  function stopPreview() {
    const player = dialog.querySelector('[data-recording-player]');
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

  function shotFields(shot, index, plan) {
    const options = plan.scenes.map((scene, i) => `<option value="${i}">${esc(scene.label)} · ${timecode(scene.start)}–${timecode(scene.end)}</option>`).join('');
    return `<fieldset class="recording-shot" data-shot><legend>片段 ${index + 1}</legend>
      ${options ? `<label>从识别步骤中选段<select data-scene><option value="">选择一个来源片段</option>${options}</select></label>` : ''}
      <div class="recording-time-fields"><label>开始时间<input data-start required value="${shot.start == null ? '' : timecode(shot.start)}" maxlength="12"></label><label>结束时间<input data-end required value="${shot.end == null ? '' : timecode(shot.end)}" maxlength="12"></label></div>
      <div class="detail-actions"><button type="button" class="button quiet" data-play-shot>播放这一段</button><button type="button" class="text-button" data-use-position="start">设为开始</button><button type="button" class="text-button" data-use-position="end">设为结束</button></div>
      <label>旁白<textarea data-narration rows="2" maxlength="80" required>${esc(shot.text)}</textarea></label>
      ${plan.layouts ? `<details ${shot.focus ? 'open' : ''}><summary>画面取景</summary><label class="recording-choice"><input type="checkbox" data-focus-enabled ${shot.focus ? 'checked' : ''}>局部放大</label>
        <div data-focus-values ${shot.focus ? '' : 'hidden'}><div class="recording-focus-fields"><label>水平位置 %<input type="number" data-focus-x min="0" max="100" step="any" value="${shot.focus?.x ?? 50}"></label><label>垂直位置 %<input type="number" data-focus-y min="0" max="100" step="any" value="${shot.focus?.y ?? 50}"></label><label>放大倍数<input type="number" data-focus-zoom min="1" max="4" step="any" value="${shot.focus?.zoom ?? 1.6}"></label></div>
        <label>横向保留比例 %（可选）<input type="number" data-focus-width min="24" max="100" step="any" value="${shot.focus?.fitWidth ?? ''}" placeholder="留空按成片画幅取景"></label>
        <button type="button" class="button quiet" data-preview-focus>查看取景范围</button></div></details><button type="button" class="text-button" data-remove-shot>移除此片段</button>` : ''}</fieldset>`;
  }

  function updateShotControls(form) {
    const shots = Array.from(form.querySelectorAll('[data-shot]'));
    shots.forEach((row, index) => {
      row.querySelector('legend').textContent = `片段 ${index + 1}`;
      row.querySelector('[data-remove-shot]').disabled = shots.length < 2;
    });
    form.querySelector('[data-add-shot]').disabled = shots.length >= 8;
  }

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
    editor.innerHTML = `<div class="detail-title"><h2 id="recording-editor-title">${draft ? '成片草稿' : '改片'} · ${esc(clip.title)}</h2><button type="button" class="button quiet" data-editor-close>关闭</button></div><p class="form-error" data-editor-error role="alert" hidden></p><div data-editor-content><p class="field-note" role="status">正在读取原片片段…</p></div>`;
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
      const source = `${appPath}api/recordings/${batch.id}/source?mode=${encodeURIComponent(current.mode)}`;
      content.innerHTML = `<div class="recording-editor-grid"><div class="recording-source">
        <h3>原片</h3><div class="recording-source-image"><video controls playsinline preload="metadata" src="${esc(source)}" aria-label="原片预览"></video><span data-focus-marker hidden aria-hidden="true"></span></div>
        <p class="field-note">${esc(batch.fileName)} · ${timecode(plan.sourceDuration)} <a href="${esc(source + '&download=1')}" class="text-button">下载原片</a></p><p class="form-error" data-source-error role="status" hidden>浏览器无法播放这份原片，可下载后按时间码核对。</p>
        </div><form data-edit-form><p class="field-note">${plan.retryDraft ? '这里显示上次提交的调整，可继续修改后重试。' : '时间用分:秒.毫秒填写，也可以直接输入秒数。'}</p>
        ${plan.layouts ? `<div class="recording-draft-fields"><label>成片标题<input data-title required maxlength="58" value="${esc(plan.title)}"></label><label>用途<input data-goal maxlength="140" value="${esc(plan.goal)}"></label>
        <label>画幅<select data-format><option value="16:9">16:9 横屏</option><option value="9:16">9:16 竖屏</option></select></label>
        <label>发布文案（可选）<textarea data-description maxlength="800" rows="2">${esc(plan.description || '')}</textarea></label>
        <label>片尾行动提示（可选）<input data-cta maxlength="64" value="${esc(plan.cta || '')}" placeholder="例如：打开在线体验"></label></div>
        <fieldset class="recording-shot recording-voice"><legend>配音</legend><label>豆包 2.0 音色<select data-voice-choice></select></label>
        <div data-manual-voice hidden><label>音色 ID<input data-voice-id maxlength="128" autocomplete="off" placeholder="输入豆包音色 ID"></label></div><p class="field-note" data-voice-reason></p>
        <div class="detail-actions"><button type="button" class="button quiet" data-voice-recommend>更新推荐</button><button type="button" class="button quiet" data-voice-preview ${plan.voiceReady ? '' : 'disabled'}>试听第一段旁白</button></div>
        <p class="field-note">${plan.voiceReady ? '试听会发送第一段旁白的前 60 个字符，可能产生合成用量。' : '真实模式下配置豆包语音密钥后可试听。'}</p>
        <p class="field-note" role="status" data-voice-status></p><audio controls preload="metadata" aria-label="音色试听" data-voice-audio hidden></audio></fieldset>` : ''}
        <div data-shot-list>${plan.shots.map((shot, index) => shotFields(shot, index, plan)).join('')}</div>
        <div class="detail-actions">${plan.layouts ? '<button class="button" type="button" data-add-shot>添加片段</button>' : ''}<button class="button primary" type="submit">${draft ? '保存成片草稿' : clip.result ? '保存并重做这一条' : '保存并制作这一条'}</button></div></form></div>`;
      if (plan.layouts) {
        content.querySelector('[data-format]').value = plan.format;
        fillVoiceChoices(record, plan.voiceId || '');
        updateShotControls(content.querySelector('form'));
      }
      const video = content.querySelector('video');
      video.addEventListener('error', () => { content.querySelector('[data-source-error]').hidden = false; });
      video.addEventListener('timeupdate', () => {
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
    if (!Number.isFinite(start) || !Number.isFinite(end) || end > Math.round(editing.plan.sourceDuration * 1000) / 1000 || end - start < .099999) {
      throw new Error(`${row.querySelector('legend').textContent}的起止时间须在原片范围内，且至少保留 0.1 秒。`);
    }
    const focus = readFocus(row);
    return { start, end, text: row.querySelector('[data-narration]').value.trim(), ...(focus ? { focus } : {}) };
  }

  editor.addEventListener('change', event => {
    const select = event.target;
    if (!editing?.plan) return;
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
    if (!select.matches('[data-scene]') || select.value === '') return;
    const scene = editing.plan.scenes[Number(select.value)];
    const row = select.closest('[data-shot]');
    row.querySelector('[data-start]').value = timecode(scene.start);
    row.querySelector('[data-end]').value = timecode(scene.end);
    select.value = '';
    editError('');
  });

  editor.addEventListener('click', async event => {
    if (event.target.closest('[data-editor-close]')) { if (!editing?.saving) editor.close(); return; }
    const voiceButton = event.target.closest('[data-voice-recommend], [data-voice-preview]');
    if (voiceButton && editing?.plan) { void voiceAction(voiceButton, editing); return; }
    const button = event.target.closest('[data-play-shot], [data-use-position], [data-add-shot], [data-remove-shot], [data-preview-focus]');
    if (!button || !editing?.plan) return;
    const record = editing;
    const video = editor.querySelector('video');
    const row = button.closest('[data-shot]');
    editError('');
    try {
      if (button.matches('[data-add-shot]')) {
        const form = editor.querySelector('form');
        form.querySelector('[data-shot-list]').insertAdjacentHTML('beforeend', shotFields({ text: '' }, form.querySelectorAll('[data-shot]').length, record.plan));
        updateShotControls(form);
      } else if (button.matches('[data-remove-shot]')) {
        row.remove();
        updateShotControls(editor.querySelector('form'));
        if (record.focused === row) { record.focused = null; showFocus(null); }
      } else if (button.matches('[data-preview-focus]')) {
        if (!video.readyState) throw new Error('请先载入原片。');
        video.pause();
        const start = readTimecode(row.querySelector('[data-start]').value);
        if (Number.isFinite(start)) video.currentTime = start;
        record.focused = row;
        showFocus(row, true);
      } else if (button.dataset.usePosition) {
        if (!video.readyState) throw new Error('请先载入原片，再使用当前播放位置。');
        const field = button.dataset.usePosition === 'start' ? '[data-start]' : '[data-end]';
        row.querySelector(field).value = timecode(video.currentTime);
      } else {
        const shot = readShot(row);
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
    const submit = event.target.querySelector('[type="submit"]');
    editError('');
    try {
      const shots = Array.from(event.target.querySelectorAll('[data-shot]'), readShot);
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
      if (state === record.current && dialog.open) { remember(state, next); render(); }
      if (editing === record && editor.open) editor.close();
    } catch (failure) { if (editing === record) editError(failure.message); }
    finally { record.saving = false; submit.disabled = false; }
  });

  editor.addEventListener('cancel', event => { if (editing?.saving) event.preventDefault(); });
  editor.addEventListener('close', () => { if (!editor.open) { clearPreview(); editor.innerHTML = ''; editing = null; } });

  const scoring = { accuracy: '事实与来源', purpose: '用途清晰', alignment: '镜头与口播', readability: '手机可读性', pace: '节奏与完成度' };
  let reviewSelection;
  async function openReview(batch, clip, revision = clip.result.revision) {
    const selection = reviewSelection = { batch, clip, revision, current: state };
    const history = clip.history?.length ? clip.history : [{ revision, exports: clip.result.exports }];
    const entry = history.find(item => item.revision === revision);
    reviewer.innerHTML = `<div class="detail-title"><h2 id="recording-review-title">审核与导出</h2><button class="button quiet" type="button" data-review-close>关闭</button></div>
      <label>成片版本<select data-review-version>${history.map(item => `<option value="${item.revision}" ${item.revision === revision ? 'selected' : ''}>第 ${item.revision} 版</option>`).join('')}</select></label>
      <div class="recording-player"><video controls playsinline preload="metadata" data-format="${esc(clip.result.format || '9:16')}" src="${esc(mediaUrl(batch, clip, 'video', revision))}" aria-label="当前版本成片" ${entry?.exports?.includes('cover') ? `poster="${esc(mediaUrl(batch, clip, 'cover', revision))}"` : ''}></video></div>
      <div class="detail-actions">${downloads(batch, clip, revision, entry?.exports)}</div><p class="form-error" hidden role="alert" data-review-error></p><div data-review-detail>正在读取质量检查…</div>`;
    if (!reviewer.open) reviewer.showModal();
    try {
      const report = await request(`recordings/${batch.id}/${clip.purpose}/report?mode=${encodeURIComponent(state.mode)}&v=${revision}`, undefined, state.mode);
      if (!reviewer.open || selection !== reviewSelection) return;
      selection.report = report;
      reviewer.querySelector('video').dataset.format = report.format || '9:16';
      const previous = report.review;
      const canReview = clip.status === 'completed' && clip.revision === revision;
      const ranges = report.shots.map((shot, index) => `<li><button class="text-button" type="button" data-review-seek="${index}">${timecode(shot.start)}–${timecode(shot.end)}</button> ${esc(shot.text || '')}</li>`).join('');
      const checked = report.quality?.decoded ? `已通过解码检查。${report.quality.warnings?.length ? '请查看：' + report.quality.warnings.join('、') : '未检测到长黑屏或过长的无声区间。'}` : '此版本可预览和手动审核。';
      const source = `${appPath}api/recordings/${batch.id}/source?mode=${encodeURIComponent(state.mode)}`;
      reviewer.querySelector('[data-review-detail]').innerHTML = `<p class="field-note">${esc(checked)}</p><details><summary>核对原片片段</summary><ol>${ranges}</ol><div class="recording-player" data-review-source hidden><video controls playsinline preload="metadata" aria-label="对应原片片段" data-src="${esc(source)}"></video></div></details>
        ${previous ? `<p>${previous.status === 'approved' ? '审核通过' : '待修改'} · ${previous.total}/10 ${esc(previous.notes || '')}</p>` : ''}
        ${canReview ? `<form class="automation-form" data-review-form><div class="recording-draft-fields">${Object.entries(scoring).map(([key, label]) => `<label>${label}<select name="${key}" required><option value="">请选择</option>${['0 分 · 需重做','1 分 · 需微调','2 分 · 可发布'].map((text, score) => `<option value="${score}" ${previous?.scores?.[key] === score ? 'selected' : ''}>${text}</option>`).join('')}</select></label>`).join('')}
        <label>人工处理耗时（分钟，可选）<input type="number" name="minutes" min="0" max="1440" step="0.1" value="${previous?.editingMinutes ?? ''}"></label>
        <label>成本（元，可选）<input type="number" name="cost" min="0" max="100000" step="0.01" value="${previous?.cost ?? ''}"></label></div>
        <label class="check-field"><input type="checkbox" name="blocker" ${previous?.blocker ? 'checked' : ''}> 存在事实、隐私或真实性问题</label>
        <label>审核备注<textarea name="notes" maxlength="1200" rows="2">${esc(previous?.notes || '')}</textarea></label>
        <div class="detail-actions"><button class="button" type="submit" value="changes_requested">退回修改</button><button class="button primary" type="submit" value="approved">通过审核</button>${previous?.status === 'approved' && preparePublication ? '<button class="button" type="button" data-publish-recording>准备发布</button>' : ''}</div></form>` : ''}`;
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
    const seek = event.target.closest('[data-review-seek]');
    if (seek && reviewSelection?.report) {
      const shot = reviewSelection.report.shots[Number(seek.dataset.reviewSeek)];
      if (!shot) return;
      const source = reviewer.querySelector('[data-review-source]');
      const video = source.querySelector('video');
      reviewer.querySelector('video').pause();
      source.hidden = false;
      if (!video.hasAttribute('src')) video.src = video.dataset.src;
      video.currentTime = shot.start;
      reviewSelection.stopAt = shot.end;
      void video.play().catch(() => reviewError(new Error('暂时无法播放原片。可在改片页面下载原片核对。')));
      return;
    }
    if (!event.target.closest('[data-publish-recording]') || !reviewSelection) return;
    const { batch, clip, revision } = reviewSelection;
    if (preparePublication({ batchId: batch.id, purpose: clip.purpose, revision }, { ...clip.result, title: clip.result.title || clip.title }) === false) return;
    reviewer.close();
    dialog.close();
  });
  reviewer.addEventListener('change', event => {
    if (event.target.matches('[data-review-version]') && reviewSelection) void openReview(reviewSelection.batch, reviewSelection.clip, Number(event.target.value));
  });
  reviewer.addEventListener('close', () => { reviewSelection = null; reviewer.innerHTML = ''; });
  reviewer.addEventListener('submit', async event => {
    if (!event.target.matches('[data-review-form]') || !reviewSelection?.report) return;
    event.preventDefault();
    const selected = reviewSelection;
    const values = new FormData(event.target);
    const scores = Object.fromEntries(Object.keys(scoring).map(key => [key, Number(values.get(key))]));
    const { batch, clip, revision, current, report } = selected;
    const button = event.submitter;
    if (!button) return;
    const controls = [...event.target.querySelectorAll('button')];
    controls.forEach(control => { control.disabled = true; });
    try {
      const next = await request(`recordings/${batch.id}/${clip.purpose}/review`, { revision, status: button.value, scores,
        previous: report.review?.updated, notes: values.get('notes'), blocker: values.has('blocker'),
        editingMinutes: values.get('minutes') ? Number(values.get('minutes')) : null, cost: values.get('cost') ? Number(values.get('cost')) : null }, current.mode);
      if (selected !== reviewSelection) return;
      remember(current, next);
      render();
      void openReview(next, next.clips.find(item => item.purpose === clip.purpose), revision);
    } catch (failure) { if (selected === reviewSelection) reviewError(failure); }
    finally { controls.forEach(control => { control.disabled = false; }); }
  });

  dialog.addEventListener('change', event => {
    if (!state) return;
    if (event.target.matches('[data-draft-choice]')) {
      state.choices.set(event.target.dataset.draftChoice, event.target.checked);
      dialog.querySelector('[data-confirm-recordings]').disabled = busy || !dialog.querySelector('[data-draft-choice]:checked:not(:disabled)');
      return;
    }
    if (!event.target.matches('[data-recording-select]')) return;
    state.selected = event.target.value;
    error('');
    stopPreview();
    render();
    void refreshSelected();
  });

  dialog.addEventListener('click', async event => {
    if (event.target.closest('[data-recording-close]')) { if (!busy) dialog.close(); return; }
    const current = state;
    const batch = current?.batches.find(item => item.id === current.selected);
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
        if (state === current && dialog.open) {
          remember(current, add ? result.batch : result);
          if (add) newDraft = result.batch.clips.find(clip => clip.purpose === result.purpose);
        }
      } catch (failure) { if (state === current && dialog.open) error(failure.message); }
      finally {
        busy = false;
        if (state === current && dialog.open) {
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
    button.disabled = true;
    error('');
    try {
      const next = await request(`recordings/${batch.id}/${clip.purpose}/redo`, { revision: clip.revision }, current.mode);
      if (state === current && dialog.open) { remember(current, next); render(); }
    } catch (failure) {
      if (state === current && dialog.open) error(failure.message);
      button.disabled = false;
    }
  });

  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  dialog.addEventListener('close', () => { if (editor.open) editor.close(); if (reviewer.open) reviewer.close(); clearTimeout(timer); stopPreview(); state = null; });
  return { open, close: () => { if (dialog.open && !busy && !editing?.saving) dialog.close(); }, isBusy: () => busy || Boolean(editing?.saving) };
}
