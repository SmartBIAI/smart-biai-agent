const labels = { queued: '等待处理', working: '制作中', completed: '已完成', failed: '制作失败' };
const pending = batch => batch?.clips.some(clip => ['queued', 'working'].includes(clip.status));

export function createRecordingControls({ document, request, upload, escape: esc, appPath, formatDate }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'automation-dialog recording-dialog';
  dialog.setAttribute('aria-labelledby', 'recording-title');
  document.body.append(dialog);
  let state;
  let timer;
  let busy = false;

  function error(message) {
    const target = dialog.querySelector('[data-recording-error]');
    if (!target) return;
    target.hidden = !message;
    target.textContent = message;
  }

  function mediaUrl(batch, clip) {
    return `${appPath}api/recordings/${batch.id}/${clip.purpose}/video?mode=${encodeURIComponent(state.mode)}&v=${clip.result.revision}`;
  }

  function render() {
    const active = state.batches.find(batch => batch.id === state.selected);
    const select = dialog.querySelector('[data-recording-select]');
    select.innerHTML = state.batches.map(batch => `<option value="${esc(batch.id)}">${esc(batch.fileName)} · ${esc(formatDate(batch.created))}</option>`).join('');
    select.hidden = state.batches.length === 0;
    if (active) select.value = active.id;
    const content = dialog.querySelector('[data-recording-clips]');
    content.innerHTML = active ? active.clips.map(clip => {
      const ready = Boolean(clip.result);
      const actions = ready ? `<button class="button" type="button" data-preview="${esc(clip.purpose)}">预览</button><a class="button quiet" href="${esc(mediaUrl(active, clip) + '&download=1')}">下载 MP4</a>` : '';
      const redo = ['completed', 'failed'].includes(clip.status) ? `<button class="button quiet" type="button" data-redo="${esc(clip.purpose)}">${ready ? '单条重做' : '重试这条'}</button>` : '';
      const specs = ready ? `<p class="field-note">${Math.round(clip.result.duration)} 秒 · 9:16 · ${clip.result.voiced === clip.result.shotCount ? '中文配音与字幕' : '含字幕，部分或全部无配音'}</p>` : '';
      return `<article class="panel recording-clip"><div class="detail-title"><h3>${esc(clip.title)}</h3><span class="badge ${clip.status === 'completed' ? 'green' : clip.status === 'failed' ? 'red' : 'gray'}">${esc(labels[clip.status])}</span></div>${specs}${clip.error ? `<p class="form-error">${esc(clip.error)}</p>` : ''}<div class="detail-actions">${actions}${redo}</div></article>`;
    }).join('') : '<p class="empty-note">上传录屏开始制作。</p>';
    dialog.querySelector('[data-recording-progress]').textContent = pending(active)
      ? active.analyzed ? '服务端正在剪辑成片，可关闭窗口，稍后回来查看。' : '正在识别录屏里的工作台页面。'
      : '';
    clearTimeout(timer);
    if (pending(active)) timer = setTimeout(() => void refreshSelected(), 1800);
  }

  function remember(current, batch) {
    const index = current.batches.findIndex(item => item.id === batch.id);
    if (index === -1) current.batches.unshift(batch);
    else current.batches[index] = batch;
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

  async function open(project, mode) {
    if (!project) return;
    const current = state = { project, mode, batches: [], selected: '' };
    dialog.innerHTML = `<div class="detail-title"><h2 id="recording-title">录屏成片</h2><button class="button quiet" data-recording-close>关闭</button></div><p class="field-note">${esc(project.name)} · 上传一段包含项目资料、推广计划和审核画面的 MP4 或 MOV 录屏。</p>
      <form class="automation-form" data-recording-form><label>选择录屏<input required type="file" name="recording" accept="video/mp4,video/quicktime,.mp4,.mov"></label><div><button class="button primary" type="submit">制作三条视频</button></div></form>
      <p class="form-error" data-recording-error role="alert" hidden></p><p class="field-note" role="status" data-recording-progress></p><select aria-label="录屏制作批次" data-recording-select hidden></select>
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
      current.selected ||= batches[0]?.id ?? '';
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
    if (!file) return;
    const current = state;
    busy = true;
    error('');
    form.elements.recording.disabled = true;
    const submit = form.querySelector('button');
    submit.disabled = true;
    submit.textContent = '正在上传…';
    try {
      const uploaded = await upload(file);
      const batch = await request('recordings', { id: crypto.randomUUID(), projectId: current.project.id, fileId: uploaded.id }, current.mode);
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
      submit.textContent = '制作三条视频';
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

  dialog.addEventListener('change', event => {
    if (!state || !event.target.matches('[data-recording-select]')) return;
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
    const button = event.target.closest('[data-preview], [data-redo]');
    const clip = batch?.clips.find(item => item.purpose === (button?.dataset.preview || button?.dataset.redo));
    if (!clip) return;
    if (button.dataset.preview && clip.result) {
      const player = dialog.querySelector('[data-recording-player]');
      player.querySelector('h3').textContent = clip.title;
      player.querySelector('video').src = mediaUrl(batch, clip);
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
  dialog.addEventListener('close', () => { clearTimeout(timer); stopPreview(); state = null; });
  return { open, close: () => { if (dialog.open && !busy) dialog.close(); }, isBusy: () => busy };
}
