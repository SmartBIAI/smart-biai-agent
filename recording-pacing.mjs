const videoFps = 24;
const sampleFps = 6;
const scanWidth = 192;
const scanHeight = 108;
const frameBytes = scanWidth * scanHeight;

export async function measureNarration(runTool, path, duration) {
  const input = ['-nostdin', '-hide_banner', '-nostats', '-i', path];
  const { stderr } = await runTool('ffmpeg', [...input, '-af', 'silencedetect=n=-42dB:d=0.10', '-f', 'null', '-']);
  let start = 0;
  let end = duration;
  for (const match of stderr.matchAll(/silence_start: ([\d.e+-]+)[^\n]*\n[^\n]*silence_end: ([\d.e+-]+)/gu)) {
    const from = Number(match[1]), to = Number(match[2]);
    if (from <= 0.02) start = Math.max(0, to - 0.08);
    if (to >= duration - 0.09) end = Math.min(duration, from + 0.10);
  }
  if (end - start < 0.15) { start = 0; end = duration; }
  const trim = `atrim=start=${start.toFixed(4)}:end=${end.toFixed(4)},asetpts=PTS-STARTPTS`;
  const measurement = await runTool('ffmpeg', [...input, '-af', `${trim},loudnorm=I=-18:TP=-2:LRA=11:print_format=json`, '-f', 'null', '-']);
  const report = measurement.stderr.match(/\{\s*"input_i"[\s\S]*?\}/u);
  const { input_i: loudness, input_tp: peak } = report ? JSON.parse(report[0]) : {};
  // Brief peaks should not determine the volume of an entire paragraph. Limit them after applying gain.
  const ceiling = -2.5;
  const gain = [loudness, peak].every(value => Number.isFinite(Number(value)))
    ? Math.min(8, ceiling - Number(peak) + 4.5, Math.max(-8, -18 - Number(loudness))) : 0;
  const length = end - start;
  const fade = Math.min(0.025, length / 8);
  const limit = `aresample=192000,alimiter=limit=${(10 ** (ceiling / 20)).toFixed(6)}:attack=5:release=65:level=false:latency=true,aresample=48000`;
  return { duration: length, filter: `${trim},volume=${gain.toFixed(2)}dB,afade=t=in:d=${fade},afade=t=out:st=${(length - fade).toFixed(4)}:d=${fade},${limit},` };
}

function changedFrame(frames, offset) {
  // Local changes matter on a mostly static UI, including pointer movement and small button states.
  for (let y = 0; y < scanHeight; y += 6) {
    for (let x = 0; x < scanWidth; x += 6) {
      let changed = 0;
      for (let row = y; row < y + 6; row++) {
        const byte = offset + row * scanWidth + x;
        for (let pixel = byte; pixel < byte + 6; pixel++) {
          if (Math.abs(frames[pixel] - frames[pixel - frameBytes]) >= 18 && ++changed >= 2) return true;
        }
      }
    }
  }
  return false;
}

async function sampleRecording(runTool, file, stream, start, duration) {
  const { stdout } = await runTool('ffmpeg', ['-nostdin', '-v', 'error', '-ss', start.toFixed(3), '-t', duration.toFixed(3),
    '-protocol_whitelist', 'file', '-f', 'mov', '-threads', '2', '-i', file, '-map', `0:${stream}`, '-an',
    '-vf', `fps=${sampleFps},scale=${scanWidth}:${scanHeight}:flags=area,format=gray`, '-c:v', 'rawvideo', '-threads:v', '1', '-f', 'rawvideo', 'pipe:1'],
  undefined, 45_000, { encoding: 'buffer', maxBuffer: 16_000_000 });
  return stdout.length % frameBytes !== 0 || stdout.length < frameBytes * (duration * sampleFps - 2) ? null : stdout;
}

export async function scanRecordingActivity(runTool, file, stream, start, duration) {
  const stdout = await sampleRecording(runTool, file, stream, start, duration);
  if (!stdout) return null;
  const changes = [];
  for (let offset = frameBytes; offset < stdout.length; offset += frameBytes) {
    if (changedFrame(stdout, offset)) changes.push(offset / frameBytes / sampleFps);
  }
  return changes;
}

export function focusFromFrames(frames, sourceAspect, outputAspect) {
  const width = scanWidth * outputAspect / sourceAspect;
  if (width >= scanWidth || frames.length < frameBytes * 5) return null;
  let first = scanWidth, last = 0, events = 0;
  const columns = new Uint16Array(scanWidth);
  for (let offset = frameBytes; offset < frames.length; offset += frameBytes) {
    columns.fill(0);
    for (let pixel = 0; pixel < frameBytes; pixel++) {
      if (Math.abs(frames[offset + pixel] - frames[offset + pixel - frameBytes]) >= 24) columns[pixel % scanWidth]++;
    }
    const left = columns.findIndex(count => count >= 8);
    const right = columns.findLastIndex(count => count >= 8);
    if (left < 0 || right - left < 12) continue;
    first = Math.min(first, left);
    last = Math.max(last, right);
    // Keep both sides of the active content visible. Wide changes can be page transitions or a second panel.
    if (last - first > width * .72) return null;
    events++;
  }
  if (events < 2) return null;
  return { x: Math.round((first + last) * 50 / scanWidth), y: 50, zoom: 1 };
}

export function modalFocusFromFrames(frames, sourceAspect, outputAspect) {
  if (sourceAspect <= outputAspect) return null;
  const bright = new Uint8Array(scanWidth);
  let stable = 0, first = scanWidth, last = 0;
  for (let offset = 0; offset < frames.length; offset += frameBytes) {
    bright.fill(0);
    for (let y = 20; y < 88; y++) for (let x = 0; x < scanWidth; x++) {
      if (frames[offset + y * scanWidth + x] > 212) bright[x]++;
    }
    const left = bright.findIndex(count => count >= 43), right = bright.findLastIndex(count => count >= 43);
    if (left < 12 || right > scanWidth - 13 || right - left < 24 || right - left > scanWidth * .66) continue;
    if (bright.subarray(left, right + 1).filter(count => count >= 43).length < (right - left + 1) * .76) continue;
    first = Math.min(first, left);
    last = Math.max(last, right);
    if (last - first > scanWidth * .66) return null;
    stable++;
  }
  if (stable < 6 || stable < frames.length / frameBytes * .82) return null;
  return { x: Math.round((first + last) * 50 / scanWidth), y: 50, zoom: 1,
    fitWidth: Math.ceil(100 * (last - first + 1) / scanWidth) + 8 };
}

export async function suggestRecordingFocus(runTool, file, stream, shot, sourceAspect, outputAspect) {
  const frames = await sampleRecording(runTool, file, stream, shot.start, shot.end - shot.start);
  return frames ? modalFocusFromFrames(frames, sourceAspect, outputAspect) ?? focusFromFrames(frames, sourceAspect, outputAspect) : null;
}

export function planRecordingPace(footage, narration, changes, minimum = 0) {
  const length = Math.ceil(footage * videoFps);
  let removable = length - Math.ceil(Math.max(narration + 0.24, minimum, 1.15) * videoFps);
  if (!changes || removable < 10) return null;

  const cuts = [];
  const points = [0, ...changes, footage];
  for (let i = 1; i < points.length; i++) {
    if (points[i] - points[i - 1] < 1.35) continue;
    const start = Math.ceil((points[i - 1] + (i === 1 ? 0.38 : 0.55)) * videoFps);
    const end = Math.floor((points[i] - (i === points.length - 1 ? 0.45 : 0.38)) * videoFps);
    if (end - start >= 10) cuts.push({ start, end });
  }
  cuts.sort((a, b) => (b.end - b.start) - (a.end - a.start));

  const removed = [];
  for (const { start, end } of cuts.slice(0, 3)) {
    const size = Math.min(removable, end - start);
    if (size < 10) break;
    const from = start + Math.floor((end - start - size) / 2);
    removed.push({ start: from, end: from + size });
    removable -= size;
  }
  if (!removed.length) return null;
  removed.sort((a, b) => a.start - b.start);
  return [...removed, { start: length }].map((cut, index) => ({ start: removed[index - 1]?.end ?? 0, end: cut.start }));
}
