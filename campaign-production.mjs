import { randomUUID } from 'node:crypto';

export const defaultWorkspace = 'default';
const fail = (message, status = 422) => { throw Object.assign(new Error(message), { status }); };
const uuid = value => typeof value === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value);
const accountId = value => typeof value === 'string' && /^[1-9]\d{0,18}$/u.test(value);
const normal = value => String(value ?? '').normalize('NFKC').trim().toLowerCase().replace(/\s+/gu, ' ');

function field(value, max) {
  if (typeof value !== 'string' || value.length > max) fail('请检查账号定位或制作参数。', 400);
  return value.trim();
}

export function productionSpec(input) {
  if (!input || !['ai', 'recording', 'existing'].includes(input.kind) || Array.isArray(input)) fail('请选择视频制作方式。', 400);
  const format = input.format || '16:9';
  if (!['16:9','9:16'].includes(format)) fail('请选择有效的成片画幅。', 400);
  const assets = input.assets ?? [];
  if (!Array.isArray(assets) || assets.length > 20) fail('请选择有效的成片版本。', 400);
  const formats=input.formats??{};
  if(!formats||typeof formats!=='object'||Array.isArray(formats)||Object.keys(formats).length>20||
    Object.entries(formats).some(([id,value])=>!accountId(id)||!['16:9','9:16'].includes(value)))fail('请选择有效的账号画幅。',400);
  return { kind: input.kind, share: input.share === true, format,
    ...(Object.keys(formats).length?{formats}:{}),
    ...(input.fileId && uuid(input.fileId) ? { fileId: input.fileId } : {}),
    assets: assets.map(asset => {
      if (asset === null) return null;
      if (!uuid(asset?.batchId) || !Number.isSafeInteger(asset.revision) || asset.revision < 1 ||
          !(uuid(asset.purpose) || ['introduction','tutorial','review'].includes(asset.purpose))) fail('请选择有效的成片版本。', 400);
      const ids=asset.accountIds;
      if(ids!==undefined&&(!Array.isArray(ids)||!ids.length||ids.length>20||ids.some(id=>!accountId(id))))fail('成片的目标账号有误。',400);
      return { batchId: asset.batchId, purpose: asset.purpose, revision: asset.revision,...(ids?{accountIds:[...new Set(ids)].sort()}:{} ) };
    }) };
}

export function campaignGroups(accounts, share, language, formatFor = () => '') {
  const groups = [];
  for (const account of accounts) {
    const profile = account.positioning;
    const spoken = language === 'auto' ? profile?.language : language;
    const match = share && account.platform && profile?.focus && profile.audience && (profile.market || account.country) && spoken
      ? [profile.market || account.country, profile.focus, profile.audience, spoken, account.campaignGuidance, formatFor(account)].map(normal).join('\0') : null;
    const compatible = match && groups.find(group => group.match === match && group.accounts.every(other => other.platform !== account.platform));
    if (compatible) compatible.accounts.push(account);
    else groups.push({ match, language: spoken || 'auto', accounts: [account] });
  }
  return groups.map(({ accounts, language }) => ({ accounts, language }));
}

export function accountPositioning(db, scope) {
  db.exec(`CREATE TABLE IF NOT EXISTS account_positioning (
    workspace_id TEXT NOT NULL, scope TEXT NOT NULL, account_id TEXT NOT NULL, profile TEXT NOT NULL, revision INTEGER NOT NULL,
    PRIMARY KEY(workspace_id,scope,account_id)
  )`);
  const get = db.prepare('SELECT profile,revision FROM account_positioning WHERE workspace_id=? AND scope=? AND account_id=?');
  return {
    get(mode, id) {
      const row = get.get(defaultWorkspace, scope(mode), id);
      return row ? { ...JSON.parse(row.profile), revision: row.revision } : { revision: 0 };
    },
    save(mode, id, body) {
      if (!accountId(id) || !Number.isSafeInteger(body.revision) || body.revision < 0) fail('请选择账号并刷新定位资料。', 400);
      const key = scope(mode);
      const profile = Object.fromEntries(Object.entries({ focus: 180, audience: 180, market: 80, language: 24, guidance: 500 })
        .map(([name, max]) => [name, field(body[name] ?? '', max)]));
      if (profile.language && !/^[a-z]{2,3}(?:-[\da-z]{2,8})*$/iu.test(profile.language)) fail('请输入语言代码，例如 zh-CN 或 en。', 400);
      const saved = body.revision === 0
        ? db.prepare('INSERT OR IGNORE INTO account_positioning VALUES(?,?,?,?,1)').run(defaultWorkspace, key, id, JSON.stringify(profile))
        : db.prepare('UPDATE account_positioning SET profile=?,revision=revision+1 WHERE workspace_id=? AND scope=? AND account_id=? AND revision=?')
          .run(JSON.stringify(profile), defaultWorkspace, key, id, body.revision);
      if (!saved.changes) fail('账号定位已有更新，请刷新后重试。', 409);
      return { ...profile, revision: body.revision + 1 };
    }
  };
}

export function plannedProductions(spec, accounts) {
  if (!spec.production) return [];
  return spec.entries.map(entry => {
    const config = { ...spec.production, ...entry.production };
    const formatFor=account=>config.formats?.[account.id]||config.format;
    const groups = campaignGroups(accounts, spec.production.share, spec.language, formatFor);
    return groups.map((group,index)=>{
      const key=group.accounts.map(account=>account.id).sort().join(',');
      const asset=config.assets.find(item=>item?.accountIds?.join(',')===key)||
        (config.assets[index]?.accountIds?undefined:config.assets[index]);
      return {...group,kind:config.kind,format:formatFor(group.accounts[0]),fileId:config.fileId,asset};
    });
  });
}

export function platformFit(platform,{format,duration}){
  const limits={TikTok:[0,600],Instagram:[3,900]};
  const bounds=limits[platform];
  const n=Number(duration);
  const error=bounds&&n>0&&(n+.02<bounds[0]||n>bounds[1]+.02)
    ? platform+' 视频时长须在 '+bounds[0]+'–'+bounds[1]+' 秒范围内，请更换成片。':'';
  const note=['TikTok','Instagram'].includes(platform)&&format==='16:9'?platform+' 建议使用 9:16 竖屏，可为这个账号单独选择画幅。':'';
  return {error,note};
}

export function distributionFields(input) {
  const values=input.topics??[];
  if(!Array.isArray(values)||values.length>5||values.some(topic=>typeof topic!=='string'||!/^[#＃]?[\p{L}\p{N}\p{M}_]{1,35}$/u.test(topic.trim())))
    fail('请输入最多 5 个话题，每个话题最多 35 字，使用文字、数字或下划线。',400);
  const cover=input.coverMode??'inherit';
  if(!['inherit','none','custom'].includes(cover)||cover==='custom'&&!uuid(input.coverFileId))fail('请选择有效的封面。',400);
  return {topics:[...new Set(values.map(topic=>topic.trim().replace(/^[#＃]/u,'')))],coverMode:cover,...(cover==='custom'?{coverFileId:input.coverFileId}:{})};
}

export function platformCopy(platform,{title,description,topics=[]}) {
  const tags=topics.map(topic=>'#'+topic).filter(tag=>!title.includes(tag)&&!(platform==='YouTube'&&description.includes(tag))).join(' ');
  const youtube=platform==='YouTube';
  const copy=youtube?description:title;
  const joined=[copy,tags].filter(Boolean).join(youtube?'\n\n':' ');
  if(joined.length>(youtube?1000:100))fail('文案和话题合计超过'+(youtube?' 1000':' 100')+' 字，请缩短后再试。',400);
  return youtube?{title,description:joined}:{title:joined,description:''};
}

// Campaign group IDs identify one production request, independent of the number of destinations.
export function productionIds(groups) {
  return groups.map(period => period.map(group => ({ ...group, id: randomUUID() })));
}

export function duplicateMedia(left, right) {
  if (left.identity && left.identity === right.identity) return true;
  if (!left.sourceHash || left.sourceHash !== right.sourceHash) return false;
  const coverage = media => {
    const merged = [];
    for (const range of [...media.ranges].sort((a, b) => a.start - b.start)) {
      const previous = merged.at(-1);
      if (previous && range.start <= previous.end) previous.end = Math.max(previous.end, range.end);
      else merged.push({ ...range });
    }
    return merged;
  };
  const a = coverage(left), b = coverage(right);
  const duration = ranges => ranges.reduce((total, range) => total + range.end - range.start, 0);
  const overlap = a.reduce((total, x) => total + b.reduce((sum, y) =>
    sum + Math.max(0, Math.min(x.end, y.end) - Math.max(x.start, y.start)), 0), 0);
  return overlap > 0 && overlap / Math.max(duration(a), duration(b)) >= 0.8;
}
