const catalogUrl = 'https://docs.volcengine.com/docs/doubao-voice/tone-list-3?lang=zh';
const catalogLimit = 16 * 1024 * 1024;
const languages = [
  ['zh', /中文|普通话|中英/], ['yue', /粤语/], ['en', /英语|英文|中英|美式|英式/], ['ja', /日文|日语/], ['ko', /韩语|韩文/],
  ['id', /印尼/], ['ms', /马来/], ['es', /西班牙|西语/], ['pt', /葡萄牙|葡语/], ['th', /泰语/], ['fr', /法语/], ['de', /德语/],
  ['it', /意大利/], ['vi', /越南/], ['tl', /菲律宾/], ['ar', /阿拉伯/], ['ru', /俄语|俄罗斯/], ['hi', /印地|印度语/],
  ['nl', /荷兰/], ['pl', /波兰/], ['tr', /土耳其/], ['cs', /捷克/], ['da', /丹麦/], ['sv', /瑞典/], ['no', /挪威/],
  ['fi', /芬兰/], ['el', /希腊/], ['hu', /匈牙利/], ['ro', /罗马尼亚/], ['uk', /乌克兰/], ['he', /希伯来/]
];

const starterVoices = [
  ['zh_female_xiaohe_uranus_bigtts', '小何 2.0', 'zh', '通用场景'],
  ['zh_male_m191_uranus_bigtts', '云舟 2.0', 'zh', '通用场景'],
  ['zh_female_vv_uranus_bigtts', 'Vivi 2.0', 'zh', '通用场景'],
  ['zh_male_taocheng_uranus_bigtts', '小天 2.0', 'zh', '通用场景'],
  ['en_male_michael_kevin_uranus_bigtts', 'Michael Kevin', 'en', '教学场景'],
  ['id_female_cesna_uranus_bigtts', 'Cesna', 'id', '通用场景']
].map(([id, name, language, categories]) => ({ id, name, languages: [language], categories }));

function voiceError(message, status = 502) { return Object.assign(new Error(message), { status }); }

export function validSpeaker(value) { return typeof value === 'string' && /^[a-z\d][a-z\d_.-]{0,127}$/i.test(value); }

export function parseOfficialVoices(html) {
  // Read the official page's published Markdown instead of evaluating any script.
  const marker = 'window._ROUTER_DATA = ';
  const from = html.indexOf(marker);
  const end = html.indexOf('</script>', from);
  if (from < 0 || end < 0) throw voiceError('豆包音色目录的页面结构已变化，本地列表仍可使用。');
  let markdown;
  try {
    const { loaderData } = JSON.parse(html.slice(from + marker.length, end).trim().replace(/;$/, ''));
    markdown = Object.values(loaderData).find(item => item?.curDoc?.MDContent)?.curDoc.MDContent;
  } catch { throw voiceError('无法读取豆包音色目录，本地列表仍可使用。'); }
  if (typeof markdown !== 'string') throw voiceError('豆包页面未返回公开音色列表。');
  const voices = new Map();
  let model2 = false;
  for (const line of markdown.split('\n')) {
    if (/^#{1,2}\s/.test(line)) model2 = /语音合成模型\s*2\.0/.test(line);
    if (!model2 || !line.startsWith('|')) continue;
    const [, category, title, rawId, rawLanguage] = line.split('|');
    const id = rawId?.trim();
    const name = title?.trim();
    if (!name || name.length > 80 || !validSpeaker(id) || !/_uranus_(?:bigtts|[^\s]+)$|^ICL_uranus_/i.test(id) || /(?:仅|只)支持\s*(?:端到端|S2S)/i.test(line)) continue;
    const categories = category.trim().replace(/\\-/g, '-').slice(0, 100);
    const spoken = (rawLanguage || '').split(/<br\s*\/?\s*>|方言[：:]/i)[0];
    const supported = languages.filter(([, match]) => match.test(spoken)).map(([locale]) => locale);
    const fromId = id.match(/^(?:ICL_uranus_)?([a-z]{2})_/i)?.[1];
    if (fromId && !supported.includes(fromId)) supported.push(fromId);
    if (!supported.length) continue;
    voices.set(id, { id, name, categories, languages: supported });
    if (voices.size > 1200) throw voiceError('豆包音色目录超出当前同步范围。');
  }
  if (voices.size < 4 || !voices.has('zh_female_vv_uranus_bigtts')) throw voiceError('本次未读取到完整的 2.0 音色目录，已保留本地列表。');
  return [...voices.values()];
}

function narrationLanguage(text) {
  if (/\p{Script=Hiragana}|\p{Script=Katakana}/u.test(text)) return 'ja';
  if (/\p{Script=Hangul}/u.test(text)) return 'ko';
  if ((text.match(/\p{Script=Han}/gu)?.length ?? 0) >= 3) return 'zh';
  for (const [locale, pattern] of [['ru', /\p{Script=Cyrillic}/u], ['ar', /\p{Script=Arabic}/u], ['th', /\p{Script=Thai}/u], ['hi', /\p{Script=Devanagari}/u], ['he', /\p{Script=Hebrew}/u]]) {
    if (pattern.test(text)) return locale;
  }
  if (/\b(pilih|untuk|setelah|lihat|dan|jadwal)\b/iu.test(text)) return 'id';
  if (/\b(para|elige|cuenta|vídeo|publicación)\b/iu.test(text)) return 'es';
  if (/\b(pour|choisir|avec|compte|ensuite)\b/iu.test(text)) return 'fr';
  if (/\b(und|wählen|danach|konto)\b/iu.test(text)) return 'de';
  return /[a-z]/i.test(text) ? 'en' : 'zh';
}

export function rankRecordingVoices(voices, project = {}, context = {}, preferred = '') {
  const language = narrationLanguage(context.text || '');
  const purpose = `${context.title || ''} ${context.goal || ''}`;
  const product = `${project.brand || ''} ${project.facts || ''}`;
  const teaching = /教程|教学|操作|设置|演示|核对|tutorial|how[- ]to|walkthrough/i.test(purpose);
  const promotion = /推广|广告|卖点|种草|campaign|promo|advertis/i.test(purpose);
  const professional = /专业|清晰|简洁|工作台|软件|平台|professional|software|technical/i.test(product);
  const type = teaching ? /教学|教育|有声阅读|旁白/i : promotion ? /视频配音|通用/i : /通用|视频配音/i;
  const family = language === 'zh' ? ['zh_female_xiaohe_uranus_bigtts', 'zh_male_m191_uranus_bigtts', 'zh_male_taocheng_uranus_bigtts', 'zh_female_vv_uranus_bigtts'] : [];
  if (promotion && !teaching) family.reverse();
  const candidates = voices.filter(item => item.languages.includes(language));
  const recommended = candidates.map(item => {
    const fit = type.test(item.categories);
    const index = family.indexOf(item.id);
    const saved = item.id === preferred;
    const general = /通用|旁白/.test(item.categories);
    const score = (fit ? 20 : 0) + (saved ? 27 : 0) + (item.verified ? 12 : 0) + (index >= 0 ? 30 - index * 3 : 0) +
      (professional && general ? 12 : 0) - (/角色扮演|趣味/.test(item.categories) ? 18 : 0) - (/^ICL_/i.test(item.id) ? 10 : 0);
    const reason = saved ? '本项目上次选用，适合延续系列配音。' : teaching ?
      (professional ? '适合产品功能讲解，优先选清晰、稳定的旁白。' : '适合步骤讲解，便于区分操作指令和停顿。') : promotion ?
        '适合短视频推广，可用更鲜明的语气突出产品卖点。' : '支持旁白语种，适合常规产品说明。';
    return { id: item.id, reason, score };
  }).sort((a, b) => b.score - a.score).slice(0, 3).map(({ id, reason }) => ({ id, reason }));
  return { language, recommended };
}

async function importPublicCatalog() {
  const response = await fetch(catalogUrl, { signal: AbortSignal.timeout(20_000), redirect: 'error' });
  if (!response.ok || !response.body) throw voiceError('无法访问豆包公开音色目录。');
  const decoder = new TextDecoder();
  const marker = 'window._ROUTER_DATA = ';
  let html = '', from = -1, searchFrom = 0;
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.length;
    if (bytes > catalogLimit) throw voiceError('豆包公开音色页面超过同步读取上限，已保留本地列表。可稍后重试或手动填写音色 ID。');
    const previousLength = html.length;
    html += decoder.decode(chunk, { stream: true });
    if (from < 0) from = html.indexOf(marker, Math.max(0, previousLength - marker.length));
    if (from >= 0 && html.indexOf('</script>', Math.max(from + marker.length, searchFrom)) >= 0) break;
    searchFrom = Math.max(0, html.length - '</script>'.length);
  }
  return parseOfficialVoices(html + decoder.decode());
}

export function createVoiceCatalog(db, { download = importPublicCatalog, clock = Date.now } = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS recording_voice_catalog (id INTEGER PRIMARY KEY, voices TEXT NOT NULL, synced INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS recording_voice_verified (scope TEXT NOT NULL, voice TEXT NOT NULL, verified INTEGER NOT NULL, PRIMARY KEY (scope,voice));
    CREATE TABLE IF NOT EXISTS recording_voice_preference (project TEXT PRIMARY KEY, voice TEXT NOT NULL);`);
  const snapshot = db.prepare('SELECT voices,synced FROM recording_voice_catalog WHERE id=1');
  const verified = db.prepare('SELECT voice FROM recording_voice_verified WHERE scope=?');
  let refreshing;
  function view(scope) {
    const row = snapshot.get();
    const items = row ? JSON.parse(row.voices) : starterVoices;
    const known = new Set(scope ? verified.all(scope).map(item => item.voice) : []);
    return { source: row ? 'public' : 'starter', synced: row?.synced ?? null, total: items.length, verified: known.size,
      voices: items.map(item => ({ ...item, verified: known.has(item.id) })) };
  }
  async function sync() {
    if (!refreshing) refreshing = (async () => {
      let items;
      try { items = await download(); }
      catch (error) { if (error.status) throw error; throw voiceError('同步音色失败，请检查网络后重试。本地列表仍可使用。'); }
      db.prepare('INSERT OR REPLACE INTO recording_voice_catalog(id,voices,synced) VALUES(1,?,?)').run(JSON.stringify(items), clock());
    })().finally(() => { refreshing = undefined; });
    await refreshing;
  }
  function verify(scope, speaker) {
    if (scope && validSpeaker(speaker)) db.prepare('INSERT OR REPLACE INTO recording_voice_verified VALUES(?,?,?)').run(scope, speaker, clock());
  }
  function remember(project, speaker) {
    if (validSpeaker(speaker)) db.prepare('INSERT OR REPLACE INTO recording_voice_preference VALUES(?,?)').run(project, speaker);
  }
  function recommend(scope, project, draft) {
    const { voices } = view(scope);
    const previous = db.prepare('SELECT voice FROM recording_voice_preference WHERE project=?').get(project.id)?.voice;
    return rankRecordingVoices(voices, project, draft, previous);
  }
  return { view, sync, verify, remember, recommend };
}
