/* papers.js: paper types and teacher records. UMD, no DOM and no storage, so Node can test it.
   A record describes one bundle of one kind of paper at one handover. It never holds student data. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rules.js'), require('./schema.js'));
  else { root.ECS = root.ECS || {}; root.ECS.papers = factory(root.ECS.rules, root.ECS.schema); }
})(typeof self !== 'undefined' ? self : this, function (rules, schema) {
  'use strict';

  var MIN_SAMPLE = rules.DEFAULTS.min_sample;
  var MAX_EXACT = rules.DEFAULTS.max_expected;
  var MAX_SHEETS = 1000;
  var EXPECTED = { 'answer-booklet': 30, 'answer-sheet': 100, 'question-paper': 30, 'mcq-sheet': 100, 'graph-paper': 50, 'supplementary-sheet': 50 };
  var NOUNS = { 'answer-booklet': 'booklet', 'answer-sheet': 'answer sheet' };
  var BUNDLE = /^[A-Za-z0-9_-]{1,32}$/;

  /* counting: "exact" = the booklet rule, "estimate" = the sheet rule (EST n ± u). */
  function defaultTypes() {
    return schema.PAPER_TYPES.map(function (t) {
      return { slug: t.slug, label: t.label, unit_g: t.unit_g, expected: EXPECTED[t.slug],
               counting: t.loose ? 'estimate' : 'exact', n_sample: 20, builtin: true };
    });
  }

  function findType(types, slug) {
    for (var i = 0; i < types.length; i++) if (types[i].slug === slug) return types[i];
    return null;
  }

  function slugify(label) {
    return String(label || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32).replace(/-+$/, '');
  }

  function noun(types, slug, n, mode) {
    var t = slug ? findType(types || [], slug) : null;
    var one = NOUNS[slug] || (t ? t.label.toLowerCase() : mode === 'sheet' ? 'sheet' : 'booklet');
    return n === 1 ? one : one + 's';
  }

  function maxExpected(type) { return type && type.counting === 'estimate' ? MAX_SHEETS : MAX_EXACT; }
  function isInt(x) { return typeof x === 'number' && isFinite(x) && Math.floor(x) === x; }

  /* Catches the obvious cases only: long digit runs (roll numbers, CNICs) and e-mail addresses. */
  function privacyIssue(text) {
    var s = String(text || '');
    if (/@/.test(s)) return 'Remove the e-mail address';
    if (/\d{5,}/.test(s)) return 'This looks like a roll number. Records must not identify students';
    return null;
  }

  function validateType(t, others) {
    var e = {};
    var label = String(t.label || '').trim();
    if (!label || label.length > 40) e.label = 'Enter a name of up to 40 characters';
    else if (privacyIssue(label)) e.label = privacyIssue(label);
    else if (!schema.SLUG.test(t.slug || slugify(label))) e.label = 'Use at least one letter or digit';
    else if (!t.builtin && findType(others || [], t.slug || slugify(label))) e.label = 'There is already a type with this name';
    if (!(typeof t.unit_g === 'number' && t.unit_g >= 0.5 && t.unit_g <= 5000)) e.unit_g = 'Enter a weight from 0.5 to 5,000 g';
    if (t.counting !== 'exact' && t.counting !== 'estimate') e.counting = 'Choose how it is counted';
    var known = schema.paperType(t.slug);
    if (known && known.loose && t.counting !== 'estimate') e.counting = 'Loose sheets can only be estimated';
    if (!isInt(t.expected) || t.expected < 1 || t.expected > maxExpected(t)) e.expected = 'Enter a whole number from 1 to ' + maxExpected(t);
    if (t.counting === 'estimate' && (!isInt(t.n_sample) || t.n_sample < MIN_SAMPLE || t.n_sample > 200)) e.n_sample = 'Weigh a sample of ' + MIN_SAMPLE + ' to 200 sheets';
    return { ok: Object.keys(e).length === 0, errors: e };
  }

  /* The verdict for a weight, by the shared counting rule. */
  function evaluate(type, net_g, expected, extra) {
    var o = Object.assign({ net_g: net_g, expected: expected, apw_g: type.unit_g }, extra || {});
    if (type.counting === 'estimate') { o.n_sample = type.n_sample; return rules.estimateSheets(o); }
    return rules.evaluateBooklet(o);
  }

  /* draft: { paper_type, bundle_id, stage, expected, net_g|null, note, reading|null }.
     reading is an accepted record from a scale; its own verdict is kept. */
  function validateDraft(d, types) {
    var e = {};
    var t = findType(types, d.paper_type);
    if (!t) e.paper_type = 'Choose a paper type';
    if (!BUNDLE.test(d.bundle_id || '')) e.bundle_id = 'Use letters, digits, - and _ (up to 32)';
    else if (!d.reading && privacyIssue(d.bundle_id)) e.bundle_id = privacyIssue(d.bundle_id);
    if (schema.STAGES.indexOf(d.stage) < 0) e.stage = 'Choose a handover';
    if (!isInt(d.expected) || d.expected < 1 || d.expected > maxExpected(t)) e.expected = 'Enter a whole number from 1 to ' + maxExpected(t);
    if (d.net_g !== null && d.net_g !== undefined && !(typeof d.net_g === 'number' && isFinite(d.net_g) && d.net_g >= 0 && d.net_g <= 5000)) e.net_g = 'Enter a weight from 0 to 5,000 g, or leave it empty';
    var note = String(d.note || '');
    if (note.length > 200) e.note = 'Keep the note under 200 characters';
    else if (privacyIssue(note)) e.note = privacyIssue(note);
    return { ok: Object.keys(e).length === 0, errors: e };
  }

  function judge(d, type) {
    if (d.reading) return rules.verdictFromRecord(d.reading);
    if (d.net_g === null || d.net_g === undefined) return null;
    return evaluate(type, d.net_g, d.expected);
  }

  function nextCode(records) {
    var max = 0;
    records.forEach(function (r) { var m = /^PR-(\d+)$/.exec(r.code); if (m) max = Math.max(max, +m[1]); });
    return 'PR-' + ('000' + (max + 1)).slice(-Math.max(4, String(max + 1).length));
  }

  /* Build the stored record. The type is copied in, so recalibrating later does not rewrite history. */
  function buildRecord(d, types, opts) {
    var t = findType(types, d.paper_type), v = judge(d, t), prev = opts.previous;
    var est = v && v.mode === 'sheet';
    return {
      id: prev ? prev.id : opts.id, code: prev ? prev.code : opts.code,
      created_at: prev ? prev.created_at : opts.now, updated_at: opts.now,
      paper_type: t.slug, type_label: t.label, unit_g: d.reading && d.reading.unit_g ? d.reading.unit_g : t.unit_g, counting: t.counting,
      bundle_id: d.bundle_id, stage: d.stage, expected: d.expected,
      net_g: d.net_g === undefined ? null : d.net_g, note: String(d.note || '').trim(),
      result: v ? v.result : null, count: v ? v.count : null, u95: est && typeof v.u95 === 'number' ? Math.round(v.u95 * 100) / 100 : null,
      missing: v ? (est && v.result === 'MISSING' ? v.k : v.missing || 0) : 0, mode: t.counting === 'estimate' ? 'sheet' : 'booklet',
      reading: d.reading || null
    };
  }

  function draftFromReading(r, types) {
    var slug = r.paper_type || (r.mode === 'sheet' ? 'answer-sheet' : 'answer-booklet');
    return { paper_type: findType(types, slug) ? slug : '', bundle_id: r.bundle_id, stage: r.stage, expected: r.expected, net_g: r.net_g, note: '', reading: r };
  }

  function sameReading(a, b) { return !!a && !!b && a.scale_id === b.scale_id && a.seq === b.seq; }

  /* f: { q, type, stage, result, since } where result may be "none" and since is an ISO time. */
  function filterRecords(records, f) {
    var words = String(f.q || '').toLowerCase().split(/\s+/).filter(Boolean);
    return records.filter(function (r) {
      if (f.type && r.paper_type !== f.type) return false;
      if (f.stage && r.stage !== f.stage) return false;
      if (f.result && (f.result === 'none' ? r.result !== null : r.result !== f.result)) return false;
      if (f.since && r.created_at < f.since) return false;
      var hay = [r.code, r.bundle_id, r.type_label, schema.STAGE_LABELS[r.stage], r.note].join(' ').toLowerCase();
      return words.every(function (w) { return hay.indexOf(w) >= 0; });
    }).sort(function (a, b) { return b.created_at.localeCompare(a.created_at) || b.code.localeCompare(a.code); });
  }

  function csvCell(v) {
    var s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;   // stop spreadsheet formulas
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  /* Loose sheets leave exact_count empty and fill estimate and plus_minus instead. */
  function toCSV(records) {
    var cols = ['record', 'created_utc', 'paper_type', 'bundle', 'handover', 'expected', 'net_g', 'unit_g', 'exact_count', 'estimate', 'plus_minus_95', 'result', 'missing', 'source', 'note'];
    var rows = records.map(function (r) {
      var est = r.mode === 'sheet', known = !est || typeof r.u95 === 'number';
      return [r.code, r.created_at, r.type_label, r.bundle_id, schema.STAGE_LABELS[r.stage], r.expected, r.net_g, r.unit_g,
        est ? '' : r.count, est && known && r.count !== null ? 'about ' + r.count : '', est && known ? Math.max(1, Math.ceil(r.u95 - 1e-9)) : '',
        r.result || 'not weighed', r.missing ? (est ? 'about ' : '') + r.missing : '',
        r.reading ? 'simulated scale ' + r.reading.scale_id : 'entered by hand', r.note].map(csvCell).join(',');
    });
    return [cols.join(',')].concat(rows).join('\r\n') + '\r\n';
  }

  return { MIN_SAMPLE: MIN_SAMPLE, defaultTypes: defaultTypes, findType: findType, slugify: slugify, noun: noun, maxExpected: maxExpected,
    privacyIssue: privacyIssue, validateType: validateType, evaluate: evaluate, validateDraft: validateDraft, judge: judge,
    nextCode: nextCode, buildRecord: buildRecord, draftFromReading: draftFromReading, sameReading: sameReading,
    filterRecords: filterRecords, csvCell: csvCell, toCSV: toCSV };
});
