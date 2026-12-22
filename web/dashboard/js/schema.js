/* schema.js: record field list and validation (v1). UMD. See docs/DATA_MODEL.md. */
(function (root, factory) {
  var mod = factory();
  if (typeof module === 'object' && module.exports) { module.exports = mod; }
  else { root.ECS = root.ECS || {}; root.ECS.schema = mod; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STAGES = ['hall', 'office_in', 'faculty', 'office_out'];
  var STAGE_LABELS = { hall: 'Exam hall', office_in: 'Exam office (in)', faculty: 'Faculty', office_out: 'Exam office (return)' };
  var RESULTS = ['OK', 'MISSING', 'EXTRA', 'CHECK', 'WITHIN', 'RECAL'];
  var MODES = ['booklet', 'sheet'];
  var HEX64 = /^[0-9a-f]{64}$/;

  var FIELDS = ['v', 'scale_id', 'seq', 'ts', 'bundle_id', 'stage', 'expected', 'net_g', 'count',
                'result', 'missing', 'mode', 'u95', 'paper_type', 'unit_g', 'prev_hash', 'hash', 'hmac'];

  /* Optional fields: a record without them is still valid. When present they are part of the
     canonical JSON, so the hash and the HMAC cover them. */
  var OPTIONAL_FIELDS = ['paper_type', 'unit_g'];
  var SLUG = /^(?=.{1,32}$)[a-z0-9]+(-[a-z0-9]+)*$/;
  var MAX_UNIT_G = 5000;

  /* loose: single sheets. They are only ever estimated (mode "sheet"), never counted exactly.
     unit_g here is a starting value; each user calibrates their own stock. */
  var PAPER_TYPES = [
    { slug: 'answer-booklet',      label: 'Answer booklet',       loose: false, unit_g: 40 },
    { slug: 'answer-sheet',        label: 'Loose answer sheet',   loose: true,  unit_g: 4.99 },
    { slug: 'question-paper',      label: 'Question paper',       loose: false, unit_g: 10 },
    { slug: 'mcq-sheet',           label: 'MCQ sheet',            loose: true,  unit_g: 6.2 },
    { slug: 'graph-paper',         label: 'Graph paper',          loose: true,  unit_g: 5 },
    { slug: 'supplementary-sheet', label: 'Supplementary sheet',  loose: true,  unit_g: 4.99 }
  ];

  function paperType(slug) {
    for (var i = 0; i < PAPER_TYPES.length; i++) if (PAPER_TYPES[i].slug === slug) return PAPER_TYPES[i];
    return null;
  }

  function has(r, k) { return Object.prototype.hasOwnProperty.call(r, k) && r[k] !== undefined; }
  function isTenth(x) { return Math.abs(x * 10 - Math.round(x * 10)) < 1e-6; }

  function isInt(x) { return typeof x === 'number' && isFinite(x) && Math.floor(x) === x; }

  function validate(r) {
    var e = [];
    if (!r || typeof r !== 'object' || Array.isArray(r)) return { ok: false, errors: ['not an object'] };
    if (r.v !== 1) e.push('v');
    if (typeof r.scale_id !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(r.scale_id)) e.push('scale_id');
    if (!isInt(r.seq) || r.seq < 0) e.push('seq');
    if (typeof r.ts !== 'string' || isNaN(Date.parse(r.ts))) e.push('ts');
    if (typeof r.bundle_id !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(r.bundle_id)) e.push('bundle_id');
    if (STAGES.indexOf(r.stage) < 0) e.push('stage');
    if (!isInt(r.expected) || r.expected < 1 || r.expected > 1000) e.push('expected');
    if (typeof r.net_g !== 'number' || !isFinite(r.net_g)) e.push('net_g');
    if (!(r.count === null || (isInt(r.count) && r.count >= 0))) e.push('count');
    if (RESULTS.indexOf(r.result) < 0) e.push('result');
    if (!isInt(r.missing) || r.missing < 0) e.push('missing');
    if (MODES.indexOf(r.mode) < 0) e.push('mode');
    if (!(r.u95 === null || r.u95 === undefined || (typeof r.u95 === 'number' && r.u95 >= 0))) e.push('u95');
    if (r.prev_hash !== undefined && r.prev_hash !== null && !HEX64.test(r.prev_hash)) e.push('prev_hash');
    if (r.hash !== undefined && r.hash !== null && !HEX64.test(r.hash)) e.push('hash');
    if (r.hmac !== undefined && r.hmac !== null && !HEX64.test(r.hmac)) e.push('hmac');
    if (has(r, 'paper_type')) {
      if (typeof r.paper_type !== 'string' || !SLUG.test(r.paper_type)) e.push('paper_type');
      else {
        var t = paperType(r.paper_type);
        // A loose sheet cannot be counted exactly, so a booklet-mode record of one is refused.
        if (t && t.loose && r.mode === 'booklet') e.push('mode (loose sheets must use sheet mode)');
      }
    }
    if (has(r, 'unit_g') && !(typeof r.unit_g === 'number' && isFinite(r.unit_g) && r.unit_g > 0 && r.unit_g <= MAX_UNIT_G && isTenth(r.unit_g))) e.push('unit_g');
    return { ok: e.length === 0, errors: e };
  }

  return { STAGES: STAGES, STAGE_LABELS: STAGE_LABELS, RESULTS: RESULTS, MODES: MODES, FIELDS: FIELDS,
           OPTIONAL_FIELDS: OPTIONAL_FIELDS, PAPER_TYPES: PAPER_TYPES, SLUG: SLUG, paperType: paperType, validate: validate };
});
