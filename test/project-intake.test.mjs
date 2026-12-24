import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { createProjectIntake } from '../project-intake.mjs';
import { projectUrl, publicProjectAddress } from '../project-sources.mjs';

test('AI project extraction needs grounded quotes and unresolved differences need explicit confirmation', async t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const intake=createProjectIntake(db,{
    summarize:async ({sources:[a,b]})=>({industry:'game',fields:[
      {key:'platforms',value:'Windows',evidence:[{source:a.id,quote:'Windows PC'}],
        alternatives:[{source:b.id,quote:'Android',value:'Android'}]},
      {key:'featureStatus',value:'已公开发售',evidence:[{source:a.id,quote:'不存在的发售信息'}]},
      {key:'gameplay',value:'管理飞船',evidence:[{source:b.id,quote:'管理飞船'}]}
    ]})
  });
  const draft=await intake.analyze('live',{sources:[
    {kind:'notes',notes:'支持平台是 Windows PC'},
    {kind:'notes',notes:'支持平台是 Android。核心玩法是管理飞船。'}
  ]});
  assert.equal(draft.industry,'game');
  assert.equal(draft.fields.find(item=>item.key==='platforms').status,'check');
  assert.equal(draft.fields.find(item=>item.key==='featureStatus').status,'missing');
  assert.throws(()=>intake.apply('mock',{intakeId:draft.id},null),/过期/);
  const confirmed=intake.apply('live',{intakeId:draft.id,confirmedFields:{name:'星港快递',platforms:'Android'}},null);
  const platform=confirmed.intake.fields.find(item=>item.key==='platforms');
  assert.equal(platform.status,'confirmed');
  assert.equal(platform.evidence[0].quote,'Android');
  assert.equal(confirmed.intake.fields.find(item=>item.key==='gameplay').value,'');
  confirmed.consume();
  assert.throws(()=>intake.apply('live',{intakeId:draft.id},null),/过期/);
});

test('project webpage intake permits ordinary public domains and excludes nonpublic addresses from transport',()=>{
  assert.equal(projectUrl('https://developer.biaibiai.com/docs#home').href,'https://developer.biaibiai.com/docs');
  assert.throws(()=>projectUrl('file:///tmp/example.txt'),/公开网页/);
  assert.throws(()=>projectUrl('https://localhost/help'),/公开网页/);
  for(const address of ['127.0.0.1','10.0.0.1','100.64.0.1','::ffff:127.0.0.1','fd00::1'])assert.equal(publicProjectAddress(address),false);
  assert.equal(publicProjectAddress('1.1.1.1'),true);
});
