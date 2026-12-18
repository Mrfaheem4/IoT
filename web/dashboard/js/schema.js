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
                'result', 'missing', 'mode', 'u95', 'prev_hash', 'hash', 'hmac'];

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
    return { ok: e.length === 0, errors: e };
  }

  return { STAGES: STAGES, STAGE_LABELS: STAGE_LABELS, RESULTS: RESULTS, MODES: MODES, FIELDS: FIELDS, validate: validate };
});
