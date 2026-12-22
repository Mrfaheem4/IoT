/* The desktop app must listen on the broker the Velxio sketches publish to. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const hosts = (text) => [...new Set(text.match(/broker\.[a-z0-9.-]+\.[a-z]+/g))];

for (const sketch of ['ecs_scale_esp32', 'ecs_scale_pro']) {
  test(`desktop app and ${sketch} use the same broker`, () => {
    const ino = read(`firmware/velxio/${sketch}/${sketch}.ino`).match(/MQTT_BROKER\s*=\s*"([^"]+)"/)[1];
    assert.deepEqual(hosts(read('desktop/src/lib/core.js')), [ino]);
    assert.deepEqual(hosts(read('desktop/index.html')), [ino]);
  });
}
