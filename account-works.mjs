export const workSources = ['all', 'workspace', 'other'];
export const workOrders = ['newest', 'views', 'oldest'];
const pageSize = 20;
const linkableStatuses = new Set(['completed', 'queued_upstream', 'submitting', 'publishing', 'unknown']);

function publishedTime(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function syncedRow(work, publication) {
  const publishTime = publishedTime(work.publishTime);
  return {
    ...work,
    key: publication ? `publication:${publication.id}` : `synced:${work.id}`,
    source: publication ? 'workspace' : 'other',
    publicationId: publication?.id,
    publishTime,
    completedAt: publication?.status === 'completed' ? publishedTime(publication.updated) : null,
    title: work.title || publication?.title,
    description: work.description ?? publication?.description,
    videoUrl: work.videoUrl || publication?.videoUrl,
    thumbnailUrl: work.thumbnailUrl || publication?.coverUrl,
    ai: work.ai ?? publication?.ai,
    metrics: work.metrics || {}
  };
}

function localRow(publication) {
  return {
    id: publication.id, key: `publication:${publication.id}`, publicationId: publication.id, source: 'workspace',
    accountId: publication.accountId, title: publication.title, description: publication.description,
    videoUrl: publication.videoUrl, thumbnailUrl: publication.coverUrl, ai: publication.ai, metrics: {},
    publishTime: null, completedAt: publishedTime(publication.updated)
  };
}

function appendByKey(index, key, value) {
  if (!key) return;
  if (!index.has(key)) index.set(key, []);
  index.get(key).push(value);
}

function mergeRows(synced, publications) {
  const byRemoteId = new Map(), byLocalId = new Map(), byClientId = new Map();
  for (const publication of publications) {
    if (!linkableStatuses.has(publication.status)) continue;
    byLocalId.set(publication.id, publication);
    appendByKey(byRemoteId, publication.sourceTaskId, publication);
  }
  for (const work of synced) appendByKey(byClientId, work.clientTaskId, work);
  const claimed = new Set();
  const matches = new Map();
  // Associate authoritative remote IDs before considering a client ID from the works API.
  for (const work of synced) {
    const candidates = (byRemoteId.get(work.id) || []).filter(item => !item.linkOnly ||
      item.id === work.clientTaskId && byClientId.get(work.clientTaskId).length === 1);
    const match = candidates.length === 1 ? candidates[0] : candidates.find(item => item.id === work.clientTaskId);
    if (!match || claimed.has(match.id)) continue;
    matches.set(work.id, match);
    claimed.add(match.id);
  }
  for (const work of synced) {
    if (matches.has(work.id) || byClientId.get(work.clientTaskId)?.length !== 1) continue;
    const match = byLocalId.get(work.clientTaskId);
    if (!match || match.sourceTaskId || claimed.has(match.id)) continue;
    matches.set(work.id, match);
    claimed.add(match.id);
  }
  return [
    ...synced.map(work => syncedRow(work, matches.get(work.id))),
    ...publications.filter(item => item.status === 'completed' && !item.linkOnly && !claimed.has(item.id)).map(localRow)
  ];
}

function viewCount(value) {
  if (typeof value === 'string' && /^\d{1,20}$/u.test(value)) return BigInt(value);
  return Number.isSafeInteger(value) && value >= 0 ? BigInt(value) : null;
}

function compareNullable(a, b, ascending = false) {
  if (a === b) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return (a < b ? -1 : 1) * (ascending ? 1 : -1);
}

// Both inputs are scoped to the account and connection by the caller.
export function accountWorksPage({ synced, publications = [], sync, pageNo, source = 'all', order = 'newest' }) {
  const rows = mergeRows(synced, publications).filter(row => source === 'all' || row.source === source);
  const sortable = rows.map(row => ({
    row, time: row.publishTime ?? row.completedAt,
    views: order === 'views' ? viewCount(row.metrics.views) : null
  }));
  sortable.sort((a, b) => compareNullable(a.views, b.views) ||
    compareNullable(a.time, b.time, order === 'oldest') || a.row.key.localeCompare(b.row.key));
  const start = (pageNo - 1) * pageSize;
  const updated = publications.reduce((latest, item) => Math.max(latest, item.updated || 0), 0);
  return {
    list: sortable.slice(start, start + pageSize).map(({ row }) => row),
    total: rows.length, hasMore: start + pageSize < rows.length,
    revision: `${sync?.syncedAt ?? 0}:${synced.length}:${publications.length}:${updated}`,
    ...(sync ? { sync } : {})
  };
}
