import { execFile } from 'node:child_process';
import { copyFile, mkdir, readdir, unlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createWorker, PSM } from 'tesseract.js';

const exec = promisify(execFile);
const require = createRequire(import.meta.url);
const step = 3;
const templates = {
  introduction: {
    title: '产品介绍', hook: '一份资料，如何做成推广计划？', cta: '打开 BIAI Agent 在线体验',
    shots: [
      ['project', 5, '把产品信息、卖点和参考素材\n保存到同一个项目。'],
      ['campaign', 6, '用已有资料制定内容排期，\n为不同账号安排视频。'],
      ['review', 5, '视频完成后，先查看成片，\n再确认是否发布。']
    ]
  },
  tutorial: {
    title: '操作教程', hook: '怎样从项目创建推广计划？', cta: '跟着教程试建第一个计划',
    shots: [
      ['project', 8, '第一步：打开项目管理，\n找到已保存的产品资料。'],
      ['campaign_form', 10, '第二步：在推广计划里选择项目，\n再选好要运营的账号。', 'campaign', '第二步：打开推广计划，\n查看目标账号和内容主题。'],
      ['campaign_settings', 9, '第三步：设置预算和人工审核，\n核对主题后保存计划。', 'campaign', '第三步：核对排期、积分上限\n和人工审核方式。']
    ]
  },
  review: {
    title: '审核流程', hook: '排期后，怎样先审核再发布？', cta: '在体验版查看待审核任务',
    shots: [
      ['campaign_settings', 6, '在推广计划中选择人工审核，\n给每条成片留出检查时间。', 'campaign', '在推广计划详情中，\n确认发布方式为人工审核。'],
      ['review', 8, '视频就绪后，打开待审核任务，\n预览成片并检查文案。'],
      ['review', 7, '核对账号和预约时间，\n通过审核后才确认发布。']
    ]
  }
};

export const recordingPurposes = Object.keys(templates);
export const recordingTitle = purpose => templates[purpose]?.title;

function mediaError(message, status = 422) {
  return Object.assign(new Error(message), { status });
}

async function tool(name, args, cwd, timeout = 180_000) {
  const binary = process.env[name === 'ffmpeg' ? 'BIAI_FFMPEG' : 'BIAI_FFPROBE'] || name;
  try {
    return await exec(binary, args, { cwd, timeout, maxBuffer: 2_000_000, windowsHide: true });
  } catch (error) {
    if (error.code === 'ENOENT') throw mediaError(`服务器未安装 ${name}，请配置后重试。`, 503);
    if (error.killed) throw mediaError('视频处理超时，请使用更短的录屏后重试。');
    throw mediaError(name === 'ffprobe' ? '无法读取媒体文件，请上传可播放的录屏。' : '视频渲染失败，请检查服务器的 FFmpeg 和字体配置。');
  }
}

export async function recordingMetadata(file, source = false) {
  const result = await tool('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file', ...(source ? ['-f', 'mov'] : []),
    '-show_streams', '-show_format', '-of', 'json', file], undefined, 20_000);
  return JSON.parse(result.stdout);
}

const anchors = {
  project: [['产品服务资料', 4], ['项目列表', 3], ['参考素材', 2], ['产品卖点', 3], ['编辑项目', 3], ['新建项目', 2]],
  campaign: [['推广计划列表', 4], ['主题与创意排期', 4], ['计划总积分上限', 4], ['人工审核', 2], ['账号排期', 3], ['启用计划', 3], ['制定推广计划', 2], ['确认保存计划', 4]],
  campaign_form: [['编辑推广计划', 5], ['关联项目', 4], ['创作方向与要求', 5], ['目标账号', 2], ['内容与发布时间', 3]],
  campaign_settings: [['确认保存计划', 8], ['计划总积分上限', 4], ['内容排期', 2], ['主题与创意排期', 5], ['视频模型', 2]],
  review: [['通过并确认发布', 8], ['审核不通过', 7], ['待审核', 2], ['查看执行审核与视频', 3], ['当前排期', 3], ['审核发布', 5], ['审核视频', 4]]
};

function detectScene(value) {
  const text = value.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '');
  const scores = Object.entries(anchors).map(([kind, terms]) => ({
    kind, score: terms.reduce((total, [word, points]) => total + (text.includes(word) ? points : 0), 0)
  })).sort((left, right) => right.score - left.score);
  return scores[0].score >= 3 && scores[0].score > scores[1].score ? scores[0].kind : null;
}

export async function analyzeRecording(file, directory) {
  const metadata = await recordingMetadata(file, true);
  const video = metadata.streams.find(stream => stream.codec_type === 'video' && !stream.disposition?.attached_pic);
  const duration = Number(metadata.format.duration);
  if (!video || !Number.isFinite(duration) || duration < 15 || duration > 360 || video.width > 3840 || video.height > 2160) {
    throw mediaError('请选择 15 秒至 6 分钟、分辨率不超过 3840×2160 的有效录屏。');
  }
  await mkdir(directory, { recursive: true });
  const wide = video.width / video.height > 1.22;
  await tool('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-protocol_whitelist', 'file', '-f', 'mov', '-i', file, '-map', `0:${video.index}`, '-an',
    '-vf', `fps=1/${step}:start_time=0:round=up,${wide ? 'crop=iw*0.84:ih:iw*0.16:0,' : ''}scale=1100:-2`, '-frames:v', '120', 'frame-%03d.jpg'], directory);
  const frames = (await readdir(directory)).filter(name => /^frame-\d{3}\.jpg$/.test(name)).sort();
  const languageFile = 'chi_sim.traineddata.gz';
  let worker;
  const scenes = [];
  try {
    await copyFile(join(dirname(require.resolve('@tesseract.js-data/chi_sim/package.json')), '4.0.0_best_int', languageFile), join(directory, languageFile));
    worker = await createWorker('chi_sim', 1, { langPath: directory, cacheMethod: 'none' });
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, user_defined_dpi: '150' });
    for (const [index, frame] of frames.entries()) {
      const result = await worker.recognize(join(directory, frame));
      const kind = detectScene(result.data.text);
      if (kind) {
        const from = index * step;
        const to = Math.min(duration, from + step);
        const previous = scenes.at(-1);
        if (previous?.kind === kind && previous.to === from) previous.to = to;
        else if (to - from >= 1) scenes.push({ kind, from, to });
      }
    }
  } finally {
    await worker?.terminate();
    await Promise.allSettled([...frames, languageFile].map(name => unlink(join(directory, name))));
  }
  return { duration, stream: video.index, wide, scenes };
}

function sourceShots(analysis, purpose, revision) {
  const selections = new Map();
  return templates[purpose].shots.map(([preferred, seconds, text, fallback, alternateText]) => {
    const spans = kind => analysis.scenes.filter(scene => scene.kind === kind).sort((left, right) => (right.to - right.from) - (left.to - left.from));
    let kind = preferred;
    let matches = spans(kind);
    if (!matches.length && fallback) { kind = fallback; matches = spans(kind); text = alternateText; }
    if (!matches.length && kind === 'campaign') {
      matches = spans('campaign_settings');
      if (matches.length) kind = 'campaign_settings';
    }
    if (!matches.length) {
      const scene = { project: '项目资料', campaign: '推广计划', review: '待审核任务或审核弹窗' }[kind];
      throw mediaError(`录屏里没有识别出「${scene}」画面。请让对应页面停留至少几秒，再上传完整录屏。`);
    }
    const occurrence = selections.get(kind) || 0;
    selections.set(kind, occurrence + 1);
    const scene = matches[(revision - 1 + occurrence) % matches.length];
    const available = scene.to - scene.from;
    const footage = Math.min(seconds, Math.max(1, available - 0.3));
    const spare = available - footage;
    const offset = spare * ((revision - 1 + occurrence) % 3) / 3;
    const start = scene.from + offset;
    return { kind, seconds, text, start, footage };
  });
}

function assTime(seconds) {
  const cs = Math.round(seconds * 100);
  return `${Math.floor(cs / 360000)}:${String(Math.floor(cs / 6000) % 60).padStart(2, '0')}:${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
}

function overlay(template, shots, hookDuration, mode) {
  const font = (process.env.BIAI_RECORDING_FONT || (process.platform === 'win32' ? 'Microsoft YaHei' : 'Noto Sans CJK SC')).replace(/[,\r\n]/g, '');
  const dialog = (start, end, style, text) => `Dialogue: 0,${assTime(start)},${assTime(end)},${style},,0,0,0,,${text.replace(/\n/g, '\\N')}`;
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
  for (const [index, shot] of shots.entries()) {
    const end = cursor + shot.seconds;
    lines.push(dialog(cursor, end, 'Brand', `BIAI Agent  /  ${template.title}`));
    lines.push(dialog(cursor, end, 'Footer', mode === 'mock' ? '工作台录屏 · 模拟演示' : 'BIAI Agent 工作台录屏'));
    lines.push(dialog(cursor, end, 'Caption', shot.text));
    if (index === 0) lines.push(dialog(0, hookDuration, 'Title', template.hook), dialog(hookDuration, end, 'Title', template.title));
    else lines.push(dialog(cursor, end, 'Title', { project: '准备项目资料', campaign: '查看推广计划', campaign_form: '选择项目与账号', campaign_settings: '设置预算和审核', review: '预览与审核' }[shot.kind]));
    cursor = end;
  }
  lines.push(dialog(cursor, cursor + 3, 'Brand', 'BIAI Agent'), dialog(cursor, cursor + 3, 'End', template.cta));
  return lines.join('\n');
}

async function voice(text, path, workdir) {
  if (process.env.BIAI_RECORDING_VOICE === 'off') return false;
  try {
    if (process.platform === 'win32') {
      const script = fileURLToPath(new URL('./recording-voice.ps1', import.meta.url));
      await writeFile(join(workdir, 'voice.txt'), text.replace(/\n/g, ' '), 'utf8');
      await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', script, join(workdir, 'voice.txt'), path],
        { cwd: workdir, timeout: 30_000, windowsHide: true });
    } else {
      await exec('espeak-ng', ['-v', 'cmn', '-s', '145', '-w', path, text.replace(/\n/g, ' ')],
        { cwd: workdir, timeout: 30_000, windowsHide: true });
    }
    return true;
  } catch { return false; }
}

export async function renderRecording(file, analysis, purpose, revision, workdir, mode = 'mock') {
  const template = templates[purpose];
  const shots = sourceShots(analysis, purpose, revision);
  await mkdir(workdir, { recursive: true });
  let voiced = 0;
  for (const [index, shot] of shots.entries()) {
    const audioFile = join(workdir, `voice-${index}.wav`);
    if (await voice(shot.text, audioFile, workdir)) {
      const audio = await recordingMetadata(audioFile);
      shot.seconds = Math.max(shot.seconds, Math.ceil((Number(audio.format.duration) + 0.35) * 24) / 24);
      shot.audioFile = audioFile;
      voiced++;
    }
  }

  await writeFile(join(workdir, 'overlay.ass'), '\ufeff' + overlay(template, shots, 3, mode), 'utf8');
  const inputs = [];
  const filters = [];
  const streams = [];
  for (const [index, shot] of shots.entries()) {
    const videoIn = index * 2;
    const audioIn = videoIn + 1;
    inputs.push('-ss', shot.start.toFixed(3), '-t', shot.footage.toFixed(3), '-protocol_whitelist', 'file', '-f', 'mov', '-threads', '2', '-i', file);
    if (shot.audioFile) inputs.push('-i', shot.audioFile);
    else inputs.push('-f', 'lavfi', '-t', String(shot.seconds), '-i', 'anullsrc=r=48000:cl=mono');
    const crops = {
      project: 'crop=iw*0.61:ih*0.83:iw*0.38:ih*0.09,',
      campaign: 'crop=iw*0.64:ih*0.88:iw*0.35:ih*0.08,',
      campaign_form: 'crop=iw*0.54:ih:iw*0.23:0,',
      campaign_settings: 'crop=iw*0.54:ih:iw*0.23:0,',
      review: 'crop=iw*0.53:ih*0.67:iw*0.235:ih*0.165,'
    };
    const crop = analysis.wide === false ? '' : crops[shot.kind];
    filters.push(`[${videoIn}:${analysis.stream}]${crop}scale=1008:960:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=1008:960:(ow-iw)/2:(oh-ih)/2:color=0xf3effb,pad=1080:1920:36:360:color=0xf3effb,setsar=1,fps=24,tpad=stop_mode=clone:stop_duration=${shot.seconds},trim=duration=${shot.seconds},setpts=PTS-STARTPTS[v${index}]`);
    filters.push(`[${audioIn}:a]aformat=sample_rates=48000:channel_layouts=mono,apad,atrim=duration=${shot.seconds},asetpts=PTS-STARTPTS[a${index}]`);
    streams.push(`[v${index}][a${index}]`);
  }
  const endInput = shots.length * 2;
  inputs.push('-f', 'lavfi', '-i', 'color=c=0xf3effb:s=1080x1920:r=24:d=3', '-f', 'lavfi', '-t', '3', '-i', 'anullsrc=r=48000:cl=mono');
  streams.push(`[${endInput}:v][${endInput + 1}:a]`);
  filters.push(`${streams.join('')}concat=n=${streams.length}:v=1:a=1[v0out][audio]`, '[v0out]ass=overlay.ass[video]');
  await tool('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-filter_complex_threads', '2', ...inputs, '-filter_complex', filters.join(';'),
    '-map', '[video]', '-map', '[audio]', '-c:v', 'libx264', '-threads', '4', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', 'video.mp4'], workdir);

  const output = await recordingMetadata(join(workdir, 'video.mp4'));
  const video = output.streams.find(stream => stream.codec_type === 'video');
  const duration = Number(output.format.duration);
  if (video?.width !== 1080 || video.height !== 1920 || !Number.isFinite(duration) || duration < 10) throw mediaError('成片规格检查未通过。');
  return { duration, voiced, shotCount: shots.length, shots: shots.map(({ kind, start, footage }) => ({ kind, start, end: start + footage })) };
}
