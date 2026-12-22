'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const schema = require(path.join(__dirname, '..', 'web', 'dashboard', 'js', 'schema.js'));

const good = {
  v: 1, scale_id: 'DEMO-SCALE-01', seq: 1, ts: '2026-12-28T09:15:30Z', bundle_id: 'DEMO-0007',
  stage: 'hall', expected: 40, net_g: 1600, count: 40, result: 'OK', missing: 0, mode: 'booklet', u95: null,
  prev_hash: '0'.repeat(64), hash: null, hmac: null
};

test('a valid booklet record passes', () => assert.deepEqual(schema.validate(good), { ok: true, errors: [] }));

test('a valid sheet record passes', () => {
  const r = { ...good, mode: 'sheet', expected: 500, net_g: 2495, count: 500, result: 'WITHIN', u95: 4.4 };
  assert.equal(schema.validate(r).ok, true);
});

const bad = [
  ['unknown stage', { stage: 'kitchen' }, 'stage'],
  ['missing seq', { seq: undefined }, 'seq'],
  ['negative seq', { seq: -1 }, 'seq'],
  ['bad timestamp', { ts: 'yesterday' }, 'ts'],
  ['unknown result', { result: 'MAYBE' }, 'result'],
  ['bad hash', { hash: 'xyz' }, 'hash'],
  ['wrong version', { v: 2 }, 'v'],
  ['expected zero', { expected: 0 }, 'expected'],
  ['net not a number', { net_g: 'heavy' }, 'net_g'],
  ['bundle id with spaces', { bundle_id: 'Roll 123' }, 'bundle_id']
];
for (const [name, patch, field] of bad) {
  test(`invalid: ${name}`, () => {
    const r = schema.validate({ ...good, ...patch });
    assert.equal(r.ok, false);
    assert.ok(r.errors.includes(field), r.errors.join());
  });
}

test('not an object', () => assert.equal(schema.validate(null).ok, false));

test.describe('optional paper fields', () => {
  test('a record without them stays valid, and they are listed as optional', () => {
    assert.equal(schema.validate(good).ok, true);
    assert.deepEqual(schema.OPTIONAL_FIELDS, ['paper_type', 'unit_g']);
    for (const f of schema.OPTIONAL_FIELDS) assert.ok(schema.FIELDS.includes(f));
  });

  test('every known paper type passes in the mode it is allowed to use', () => {
    assert.deepEqual(schema.PAPER_TYPES.map((t) => t.slug),
      ['answer-booklet', 'answer-sheet', 'question-paper', 'mcq-sheet', 'graph-paper', 'supplementary-sheet']);
    for (const t of schema.PAPER_TYPES) {
      const r = { ...good, paper_type: t.slug, unit_g: 5, mode: t.loose ? 'sheet' : 'booklet', result: t.loose ? 'WITHIN' : 'OK', u95: t.loose ? 1.2 : null };
      assert.deepEqual(schema.validate(r), { ok: true, errors: [] }, t.slug);
    }
  });

  test('a custom type is any lowercase slug', () => {
    assert.equal(schema.validate({ ...good, paper_type: 'map-sheet-a3' }).ok, true);
  });

  for (const v of ['Answer-Booklet', 'answer booklet', '-x', 'x-', 'a--b', '', 'a'.repeat(33), 7, null]) {
    test(`paper_type ${JSON.stringify(v)} is refused`, () => assert.ok(schema.validate({ ...good, paper_type: v }).errors.includes('paper_type')));
  }

  for (const v of [40, 5, 6.2, 0.1, 40.3]) {
    test(`unit_g ${v} passes`, () => assert.equal(schema.validate({ ...good, unit_g: v }).ok, true));
  }
  for (const v of [0, -5, 4.99, '40', null, NaN, Infinity, 5000.1]) {
    test(`unit_g ${String(v)} (${typeof v}) is refused`, () => assert.ok(schema.validate({ ...good, unit_g: v }).errors.includes('unit_g')));
  }

  test('an exact count of loose sheets is refused', () => {
    const r = schema.validate({ ...good, paper_type: 'mcq-sheet', mode: 'booklet' });
    assert.equal(r.ok, false);
    assert.match(r.errors.join(), /sheet mode/);
  });
});
