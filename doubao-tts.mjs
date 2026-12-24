import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const endpoint = 'https://openspeech.bytedance.com/api/v3/tts/unidirectional';
const resource = 'seed-tts-2.0';
export const defaultDoubaoSpeaker = 'zh_female_vv_uranus_bigtts';
export const recordingVoiceStyle = '以稿件的语言自然、清楚地讲解。整条旁白保持同一个说话人的口音、语气和情绪强度，平稳接续前后段落，避免突然提高音调或每段重新开场。';
const maxAudio = 4 * 1024 * 1024;
const inFlight = new Map();

function speechError(message, status = 502) {
  return Object.assign(new Error(message), { status });
}

function providerError(code) {
  if ([401, 403, 45000000].includes(code)) return speechError('豆包语音鉴权失败，请核对 API Key、合成 2.0 开通状态和音色权限。', 422);
  if (code === 429) return speechError('豆包语音请求过于频繁，稍后可重试这一条。', 429);
  return speechError(`豆包语音合成失败${Number.isSafeInteger(code) ? `（${code}）` : ''}。`);
}

async function readAudio(body,onUsage) {
  const decoder = new TextDecoder();
  const parts = [];
  let buffer = '', size = 0;
  function readLine(line) {
    if (!line.trim()) return false;
    let entry;
    try { entry = JSON.parse(line); } catch { throw speechError('豆包语音返回了无法读取的音频分片。'); }
    if (![0, 20000000].includes(entry?.code)) throw providerError(entry?.code);
    if (entry.data != null && entry.data !== '') {
      if (typeof entry.data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(entry.data) || entry.data.length % 4 !== 0) {
        throw speechError('豆包语音返回了无效的音频数据。');
      }
      const part = Buffer.from(entry.data, 'base64');
      size += part.length;
      if (size > maxAudio) throw speechError('豆包语音返回的数据超过单段旁白大小限制。');
      parts.push(part);
    }
    if(Number.isFinite(entry.usage?.text_words))onUsage?.(entry.usage);
    return entry.code === 20000000;
  }
  let ended = false;
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    let lineEnd;
    while ((lineEnd = buffer.indexOf('\n')) !== -1) {
      ended = readLine(buffer.slice(0, lineEnd));
      buffer = buffer.slice(lineEnd + 1);
      if (ended) break;
    }
    if (ended) break;
    if (buffer.length > maxAudio * 2) throw speechError('豆包语音返回的音频分片过大。');
  }
  if (!ended) ended = readLine(buffer + decoder.decode());
  if (!ended || !size) throw speechError('豆包语音未返回完整音频，可以重试这一条。');
  return Buffer.concat(parts, size);
}

export async function synthesizeDoubao(text, { key, speaker = defaultDoubaoSpeaker, speechRate = 0, style, sectionId,onUsage }, request = fetch) {
  if (!key) throw speechError('请配置豆包语音 API Key。', 422);
  if (!Number.isInteger(speechRate) || speechRate < -50 || speechRate > 100) throw speechError('豆包语音语速须为 -50 到 100 之间的整数。', 422);
  const additions = { ...(style ? { context_texts: [style] } : {}), ...(sectionId ? { section_id: sectionId } : {}) };
  const started=Date.now(),requestId=randomUUID();
  let measured, status='failed';
  try {
    const response = await request(endpoint, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(45_000),
      headers: { 'Content-Type': 'application/json', 'X-Api-Key': key, 'X-Api-Resource-Id': resource, 'X-Api-Request-Id': requestId,
        ...(onUsage?{'X-Control-Require-Usage-Tokens-Return':'text_words'}:{}) },
      body: JSON.stringify({ req_params: { text, speaker, audio_params: { format: 'mp3', sample_rate: 24000, speech_rate: speechRate },
        ...(style || sectionId ? { additions: JSON.stringify(additions) } : {}) } })
    });
    if (!response.ok) { await response.body?.cancel().catch(() => {}); throw providerError(response.status); }
    if (!response.body) throw speechError('豆包语音返回了空响应。');
    const audio=await readAudio(response.body,usage=>{measured=Math.max(measured??0,usage.text_words);});
    status='completed';
    return audio;
  } catch (error) {
    if (error.status) throw error;
    if (['TimeoutError', 'AbortError'].includes(error.name)) throw speechError('豆包语音合成超时，可以重试这一条。', 504);
    throw speechError('连接豆包语音失败，请检查部署端网络。');
  }finally{onUsage?.({provider:'doubao',model:resource,requestId,characters:[...text].length,billedWords:Number.isFinite(measured)?measured:undefined,
    status,seconds:(Date.now()-started)/1000});}
}

export async function doubaoNarration(directory, text, config) {
  const { speaker = defaultDoubaoSpeaker, speechRate = 0 } = config;
  const fingerprint = createHash('sha256').update(JSON.stringify([config.scope ?? '', resource, speaker, speechRate, text, config.style])).digest('hex');
  const path = join(directory, `${fingerprint}.mp3`);
  if ((await stat(path).catch(() => null))?.size > 0) return path;
  if (!inFlight.has(path)) inFlight.set(path, (async () => {
    const audio = await synthesizeDoubao(text, config);
    await mkdir(directory, { recursive: true });
    const temporary = join(directory, `${randomUUID()}.part`);
    try {
      await writeFile(temporary, audio, { flag: 'wx', mode: 0o600 });
      await rename(temporary, path);
    } finally { await unlink(temporary).catch(() => {}); }
    return path;
  })().finally(() => inFlight.delete(path)));
  return inFlight.get(path);
}

export async function doubaoNarrationSequence(directory, lines, config, request = fetch) {
  const { speaker = defaultDoubaoSpeaker, speechRate = 0, style = recordingVoiceStyle } = config;
  const fingerprint = createHash('sha256').update(JSON.stringify([config.scope ?? '', resource, speaker, speechRate, style, lines])).digest('hex');
  const take = join(directory, fingerprint);
  const names = lines.map((_, index) => `${index + 1}.mp3`);
  const paths = names.map(name => join(take, name));
  const complete = async () => (await Promise.all(paths.map(path => stat(path).catch(() => null))))
    .every(entry => entry?.isFile() && entry.size > 0);
  if (await complete()) return paths;
  if (!inFlight.has(take)) inFlight.set(take, (async () => {
    await mkdir(directory, { recursive: true });
    const temporary = await mkdtemp(join(directory, '.take-'));
    try {
      // A complete take uses a fresh provider context. Never combine segments from partial takes.
      const takeConfig = { ...config, speaker, speechRate, style, sectionId: randomUUID() };
      for (const [index, line] of lines.entries()) {
        const audio = await synthesizeDoubao(line, takeConfig, request);
        await writeFile(join(temporary, names[index]), audio, { mode: 0o600 });
      }
      try { await rename(temporary, take); } catch (error) {
        if (!(await complete())) throw error;
      }
      return paths;
    } finally { await rm(temporary, { recursive: true, force: true }).catch(() => {}); }
  })().finally(() => inFlight.delete(take)));
  return inFlight.get(take);
}
