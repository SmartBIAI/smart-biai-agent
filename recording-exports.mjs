import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const recordingExports = {
  video: ['video.mp4', '.mp4'], cover: ['cover.jpg', '.jpg'], subtitles: ['captions.srt', '.srt'],
  copy: ['publish.txt', '.txt']
};

export const reviewCriteria = ['accuracy', 'purpose', 'alignment', 'readability', 'pace'];

export function reviewCsv(rows) {
  const encode = value => {
    let text = String(value ?? '');
    if (typeof value === 'string' && /^[\s\uFEFF]*[=+@-]/u.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  const headings = ['标题', '版本', '成片状态', '审核状态', '总分', '事实与来源', '用途清晰', '镜头与口播', '手机可读性', '完成度', '需核查真实性或隐私', '审核备注', '人工分钟', '人工记录成本（元）', '渲染秒数', '错误'];
  return '\uFEFF' + [headings, ...rows].map(row => row.map(encode).join(',')).join('\r\n') + '\r\n';
}

function srtTime(seconds) {
  const ms = Math.round(seconds * 1000);
  const parts = [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60];
  return `${parts.map(value => String(value).padStart(2, '0')).join(':')},${String(ms % 1000).padStart(3, '0')}`;
}

export function recordingCaptions(shots) {
  let start = 0;
  return shots.map(shot => {
    const cue = { start, end: start + Math.min(shot.seconds, shot.audioDuration ?? shot.seconds), text: shot.text };
    start += shot.seconds;
    return cue;
  });
}

export function srtText(captions) {
  return captions.map(({ start, end, text }, index) => `${index + 1}\n${srtTime(start)} --> ${srtTime(end)}\n${text}\n`).join('\n');
}

function timeRanges(log, label, duration) {
  let start = null;
  const ranges = [];
  for (const match of log.matchAll(new RegExp(`\\b${label}_(start|end):\\s*([\\d.]+)`, 'gu'))) {
    const value = Math.min(duration, Number(match[2]));
    if (match[1] === 'start') start = value;
    else if (start !== null) { if (value > start) ranges.push([start, value]); start = null; }
  }
  if (start !== null && start < duration) ranges.push([start, duration]);
  return ranges;
}

export async function exportRecording(run, workdir, { draft, duration, captions, voiced, shotCount }) {
  const { stderr } = await run('ffmpeg', ['-nostdin', '-hide_banner', '-nostats', '-xerror', '-i', 'video.mp4',
    '-vf', 'scale=320:-2,blackdetect=d=0.75:pix_th=0.10,freezedetect=n=-55dB:d=3',
    '-af', 'silencedetect=n=-40dB:d=1.5', '-f', 'null', '-'], workdir);
  const black = timeRanges(stderr, 'black', duration);
  const freezes = timeRanges(stderr, 'freeze', duration);
  const silence = timeRanges(stderr, 'silence', duration);
  const intentionalOutroSeconds = draft.cta ? 2 : 0;
  const contentEnd = duration - intentionalOutroSeconds;
  const warnings = [black.length && '存在较长黑屏', freezes.some(([start, end]) => Math.min(end, contentEnd) - start >= 3) && '存在较长静止画面',
    silence.some(([start, end]) => Math.min(end, contentEnd) - start >= 1.5) && '有较长无声区间', voiced < shotCount && '部分片段缺少配音'].filter(Boolean);
  await run('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-ss', String(Math.min(2, duration / 3)), '-i', 'video.mp4',
    '-frames:v', '1', '-q:v', '3', '-update', '1', 'cover.jpg'], workdir);
  await Promise.all([
    writeFile(join(workdir, 'captions.srt'), srtText(captions), 'utf8'),
    writeFile(join(workdir, 'publish.txt'), [draft.title, draft.description || draft.goal, draft.cta].filter(Boolean).join('\n\n') + '\n', 'utf8')
  ]);
  return { decoded: true, black, freezes, silence, intentionalOutroSeconds, warnings };
}
