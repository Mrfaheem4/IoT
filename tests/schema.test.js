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
