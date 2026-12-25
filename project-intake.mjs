import { createHash, randomUUID } from 'node:crypto';
import { readProjectDocument, readProjectPage } from './project-sources.mjs';

const field = (key, label, core, example, max = 1000) => ({ key, label, core, example, max });
const shared = [
  field('name', '项目名称', true, '填写产品、服务或游戏名称', 80),
  field('facts', '产品或服务介绍', true, '说明它解决的问题和实际能力', 8000),
  field('audience', '目标用户', true, '负责内容发布的海外社媒运营团队', 1200),
  field('sellingPoints', '关键卖点', false, '多个账号可以共用同一版跨平台成片', 4000),
  field('cta', '访问或转化入口', false, '填写官网、试用页、商品详情页或预约入口', 500),
  field('constraints', '限制与对外表述', false, '列出适用范围、地区限制和宣传边界', 2000)
];
export const projectTemplates = [
  { id: 'software', label: '软件 / SaaS', name: 'BIAI Agent', facts: '整理项目资料、制作内容，并按社媒账号安排发布。', audience: '海外社媒运营人员和软件推广团队', fields: [
    field('featureStatus', '已上线功能', true, '已上线项目管理、素材成片和推广排期', 1000),
    field('workflow', '典型操作流程', false, '上传工作台录屏 → 确认成片草稿 → 制作视频'),
    field('productVersion', '产品版本', false, '工作台 1.0', 80),
    field('pricing', '价格或订阅套餐', false, '填写已公开的价格、币种、周期和权益')
  ] },
  { id: 'commerce', label: '电商商品', name: '便携折叠水杯', facts: '通勤和轻量出行用的可折叠水杯。', audience: '通勤、旅行和轻量出行的用户', fields: [
    field('specifications', '规格与适用范围', true, '容量 500 mL；适用于常温饮水'),
    field('usage', '使用和养护方法', false, '展开后装水；清洗晾干后再折叠收纳'),
    field('pricing', '价格或商品选项', false, '填写已公开的售价、币种和商品规格')
  ] },
  { id: 'service', label: '专业服务', name: '多语言网站质检', facts: '检查网站界面与译文，交付可复核的问题清单。', audience: '准备发布多语言网站的产品团队', fields: [
    field('deliverables', '服务范围和交付物', true, '检查指定页面，按语言和严重程度交付问题表'),
    field('timeline', '服务周期', false, '收到完整资料后五个工作日'),
    field('caseStudies', '可公开案例', false, '填写已获准对外使用的案例或成果')
  ] },
  { id: 'game', label: '游戏', name: '星港快递', facts: '玩家驾驶飞船在不同星港间运送货物并升级装备。', audience: '喜欢轻度模拟经营的玩家', fields: [
    field('gameplay', '核心玩法', true, '完成运单、管理燃料并升级飞船'),
    field('platforms', '支持平台', true, 'Windows PC'),
    field('featureStatus', '上线状态', true, '已开放预约', 1000),
    field('ageRating', '适龄信息', false, '填写已公布的适龄提示或内容分级')
  ] }
].map(template => ({
  id: template.id, label: template.label,
  fields: [...shared.map(item => Object.hasOwn(template, item.key) ? { ...item, example: template[item.key] } : item), ...template.fields]
}));

const industries = new Map(projectTemplates.map(template => [template.id, template]));
const coreFields = new Set(['name','facts','audience','sellingPoints','cta','constraints','featureStatus','productVersion']);
const lifetime = 2 * 60 * 60 * 1000;
const uuid = value => typeof value === 'string' && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/iu.test(value);
const tidy = value => String(value ?? '').replace(/\s+/gu, ' ').trim();
const fail = (status, message) => { throw Object.assign(Error(message), { status }); };

function localSummary(sources, industry) {
  const lines = sources.flatMap(source => source.text.split(/\r?\n/).map(line => ({
    line: line.replace(/^#+\s*|^[-*]\s*/gu, '').trim(), source: source.id
  })));
  const candidates = projectTemplates.map(template => ({
    template,
    fields: template.fields.flatMap(item => {
      const matches = lines.flatMap(({line,source}) => {
        const split = line.search(/[:：]/u);
        const value = line.slice(split+1).trim();
        return split > 0 && line.slice(0, split).trim() === item.label && value
          ? [{value,source,quote:value.slice(0,240)}] : [];
      });
      return matches.length ? [{key:item.key,value:matches[0].value,evidence:matches.slice(0,4),
        alternatives:matches.filter(match=>tidy(match.value)!==tidy(matches[0].value)).slice(0,3)}] : [];
    })
  }));
  const selected = industry ? candidates.find(item=>item.template.id===industry) :
    candidates.sort((a,b)=>b.fields.length-a.fields.length)[0];
  const header = sources.map(source=>({source,headline:source.title||source.text.match(/^\s*#{1,6}\s+(.+)$/mu)?.[1]?.trim()})).find(item=>item.headline);
  if (!selected.fields.some(item=>item.key==='name') && header) {
    selected.fields.push({key:'name',value:header.headline,evidence:[{source:header.source.id,quote:header.headline}]});
  }
  const inferred=selected.fields.some(item=>!shared.some(common=>common.key===item.key));
  return {industry:industry||(inferred?selected.template.id:''),fields:selected.fields};
}

function normalizeFields(template, parsed, sources) {
  const text = new Map(sources.map(source=>[source.id,tidy(source.text)]));
  const names=new Map(sources.map(source=>[source.id,source.title||source.name]));
  const grounded = evidence => {
    if(!Array.isArray(evidence))return [];
    return evidence.slice(0,5).flatMap(item=>{
      const quote=tidy(item?.quote);
      return quote.length>=2&&quote.length<=280&&text.get(item?.source)?.includes(quote) ? [{source:item.source,sourceName:names.get(item.source),quote}] : [];
    });
  };
  const rows=Array.isArray(parsed.fields)?parsed.fields:[];
  return (template?.fields ?? shared).map(item=>{
    const match=rows.find(row=>row?.key===item.key);
    const evidence=grounded(match?.evidence);
    const value=typeof match?.value==='string'&&evidence.length?match.value.trim().slice(0,item.max):'';
    const alternatives=(Array.isArray(match?.alternatives)?match.alternatives:[]).slice(0,4).flatMap(option=>{
      const [reference]=grounded([option]);
      return reference&&typeof option.value==='string'&&tidy(option.value)&&tidy(option.value)!==tidy(value)
        ? [{...reference,value:option.value.trim().slice(0,item.max)}] : [];
    });
    return {...item,value,evidence,status:alternatives.length?'check':value?'found':'missing',alternatives};
  });
}

export function createProjectIntake(db,{file,project,summarize,page=readProjectPage,document=readProjectDocument,now=Date.now}) {
  db.exec('CREATE TABLE IF NOT EXISTS project_intake_draft(id TEXT PRIMARY KEY,mode TEXT NOT NULL,project_id TEXT,revision INTEGER,data TEXT NOT NULL,expires INTEGER NOT NULL)');
  let active = 0;
  const draft = db.prepare('SELECT * FROM project_intake_draft WHERE id=? AND mode=? AND expires>?');
  async function collect(source) {
    const id = 'source-'+createHash('sha256').update(JSON.stringify(source)).digest('hex').slice(0,16);
    const fallback={id,...source,name:source.url||'上传文档'};
    try {
      if(source.kind==='notes')return {...fallback,name:'粘贴文字',text:source.notes};
      if(source.kind==='document'){
        const uploaded=await file(source.fileId);
        fallback.name=uploaded.name;
        return {...fallback,...await document(uploaded)};
      }
      return {...fallback,...await page(source.url)};
    }catch(error){
      return {...fallback,error:error.status?error.message:'暂时无法读取资料。可重新尝试或粘贴正文。'};
    }
  }
  async function analyze(mode,body) {
    if(active>=2)fail(429,'正在整理其他项目资料，请稍后重试。');
    const industry=body.industry||'';
    if(industry&&!industries.has(industry))fail(400,'请选择一个行业模板。');
    const current=body.id?project(mode,body.id):null;
    if(current&&current.revision!==body.revision)fail(409,'项目资料已有更新，请刷新后再整理。');
    if(!Array.isArray(body.sources)||!body.sources.length||body.sources.length>12)fail(400,'请提供 1～12 份资料。');
    const sources=body.sources.map(source=>{
      if(source?.kind==='notes'&&typeof source.notes==='string'&&source.notes.trim()&&source.notes.length<=12000)return {kind:'notes',notes:source.notes.trim()};
      if(source?.kind==='document'&&uuid(source.fileId))return {kind:'document',fileId:source.fileId};
      if(source?.kind==='url'&&typeof source.url==='string'&&source.url.trim()&&source.url.length<=2048)return {kind:'url',url:source.url.trim()};
      fail(400,'请检查链接、文档或粘贴的文字。');
    });
    active++;
    try {
      const collected=[];
      for(let index=0;index<sources.length;index+=3)collected.push(...await Promise.all(sources.slice(index,index+3).map(collect)));
      const allowance=Math.min(16000,Math.floor(50000/Math.max(collected.filter(source=>source.text).length,1)));
      const readable=collected.filter(source=>source.text).map(source=>({...source,text:source.text.slice(0,allowance)}));
      const warnings=[];
      let origin=mode==='mock'?'local':'ai';
      let parsed={};
      if(readable.length){
        if(mode==='mock')parsed=localSummary(readable,industry);
        else try{
          const templates=industry?[industries.get(industry)]:projectTemplates;
          parsed=await summarize({industry,templates:templates.map(({id,label,fields})=>({id,label,fields:fields.map(({key,label,core})=>({key,label,core}))})),
            sources:readable.map(({id,name,text})=>({id,name,text}))});
        }catch(error){
          origin='local';
          warnings.push(error.status===422?'请检查连接设置中的对话 AI。已保留可直接识别的内容。':'AI 暂时无法整理资料，已保留可直接识别的内容。');
          parsed=localSummary(readable,industry);
        }
      }
      const template=industries.get(industry||parsed.industry);
      const data={industry:template?.id||'',industryLabel:template?.label||'',sources:collected.map(({text,...source})=>({...source,limited:source.limited||Boolean(text?.length>allowance)})),
        fields:normalizeFields(template,parsed,readable),warnings,origin,preserveSources:body.preserveSources===true};
      const id=randomUUID();
      db.prepare('DELETE FROM project_intake_draft WHERE expires<=?').run(now());
      db.prepare('INSERT INTO project_intake_draft VALUES(?,?,?,?,?,?)').run(id,mode,current?.id??null,current?.revision??null,JSON.stringify(data),now()+lifetime);
      return {id,...data};
    } finally{active--;}
  }
  function apply(mode,body,current) {
    if(!uuid(body.intakeId))fail(400,'请先整理项目资料。');
    const row=draft.get(body.intakeId,mode,now());
    if(!row||row.project_id!==(current?.id??null)||row.revision!==(current?.revision??null))fail(409,'整理结果已过期或项目已更新，请重新整理。');
    const data=JSON.parse(row.data);
    const chosen=body.confirmedFields??{};
    if(!chosen||typeof chosen!=='object'||Array.isArray(chosen))fail(400,'请确认要保存的资料项。');
    const previous=new Map((current?.intake?.fields??[]).map(item=>[item.key,item]));
    const patch={};
    const fields=data.fields.map(item=>{
      if(!Object.hasOwn(chosen,item.key)) {
        const old=previous.get(item.key);
        if(coreFields.has(item.key)&&current?.[item.key]&&(!old||old.value!==current[item.key])){
          return {...item,value:current[item.key],status:'confirmed',evidence:[],alternatives:[]};
        }
        if(old?.status==='confirmed')return {...old,label:item.label,core:item.core};
        return {...item,value:'',status:item.status==='check'?'check':'missing',evidence:[]};
      }
      const value=chosen[item.key];
      if(typeof value!=='string'||value.length>item.max)fail(400,'请检查「'+item.label+'」的内容长度。');
      const text=value.trim();
      if(coreFields.has(item.key))patch[item.key]=text;
      const evidence=text===item.value?item.evidence:item.alternatives.filter(option=>option.value===text).map(({source,sourceName,quote})=>({source,sourceName,quote}));
      return {...item,value:text,evidence:text?evidence:[],status:text?'confirmed':'missing',alternatives:[]};
    });
    const details=fields.filter(item=>!coreFields.has(item.key)&&item.status==='confirmed').map(item=>item.label+'：'+item.value).join('\n');
    const sources=data.preserveSources?Array.from(new Map([...(current?.intake?.sources||[]),...data.sources].map(source=>[source.id,source])).values()):data.sources;
    return {patch,intake:{industry:data.industry,industryLabel:data.industryLabel,sources,fields,updated:now(),details},
      consume:()=>{if(!db.prepare('DELETE FROM project_intake_draft WHERE id=? AND mode=?').run(body.intakeId,mode).changes)fail(409,'资料已经保存，请刷新项目。');}};
  }
  return {analyze,apply};
}
