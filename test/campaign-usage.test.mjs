import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {createCampaignUsage} from '../campaign-usage.mjs';
import {distributionFields,platformCopy,platformFit} from '../campaign-production.mjs';

test('usage retains provider counts, groups events per period and keeps estimates separate',t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const usage=createCampaignUsage(db,{rates:()=>({voiceSynthesis:{unit:'billedWords',perUnit:.01,currency:'CNY'}})});
  const ctx={campaignId:'campaign',day:2,project:{id:'project'},production:{id:'group'}};
  usage.record('live','voiceSynthesis',ctx,{characters:14,billedWords:12});
  usage.record('live','distribution',ctx,{},'dispatch:1');
  usage.record('live','distribution',ctx,{},'dispatch:1');
  usage.record('live','qualityReview',ctx,{amount:.4,currency:'CNY'});
  usage.record('mock','voiceSynthesis',ctx,{characters:14,billedWords:12});
  const {totals,periods}=usage.summary('live','campaign');
  assert.equal(periods[2].voiceSynthesis.billedWords,12);
  assert.equal(totals.voiceSynthesis.estimates.CNY,.12);
  assert.equal(totals.distribution.count,1);
  assert.equal(totals.qualityReview.amounts.CNY,.4);
  assert.equal(usage.summary('mock','campaign').totals.voiceSynthesis.estimates.CNY,undefined);
});

test('caption preparation uses supported platform fields and applies media guidance independently',()=>{
  const topics=distributionFields({topics:['#创作','创作','短视频'],coverMode:'none'}).topics;
  assert.deepEqual(platformCopy('TikTok',{title:'内容制作',description:'正文',topics}),{title:'内容制作 #创作 #短视频',description:''});
  assert.deepEqual(platformCopy('YouTube',{title:'标题',description:'正文',topics}),{title:'标题',description:'正文\n\n#创作 #短视频'});
  assert.ok(platformFit('Instagram',{format:'16:9',duration:2}).error);
  assert.ok(platformFit('Instagram',{format:'16:9',duration:15}).note);
  assert.equal(platformFit('YouTube',{format:'16:9',duration:15}).note,'');
  assert.throws(()=>distributionFields({topics:['invalid topic']}),/话题/);
});
