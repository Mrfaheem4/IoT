/* Builds the Velxio project of the ECS Scale Pro.
     node make-vlx.js [prefix] [--broker host] [--port n] > ecs-scale-pro.vlx
   Open it in Velxio with File > Import project. The chips are compiled by Velxio on Run. */
'use strict';
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
const PREFIX_RE = /^ecs-demo-[0-9a-f]{10}$/;
const HOST_RE = /^[A-Za-z0-9.-]{1,253}$/;

function setLine(src, from, to) {
  if (src.split(from).length !== 2) throw new Error('sketch line not found once: ' + from);
  return src.replace(from, to);
}

function buildVlx(prefix, opts) {
  const o = opts || {};
  if (!PREFIX_RE.test(prefix)) throw new Error('prefix must look like ecs-demo-<10 hex>');
  let sketch = setLine(read('ecs_scale_pro.ino'), 'TOPIC_PREFIX = "ecs-demo-0000000000";', 'TOPIC_PREFIX = "' + prefix + '";');
  if (o.broker) {
    if (!HOST_RE.test(o.broker)) throw new Error('bad broker host');
    sketch = setLine(sketch, 'MQTT_BROKER  = "broker.hivemq.com";', 'MQTT_BROKER  = "' + o.broker + '";');
  }
  if (o.port) sketch = setLine(sketch, 'MQTT_PORT    = 1883;', 'MQTT_PORT    = ' + Number(o.port) + ';');

  const B = 'esp32';
  const part = (metadataId, id, x, y, properties) => ({ metadataId, id, x, y, properties: properties || {} });
  const chip = (id, file, x, y) => {
    const json = read('chips/' + file + '.chip.json');
    const attrs = {};
    JSON.parse(json).attributes.forEach((a) => { attrs[a.name] = a.default; });
    return part('custom-chip', id, x, y, { chipName: JSON.parse(json).name, sourceC: read('chips/' + file + '.chip.c'), chipJson: json, wasmBase64: '', attrs });
  };
  const pot = (id, x, y, max, value, label) => part('potentiometer', id, x, y, { min: 0, max, step: 1, value, label });
  const components = [
    part('ili9341', 'tft', 460, -330, { rotation: 270 }), part('membrane-keypad', 'keypad', -330, 40),
    chip('tray', 'quad_load_cell', 420, 60), chip('scanner', 'label_scanner', 420, 330),
    part('mpu6050', 'motion', -300, 420, { ad0: '1' }), part('ds3231', 'clock', -140, 420), part('dht22', 'climate', 0, 420),
    // the world: what lies on the tray
    pot('mass', 700, 40, 6000, 0, 'mass 0-6000 g'), pot('posx', 700, 140, 400, 200, 'x -200..200 mm'),
    pot('posy', 700, 240, 400, 200, 'y -200..200 mm'), pot('gauge', 820, 40, 1000, 0, 'thickness 0-100 mm'),
    pot('label', 700, 340, 6, 0, 'label 1-7'),
    part('slide-switch', 'cut', 820, 160, { value: 0 }), part('slide-switch', 'case', 820, 240, { value: 0 }),
    part('pushbutton', 'scan', 820, 340, { color: 'blue' }), part('resistor', 'r-scan', 820, 420, { value: '10000' }),
    part('buzzer', 'buzzer', 160, 420)
  ];
  const wires = [];
  const C = { v: '#e08a5c', g: '#1b2238', s: '#8f98ad' };
  const w = (a, ap, b, bp, c) => wires.push({ id: 'w' + (wires.length + 1), start: { componentId: a, pinName: ap }, end: { componentId: b, pinName: bp }, color: C[c || 's'] });
  const power = (id, v, g) => { w(B, '3V3', id, v || 'VCC', 'v'); w(B, 'GND', id, g || 'GND', 'g'); };

  power('tray'); w(B, '12', 'tray', 'SCK');
  [['VP', 'DT1'], ['VN', 'DT2'], ['35', 'DT3'], ['17', 'DT4']].forEach((p) => w(B, p[0], 'tray', p[1]));
  power('scanner'); w(B, '16', 'scanner', 'TXD');
  power('tft'); w(B, '18', 'tft', 'SCK'); w(B, '23', 'tft', 'MOSI'); w(B, 'GND', 'tft', 'CS', 'g'); w(B, '5', 'tft', 'D/C');
  w(B, '3V3', 'tft', 'RST', 'v'); w(B, '3V3', 'tft', 'LED', 'v');
  [['13', 'R1'], ['14', 'R2'], ['27', 'R3'], ['26', 'R4'], ['25', 'C1'], ['33', 'C2'], ['32', 'C3'], ['4', 'C4']].forEach((p) => w(B, p[0], 'keypad', p[1]));
  power('motion'); w(B, '21', 'motion', 'SDA'); w(B, '22', 'motion', 'SCL'); w(B, '3V3', 'motion', 'AD0', 'v');
  power('clock'); w(B, '21', 'clock', 'SDA'); w(B, '22', 'clock', 'SCL');
  power('climate'); w(B, '19', 'climate', 'SDA');
  ['mass', 'posx', 'posy', 'gauge', 'label'].forEach((id) => power(id));
  w('mass', 'SIG', 'tray', 'MASS'); w('posx', 'SIG', 'tray', 'POSX'); w('posy', 'SIG', 'tray', 'POSY');
  w('gauge', 'SIG', B, '34'); w('label', 'SIG', 'scanner', 'SEL');
  w(B, 'GND', 'cut', '1', 'g'); w('cut', '2', 'tray', 'CUT'); w(B, '3V3', 'cut', '3', 'v');
  w(B, 'GND', 'case', '1', 'g'); w('case', '2', B, '15'); w(B, '3V3', 'case', '3', 'v');
  w(B, '3V3', 'scan', '1.l', 'v'); w('scan', '2.l', 'scanner', 'TRIG'); w('scanner', 'TRIG', 'r-scan', '1'); w('r-scan', '2', B, 'GND', 'g');
  w(B, '2', 'buzzer', '1'); w('buzzer', '2', B, 'GND', 'g');

  return {
    format: 'velxio-project', version: 1, exportedAt: new Date().toISOString(), name: 'ecs-scale-pro',
    boards: [{ id: B, boardKind: 'esp32', x: 50, y: 50, activeFileGroupId: 'group-esp32', languageMode: 'arduino', serialBaudRate: 0,
      libraries: ['PubSubClient', 'Keypad', 'DHT sensor library', 'Adafruit Unified Sensor', 'Adafruit GFX Library', 'Adafruit BusIO', 'Adafruit ILI9341'] }],
    fileGroups: { 'group-esp32': [{ name: 'sketch.ino', content: sketch }, { name: 'scale_math.h', content: read('scale_math.h') }] },
    components, wires, activeBoardId: B
  };
}
module.exports = { buildVlx, PREFIX_RE };

if (require.main === module) {
  const a = process.argv.slice(2);
  const flag = (n) => { const i = a.indexOf(n); return i < 0 ? undefined : a.splice(i, 2)[1]; };
  const broker = flag('--broker'), port = flag('--port');
  process.stdout.write(JSON.stringify(buildVlx(a[0] || 'ecs-demo-0000000000', { broker, port }), null, 1) + '\n');
}
