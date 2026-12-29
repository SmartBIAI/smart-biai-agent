import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { defaultDoubaoSpeaker, doubaoNarrationSequence } from './doubao-tts.mjs';
import { measureNarration, planRecordingPace, scanRecordingActivity } from './recording-pacing.mjs';
import { exportRecording, recordingCaptions } from './recording-exports.mjs';

const exec = promisify(execFile);
const titles = { introduction: '产品介绍', tutorial: '操作教程', review: '审核流程' };
const shotCount = 3;
export const recordingLayouts = {
  '16:9': { width: 1920, height: 1080, frameWidth: 1840, frameHeight: 886, top: 46 },
  '9:16': { width: 1080, height: 1920, frameWidth: 1024, frameHeight: 1456, top: 150 }
};
// The earliest saved batches store cuts without narration. Restore their original text on edit.
const previousNarration = {
  introduction: [
    ['把产品信息、卖点和参考素材\n保存到同一个项目。'],
    ['用已有资料制定内容排期，\n为不同账号安排视频。'],
    ['视频完成后，先查看成片，\n再确认是否发布。']
  ],
  tutorial: [
    ['第一步：打开项目管理，\n找到已保存的产品资料。'],
    ['第二步：在推广计划里选择项目，\n再选好要运营的账号。', 'campaign', '第二步：打开推广计划，\n查看目标账号和内容主题。'],
    ['第三步：设置预算和人工审核，\n核对主题后保存计划。', 'campaign', '第三步：核对排期、积分上限\n和人工审核方式。']
  ],
  review: [
    ['在推广计划中选择人工审核，\n给每条成片留出检查时间。', 'campaign', '在推广计划详情中，\n确认发布方式为人工审核。'],
    ['视频就绪后，打开待审核任务，\n预览成片并检查文案。'],
    ['核对账号和预约时间，\n通过审核后才确认发布。']
  ]
};

export const recordingPurposes = Object.keys(titles);
export const recordingTitle = purpose => Object.hasOwn(titles, purpose) ? titles[purpose] : undefined;
const sceneLabels = { project: '项目资料', campaign: '推广计划', campaign_form: '选择项目与账号', campaign_settings: '设置预算和审核', review: '待审核任务或审核弹窗', source: '原片片段' };

function mediaError(message, status = 422) {
  return Object.assign(new Error(message), { status });
}

export async function runRecordingTool(name, args, cwd, timeout = 180_000, options = {}) {
  const binary = process.env[name === 'ffmpeg' ? 'BIAI_FFMPEG' : 'BIAI_FFPROBE'] || name;
  try {
    return await exec(binary, args, { cwd, timeout, maxBuffer: 2_000_000, windowsHide: true, ...options });
  } catch (error) {
    if (error.code === 'ENOENT') throw mediaError(`服务器未安装 ${name}，请配置后重试。`, 503);
    if (error.killed) throw mediaError('视频处理超时，请使用更短的源视频后重试。');
    throw mediaError(name === 'ffprobe' ? '无法读取媒体文件，请上传可播放的源视频。' : '视频渲染失败，请检查服务器的 FFmpeg 和字体配置。');
  }
}

export async function recordingMetadata(file, source = false) {
  const result = await runRecordingTool('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file', ...(source ? ['-f', 'mov'] : []),
    '-show_streams', '-show_format', '-of', 'json', file], undefined, 20_000);
  return JSON.parse(result.stdout);
}

export function recordingEditPlan(analysis, purpose, result, draft) {
  const shots = draft ?? result?.shots?.map((shot, index) => {
    const [narration, fallback, alternate] = previousNarration[purpose][index] ?? [];
    return { start: shot.start, end: shot.end, text: shot.text ?? (shot.kind === fallback ? alternate : narration) };
  }) ?? analysis.plan?.clips?.[purpose]?.shots ?? Array.from({ length: shotCount }, () => ({ start: null, end: null, text: '' }));
  const scenes = (analysis.scenes ?? []).map(({ kind, from, to }) => ({ label: sceneLabels[kind] ?? sceneLabels.source, start: from, end: to }));
  return { sourceDuration: analysis.duration, scenes: analysis.plan?.steps ?? scenes, shots };
}

export function validateRecordingEdits(shots, duration, flexible = false) {
  if (!Array.isArray(shots) || (flexible ? shots.length < 1 || shots.length > 8 : shots.length !== shotCount)) {
    throw mediaError(flexible ? '每条成片可使用 1 至 8 个片段。' : '请为当前视频填写每个镜头的选段和旁白。');
  }
  const sources = Array.isArray(duration) ? new Map(duration.map(item => [item.id, item.duration])) : null;
  let total = 0;
  const cleaned = shots.map((shot, index) => {
    const { start, end, text, focus, sourceId } = shot ?? {};
    const label = `片段 ${index + 1}`;
    const length = sources ? sources.get(sourceId) : duration;
    if (!Number.isFinite(length)) throw mediaError(`${label}请选择本批次内的源视频。`);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > Math.round(length * 1000) / 1000 || (Math.min(end, length) - start) < 0.099999) {
      throw mediaError(`${label}的起止时间须在原片范围内，且至少保留 0.1 秒。`);
    }
    const narration = typeof text === 'string' ? text.replace(/\r\n?/g, '\n').trim() : '';
    if (!narration || narration.length > 80 || /[\u0000-\u0009\u000b-\u001f\u007f]/.test(narration)) throw mediaError(`${label}的旁白须为 1 至 80 个字符。`);
    let crop;
    if (flexible && focus != null) {
      const { x, y, zoom, fitWidth } = focus;
      if (![x, y, zoom].every(Number.isFinite) || x < 0 || x > 100 || y < 0 || y > 100 || zoom < 1 || zoom > 4) {
        throw mediaError(`${label}的取景位置须在 0–100% 内，放大倍数须在 1–4 内。`);
      }
      if (fitWidth != null && (!Number.isFinite(fitWidth) || fitWidth < 24 || fitWidth > 100)) throw mediaError(`${label}的横向保留比例须在 24–100% 内。`);
      crop = { focus: { x, y, zoom, ...(fitWidth != null ? { fitWidth } : {}) } };
    }
    total += Math.min(end, length) - start;
    return { start, end: Math.min(end, length), text: narration, ...(sources ? { sourceId } : {}), ...crop };
  });
  if (flexible && (total < 3 || total > 120)) throw mediaError('选段总时长须在 3 秒至 2 分钟之间。');
  return cleaned;
}

function manualShots(analysis, edits, manualOnly) {
  return edits.map(({ start, end, text, focus, factIds, sourceId }) => {
    let kind = 'source', bestOverlap = 0;
    for (const scene of manualOnly ? [] : (analysis.scenes ?? [])) {
      const overlap = Math.min(end, scene.to) - Math.max(start, scene.from);
      if (overlap > bestOverlap) { kind = scene.kind; bestOverlap = overlap; }
    }
    return { kind, start, text, focus, factIds, sourceId, footage: end - start, seconds: end - start };
  });
}

function captionText(text, limit = 18) {
  // Keep user punctuation literal in ASS and wrap before the safe margins.
  const literal = text.replace(/[{}\\]/g, character => ({ '{': '｛', '}': '｝', '\\': '＼' })[character]);
  const sizeOf = character => /^[\x20-\x7e]$|^\p{Script=Latin}$/u.test(character) ? 0.58 : 1;
  return literal.split('\n').flatMap(paragraph => {
    const lines = [];
    let line = '';
    let width = 0;
    const wrap = () => { lines.push(line.trimEnd()); line = ''; width = 0; };
    const tokens = paragraph.match(/[\p{Script=Latin}\p{N}]+(?:['’-][\p{Script=Latin}\p{N}]+)*|./gu) ?? [];
    for (const token of tokens) {
      const tokenWidth = Array.from(token).reduce((sum, character) => sum + sizeOf(character), 0);
      if (token.length > 1 && tokenWidth <= limit && width && width + tokenWidth > limit) wrap();
      for (const character of token) {
        const size = sizeOf(character);
        if (width + size > limit && (width >= limit + 1.5 || !/[。！？、，；：,.!?;:]/u.test(character))) wrap();
        if (!line && /\s/u.test(character)) continue;
        line += character;
        width += size;
      }
    }
    lines.push(line.trimEnd());
    return lines;
  }).join('\\N');
}

function draftOverlay(draft, captions, duration, layout, mode) {
  const font = (process.env.BIAI_RECORDING_FONT || (process.platform === 'win32' ? 'Microsoft YaHei' : 'Noto Sans CJK SC')).replace(/[\r\n,]/g, '');
  const wide = layout.width > layout.height;
  const style = (name, size, alignment, vertical, bold) =>
    `Style: ${name},${font},${size},&H00322425,&H00FFFFFF,&H00FFFFFF,&H00000000,${bold},0,0,0,100,100,0,0,1,0,0,${alignment},54,54,${vertical},1`;
  const dialogue = (from, to, styleName, text, width) =>
    `Dialogue: 0,${assTime(from)},${assTime(to)},${styleName},,0,0,0,,${captionText(text, width)}`;
  const title = draft.title + (mode === 'mock' ? ' · 模拟演示' : '');
  return ['[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${layout.width}`, `PlayResY: ${layout.height}`, 'WrapStyle: 2', '',
    '[V4+ Styles]', 'Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding',
    style('Title', wide ? 41 : 51, 8, wide ? 3 : 22, -1), style('Caption', wide ? 54 : 53, 2, wide ? 16 : 80, -1), '',
    '[Events]', 'Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text',
    dialogue(0, Math.min(duration, 3), 'Title', title, wide ? 48 : 19),
    ...captions.map(({ start, end, text }) => dialogue(start, end, 'Caption', text, wide ? 34 : 18)),
    ...(draft.cta ? [dialogue(duration - 2, duration, 'Caption', draft.cta, wide ? 34 : 18)] : [])].join('\n');
}

function focusCrop(focus, layout) {
  if (!focus) return '';
  const ratio = layout.frameWidth / layout.frameHeight;
  const w = `trunc(${focus.fitWidth ? `iw*${focus.fitWidth / 100}` : `min(iw,ih*${ratio})`}/${focus.zoom}/2)*2`;
  const h = `trunc(${focus.fitWidth ? 'ih' : `min(ih,iw/${ratio})`}/${focus.zoom}/2)*2`;
  return `crop=w='${w}':h='${h}':x='max(0,min(iw-ow,iw*${focus.x / 100}-ow/2))':y='max(0,min(ih-oh,ih*${focus.y / 100}-oh/2))',`;
}

function assTime(seconds) {
  const cs = Math.round(seconds * 100);
  return `${Math.floor(cs / 360000)}:${String(Math.floor(cs / 6000) % 60).padStart(2, '0')}:${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
}

function overlay(title, headline, shots, mode) {
  const font = (process.env.BIAI_RECORDING_FONT || (process.platform === 'win32' ? 'Microsoft YaHei' : 'Noto Sans CJK SC')).replace(/[,\r\n]/g, '');
  const dialog = (start, end, style, text) => `Dialogue: 0,${assTime(start)},${assTime(end)},${style},,0,0,0,,${style === 'Caption' ? captionText(text) : text.replace(/[{}\\]/g, character => ({ '{': '｛', '}': '｝', '\\': '＼' })[character]).replace(/\n/g, '\\N')}`;
  let cursor = 0;
  const lines = [
    '[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 1080', 'PlayResY: 1920', 'WrapStyle: 2', '',
    '[V4+ Styles]', 'Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding',
    `Style: Brand,${font},40,&H00E4524F,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,1,0,1,0,0,8,64,64,108,1`,
    `Style: Title,${font},62,&H00322425,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,8,62,62,232,1`,
    `Style: Caption,${font},51,&H00322425,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,8,66,66,1350,1`,
    `Style: Footer,${font},31,&H00786A6D,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,2,60,60,154,1`,
    `Style: End,${font},66,&H00322425,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,5,60,60,0,1`,
    '', '[Events]', 'Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text'
  ];
  const brand = '素材成片';
  for (const [index, shot] of shots.entries()) {
    const end = cursor + shot.seconds;
    lines.push(dialog(cursor, end, 'Brand', `${brand}  /  ${title}`));
    if (mode === 'mock') lines.push(dialog(cursor, end, 'Footer', '素材成片 · 模拟演示'));
    lines.push(dialog(cursor, end, 'Caption', shot.text));
    lines.push(dialog(cursor, end, 'Title', headline || `片段 ${index + 1}`));
    cursor = end;
  }
  lines.push(dialog(cursor, cursor + 3, 'Brand', brand), dialog(cursor, cursor + 3, 'End', headline || title));
  return lines.join('\n');
}

async function voice(text, path, workdir) {
  if (process.env.BIAI_RECORDING_VOICE === 'off') return false;
  const language = /\p{Script=Han}/u.test(text) ? 'zh' : 'en';
  try {
    if (process.platform === 'win32') {
      const script = fileURLToPath(new URL('./recording-voice.ps1', import.meta.url));
      await writeFile(join(workdir, 'voice.txt'), text.replace(/\n/g, ' '), 'utf8');
      await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', script, join(workdir, 'voice.txt'), path, language],
        { cwd: workdir, timeout: 30_000, windowsHide: true });
    } else {
      await exec('espeak-ng', ['-v', language === 'zh' ? 'cmn' : 'en', '-s', '145', '-w', path, text.replace(/\n/g, ' ')],
        { cwd: workdir, timeout: 30_000, windowsHide: true });
    }
    return true;
  } catch { return false; }
}

export async function renderRecording(file, analysis, purpose, revision, workdir, mode = 'mock', edits = null, manualOnly = false, previous = null, draft = null, narration = null) {
  const suggestion = analysis.plan?.clips?.[purpose];
  const cuts = draft?.shots ?? edits ?? (previous?.shots ? recordingEditPlan(analysis, purpose, previous).shots : suggestion?.shots);
  if (!cuts?.length) throw mediaError(analysis.automaticIssue || '未能为这条视频可靠选段。可查看原片并手动选段。');
  const headline = previous?.headline || suggestion?.headline || '';
  const shots = manualShots(analysis, cuts, manualOnly || Boolean(draft));
  if (Array.isArray(file)) {
    const sources = new Map(analysis.sources.map(item => [item.id, item]));
    const paths = new Map(file.map(item => [item.id, item.path]));
    for (const shot of shots) {
      shot.path = paths.get(shot.sourceId);
      shot.stream = sources.get(shot.sourceId)?.stream;
      if (!shot.path || !Number.isInteger(shot.stream)) throw mediaError('选段的源视频无法读取，请检查批次素材。');
    }
  } else {
    for (const shot of shots) { shot.path = file; shot.stream = analysis.stream; }
  }
  const layout = draft ? recordingLayouts[draft.format] : { width: 1080, height: 1920, frameWidth: 1008, frameHeight: 960, top: 360 };
  const { width, height, frameWidth, frameHeight, top } = layout;
  await mkdir(workdir, { recursive: true });
  const useDoubao = mode === 'live' && process.env.BIAI_RECORDING_VOICE !== 'off' && Boolean(narration?.key);
  const voiceConfig = useDoubao ? { ...narration, speaker: draft?.voiceId || narration.speaker || defaultDoubaoSpeaker,
    speechRate: draft?.voiceRate ?? narration.speechRate ?? 0 } : null;
  const take = voiceConfig ? await doubaoNarrationSequence(join(workdir, '..', 'narration'), shots.map(shot => shot.text.replace(/\s+/gu, ' ')), voiceConfig) : null;
  const totalFootage = shots.reduce((total, shot) => total + shot.footage, 0);
  let voiced = 0;
  for (const [index, shot] of shots.entries()) {
    const audioFile = take?.[index] ?? join(workdir, `voice-${index}.wav`);
    if (take || await voice(shot.text, audioFile, workdir)) {
      const audio = await recordingMetadata(audioFile);
      const duration = Number(audio.format.duration);
      if (!Number.isFinite(duration) || duration <= 0 || !audio.streams.some(stream => stream.codec_type === 'audio')) throw mediaError('旁白音频无法播放。');
      const measured = take ? await measureNarration(runRecordingTool, audioFile, duration) : null;
      if (measured) shot.audioFilter = measured.filter;
      if (measured && draft && shot.footage - measured.duration >= 0.65) {
        const changes = await scanRecordingActivity(runRecordingTool, shot.path, shot.stream, shot.start, shot.footage).catch(() => null);
        shot.playback = planRecordingPace(shot.footage, measured.duration, changes, 3 * shot.footage / totalFootage);
      }
      const videoLength = shot.playback ? shot.playback.reduce((total, range) => total + range.end - range.start, 0) / 24 : shot.footage;
      const soundLength = (measured?.duration ?? duration) + (measured && draft ? 0.24 : 0.35);
      shot.seconds = take && draft ? Math.ceil(Math.max(videoLength, soundLength) * 24) / 24 : Math.max(videoLength, Math.ceil(soundLength * 24) / 24);
      shot.audioFile = audioFile;
      shot.audioDuration = measured?.duration ?? duration;
      voiced++;
    }
  }

  const captions = recordingCaptions(shots);
  if (draft?.cta) shots.at(-1).seconds += 2;
  const intendedDuration = shots.reduce((total, shot) => total + shot.seconds, 0);
  const subtitles = draft ? draftOverlay(draft, captions, intendedDuration, layout, mode) : overlay(recordingTitle(purpose), headline, shots, mode);
  await writeFile(join(workdir, 'overlay.ass'), '\ufeff' + subtitles, 'utf8');
  const inputs = [];
  const filters = [];
  const streams = [];
  for (const [index, shot] of shots.entries()) {
    const videoIn = index * 2;
    const audioIn = videoIn + 1;
    inputs.push('-ss', shot.start.toFixed(3), '-t', shot.footage.toFixed(3), '-protocol_whitelist', 'file', '-f', 'mov', '-threads', '2', '-i', shot.path);
    if (shot.audioFile) inputs.push('-i', shot.audioFile);
    else inputs.push('-f', 'lavfi', '-t', String(shot.seconds), '-i', 'anullsrc=r=48000:cl=mono');
    const crops = {
      project: 'crop=iw*0.61:ih*0.83:iw*0.38:ih*0.09,',
      campaign: 'crop=iw*0.64:ih*0.88:iw*0.35:ih*0.08,',
      campaign_form: 'crop=iw*0.54:ih:iw*0.23:0,',
      campaign_settings: 'crop=iw*0.54:ih:iw*0.23:0,',
      review: 'crop=iw*0.53:ih*0.67:iw*0.235:ih*0.165,'
    };
    const crop = draft ? focusCrop(shot.focus, layout) : analysis.wide === false ? '' : (crops[shot.kind] ?? '');
    let source = `[${videoIn}:${shot.stream}]`;
    if (shot.playback) {
      const parts = shot.playback.map((_, slice) => `p${index}_${slice}`);
      filters.push(`${source}fps=24,split=${parts.length}${parts.map(part => `[${part}]`).join('')}`);
      filters.push(...shot.playback.map(({ start, end }, slice) =>
        `[${parts[slice]}]trim=start_frame=${start}:end_frame=${end},setpts=PTS-STARTPTS[${parts[slice]}out]`));
      source = `[paced${index}]`;
      filters.push(`${parts.map(part => `[${part}out]`).join('')}concat=n=${parts.length}:v=1:a=0${source}`);
    }
    filters.push(`${source}${crop}scale=${frameWidth}:${frameHeight}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${frameWidth}:${frameHeight}:(ow-iw)/2:(oh-ih)/2:color=0xf3effb,pad=${width}:${height}:(ow-iw)/2:${top}:color=0xf3effb,setsar=1,fps=24,tpad=stop_mode=clone:stop_duration=${shot.seconds},trim=duration=${shot.seconds},setpts=PTS-STARTPTS[v${index}]`);
    filters.push(`[${audioIn}:a]aformat=sample_rates=48000:channel_layouts=mono,${shot.audioFilter ?? ''}apad,atrim=duration=${shot.seconds},asetpts=PTS-STARTPTS[a${index}]`);
    streams.push(`[v${index}][a${index}]`);
  }
  if (!draft) {
    const endInput = shots.length * 2;
    inputs.push('-f', 'lavfi', '-i', 'color=c=0xf3effb:s=1080x1920:r=24:d=3', '-f', 'lavfi', '-t', '3', '-i', 'anullsrc=r=48000:cl=mono');
    streams.push(`[${endInput}:v][${endInput + 1}:a]`);
  }
  filters.push(`${streams.join('')}concat=n=${streams.length}:v=1:a=1[v0out][audio]`, '[v0out]ass=overlay.ass[video]');
  await runRecordingTool('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-filter_complex_threads', '2', ...inputs, '-filter_complex', filters.join(';'),
    '-map', '[video]', '-map', '[audio]', '-c:v', 'libx264', '-threads', '4', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', 'video.mp4'], workdir);

  const output = await recordingMetadata(join(workdir, 'video.mp4'));
  const video = output.streams.find(stream => stream.codec_type === 'video');
  const duration = Number(output.format.duration);
  if (video?.width !== width || video.height !== height || video.codec_name !== 'h264' || video.pix_fmt !== 'yuv420p' ||
      !output.streams.some(stream => stream.codec_type === 'audio' && stream.codec_name === 'aac') ||
      !Number.isFinite(duration) || duration < (draft ? 2.9 : 10) || (draft && Math.abs(duration - intendedDuration) > .25)) throw mediaError('成片规格检查未通过。');
  const quality = await exportRecording(runRecordingTool, workdir, { draft: draft ?? { title: headline || recordingTitle(purpose) }, duration, captions, voiced, shotCount: shots.length });
  return { duration, voiced, shotCount: shots.length, ...(voiced ? { voiceProvider: useDoubao ? 'doubao' : 'local' } : {}),
    ...(voiceConfig ? { voiceId: voiceConfig.speaker } : {}),
    ...(draft ? { format: draft.format, title: draft.title, description: draft.description || draft.goal, cta: draft.cta } : headline ? { headline } : {}),
    exports: ['cover', 'subtitles', 'copy'], quality,
    sourceRanges: shots.map(shot => shot.playback ? shot.playback.map(({ start, end }) => [shot.start + start / 24, Math.min(shot.start + shot.footage, shot.start + end / 24)]) : [[shot.start, shot.start + shot.footage]]),
    shots: shots.map(({ kind, start, footage, text, focus, factIds, sourceId }) => ({ kind, start, end: start + footage, text,
      ...(sourceId ? { sourceId } : {}),
      ...(focus ? { focus } : {}), ...(factIds?.length ? { factIds } : {}) })) };
}
