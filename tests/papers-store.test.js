'use strict';
// Teacher records: paper types, validation, verdicts, filters and CSV.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const papers = require(path.join(__dirname, '..', 'web', 'dashboard', 'js', 'papers.js'));

const types = papers.defaultTypes();
const opts = (over) => ({ id: 'x', code: 'PR-0001', now: '2026-12-22T10:00:00.000Z', ...over });
const draft = (over) => ({ paper_type: 'answer-booklet', bundle_id: 'DEMO-0007', stage: 'hall', expected: 30, net_g: 1200, note: '', reading: null, ...over });

test('all default types are valid and only loose sheets are estimates', () => {
  for (const t of types) assert.deepEqual(papers.validateType(t, types), { ok: true, errors: {} }, t.slug);
  assert.deepEqual(types.filter((t) => t.counting === 'exact').map((t) => t.slug), ['answer-booklet', 'question-paper']);
});

test('a built-in loose sheet cannot be switched to an exact count', () => {
  const t = { ...papers.findType(types, 'mcq-sheet'), counting: 'exact', expected: 50 };
  assert.ok(papers.validateType(t, types).errors.counting);
});

test('custom types: slug, duplicates and limits', () => {
  assert.equal(papers.slugify('  Map sheet (A3) '), 'map-sheet-a3');
  const c = { label: 'Map sheet', unit_g: 12, expected: 40, counting: 'exact', n_sample: 20 };
  assert.equal(papers.validateType(c, types).ok, true);
  assert.ok(papers.validateType({ ...c, label: 'Graph paper' }, types).errors.label);
  assert.ok(papers.validateType({ ...c, label: '!!!' }, types).errors.label);
  assert.ok(papers.validateType({ ...c, unit_g: 0 }, types).errors.unit_g);
  assert.ok(papers.validateType({ ...c, expected: 100 }, types).errors.expected);
  assert.ok(papers.validateType({ ...c, counting: 'estimate', n_sample: 9 }, types).errors.n_sample);
});

test('student identifiers are refused', () => {
  for (const t of ['roll 412345', '35202-1234567-1', 'a.b@example.edu']) assert.ok(papers.privacyIssue(t), t);
  for (const t of ['Room 12, 2 packs', 'DEMO-0007', '2026-12-22', 'VX-1A2B-3']) assert.equal(papers.privacyIssue(t), null, t);
  assert.ok(papers.validateDraft(draft({ note: 'roll no 412345' }), types).errors.note);
  assert.ok(papers.validateDraft(draft({ bundle_id: '412345' }), types).errors.bundle_id);
});

test('draft limits', () => {
  assert.equal(papers.validateDraft(draft(), types).ok, true);
  assert.equal(papers.validateDraft(draft({ net_g: null }), types).ok, true);
  assert.ok(papers.validateDraft(draft({ expected: 100 }), types).errors.expected);
  assert.equal(papers.validateDraft(draft({ paper_type: 'answer-sheet', expected: 500 }), types).ok, true);
  assert.ok(papers.validateDraft(draft({ net_g: 5001 }), types).errors.net_g);
  assert.ok(papers.validateDraft(draft({ bundle_id: 'a b' }), types).errors.bundle_id);
  assert.ok(papers.validateDraft(draft({ paper_type: 'gone' }), types).errors.paper_type);
});

test('each type uses its own unit weight', () => {
  const r = papers.buildRecord(draft({ paper_type: 'question-paper', net_g: 290 }), types, opts());
  assert.deepEqual([r.count, r.result, r.missing, r.mode], [29, 'MISSING', 1, 'booklet']);
});

test('loose sheets store an uncertainty and export no exact count', () => {
  const r = papers.buildRecord(draft({ paper_type: 'answer-sheet', expected: 500, net_g: 2495 }), types, opts());
  assert.equal(r.mode, 'sheet');
  assert.equal(r.result, 'WITHIN');
  assert.ok(r.u95 > 4);
  const [head, row] = papers.toCSV([r]).trim().split('\r\n').map((l) => l.split(','));
  assert.equal(row[head.indexOf('exact_count')], '');
  assert.equal(row[head.indexOf('estimate')], 'about 500');
  assert.equal(row[head.indexOf('plus_minus_95')], '5');
});

test('a scale reading keeps the scale\'s own verdict', () => {
  const reading = { v: 1, scale_id: 'VELXIO-ESP32', seq: 5, bundle_id: 'VX-1', stage: 'faculty', expected: 30, net_g: 1160, count: 29, result: 'MISSING', missing: 1, mode: 'booklet', u95: null };
  const d = papers.draftFromReading(reading, types);
  assert.equal(d.paper_type, 'answer-booklet');
  const r = papers.buildRecord(d, types, opts());
  assert.deepEqual([r.result, r.missing, r.stage, r.reading.seq], ['MISSING', 1, 'faculty', 5]);
  assert.equal(papers.sameReading(reading, { ...reading }), true);
  assert.equal(papers.sameReading(reading, null), false);
});

test('editing keeps the code and creation time', () => {
  const a = papers.buildRecord(draft(), types, opts());
  const b = papers.buildRecord(draft({ net_g: null }), types, opts({ previous: a, now: '2026-12-23T10:00:00.000Z' }));
  assert.deepEqual([b.id, b.code, b.created_at, b.updated_at, b.result], ['x', 'PR-0001', a.created_at, '2026-12-23T10:00:00.000Z', null]);
});

test('codes, search and filters', () => {
  assert.equal(papers.nextCode([]), 'PR-0001');
  assert.equal(papers.nextCode([{ code: 'PR-0009' }, { code: 'PR-0002' }]), 'PR-0010');
  assert.equal(papers.nextCode([{ code: 'PR-9999' }]), 'PR-10000');
  const rs = [
    papers.buildRecord(draft({ note: 'second pack' }), types, opts()),
    papers.buildRecord(draft({ paper_type: 'graph-paper', stage: 'faculty', expected: 50, net_g: null }), types, opts({ code: 'PR-0002', now: '2026-12-23T10:00:00.000Z' }))
  ];
  const codes = (f) => papers.filterRecords(rs, f).map((r) => r.code);
  assert.deepEqual(codes({}), ['PR-0002', 'PR-0001']);
  assert.deepEqual(codes({ q: 'demo GRAPH' }), ['PR-0002']);
  assert.deepEqual(codes({ q: 'second' }), ['PR-0001']);
  assert.deepEqual(codes({ type: 'answer-booklet' }), ['PR-0001']);
  assert.deepEqual(codes({ stage: 'faculty' }), ['PR-0002']);
  assert.deepEqual(codes({ result: 'none' }), ['PR-0002']);
  assert.deepEqual(codes({ result: 'OK' }), ['PR-0001']);
  assert.deepEqual(codes({ since: '2026-12-23T00:00:00.000Z' }), ['PR-0002']);
});

test('CSV cells cannot become formulas', () => {
  assert.equal(papers.csvCell('=1+1'), "'=1+1");
  assert.equal(papers.csvCell('-5'), '-5');
  assert.equal(papers.csvCell('a,"b"'), '"a,""b"""');
});

test('nouns follow the paper type', () => {
  assert.equal(papers.noun(types, null, 1, 'booklet'), 'booklet');
  assert.equal(papers.noun(types, 'question-paper', 2), 'question papers');
  assert.equal(papers.noun(types, null, 3, 'sheet'), 'sheets');
});
