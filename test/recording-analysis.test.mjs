import assert from 'node:assert/strict';
import { test } from 'node:test';
import { draftInput, planFromEvidence, recommendRecordingDrafts, validateRecordingPlan } from '../recording-analysis.mjs';
import { recordingEditPlan } from '../recording-media.mjs';

test('a multi-source recommendation keeps the model order with independent source timecodes', () => {
  const candidates = [
    { sourceId:'main', start:2, end:7, source:'speech', text:'Show the package first.' },
    { sourceId:'detail', start:2, end:5, source:'speech', text:'Show the product in use.' }
  ];
  const result = recommendRecordingDrafts(null, [], true, { drafts:[
    { title:'Product demo', format:'16:9', shots:[{candidate:2,text:'Close-up of the product.'}, {candidate:1,text:'The box is also shown.'}] }
  ] }, [], candidates);
  assert.deepEqual(result.drafts[0].shots.map(({sourceId,start,end}) => [sourceId,start,end]), [['detail',2,5],['main',2,7]]);
  assert.deepEqual(result.steps.map(step => step.sourceId), ['main','detail']);
});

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

test('screen fields remain selectable time ranges and cannot become verbatim narration', () => {
  const screen = '名稱 / 私人帳號 A / 影片期數 6 / 發布時間 02:40 / 保存设置';
  const evidence = { duration: 56, speech: [], screenText: [{ time: 19, text: screen, confidence: 92 }], visualChanges: [18.9] };
  const goals = ['表格设置演示 | 查看发布信息'];
  assert.equal(draftInput(evidence, goals, true).candidates[0].source, 'screen');
  const result = recommendRecordingDrafts(evidence, goals, true, { drafts: [{ goalIndex: 1, title: '表格设置演示', format: '9:16',
    shots: [{ candidate: 1, text: screen }] }] });
  assert.deepEqual(result.drafts, []);
  assert.equal(result.steps.length, 1);
  assert.match(result.automaticIssue, /表格设置演示/);
});

test('silent visual planning can select the opening screenshot without OCR and scripts the supplied frame ranges', () => {
  const evidence = { duration: 36, speech: [], frameTimes: [0, 6, 12, 23, 32], visualChanges: [8, 18, 28],
    screenText: [{ time: 12, text: 'Resolution selection and output size', confidence: 90 }] };
  const goals = ['How to export an image'];
  const input = draftInput(evidence, goals, true);
  assert.deepEqual(input.candidates[0], { candidate: 1, start: 0, end: 3, text: '', source: 'frame', aligned: false, frameTime: 0 });
  assert.deepEqual(input.candidates.map(candidate => candidate.frameTime), evidence.frameTimes);
  const result = recommendRecordingDrafts(evidence, goals, true, { drafts: [{ goalIndex: 1, title: goals[0], format: '16:9',
    shots: [{ candidate: 1, text: 'Open the document you want to export.' }, { candidate: 3, text: 'Choose the size for your output.' }] }] });
  assert.deepEqual(result.drafts[0].shots.map(({ start, end }) => [start, end]), [[0, 3], [9.2, 17.5]]);
  assert.equal(result.steps[0].label, '原片画面');
  assert.deepEqual(recommendRecordingDrafts(evidence, goals, true).drafts, []);
});

test('English visual narration keeps complete sentences and never silently cuts an overlong opening', () => {
  const evidence = { duration: 25, speech: [], screenText: [], frameTimes: [0, 6, 12, 20], visualChanges: [] };
  const make = text => recommendRecordingDrafts(evidence, [], true, { drafts: [{ title: 'Check the setup', format: '16:9',
    shots: [{ candidate: 1, text }, { candidate: 2, text: 'Check the new settings.' }] }] });
  const complete = 'Open the saved project. This second sentence adds too much text for this brief shot to be displayed as one caption.';
  assert.equal(make(complete).drafts[0].shots[0].text, 'Open the saved project.');
  assert.deepEqual(make('Start by reviewing the details of the selected project and locating the menu on the left before you continue').drafts, []);
});

test('a partial planner answer keeps its saved purpose and supported missing purposes fill from local speech', () => {
  const sections = ['新建预算表并填写項目資料。', '导入工作记录并核对列名。', '在设置里调整筛选範圍。',
    '选择付款帳號并检查审批结果。', '检查是否通过人工審核。', '确认保存并查看生成的图表。'];
  const speech = sections.map((text, i) => ({ text, start: 2 + i * 9, end: 8 + i * 9 }));
  const evidence = { duration: 57, speech, screenText: [], visualChanges: [] };
  const goals = ['从零制作第一份操作指南', '核对付款账号和人工审核 | 付款账号、人工审核', '新增未出现的内容 | 观看海底电缆'];
  const result = recommendRecordingDrafts(evidence, goals, true, { drafts: [{ goalIndex: 2, title: '查看付款审核', format: '9:16',
    shots: [{ candidate: 4, text: '先核对用于付款的账号。' }, { candidate: 5, text: '接着查看人工审核的结果。' }] }] });
  assert.deepEqual(result.drafts.map(draft => draft.title), ['从零制作第一份操作指南', '核对付款账号和人工审核']);
  assert.ok(result.drafts[0].shots[0].start < 12);
  assert.ok(result.drafts[0].shots.at(-1).end > 46);
  assert.equal(result.drafts[1].shots[0].text, '先核对用于付款的账号。');
  assert.match(result.automaticIssue, /新增未出现的内容/);
  const fallback = recommendRecordingDrafts(evidence, goals.slice(1, 2), true);
  assert.ok(fallback.drafts[0].shots.some(shot => /人工[审審]核/u.test(shot.text)));
  assert.ok(fallback.drafts[0].shots.every(shot => !shot.text.includes('图表')));
});

test('local speech corrects a unique homophone only from a requested term', () => {
  const evidence = { duration: 25, speech: [{ start: 4, end: 13, text: '打开全重面板，然后修改数值。', language: 'zh' }], screenText: [], visualChanges: [] };
  const first = goals => draftInput(evidence, goals, true).candidates[0].text;
  assert.match(first(['设置权重']), /打开权重面板/);
  assert.match(first(['设置权重、全重']), /打开全重面板/);
  assert.match(first(['调整数值']), /打开全重面板/);
  const checked = draftInput({ ...evidence, speech: [{ ...evidence.speech[0], text: '逐条核对编辑并保存设置。' }] },
    ['单条和总积分、启用前核对'], true);
  assert.match(checked.candidates[0].text, /逐条核对编辑/);
});

test('different requested uses do not silently receive the same full-length cut', () => {
  const speech = ['新建项目并填写产品资料。', '加入图片和参考素材。', '进入推广计划设置目标。',
    '选择多个账号并核对账号信息。', '给多个账号批量配置发布时间。', '保存排期并核对发布记录。'].map((text, i) => ({ start: 2 + i * 9, end: 8 + i * 9, text }));
  const evidence = { duration: 57, speech, screenText: [], visualChanges: [] };
  const goals = ['完整操作教程', '多账号统一排期 | 选择多个账号、批量配置发布时间'];
  const result = recommendRecordingDrafts(evidence, goals, true);
  assert.deepEqual(result.drafts.map(draft => draft.title), ['完整操作教程', '多账号统一排期']);
  assert.ok(result.drafts[1].shots[0].start >= 24);
  const repeated = recommendRecordingDrafts(evidence, ['用途甲', '用途乙'], true, { drafts: [1, 2].map(goalIndex => ({
    goalIndex, title: '备选成片', format: '16:9', shots: [1, 2, 3, 4, 5, 6].map(candidate => ({ candidate, text: speech[candidate - 1].text }))
  })) });
  assert.equal(repeated.drafts.length, 1);
  assert.match(repeated.automaticIssue, /用途乙/);
});
