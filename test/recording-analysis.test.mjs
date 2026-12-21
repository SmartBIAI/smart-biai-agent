import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planFromEvidence, recommendRecordingDrafts, validateRecordingPlan } from '../recording-analysis.mjs';
import { recordingEditPlan } from '../recording-media.mjs';

test('recognized evidence yields editable time ranges and narration without requiring named workbench pages', () => {
  const steps = [
    { start: 2, end: 11, label: '导入电子表格' },
    { start: 14, end: 23, label: '检查预览数据' },
    { start: 25, end: 33.125, label: '下载结果' }
  ];
  const shots = steps.map(({ start, end, label }, i) => ({ step: i + 1, start: start + .25, end, text: `${label}。` }));
  const tutorial = { headline: '把表格变成可下载结果', shots };
  const invalid = { headline: '错误时间', shots: [{ ...shots[0], end: 13 }, ...shots.slice(1)] };
  const plan = validateRecordingPlan({ steps, clips: { tutorial, introduction: invalid } }, 34);
  assert.deepEqual(plan.steps, steps);
  assert.equal(plan.clips.introduction, undefined);
  assert.equal(plan.clips.tutorial.headline, tutorial.headline);
  const editor = recordingEditPlan({ duration: 34, plan }, 'tutorial');
  assert.deepEqual(editor.scenes, steps);
  assert.deepEqual(editor.shots, shots.map(({ step, ...shot }) => shot));
  assert.equal(validateRecordingPlan({ steps: [...steps].reverse() }, 34), null);
});

test('a focused recording request can recommend a single clip using only source evidence', () => {
  const text = ['打开文件，载入分析结果。', '拖动图表区域选择日期。', '在顶部调整图表范围。', '预览图表并保存设置。', '返回列表核对文件。'];
  const speech = text.map((value, i) => ({ start: 2 + i * 7, end: 7 + i * 7, text: value }));
  const evidence = { duration: 38, speech, screenText: [], visualChanges: [2, 9, 16, 23, 30] };
  const result = recommendRecordingDrafts(evidence, ['专讲图表范围 | 调整图表范围和预览图表'], true);
  assert.equal(result.drafts.length, 1);
  assert.equal(result.drafts[0].title, '专讲图表范围');
  assert.equal(result.drafts[0].format, '9:16');
  assert.ok(result.drafts[0].shots.some(shot => /图表范围/.test(shot.text)));
  assert.ok(result.drafts[0].shots.every(shot => shot.start >= 0 && shot.end <= evidence.duration));
});

test('offline analysis selects from timed speech and corroborating subtitle or visual evidence', () => {
  const labels = ['打开本地已有表格', '拖出所需分析区域', '切换为对比视图', '调整数据选取范围', '检查汇总后的图表', '打开结果确认窗口', '预览导出的图表', '查看已保存文件'];
  const speech = labels.map((text, i) => ({ start: i * 8 + 1, end: i * 8 + 6, text: `${text}。` }));
  const screenText = speech.map(({ start, text }) => ({ time: start + 2, text, confidence: 90 }));
  const evidence = { duration: 64, speech, screenText, visualChanges: speech.map(item => item.start) };
  const plan = validateRecordingPlan(planFromEvidence(evidence), evidence.duration);
  assert.deepEqual(Object.keys(plan.clips), ['introduction', 'tutorial', 'review']);
  for (const { shots } of Object.values(plan.clips)) {
    assert.ok(shots.every(shot => labels.includes(shot.text.slice(0, -1))));
    assert.ok(shots.every(shot => shot.start < shot.end));
    assert.ok(shots.every((shot, i) => i === 0 || shots[i - 1].start < shot.start));
  }
  assert.ok(planFromEvidence({ ...evidence, speech: [] }));
  assert.equal(planFromEvidence({ ...evidence, speech: [], screenText: [] }), null);
});
