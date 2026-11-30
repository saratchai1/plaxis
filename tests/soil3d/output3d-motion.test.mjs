import test from 'node:test';
import assert from 'node:assert/strict';
import { displayMotionState } from '../../web/soil3d/output3d-motion.mjs';

const field = (label, values, unit = 'mm', basis = 'node') => ({ label, values, unit, basis });
const state = (time, u) => {
  const magnitudes = Array.from({ length: u.length / 3 }, (_, i) => 1000 * Math.hypot(...u.slice(3 * i, 3 * i + 3)));
  return {
    id: `day${time}`, label: `Day ${time}`, time, u,
    max: Math.max(...magnitudes), water: 87.4, residual: 1e-10,
    desc: 'Accepted FEM result relative to initial high water',
    fields: {
      u: field('Total displacement |u|', magnitudes),
      uy: field('Vertical displacement Uy', u.filter((_, i) => i % 3 === 1).map(v => v * 1000)),
      p: field('Pore pressure', [14, 15], 'kPa'),
      mean: field('Mean effective compression', [20], 'kPa', 'element'),
      plastic: field('Plastic history', [.003], 'strain', 'element'),
      se: field('Saturation', [.8], 'fraction', 'element'),
    },
    plastic: [[0, [0, 0, 0], .003, true]],
  };
};
const freeze = value => {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
};
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} != ${expected}`);

test('day 1 displacement becomes zero in the day-1-relative display', () => {
  const baseline = freeze(state(1, [.003, .004, 0, .002, -.001, .003]));
  const displayed = displayMotionState(baseline, baseline, 'day1');
  assert.deepEqual(displayed.u, [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(displayed.fields.u.values, [0, 0]);
  assert.deepEqual(displayed.fields.uy.values, [0, 0]);
  assert.equal(displayed.max, 0);
  assert.equal(displayed.motionBasis, 'day1');
  assert.equal(displayed.motionReferenceDay, 1);
  assert.match(displayed.fields.u.label, /day\s*1/i);
  assert.match(displayed.fields.uy.label, /day\s*1/i);
});

test('relative magnitude is calculated from the vector difference, not a difference of magnitudes', () => {
  const baseline = state(1, [.003, .004, 0, .002, -.001, .003]);
  const source = state(30, [-.003, -.004, 0, .002, .001, .003]);
  const displayed = displayMotionState(source, baseline, 'day1');
  assert.equal(source.fields.u.values[0] - baseline.fields.u.values[0], 0);
  assert.deepEqual(displayed.u, [-.006, -.008, 0, 0, .002, 0]);
  near(displayed.fields.u.values[0], 10);
  near(displayed.fields.u.values[1], 2);
  near(displayed.max, 10);
  assert.deepEqual(displayed.fields.uy.values, [-8, 2]);
});

test('display values stay in physical meters and millimeters independently of visual amplification', () => {
  const baseline = state(1, [.01, -.02, 0]);
  const source = state(30, [.011, -.022, 0]);
  const displayed = displayMotionState(source, baseline, 'day1');
  near(displayed.u[0], .001);
  near(displayed.u[1], -.002);
  near(displayed.fields.u.values[0], Math.sqrt(5));
  near(displayed.fields.uy.values[0], -2);
  near(displayed.max, Math.sqrt(5));
  assert.equal(displayed.fields.u.unit, 'mm');
  assert.equal(displayed.fields.uy.unit, 'mm');
});

test('source and baseline remain unchanged and non-displacement fields retain their values and identity', () => {
  const baseline = freeze(state(1, [.003, .004, 0, .002, -.001, .003]));
  const source = freeze(state(30, [-.003, -.004, 0, .002, .001, .003]));
  const before = JSON.stringify({ baseline, source });
  const displayed = displayMotionState(source, baseline, 'day1');
  assert.equal(JSON.stringify({ baseline, source }), before);
  assert.notEqual(displayed, source);
  assert.notEqual(displayed.u, source.u);
  assert.notEqual(displayed.fields, source.fields);
  for (const key of ['p', 'mean', 'plastic', 'se']) assert.equal(displayed.fields[key], source.fields[key]);
  assert.equal(displayed.plastic, source.plastic);
  for (const key of ['id', 'label', 'time', 'water', 'residual', 'desc']) assert.equal(displayed[key], source[key]);
});

test('interpolation provenance is preserved by relative displacement display', () => {
  const baseline = state(1, [.003, .004, 0]);
  const source = freeze({ ...state(12.5, [.004, .006, 0]), preview: true, between: [7, 15], plastic: null, residual: undefined });
  const displayed = displayMotionState(source, baseline, 'day1');
  assert.equal(displayed.preview, true);
  assert.equal(displayed.time, 12.5);
  assert.equal(displayed.between, source.between);
  assert.equal(displayed.plastic, null);
  assert.equal(displayed.residual, undefined);
  near(displayed.fields.u.values[0], Math.sqrt(5));
});

test('total mode returns the original source object without requiring a baseline', () => {
  const source = freeze(state(30, [.003, .004, 0]));
  assert.equal(displayMotionState(source), source);
  assert.equal(displayMotionState(source, null, 'total'), source);
  assert.equal(displayMotionState(source, state(1, [.001, 0, 0]), 'total'), source);
  assert.equal(source.motionBasis, undefined);
});

test('relative display rejects missing, non-day-1, non-finite or incompatible displacement data', () => {
  const source = state(30, [.003, .004, 0]);
  const baseline = state(1, [.001, 0, 0]);
  for (const invalidBaseline of [
    null, { ...baseline, time: 0 }, { ...baseline, time: undefined },
    { ...baseline, u: undefined }, { ...baseline, u: [] },
    { ...baseline, u: [.001, 0] }, { ...baseline, u: [.001, NaN, 0] },
    { ...baseline, u: [Infinity, 0, 0] }, { ...baseline, u: [0, 0, 0, 0, 0, 0] },
  ]) assert.throws(() => displayMotionState(source, invalidBaseline, 'day1'));
  for (const u of [undefined, [], [.001, 0], [NaN, 0, 0], [0, -Infinity, 0], [0, 0, 0, 0, 0, 0]]) {
    assert.throws(() => displayMotionState({ ...source, u }, baseline, 'day1'));
  }
});
