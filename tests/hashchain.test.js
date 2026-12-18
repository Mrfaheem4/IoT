'use strict';
// Hash chain: SHA-256 known answers, both SHA-256 paths equal (pure JS vs Web Crypto vs Node crypto),
// canonical JSON, chain verify / tamper, HMAC, and the ingest checks (replay, spoof).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const nodeCrypto = require('node:crypto');
const JS = path.join(__dirname, '..', 'web', 'dashboard', 'js');
const sha = require(path.join(JS, 'sha256.js'));
const hc = require(path.join(JS, 'hashchain.js'));

const KEY = 'demo-only-not-secure';
const nodeSha = (s) => nodeCrypto.createHash('sha256').update(s, 'utf8').digest('hex');
const nodeHmac = (k, s) => nodeCrypto.createHmac('sha256', k).update(s, 'utf8').digest('hex');
const subtle = globalThis.crypto && globalThis.crypto.subtle;

const KAT = [
  ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
  ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
  ['abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq', '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'],
  ['The quick brown fox jumps over the lazy dog', 'd7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592']
];

function sampleRecords() {
  const stages = ['hall', 'office_in', 'faculty', 'office_out'];
  const nets = [1600, 1600, 1560, 1560];
  return stages.map((stage, i) => ({
    v: 1, scale_id: 'DEMO-SCALE-01', seq: 10 + i, ts: `2026-12-28T09:${10 + i * 7}:00Z`,
    bundle_id: 'DEMO-0007', stage, expected: 40, net_g: nets[i], count: Math.round(nets[i] / 40),
    result: nets[i] === 1600 ? 'OK' : 'MISSING', missing: nets[i] === 1600 ? 0 : 1, mode: 'booklet', u95: null
  }));
}

function inputs() {
  const s = [];
  for (const [m] of KAT) s.push(m);
  s.push('a'.repeat(55), 'a'.repeat(56), 'a'.repeat(63), 'a'.repeat(64), 'a'.repeat(65), 'a'.repeat(1000));
  s.push('Ünïcødé ✓ اردو 😀', hc.canonical(sampleRecords()[0]));
  return s;
}

test.describe('SHA-256', () => {
  for (const [msg, want] of KAT) {
    test(`known answer: "${msg.slice(0, 20)}"`, () => assert.equal(sha.sha256Hex(msg), want));
  }

  test('one million "a" (FIPS 180-2 long vector)', () => {
    assert.equal(sha.sha256Hex('a'.repeat(1000000)), 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0');
  });

  test('pure-JS path equals Node crypto on every input, including padding edges and Unicode', () => {
    for (const m of inputs()) assert.equal(sha.sha256Hex(m), nodeSha(m), JSON.stringify(m.slice(0, 30)));
  });

  test('pure-JS path equals Web Crypto (crypto.subtle) on every input', { skip: !subtle && 'no crypto.subtle in this Node' }, async () => {
    for (const m of inputs()) {
      const js = await hc.sha256Hex(m, 'js');
      const wc = await hc.sha256Hex(m, 'subtle');
      assert.equal(js, wc);
      assert.equal(js, nodeSha(m));
    }
  });
});

test.describe('HMAC-SHA256', () => {
  test('RFC 4231 test case 2', () => {
    assert.equal(sha.hmacHex('Jefe', 'what do ya want for nothing?'), '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843');
  });
  test('long key (> 64 bytes) is hashed first', () => {
    const k = 'k'.repeat(131);
    assert.equal(sha.hmacHex(k, 'msg'), nodeHmac(k, 'msg'));
  });
  test('pure JS, Web Crypto and Node agree', async () => {
    for (const m of inputs()) {
      const js = await hc.hmacHex(KEY, m, 'js');
      assert.equal(js, nodeHmac(KEY, m));
      if (subtle) assert.equal(await hc.hmacHex(KEY, m, 'subtle'), js);
    }
  });
});

test.describe('canonical JSON', () => {
  test('stable under key reordering, no whitespace, nested objects sorted', () => {
    const a = { b: 1, a: { d: [3, { z: 1, y: 2 }], c: 'x' } };
    const b = { a: { c: 'x', d: [3, { y: 2, z: 1 }] }, b: 1 };
    assert.equal(hc.canonical(a), hc.canonical(b));
    assert.equal(hc.canonical(a), '{"a":{"c":"x","d":[3,{"y":2,"z":1}]},"b":1}');
  });
  test('signing string drops hash and hmac only', () => {
    const s = hc.signingString({ hash: 'x', hmac: 'y', prev_hash: 'p', a: 1 });
    assert.equal(s, '{"a":1,"prev_hash":"p"}');
  });
});

for (const eng of ['js', 'subtle']) {
  test.describe(`hash chain (${eng} engine)`, { skip: eng === 'subtle' && !subtle && 'no crypto.subtle' }, () => {
    test.beforeEach(() => { hc.engine.force = eng; });
    test.afterEach(() => { hc.engine.force = null; });

    test('linked chain verifies; first prev_hash is 64 zeros; hash formula is as documented', async () => {
      const chain = await hc.linkChain(sampleRecords(), KEY);
      assert.equal(chain[0].prev_hash, hc.ZERO);
      for (let i = 1; i < chain.length; i++) assert.equal(chain[i].prev_hash, chain[i - 1].hash);
      // hash = SHA-256(canonical(record without hash, hmac) + prev_hash), checked with Node crypto
      for (const r of chain) {
        assert.equal(r.hash, nodeSha(hc.signingString(r) + r.prev_hash));
        assert.equal(r.hmac, nodeHmac(KEY, hc.signingString(r)));
      }
      const res = await hc.verifyChain(chain, KEY);
      assert.ok(res.every((x) => x.ok));
    });

    test('changing any field of record k breaks record k and every later link', async () => {
      const base = await hc.linkChain(sampleRecords(), KEY);
      const fields = ['net_g', 'count', 'stage', 'ts', 'seq', 'expected', 'result'];
      for (let k = 0; k < base.length; k++) {
        for (const f of fields) {
          const chain = base.map((r) => ({ ...r }));
          chain[k][f] = typeof chain[k][f] === 'number' ? chain[k][f] + 1 : chain[k][f] + 'x';
          const res = await hc.verifyChain(chain, KEY);
          for (let i = 0; i < chain.length; i++) {
            assert.equal(res[i].ok, i < k, `k=${k} field=${f} i=${i}`);
          }
          assert.equal(res[k].hashOk, false);
          if (k + 1 < chain.length) assert.equal(res[k + 1].linkOk, false);
        }
      }
    });

    test('re-hashing a tampered record without the key is caught by the HMAC', async () => {
      const chain = await hc.linkChain(sampleRecords(), KEY);
      const forged = chain.map((r) => ({ ...r }));
      forged[2].net_g = 1600; forged[2].count = 40; forged[2].result = 'OK'; forged[2].missing = 0;
      // attacker recomputes hashes from record 2 onward but cannot recompute the HMAC
      let prev = forged[1].hash;
      for (let i = 2; i < forged.length; i++) {
        forged[i].prev_hash = prev;
        forged[i].hash = await hc.computeHash(forged[i]);
        prev = forged[i].hash;
      }
      const noKey = await hc.verifyChain(forged, null);
      assert.ok(noKey.every((x) => x.hashOk && x.linkOk), 'without a key the forged chain looks consistent');
      const withKey = await hc.verifyChain(forged, KEY);
      assert.equal(withKey[2].hmacOk, false);
      assert.equal(withKey[2].ok, false);
    });
  });
}

test.describe('ingest checks (Processing layer role)', () => {
  test('accepts a good chain in order, rejects a replay and a spoof', async () => {
    const chain = await hc.linkChain(sampleRecords(), KEY);
    const ctx = { key: KEY };
    for (const r of chain) {
      const res = await hc.ingest(r, ctx);
      assert.equal(res.accepted, true, res.reason);
    }
    const replay = await hc.ingest(chain[1], ctx);
    assert.equal(replay.accepted, false);
    assert.match(replay.reason, /^replay/);

    const spoof = { ...chain[3], seq: 99, net_g: 1600, count: 40, result: 'OK', missing: 0 };
    const res = await hc.ingest(spoof, ctx);
    assert.equal(res.accepted, false);
    assert.match(res.reason, /bad HMAC/);

    const unsigned = { ...chain[3], seq: 100 };
    delete unsigned.hmac;
    assert.match((await hc.ingest(unsigned, ctx)).reason, /unsigned/);
  });

  test('a device that sends hash: null is linked by ingest (no key configured)', async () => {
    const recs = sampleRecords();
    const ctx = { key: null };
    const out = [];
    for (const r of recs) {
      const res = await hc.ingest({ ...r, hash: null }, ctx);
      assert.equal(res.accepted, true);
      assert.equal(res.linkedByIngest, true);
      out.push(res.record);
    }
    const v = await hc.verifyChain(out, null);
    assert.ok(v.every((x) => x.ok));
  });

  test('rejects a record whose prev_hash skips a link', async () => {
    const chain = await hc.linkChain(sampleRecords(), KEY);
    const ctx = { key: KEY };
    await hc.ingest(chain[0], ctx);
    const res = await hc.ingest(chain[2], ctx);
    assert.equal(res.accepted, false);
    assert.match(res.reason, /broken link/);
  });

  test('rejects an invalid record by schema', async () => {
    const res = await hc.ingest({ v: 1, stage: 'kitchen' }, { key: KEY });
    assert.equal(res.accepted, false);
    assert.match(res.reason, /^schema/);
  });
});
