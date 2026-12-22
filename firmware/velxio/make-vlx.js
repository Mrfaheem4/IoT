/* make-vlx.js: build the Velxio project (.vlx) for the simulated ESP32 scale.
   Used by the desktop app (with the app's own topic prefix) and from the command line:
     node firmware/velxio/make-vlx.js [prefix] > ecs-scale.vlx
   simulations/velxio/build_sensor.py builds the same circuit through Velxio's MCP server.
   The circuit follows the ESP32 pin map in the build manual. */
'use strict';
const fs = require('fs');
const path = require('path');

const SKETCH = path.join(__dirname, 'ecs_scale_esp32', 'ecs_scale_esp32.ino');
const chipFile = (ext) => fs.readFileSync(path.join(__dirname, 'ecs_scale_esp32', 'hx711_load_cell.chip.' + ext), 'utf8');
const PREFIX_RE = /^ecs-demo-[0-9a-f]{10}$/;

function wire(id, a, ap, b, bp, color) {
  return { id: id, start: { componentId: a, pinName: ap }, end: { componentId: b, pinName: bp }, color: color };
}

function buildVlx(prefix) {
  if (!PREFIX_RE.test(prefix)) throw new Error('prefix must look like ecs-demo-<10 hex>');
  const sketch = fs.readFileSync(SKETCH, 'utf8')
    .replace('const char* TOPIC_PREFIX = "ecs-demo-0000000000";', 'const char* TOPIC_PREFIX = "' + prefix + '";');
  const B = 'esp32';
  const components = [
    // Velxio's ESP32 emulator refuses its stock HX711 part, so this chip plays one.
    // Velxio compiles it from sourceC on Run. The knob sets the weight in grams.
    { metadataId: 'custom-chip', id: 'hx711', x: 520, y: 40, properties: { chipName: 'HX711 load cell', sourceC: chipFile('c'), chipJson: chipFile('json'), wasmBase64: '', attrs: {} } },
    { metadataId: 'potentiometer', id: 'load', x: 780, y: 50, properties: { min: 0, max: 6000, step: 10, value: 0, label: 'load 0-6000 g' } },
    { metadataId: 'lcd1602-i2c', id: 'lcd', x: 520, y: 220, properties: {} },
    { metadataId: 'membrane-keypad', id: 'keypad', x: 50, y: 350, properties: {} },
    { metadataId: 'resistor', id: 'r-g', x: 380, y: 400, properties: { value: '220' } },
    { metadataId: 'resistor', id: 'r-r', x: 450, y: 400, properties: { value: '220' } },
    { metadataId: 'resistor', id: 'r-y', x: 520, y: 400, properties: { value: '220' } },
    { metadataId: 'led', id: 'led-g', x: 380, y: 460, properties: { color: 'green', label: 'OK' } },
    { metadataId: 'led', id: 'led-r', x: 450, y: 460, properties: { color: 'red', label: 'MISSING' } },
    { metadataId: 'led', id: 'led-y', x: 520, y: 460, properties: { color: 'yellow', label: 'CHECK' } },
    { metadataId: 'buzzer', id: 'buzzer', x: 620, y: 440, properties: {} }
  ];
  const red = '#ff4444', black = '#000000', blue = '#22aaff', orange = '#ff8800', purple = '#cc44cc', green = '#22cc66';
  const wires = [
    wire('w-hx-vcc', B, '3V3', 'hx711', 'VCC', red),
    wire('w-hx-gnd', B, 'GND', 'hx711', 'GND', black),
    wire('w-hx-dt', B, '16', 'hx711', 'DT', blue),
    wire('w-hx-sck', B, '17', 'hx711', 'SCK', orange),
    wire('w-ld-vcc', B, '3V3', 'load', 'VCC', red),
    wire('w-ld-gnd', B, 'GND', 'load', 'GND', black),
    wire('w-ld-sig', 'load', 'SIG', 'hx711', 'LOAD', green),
    wire('w-lcd-vcc', B, '3V3', 'lcd', 'VCC', red),
    wire('w-lcd-gnd', B, 'GND', 'lcd', 'GND', black),
    wire('w-lcd-sda', B, '21', 'lcd', 'SDA', blue),
    wire('w-lcd-scl', B, '22', 'lcd', 'SCL', orange),
    wire('w-r1', B, '13', 'keypad', 'R1', purple),
    wire('w-r2', B, '14', 'keypad', 'R2', purple),
    wire('w-r3', B, '27', 'keypad', 'R3', purple),
    wire('w-r4', B, '26', 'keypad', 'R4', purple),
    wire('w-c1', B, '25', 'keypad', 'C1', green),
    wire('w-c2', B, '33', 'keypad', 'C2', green),
    wire('w-c3', B, '32', 'keypad', 'C3', green),
    wire('w-c4', B, '4', 'keypad', 'C4', green),
    wire('w-g1', B, '18', 'r-g', '1', blue), wire('w-g2', 'r-g', '2', 'led-g', 'A', blue), wire('w-g3', 'led-g', 'C', B, 'GND', black),
    wire('w-rr1', B, '19', 'r-r', '1', blue), wire('w-rr2', 'r-r', '2', 'led-r', 'A', blue), wire('w-rr3', 'led-r', 'C', B, 'GND', black),
    wire('w-y1', B, '23', 'r-y', '1', blue), wire('w-y2', 'r-y', '2', 'led-y', 'A', blue), wire('w-y3', 'led-y', 'C', B, 'GND', black),
    wire('w-bz1', B, '2', 'buzzer', '1', orange), wire('w-bz2', 'buzzer', '2', B, 'GND', black)
  ];
  return {
    format: 'velxio-project',
    version: 1,
    exportedAt: new Date().toISOString(),
    name: 'ecs-scale-esp32',
    boards: [{
      id: B, boardKind: 'esp32', x: 50, y: 50, activeFileGroupId: 'group-esp32',
      languageMode: 'arduino', serialBaudRate: 0,
      libraries: ['PubSubClient', 'Keypad', 'LiquidCrystal I2C']
    }],
    fileGroups: { 'group-esp32': [{ name: 'sketch.ino', content: sketch }] },
    components: components,
    wires: wires,
    activeBoardId: B
  };
}

module.exports = { buildVlx: buildVlx, PREFIX_RE: PREFIX_RE };

if (require.main === module) {
  const prefix = process.argv[2] || 'ecs-demo-0000000000';
  process.stdout.write(JSON.stringify(buildVlx(prefix), null, 2) + '\n');
}
