'use strict';
// Desktop app parts that run without Electron: the Velxio address, the data files and the floating window.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const desktop = path.join(__dirname, '..', 'desktop');
const { parseVelxioUrl, sameOrigin, DEFAULT_VELXIO_URL } = require(path.join(desktop, 'electron', 'velxio-url.cjs'));
const { createStorage } = require(path.join(desktop, 'electron', 'storage.cjs'));

test('Velxio address: accepted forms', () => {
  assert.equal(parseVelxioUrl(DEFAULT_VELXIO_URL).origin, 'http://127.0.0.1:3080');
  assert.equal(parseVelxioUrl('localhost:3080').url, 'http://localhost:3080/editor/');
  assert.equal(parseVelxioUrl('http://192.168.1.20:3080').ok, true);
  assert.equal(parseVelxioUrl('https://velxio.dev/editor/').url, 'https://velxio.dev/editor/');
});

for (const bad of ['', '   ', 'http://velxio.dev', 'file:///etc/passwd', 'javascript://x', 'http://user:pw@localhost:3080', 'http://172.32.0.1', 'http://localhost.evil.com', 'http://10.evil.com']) {
  test(`Velxio address refused: ${JSON.stringify(bad)}`, () => assert.equal(parseVelxioUrl(bad).ok, false));
}

test('origin check is exact, not a prefix match', () => {
  assert.equal(sameOrigin('http://localhost:3080/x', 'http://localhost:3080'), true);
  for (const u of ['http://localhost:30800/', 'http://localhost:3080.evil.com/', 'https://localhost:3080/', 'about:blank', 'nope']) {
    assert.equal(sameOrigin(u, 'http://localhost:3080'), false, u);
  }
});

test('data files: save, reload, recover from damage, refuse other names', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecs-store-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const s = createStorage(dir);
  assert.deepEqual(s.load('papers'), { data: null, recovered: false });
  s.save('papers', { n: 1 });
  s.save('papers', { n: 2 });
  assert.deepEqual(createStorage(dir).load('papers'), { data: { n: 2 }, recovered: false });
  fs.writeFileSync(path.join(dir, 'papers.json'), '{"n":');
  assert.deepEqual(s.load('papers'), { data: { n: 1 }, recovered: true });
  assert.ok(fs.readdirSync(dir).some((f) => f.includes('.damaged-')));
  assert.throws(() => s.load('../../x'));
  assert.throws(() => s.save('other', {}));
});

test('floating window stays inside the app', async () => {
  const { clampFloat, defaultFloat, floatHeight, MIN_W, MARGIN, TOP } = await import(path.join(desktop, 'src', 'lib', 'float.js'));
  const vp = { w: 1280, h: 800 };
  const inside = (f, v) => {
    assert.ok(f.x >= MARGIN && f.y >= TOP, JSON.stringify(f));
    assert.ok(f.x + f.w <= v.w - MARGIN && f.y + floatHeight(f.w) <= v.h - MARGIN, JSON.stringify(f));
  };
  inside(defaultFloat(vp), vp);
  for (const p of [{ x: -500, y: -500 }, { x: 9999, y: 9999 }, { x: NaN, y: undefined }]) inside(clampFloat({ ...p, w: 400 }, vp), vp);
  const small = { w: 1100, h: 640 };
  inside(clampFloat({ x: 860, y: 500, w: 5000 }, small), small);
  assert.equal(clampFloat({ x: 100, y: 100, w: 1 }, vp).w, MIN_W);
  assert.deepEqual(clampFloat({ x: 200, y: 200, w: 400 }, vp), { x: 200, y: 200, w: 400 });
});
