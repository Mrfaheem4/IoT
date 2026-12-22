/* Small JSON files in the app's data folder. A save writes a temporary file and renames it, and
   keeps the previous version as .bak, so a crash cannot leave a half-written file behind. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const NAMES = ['papers', 'custody', 'settings'];

function createStorage(dir) {
  const file = (name) => {
    if (!NAMES.includes(name)) throw new Error('unknown data file: ' + name);
    return path.join(dir, name + '.json');
  };
  const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

  function load(name) {
    const f = file(name);
    if (!fs.existsSync(f) && !fs.existsSync(f + '.bak')) return { data: null, recovered: false };
    try { return { data: read(f), recovered: false }; } catch { /* try the previous version */ }
    if (fs.existsSync(f)) fs.renameSync(f, `${f}.damaged-${Date.now()}`);
    try { return { data: read(f + '.bak'), recovered: true }; } catch { return { data: null, recovered: true }; }
  }

  function save(name, data) {
    const f = file(name), tmp = f + '.tmp';
    fs.mkdirSync(dir, { recursive: true });
    const fd = fs.openSync(tmp, 'w');
    try { fs.writeFileSync(fd, JSON.stringify(data)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    if (fs.existsSync(f)) fs.copyFileSync(f, f + '.bak');
    fs.renameSync(tmp, f);
  }

  return { dir, load, save };
}

module.exports = { createStorage, NAMES };
