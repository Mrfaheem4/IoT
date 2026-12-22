/* hashchain.js: canonical JSON, record hashing, HMAC, chain linking and verification,
   and the ingest checks (schema, HMAC, replay by seq, chain link).
   In the PROPOSED design these checks run on the server (layer 4, Processing).
   In this PROTOTYPE the dashboard plays that role.
   Uses crypto.subtle when present (secure contexts), else the pure-JS sha256.js. Both give the same hex. */
(function (root, factory) {
  var deps;
  if (typeof module === 'object' && module.exports) {
    deps = { sha: require('./sha256.js'), schema: require('./schema.js') };
    module.exports = factory(deps, root);
  } else {
    root.ECS = root.ECS || {};
    deps = { sha: root.ECS.sha256, schema: root.ECS.schema };
    root.ECS.hashchain = factory(deps, root);
  }
})(typeof self !== 'undefined' ? self : this, function (deps, root) {
  'use strict';

  var ZERO = new Array(65).join('0');
  var EXCLUDE = { hash: true, hmac: true };
  var engine = { force: null }; // null = auto, 'js' or 'subtle'

  function getSubtle() {
    var c = (typeof globalThis !== 'undefined' && globalThis.crypto) || (root && root.crypto);
    return c && c.subtle ? c.subtle : null;
  }

  function activeEngine() {
    if (engine.force) return engine.force;
    return getSubtle() ? 'subtle' : 'js';
  }

  /* Canonical JSON: object keys sorted, no whitespace. Arrays keep order. */
  function canonical(value) {
    if (value === null || typeof value !== 'object') {
      if (typeof value === 'number' && !isFinite(value)) return 'null';
      return JSON.stringify(value === undefined ? null : value);
    }
    if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
    var keys = Object.keys(value).filter(function (k) { return value[k] !== undefined; }).sort();
    return '{' + keys.map(function (k) { return JSON.stringify(k) + ':' + canonical(value[k]); }).join(',') + '}';
  }

  /* The string that is hashed and signed: the record without hash and hmac. */
  function signingString(rec) {
    var copy = {};
    Object.keys(rec).forEach(function (k) { if (!EXCLUDE[k]) copy[k] = rec[k]; });
    return canonical(copy);
  }

  function bufToHex(buf) { return deps.sha.hex(new Uint8Array(buf)); }

  function sha256Hex(str, which) {
    var eng = which || activeEngine();
    var subtle = getSubtle();
    if (eng === 'subtle' && subtle) {
      return subtle.digest('SHA-256', deps.sha.utf8(str)).then(bufToHex);
    }
    return Promise.resolve(deps.sha.sha256Hex(str));
  }

  var keyCache = {};
  function hmacHex(key, str, which) {
    var eng = which || activeEngine();
    var subtle = getSubtle();
    if (eng === 'subtle' && subtle) {
      var p = keyCache[key] || (keyCache[key] = subtle.importKey('raw', deps.sha.utf8(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']));
      return p.then(function (k) { return subtle.sign('HMAC', k, deps.sha.utf8(str)); }).then(bufToHex);
    }
    return Promise.resolve(deps.sha.hmacHex(key, str));
  }

  /* hash = SHA-256( canonical(record without hash, hmac) + prev_hash ) */
  function computeHash(rec, which) {
    return sha256Hex(signingString(rec) + (rec.prev_hash || ZERO), which);
  }

  function computeHmac(rec, key, which) { return hmacHex(key, signingString(rec), which); }

  /* Does the HMAC cover this stored record? A device that does not chain signs its record before
     ingest adds prev_hash, so that form is accepted too. The link itself is checked by the hash. */
  function hmacMatches(rec, key) {
    return computeHmac(rec, key).then(function (m) {
      if (m === rec.hmac) return true;
      var asSent = Object.assign({}, rec);
      delete asSent.prev_hash;
      return computeHmac(asSent, key).then(function (m2) { return m2 === rec.hmac; });
    });
  }

  /* Sign a record as a device would: sets prev_hash (if missing), hash and hmac. */
  function seal(rec, prevHash, key) {
    var r = Object.assign({}, rec);
    r.prev_hash = prevHash || r.prev_hash || ZERO;
    delete r.hash; delete r.hmac;
    return computeHash(r).then(function (h) {
      r.hash = h;
      return key ? computeHmac(r, key) : null;
    }).then(function (m) { if (m) r.hmac = m; return r; });
  }

  /* Link an ordered list of records of ONE bundle into a chain (first prev_hash = 64 zeros). */
  function linkChain(records, key) {
    var out = [], prev = ZERO, p = Promise.resolve();
    records.forEach(function (rec) {
      p = p.then(function () { return seal(rec, prev, key); })
           .then(function (s) { out.push(s); prev = s.hash; });
    });
    return p.then(function () { return out; });
  }

  /* Verify one bundle's chain. The verifier recomputes every hash from the content and the
     RECOMPUTED previous hash, so a change to any record breaks that link and every later one.
     Returns [{ok, hashOk, linkOk, hmacOk, expectedHash, reason}] in the same order. */
  function verifyChain(records, key) {
    var res = [], expectedPrev = ZERO, broken = false, p = Promise.resolve();
    records.forEach(function (rec) {
      p = p.then(function () {
        return Promise.all([computeHash(rec), key && rec.hmac ? hmacMatches(rec, key) : Promise.resolve(false)]);
      }).then(function (v) {
        var h = v[0];
        var linkOk = rec.prev_hash === expectedPrev;
        var hashOk = rec.hash === h;
        var hmacOk = key ? v[1] : null;
        var reasons = [];
        if (!hashOk) reasons.push('content changed (hash mismatch)');
        if (!linkOk) reasons.push('broken link (prev_hash does not match the recomputed previous hash)');
        if (key && !hmacOk) reasons.push('bad HMAC');
        var selfOk = hashOk && linkOk && (hmacOk !== false);
        // Once one link is broken, nothing after it can be trusted.
        if (selfOk && broken) reasons.push('after a broken link: cannot be trusted');
        res.push({ ok: selfOk && !broken, selfOk: selfOk, afterBreak: broken, hashOk: hashOk, linkOk: linkOk, hmacOk: hmacOk,
                   expectedHash: h, reason: reasons.join('; ') || null });
        if (!selfOk) broken = true;
        expectedPrev = h;
      });
    });
    return p.then(function () { return res; });
  }

  /* Ingest: the checks a server would run on each incoming record.
     ctx = { key, lastSeq: {scale_id: n}, lastHash: {bundle_id: hex} } (mutated on accept).
     Resolves { accepted: bool, record, reason } */
  function ingest(rec, ctx) {
    ctx.lastSeq = ctx.lastSeq || {};
    ctx.lastHash = ctx.lastHash || {};
    var v = deps.schema.validate(rec);
    if (!v.ok) return Promise.resolve({ accepted: false, record: rec, reason: 'schema: ' + v.errors.join(', ') });
    var last = ctx.lastSeq[rec.scale_id];
    if (typeof last === 'number' && rec.seq <= last) {
      return Promise.resolve({ accepted: false, record: rec, reason: 'replay: seq ' + rec.seq + ' <= last seq ' + last });
    }
    var hm = ctx.key && rec.hmac ? computeHmac(rec, ctx.key) : Promise.resolve(null);
    return hm.then(function (m) {
      if (ctx.key) {
        if (!rec.hmac) return { accepted: false, record: rec, reason: 'unsigned: no HMAC' };
        if (m !== rec.hmac) return { accepted: false, record: rec, reason: 'bad HMAC (spoofed or altered)' };
      }
      var prev = ctx.lastHash[rec.bundle_id] || ZERO;
      // A device that does not hash (hash: null) gets linked here, as the Processing layer would.
      var linked = Object.assign({}, rec);
      var p;
      if (!rec.hash) {
        linked.prev_hash = prev;
        p = computeHash(linked).then(function (h) { linked.hash = h; return null; });
      } else {
        p = computeHash(rec).then(function (h) {
          if (h !== rec.hash) return 'hash mismatch';
          if (rec.prev_hash !== prev) return 'broken link: prev_hash does not match the last accepted record of ' + rec.bundle_id;
          return null;
        });
      }
      return p.then(function (err) {
        if (err) return { accepted: false, record: rec, reason: err };
        ctx.lastSeq[rec.scale_id] = rec.seq;
        ctx.lastHash[rec.bundle_id] = linked.hash;
        return { accepted: true, record: linked, reason: null, linkedByIngest: !rec.hash };
      });
    });
  }

  return {
    ZERO: ZERO, engine: engine, activeEngine: activeEngine,
    canonical: canonical, signingString: signingString,
    sha256Hex: sha256Hex, hmacHex: hmacHex,
    computeHash: computeHash, computeHmac: computeHmac,
    seal: seal, linkChain: linkChain, verifyChain: verifyChain, ingest: ingest
  };
});
