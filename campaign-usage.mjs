import { randomUUID } from 'node:crypto';

export function createCampaignUsage(db,{now=Date.now,rates=()=>({})}={}){
  db.exec('CREATE TABLE IF NOT EXISTS campaign_usage_event (id TEXT PRIMARY KEY,workspace_id TEXT NOT NULL DEFAULT \'default\',mode TEXT NOT NULL,campaign_id TEXT,project_id TEXT,period INTEGER,production_id TEXT,run_id TEXT,kind TEXT NOT NULL,at INTEGER NOT NULL,detail TEXT NOT NULL)');
  db.exec('CREATE INDEX IF NOT EXISTS campaign_usage_scope ON campaign_usage_event(mode,campaign_id,at); CREATE INDEX IF NOT EXISTS campaign_usage_production ON campaign_usage_event(mode,production_id,at)');
  const insert=db.prepare('INSERT OR IGNORE INTO campaign_usage_event(id,mode,campaign_id,project_id,period,production_id,run_id,kind,at,detail) VALUES (?,?,?,?,?,?,?,?,?,?)');
  function publicationContext(mode,id){
    const row=db.prepare('SELECT id,spec FROM automation_run WHERE mode=? AND publication_id=?').get(mode,id);
    if(!row)return {};
    return {...JSON.parse(row.spec).content,runId:row.id};
  }
  function publicationResult(mode,id,status){
    const context=publicationContext(mode,id);
    if(context.campaignId)record(mode,'publishResult',context,{status},'result:'+id+':'+status);
  }
  function record(mode,kind,context={},detail={},key=randomUUID()){
    const data={...detail};
    const id=context.production?.id||context.productionId||null;
    const linked=id&&!context.campaignId?db.prepare("SELECT json_extract(spec,'$.content') AS content FROM automation_run WHERE mode=? AND generation_id=? AND json_type(spec,'$.content.campaignId') IS NOT NULL ORDER BY rowid LIMIT 1").get(mode,id):null;
    const content=linked?JSON.parse(linked.content):context;
    if(mode==='live'&&!Number.isFinite(data.amount)){
      const cost=rates()?.[kind];
      const units=cost&&data[cost.unit];
      if(cost&&['seconds','characters','billedWords','inputTokens','outputTokens','credits'].includes(cost.unit)&&Number.isFinite(units)&&
        Number.isFinite(cost.perUnit)&&cost.perUnit>=0&&/^[A-Z]{3}$/u.test(cost.currency)){
        Object.assign(data,{amount:units*cost.perUnit,currency:cost.currency,estimated:true,rate:cost.perUnit,unit:cost.unit});
      }
    }
    insert.run(key,mode,content.campaignId||null,content.project?.id||context.projectId||null,content.day||null,id,context.runId||null,kind,now(),JSON.stringify(data));
  }
  function summary(mode,campaignId,projectId){
    const raw=db.prepare('SELECT kind,period,detail,at,production_id,run_id FROM campaign_usage_event WHERE workspace_id=\'default\' AND mode=? AND (? IS NULL OR campaign_id=?) AND (? IS NULL OR project_id=?) ORDER BY at DESC,id DESC')
      .all(mode,campaignId??null,campaignId??null,projectId??null,projectId??null);
    const totals={}, periods={};
    const rows=raw.slice(0,100).map(row=>({...JSON.parse(row.detail),kind:row.kind,period:row.period,at:row.at,productionId:row.production_id,runId:row.run_id}));
    for(const row of raw){
      const data=JSON.parse(row.detail),phase=row.period??0;
      const grouped=periods[phase]??={};
      for(const total of [totals,grouped]){
        const item=total[row.kind]??={count:0,seconds:0,inputTokens:0,outputTokens:0,characters:0,billedWords:0,credits:0,editingMinutes:0,amounts:{},estimates:{}};
        item.count++;
        for(const key of ['seconds','inputTokens','outputTokens','characters','billedWords','credits','editingMinutes'])if(Number.isFinite(data[key]))item[key]+=data[key];
        if(Number.isFinite(data.amount)&&typeof data.currency==='string'){
          const amounts=data.estimated?item.estimates:item.amounts;
          amounts[data.currency]=(amounts[data.currency]||0)+data.amount;
        }
      }
    }
    return {totals,periods,rows};
  }
  return {record,summary,publicationResult};
}
