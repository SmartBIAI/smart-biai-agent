import { randomUUID } from 'node:crypto';
import { distinctTopics, publicationTopics } from './web/publication-copy.js';
export { platformCopy } from './web/publication-copy.js';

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

const dateOffset = (date,offset) => new Date(Date.parse(date+'T00:00Z')+offset*86400000).toISOString().slice(0,10);

export function campaignSchedule(spec,accounts,wallTime) {
  const issues=[],schedule=[];
  if(!spec.count||!accounts.length||!['daily','weekly'].includes(spec.frequency)||!/^([01]\d|2[0-3]):[0-5]\d$/u.test(spec.publishAt||''))return {issues,schedule};
  try{if(wallTime(spec.startsAt,spec.zone)===null)return {issues,schedule};}catch{return {issues,schedule};}
  const firstDay=spec.startsAt.slice(0,10),clock=spec.startsAt.slice(11);
  for(let index=0;index<spec.count;index++){
    const day=dateOffset(firstDay,index*(spec.frequency==='weekly'?7:1));
    const startsAt=day+'T'+clock;
    if(wallTime(startsAt,spec.zone)===null)issues.push(`第 ${index+1} 期制作时间 ${startsAt.replace('T',' ')} 处于时区切换，请调整。`);
    const releases=accounts.map(({id,name})=>{
      const publishAt=spec.publishTimes?.[id]||spec.publishAt;
      const publishLocal=dateOffset(day,Number(publishAt<clock))+'T'+publishAt;
      const valid=publishAt!==clock&&wallTime(publishLocal,spec.zone)!==null;
      if(!valid)issues.push(`第 ${index+1} 期「${name}」的发布时间 ${publishLocal.replace('T',' ')}${publishAt===clock?'与制作时间相同':'处于时区切换'}，请调整。`);
      return {accountId:id,publishAt,publishLocal,valid};
    });
    schedule.push({startsAt,releases});
  }
  return {issues,schedule};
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
  const topics=publicationTopics(input.topics??[]);
  const cover=input.coverMode??'inherit';
  if(!['inherit','none','custom'].includes(cover)||cover==='custom'&&!uuid(input.coverFileId))fail('请选择有效的封面。',400);
  return {topics,coverMode:cover,...(cover==='custom'?{coverFileId:input.coverFileId}:{})};
}

export function campaignTopics(settings, accountTopics = [], periodTopics = []) {
  if (!settings && !periodTopics.length) return null;
  const mode = settings?.mode || 'fixed';
  const fixed = mode === 'off' ? [] : publicationTopics(distinctTopics([...(settings?.fixed || []), ...accountTopics, ...periodTopics]));
  return { mode, fixed };
}

// Campaign group IDs identify one production request, independent of the number of destinations.
export function productionIds(groups) {
  return groups.map(period => period.map(group => ({ ...group, id: randomUUID() })));
}

export function duplicateMedia(left, right) {
  if (left.identity && left.identity === right.identity) return true;
  const coverage = media => {
    const merged = [];
    const ranges = (media.ranges || []).map(range => ({ ...range, hash: range.sourceHash ?? media.sourceHash }));
    for (const range of ranges.sort((a, b) => (a.hash ?? '').localeCompare(b.hash ?? '') || a.start - b.start)) {
      const previous = merged.at(-1);
      if (previous && range.hash === previous.hash && range.start <= previous.end) previous.end = Math.max(previous.end, range.end);
      else merged.push({ ...range });
    }
    return merged;
  };
  const a = coverage(left), b = coverage(right);
  const duration = ranges => ranges.reduce((total, range) => total + range.end - range.start, 0);
  const overlap = a.reduce((total, x) => total + b.reduce((sum, y) =>
    sum + (x.hash && x.hash === y.hash ? Math.max(0, Math.min(x.end, y.end) - Math.max(x.start, y.start)) : 0), 0), 0);
  return overlap > 0 && overlap / Math.max(duration(a), duration(b)) >= 0.8;
}
