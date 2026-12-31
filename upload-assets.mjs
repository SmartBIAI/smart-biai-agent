const sources = new Set(['conversation', 'project-document', 'project-reference', 'project-recording', 'creation-recording', 'campaign-cover', 'automation-cover', 'legacy']);
const types = new Set(['video', 'image', 'audio', 'document']);
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const typeSql = `CASE
  WHEN lower(name) LIKE '%.mp4' OR lower(name) LIKE '%.mov' THEN 'video'
  WHEN lower(name) LIKE '%.mp3' OR lower(name) LIKE '%.wav' THEN 'audio'
  WHEN lower(name) LIKE '%.jpg' OR lower(name) LIKE '%.jpeg' OR lower(name) LIKE '%.png'
    OR lower(name) LIKE '%.webp' OR lower(name) LIKE '%.avif' THEN 'image'
  ELSE 'document' END`;

export function createUploadAssets(database) {
  const columns = new Set(database.prepare('PRAGMA table_info(uploaded_file)').all().map(({ name }) => name));
  for (const [column, type] of Object.entries({ created: 'INTEGER', source: "TEXT NOT NULL DEFAULT 'legacy'", context_id: 'TEXT' })) {
    if (!columns.has(column)) database.exec(`ALTER TABLE uploaded_file ADD COLUMN ${column} ${type}`);
  }
  database.exec('CREATE INDEX IF NOT EXISTS uploaded_file_created ON uploaded_file(workspace_id,created DESC,id DESC)');
  const base = `SELECT id,name,size,created,source,context_id contextId,${typeSql} type FROM uploaded_file WHERE workspace_id='default'`;
  const file = database.prepare(base + ' AND id=?');
  const insert = database.prepare('INSERT INTO uploaded_file (id,name,size,folder,created,source,context_id) VALUES (?,?,?,?,?,?,?)');

  function add({ id, name, size, folder, headers }) {
    const candidate = headers['x-biai-upload-source'];
    const source = sources.has(candidate) ? candidate : 'legacy';
    const contextId = String(headers['x-biai-upload-context'] ?? '');
    insert.run(id, name, size, folder, Date.now(), source, uuid.test(contextId) ? contextId : null);
  }

  function list(query) {
    const requestedType = query.get('type');
    const requestedSource = query.get('source');
    const offsetValue = query.get('offset') ?? '0';
    const offset = /^\d{1,9}$/.test(offsetValue) ? Number(offsetValue) : 0;
    const keyword = (query.get('q') ?? '').trim().slice(0, 200);
    const where = [keyword ? 'instr(lower(name),lower(?))>0' : '', types.has(requestedType) ? 'type=?' : '',
      sources.has(requestedSource) ? 'source=?' : ''].filter(Boolean);
    const params = [keyword || null, types.has(requestedType) ? requestedType : null, sources.has(requestedSource) ? requestedSource : null].filter(value => value !== null);
    const rows = database.prepare(`SELECT * FROM (${base}) ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY created DESC, id DESC LIMIT 21 OFFSET ?`).all(...params, offset);
    return { items: rows.slice(0, 20), nextOffset: rows.length > 20 ? offset + 20 : null };
  }

  function detail(id, mode) {
    const item = file.get(id);
    if (!item) return null;
    const relations = [];
    const add = (kind, rows) => relations.push(...rows.map(row => ({ kind, ...row })));
    add('conversation', database.prepare(`SELECT id,title FROM conversation WHERE mode=? AND (id=? OR EXISTS (
      SELECT 1 FROM json_tree(conversation.content,'$.chat') WHERE key='id' AND value=? AND fullkey GLOB '$.chat*.files*.id'
    )) ORDER BY updated DESC LIMIT 20`).all(mode, item.source === 'conversation' ? item.contextId : null, id));
    add('project', database.prepare(`SELECT id,json_extract(spec,'$.name') title FROM content_project
      WHERE mode=? AND workspace_id='default' AND (id=? OR EXISTS (
        SELECT 1 FROM json_tree(content_project.spec) WHERE value=? AND
        (path IN ('$.fileIds','$.recordingFileIds') OR key='fileId' AND fullkey GLOB '$.intake.sources*')
      )) ORDER BY updated DESC LIMIT 20`).all(mode,
        item.source.startsWith('project-') || item.source === 'creation-recording' ? item.contextId : null, id));
    add('creation', database.prepare(`SELECT b.id,b.project_id projectId,COALESCE(json_extract(p.spec,'$.name'),b.file_name) title
      FROM recording_batch b LEFT JOIN content_project p ON p.id=b.project_id AND p.mode=b.mode
      WHERE b.mode=? AND b.workspace_id='default' AND (b.file_id=? OR EXISTS (
        SELECT 1 FROM json_each(b.source_files) WHERE json_extract(value,'$.id')=?
      )) ORDER BY b.created DESC LIMIT 20`).all(mode,id,id));
    add('campaign', database.prepare(`SELECT id,json_extract(spec,'$.name') title FROM content_campaign
      WHERE mode=? AND workspace_id='default' AND (id=? OR EXISTS (
        SELECT 1 FROM json_tree(content_campaign.spec) WHERE key IN ('coverFileId','fileId') AND value=?
      )) ORDER BY updated DESC LIMIT 20`).all(mode, item.source === 'campaign-cover' ? item.contextId : null, id));
    if (item.source === 'automation-cover' && item.contextId) {
      add('automation', database.prepare(`SELECT r.id,r.rule_id ruleId,json_extract(a.spec,'$.name') title
        FROM automation_run r JOIN automation_rule a ON a.id=r.rule_id WHERE r.mode=? AND r.id=?`).all(mode,item.contextId));
    }
    add('tasks', database.prepare(`SELECT id,title FROM publication WHERE mode=? AND workspace_id='default' AND
      (video_file_id=? OR json_extract(distribution_options,'$.coverFileId')=?) ORDER BY created DESC LIMIT 20`).all(mode,id,id));
    for (const [table, kind] of [['generation','videos'],['image_generation','images']]) {
      add(kind, database.prepare(`SELECT id,substr(json_extract(parameters,'$.prompt'),1,90) title FROM ${table}
        WHERE mode=? AND (json_extract(parameters,'$.maskFileId')=? OR
        EXISTS (SELECT 1 FROM json_each(parameters,'$.fileIds') WHERE value=?)) ORDER BY created DESC LIMIT 20`).all(mode,id,id));
    }
    return { ...item, relations };
  }

  return { add, list, detail };
}
