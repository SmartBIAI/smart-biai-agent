import assert from 'node:assert/strict';
import { test } from 'node:test';
import { focusFromFrames, measureNarration, modalFocusFromFrames, planRecordingPace } from '../recording-pacing.mjs';

test('pacing keeps activity with surrounding context and only trims detected still time', () => {
  const ranges = planRecordingPace(9, 3, [1, 1.2, 2, 7, 7.2, 8]);
  assert.deepEqual(ranges, [{ start: 0, end: 62 }, { start: 158, end: 216 }]);
  assert.equal(planRecordingPace(3, 4, []), null);
  assert.equal(planRecordingPace(3, 1, null), null);
  assert.equal(planRecordingPace(3, 1, [0.5, 1, 1.5, 2, 2.5]), null);
  const still = planRecordingPace(8, 1, [], 3);
  assert.equal(still.reduce((frames, range) => frames + range.end - range.start, 0), 3 * 24);
});

test('portrait focus follows a stable active panel and skips scenes with competing content on both sides', () => {
  const width = 192, height = 108;
  const frame = (...ranges) => {
    const data = Buffer.alloc(width * height);
    for (const [start, end] of ranges) for (let row = 40; row < 70; row++) data.fill(255, row * width + start, row * width + end);
    return data;
  };
  const empty = frame(), left = frame([28, 56]), right = frame([129, 162]);
  assert.deepEqual(focusFromFrames(Buffer.concat([empty, left, empty, left, empty]), 1.6, .7), { x: 22, y: 50, zoom: 1 });
  assert.equal(focusFromFrames(Buffer.concat([empty, left, empty, right, empty]), 1.6, .7), null);
});

test('portrait framing can preserve a consistent light dialog, and keeps a full-width screen intact', () => {
  const width = 192, height = 108;
  const backdrop = Buffer.alloc(width * height, 140);
  const modal = Buffer.from(backdrop);
  for (let y = 12; y < 96; y++) modal.fill(234, y * width + 54, y * width + 115);
  assert.deepEqual(modalFocusFromFrames(Buffer.concat(Array(7).fill(modal)), 1.6, .7), { x: 44, y: 50, zoom: 1, fitWidth: 40 });
  assert.equal(modalFocusFromFrames(Buffer.concat([...Array(4).fill(modal), ...Array(3).fill(backdrop)]), 1.6, .7), null);
  assert.equal(modalFocusFromFrames(Buffer.alloc(width * height * 7, 235), 1.6, .7), null);
});

test('narration trims only quiet edges and limits brief peaks after applying bounded gain', async () => {
  const report = [
    'silence_start: 0\nsilence_end: 0.48 | silence_duration: 0.48\nsilence_start: 1.25\nsilence_end: 1.97 | silence_duration: 0.72\nsilence_start: 2.65\nsilence_end: 3.2 | silence_duration: 0.55',
    '{"input_i":"-27.00", "input_tp":"-5.00"}'
  ];
  const measured = await measureNarration(async () => ({ stderr: report.shift() }), 'test.mp3', 3.2);
  assert.equal(measured.duration, 2.35);
  assert.match(measured.filter, /atrim=start=0\.4000:end=2\.7500.*volume=7\.00dB.*alimiter=limit=0\.749894/);
});
