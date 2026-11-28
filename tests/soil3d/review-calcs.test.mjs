import test from 'node:test';
import assert from 'node:assert/strict';
import { STANDARD_GRAVITY, REVIEW_DEFAULTS, REVIEW_FIELDS, calculateReview, hydrostaticFace, validateReviewInputs } from '../../web/soil3d/review-calcs.mjs';

const close = (actual, expected, tolerance = 1e-10) => assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} != ${expected}`);
const byId = (review, id) => review.items.find(item => item.id === id);

test('source arithmetic and engineering units match independently tabulated decimal benchmarks', () => {
  const r = calculateReview();
  const benchmarks = {
    'geometry-height': 13, 'geometry-run': 32.5,
    'geometry-length': 35.0035712463743, 'geometry-angle': 21.8014094863518,
    'rock-volume': 350.035712463743, 'rock-weight': 385.039283710117,
    'load-surcharge': 9.80665, 'load-patch': 470.7192,
    'unit-concrete': 23.53596, 'unit-rock': 21.57463,
    'unit-sand': 19.6133, 'unit-fill': 17.65197,
    'concrete-strength': 20.593965, 'steel-strength': 392.266,
    'lab-bh8-strength': 22.555295,
  };
  for (const [id, expected] of Object.entries(benchmarks)) close(byId(r, id).value, expected);
  assert.equal(STANDARD_GRAVITY, 9.80665);
  assert.deepEqual(r.errors, []);
});

test('3-4-5 geometry verifies orientation, normal thickness and per-bank length convention', () => {
  const r = calculateReview({ crestElevation: 10, toeElevation: 7, slopeHV: 4 / 3, rockThickness: 0.5, segmentLength: 20, riverLevel: 9, groundwaterLevel: 9 });
  close(byId(r, 'geometry-length').value, 5);
  close(byId(r, 'rock-volume').value, 50);
  close(byId(r, 'rock-weight').value, 55);
  close(byId(r, 'water-horizontal').value, 19.62);
  close(byId(r, 'water-vertical').value, 26.16);
  close(byId(r, 'water-normal').value, 32.7);
  close(byId(r, 'water-centre').value, 2 / 3);
});

test('hydrostatic forces and moments agree with independent numerical traction integration', () => {
  // Integrate pressure times the surface normal over line elements. This checks
  // the closed-form finite-face implementation through a different computation.
  for (const level of [87.4, 97.3, 101, 108]) {
    const p = { toeElevation: 88, crestElevation: 101, slopeHV: 2.5, waterLevel: level, gammaW: 9.81 };
    const h = p.crestElevation - p.toeElevation;
    const steps = 13000; // 1 mm strips put the tested partial-waterline on a node.
    const dy = h / steps;
    const ds = Math.hypot(p.slopeHV * dy, dy);
    const nx = 1 / Math.hypot(p.slopeHV, 1), ny = p.slopeHV * nx;
    let horizontal = 0, vertical = 0, moment = 0;
    for (let j = 0; j < steps; j++) {
      const y = (j + 0.5) * dy;
      const pressure = p.gammaW * Math.max(0, level - p.toeElevation - y);
      horizontal += pressure * ds * nx;
      vertical += pressure * ds * ny;
      moment += pressure * ds * nx * y;
    }
    const result = hydrostaticFace(p);
    close(result.horizontal, horizontal, 1e-10);
    close(result.verticalDown, vertical, 1e-10);
    // Midpoint quadrature has O(dy²) moment error; chosen tolerance bounds it.
    close(result.momentHorizontalAboutToe, moment, 1e-8);
    close(result.normal, Math.hypot(horizontal, vertical), 1e-10);
  }
});

test('water above crest uses a trapezoid and dry surfaces have no centre of pressure', () => {
  const p = { toeElevation: 0, crestElevation: 2, slopeHV: 1, gammaW: 10 };
  const full = hydrostaticFace({ ...p, waterLevel: 4 });
  // 40 and 20 kPa endpoint pressures on a 2 m high projection.
  close(full.horizontal, 60);
  close(full.verticalDown, 60);
  close(full.centreAboveToe, 8 / 9);
  close(full.momentHorizontalAboutToe, 160 / 3);
  for (const level of [-3, 0]) {
    const dry = hydrostaticFace({ ...p, waterLevel: level });
    assert.equal(dry.normal, 0);
    assert.equal(dry.centreAboveToe, null);
  }
  const dryReview = calculateReview({ riverLevel: 87.4 });
  assert.equal(byId(dryReview, 'water-centre').status, 'blocked');
  assert.equal(byId(dryReview, 'water-centre').value, null);
});

test('drawdown diagnostics retain internal head without inventing a global FS', () => {
  const r = calculateReview({ riverLevel: 87.4, groundwaterLevel: 99.1 });
  close(byId(r, 'water-toe-pressure').value, 0);
  close(byId(r, 'water-net-pressure').value, 108.891);
  close(byId(r, 'water-net-horizontal').value, 604.34505);
  const initial = calculateReview();
  assert.equal(byId(initial, 'water-net-horizontal').value, 0);
  assert.equal(byId(r, 'global-fs').value, null);
  assert.equal(byId(r, 'global-fs').status, 'blocked');
});

test('source-reported FS is compared arithmetically, never represented as a solver output', () => {
  const r = calculateReview({ slopeHV: 4, riverLevel: 90 });
  for (const [id, margin, reported, criterion] of [
    ['existing', 2.078, 3.378, 1.3], ['revetment', 1.088, 2.588, 1.5], ['drawdown', 0.864, 2.164, 1.3],
  ]) {
    const item = byId(r, `reported-fs-${id}`);
    close(item.value, margin);
    assert.equal(item.basis, 'document-arithmetic-only');
    assert.equal(item.reportedFS, reported);
    assert.equal(item.criterion, criterion);
    assert.equal(item.sourceValue, null); // no fake FSnew = FSsource comparison
    assert.match(item.assumptions.join(' '), /ไม่ได้คำนวณ/);
  }
  assert.equal(r.summary.reproduced, 3);
});

test('document reconciliation flags are stable evidence independent of scenario inputs', () => {
  const r = calculateReview({ riverLevel: 90, gammaW: 10.5 });
  close(byId(r, 'datum-high').value, 29.06);
  close(byId(r, 'datum-survey').value, 26.71);
  close(byId(r, 'datum-low').value, 34.61);
  close(byId(r, 'unit-rock-difference').value, 0.42537);
  assert.equal(r.summary.discrepancy, 4);
  assert.equal(byId(r, 'unit-rock').value, calculateReview().items.find(x => x.id === 'unit-rock').value);
});

test('invalid/missing explicit values block dependent calculations, never coerce to zero', () => {
  for (const invalid of [null, '', '97.3', NaN, Infinity, true, {}, [], 97n, Symbol('invalid')]) {
    const r = calculateReview({ riverLevel: invalid });
    assert.ok(r.errors.some(error => error.key === 'riverLevel'));
    assert.equal(byId(r, 'water-horizontal').status, 'blocked');
    assert.equal(byId(r, 'water-horizontal').value, null);
    assert.equal(byId(r, 'geometry-height').value, 13);
    assert.equal(byId(r, 'reported-fs-existing').reportedFS, 3.378);
  }
  for (const field of REVIEW_FIELDS) for (const value of [Symbol('invalid'), 97n]) {
    const result = calculateReview({ [field.key]: value });
    assert.equal(result.inputs[field.key], value);
    assert.ok(result.errors.some(error => error.key === field.key));
    assert.ok(result.items.some(item => item.dependencies.includes(field.key)));
    for (const item of result.items.filter(item => item.dependencies.includes(field.key))) {
      assert.equal(item.status, 'blocked');
      assert.equal(item.value, null);
    }
  }
  const r = calculateReview({ crestElevation: 80 });
  assert.equal(byId(r, 'geometry-height').value, null);
  assert.equal(byId(r, 'water-horizontal').value, null);
  assert.deepEqual(r.scenarios, []);
  assert.ok(validateReviewInputs({ nonsense: 1 }).length);
  assert.ok(validateReviewInputs({ loadLength: 25, segmentLength: 20 }).length);
  assert.ok(validateReviewInputs(null).length);
  assert.ok(validateReviewInputs([]).length);
  assert.throws(() => hydrostaticFace({ toeElevation: 88, crestElevation: 80, slopeHV: 2.5, waterLevel: 97, gammaW: 9.81 }), TypeError);
});

test('sensitivity has monotonic hydrostatic resultants and distinguishes sourced levels', () => {
  const r = calculateReview();
  assert.deepEqual(r.scenarios.map(s => s.riverLevel), [87.4, 92, 97.3, 99.1, 101]);
  assert.deepEqual(r.scenarios.filter(s => s.basis === 'drawing-water').map(s => s.riverLevel), [87.4, 97.3, 99.1]);
  for (let i = 1; i < r.scenarios.length; i++) assert.ok(r.scenarios[i].normal > r.scenarios[i - 1].normal);
  const doubled = calculateReview({ rockThickness: 1, surchargeTonne: 2 });
  close(byId(doubled, 'rock-volume').value, 2 * byId(r, 'rock-volume').value);
  close(byId(doubled, 'load-patch').value, 2 * byId(r, 'load-patch').value);
  close(byId(doubled, 'geometry-length').value, byId(r, 'geometry-length').value);
  assert.equal(byId(doubled, 'load-surcharge').basis, 'modified-source-scenario');
  assert.match(byId(doubled, 'load-surcharge').assumptions.join(' '), /1 → 2 tf\/m²/);
  assert.equal(byId(doubled, 'geometry-length').basis, 'source-derived');
  const taller = calculateReview({ crestElevation: 110 });
  assert.equal(byId(taller, 'geometry-height').basis, 'modified-source-scenario');
  assert.match(byId(taller, 'geometry-height').assumptions.join(' '), /101 → 110 m/);
  assert.equal(byId(taller, 'geometry-angle').basis, 'source-derived');
  assert.equal(byId(taller, 'unit-rock').basis, 'source-unit-conversion');
  assert.equal(byId(taller, 'reported-fs-revetment').basis, 'document-arithmetic-only');
  // Shared source assumptions must not acquire another item's scenario edits.
  assert.ok(!byId(taller, 'geometry-angle').assumptions.some(note => note.includes('101 → 110')));
  const invalid = calculateReview({ crestElevation: null });
  assert.equal(byId(invalid, 'geometry-height').status, 'blocked');
  assert.ok(!byId(invalid, 'geometry-height').assumptions.some(note => note.includes('แก้ไขจากค่าเริ่มต้น')));
});

test('register identifiers, dependencies, source distinctions and output records are complete', () => {
  const r = calculateReview();
  assert.equal(new Set(r.items.map(item => item.id)).size, r.items.length);
  assert.equal(r.summary.total, r.items.length);
  assert.equal(r.summary.total, r.summary.reproduced + r.summary.independent + r.summary.blocked + r.summary.discrepancy);
  const keys = new Set(REVIEW_FIELDS.map(field => field.key));
  for (const item of r.items) {
    assert.ok(item.formula && item.substitution && item.unit && item.explanation);
    assert.ok(item.sourceIds.length);
    assert.ok(item.dependencies.every(key => keys.has(key)));
    assert.ok(item.status === 'blocked' ? item.value === null : Number.isFinite(item.value));
  }
  assert.equal(REVIEW_DEFAULTS.groundwaterLevel, 97.3);
});
