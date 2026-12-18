#!/usr/bin/env node
/* make-hero.js: generates the hero block diagram in the house style ("Clean cards, white page").
   Writes web/assets/diagrams/hero.svg (standalone, for the report) and inlines the same SVG into
   web/index.html between <!--HERO:START--> and <!--HERO:END-->.
   Run:  node diagrams/src/make-hero.js        (no dependencies) */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const sandbox = { self: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'web/assets/js/icons.js'), 'utf8'), sandbox);
const ICON = sandbox.self.ECS.icons.paths;

const C = { sim: '#0A5C54', simT: '#E6F4F1', prop: '#4A90E2', propInk: '#1F5FAE', propT: '#E8F0FD',
  sec: '#B45309', secT: '#FFF1DB', ink: '#1F2937', line: '#6B7280', rule: '#D1D5DB', neu: '#F5F6F8' };

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function icon(name, x, y, size, color) {
  const s = size / 24;
  return `<g transform="translate(${x} ${y}) scale(${s})" fill="none" stroke="${color || C.ink}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</g>`;
}

function badge(kind, cx, cy) {
  if (kind === 'S') return `<g><circle cx="${cx}" cy="${cy}" r="10" fill="${C.sim}"/><text x="${cx}" y="${cy + 4}" text-anchor="middle" class="b" fill="#fff">S</text></g>`;
  return `<g><circle cx="${cx}" cy="${cy}" r="10" fill="#fff" stroke="${C.prop}" stroke-width="1.5" stroke-dasharray="3 2.2"/><text x="${cx}" y="${cy + 4}" text-anchor="middle" class="b" fill="${C.propInk}">P</text></g>`;
}

function tag(text, x, y, sec) {
  const w = 10 + text.length * 6.6;
  return `<g><rect x="${x}" y="${y - 10}" width="${w}" height="20" rx="10" fill="${sec ? C.secT : C.neu}" stroke="${sec ? C.sec : C.rule}"/><text x="${x + w / 2}" y="${y + 4}" text-anchor="middle" class="t" fill="${sec ? C.sec : C.ink}">${esc(text)}</text></g>`;
}

/* A card: kind S (solid teal) or P (dashed blue). */
function card({ x, y, w = 190, h = 84, kind, title, sub = [], ic, layer, hub }) {
  const S = kind === 'S';
  const r = hub ? 18 : 14;
  const stroke = S ? C.sim : C.prop;
  let out = `<g class="card">`;
  out += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${S ? C.simT : C.propT}" stroke="${stroke}" stroke-width="${hub ? 2.5 : 1.5}"${S ? '' : ' stroke-dasharray="6 4"'}/>`;
  const isz = hub ? 30 : 24;
  out += icon(ic, x + 14, y + 16, isz);
  out += `<text x="${x + 14 + isz + 10}" y="${y + 16 + isz * 0.68}" class="${hub ? 'ht' : 'ct'}">${esc(title)}</text>`;
  sub.forEach((line, i) => { out += `<text x="${x + 14}" y="${y + (hub ? 74 : 60) + i * (hub ? 19 : 16)}" class="${hub ? 'hs' : 'cs'}">${esc(line)}</text>`; });
  out += badge(kind, x + w - 20, y);
  if (layer) out += tag(layer, x + 14, y);
  out += `</g>`;
  return out;
}

function arrowLine(d, { style = 'solid', color = C.line, label, lx, ly, marker = 'a' } = {}) {
  const dash = style === 'dotted' ? ' stroke-dasharray="0.1 6" stroke-linecap="round" stroke-width="2.6"' : style === 'dashed' ? ' stroke-dasharray="6 4" stroke-width="1.6"' : ' stroke-width="1.6"';
  let out = `<path d="${d}" fill="none" stroke="${color}"${dash} marker-end="url(#${marker})"/>`;
  if (label) {
    const w = 12 + label.length * 6.3;
    out += `<g><rect x="${lx - w / 2}" y="${ly - 10}" width="${w}" height="20" rx="10" fill="#fff"/><text x="${lx}" y="${ly + 4}" text-anchor="middle" class="t" fill="${C.ink}">${esc(label)}</text></g>`;
  }
  return out;
}

const W = 1000, H = 640;
let g = '';

// Connectors first (under the cards)
// Perception -> hub (solid, wired)
g += arrowLine('M210 82 C 270 82, 280 190, 328 200', { label: 'weight', lx: 262, ly: 120 });
g += arrowLine('M210 182 C 260 182, 290 215, 328 222', {});
g += arrowLine('M210 282 C 260 282, 290 250, 328 246', { label: 'count, PIN', lx: 268, ly: 270 });
g += arrowLine('M210 382 C 280 382, 290 288, 328 286', { style: 'dashed', label: 'tamper', lx: 250, ly: 360 });
// hub -> Serial Monitor (solid)
g += arrowLine('M475 150 L 475 112', {});
// hub -> Transport (dotted, network) with security colour (TLS)
g += arrowLine('M622 200 C 690 200, 700 82, 776 82', { style: 'dotted', color: C.sec, marker: 'as', label: 'JSON / TLS', lx: 700, ly: 132 });
// Transport -> Processing -> Application (dotted, network)
g += arrowLine('M880 126 L 880 186', { style: 'dotted', label: 'MQTT', lx: 880, ly: 156 });
g += arrowLine('M880 274 L 880 334', { style: 'dotted', label: 'records', lx: 880, ly: 304 });
// Application -> Edge (dashed, optional control / alert)
g += arrowLine('M776 390 C 700 390, 690 300, 624 290', { style: 'dashed', label: 'alert / config', lx: 712, ly: 350 });
// hub -> outputs (solid)
[279, 409, 539, 669].forEach((cx) => { g += arrowLine(`M${Math.max(360, Math.min(590, cx))} 302 L ${cx} 372`, {}); });

// Security ticks from the band up to each column
[[115, 426], [279, 456], [409, 456], [539, 456], [669, 456], [880, 426]].forEach(([x, y]) => {
  g += `<line x1="${x}" y1="${y + 4}" x2="${x}" y2="490" stroke="${C.sec}" stroke-width="1.2" stroke-dasharray="2 3"/>`;
});

// Perception (left column)
g += card({ x: 20, y: 40, kind: 'P', ic: 'scale', title: 'Load cell + HX711', sub: ['5 kg bar cell, 24-bit ADC'], layer: 'L1 Perception' });
g += card({ x: 20, y: 140, kind: 'S', ic: 'adjustments', title: 'FSR stand-in', sub: ['Force sensor in Tinkercad'], layer: 'L1 Perception' });
g += card({ x: 20, y: 240, kind: 'S', ic: 'keyboard', title: '4x4 keypad', sub: ['Expected count, PIN'], layer: 'L1 Perception' });
g += card({ x: 20, y: 340, kind: 'P', ic: 'lock', title: 'Tamper switch', sub: ['Lid / enclosure open'], layer: 'L1 Perception' });

// Serial Monitor (S stand-in for transport)
g += card({ x: 380, y: 30, w: 190, h: 80, kind: 'S', ic: 'file-text', title: 'Serial Monitor', sub: ['Stand-in for the network'], layer: 'L2 Transport' });

// Hub: Edge controller
g += card({ x: 330, y: 150, w: 290, h: 150, kind: 'S', ic: 'cpu', title: 'Edge controller', hub: true,
  sub: ['Tare · count = round(net ÷ APW)', 'Compare with expected count', 'Uno: simulated · ESP32: proposed'], layer: 'L3 Edge' });

// Outputs below the hub
g += card({ x: 221, y: 372, w: 118, h: 84, kind: 'S', ic: 'device-desktop', title: 'LCD', sub: ['16x2 verdict'], layer: 'L3' });
g += card({ x: 351, y: 372, w: 118, h: 84, kind: 'S', ic: 'bulb', title: 'LEDs', sub: ['green/red/yellow'], layer: 'L3' });
g += card({ x: 481, y: 372, w: 118, h: 84, kind: 'S', ic: 'bell', title: 'Buzzer', sub: ['1, long, 2 beeps'], layer: 'L3' });
g += card({ x: 611, y: 372, w: 118, h: 84, kind: 'P', ic: 'database', title: 'Buffer', sub: ['offline queue'], layer: 'L3' });

// Right column: network path
g += card({ x: 776, y: 40, w: 204, kind: 'P', ic: 'wifi', title: 'Wi-Fi + MQTT', sub: ['ESP32, TLS port 8883'], layer: 'L2 Transport' });
g += card({ x: 776, y: 190, w: 204, kind: 'P', ic: 'server', title: 'Broker + server', sub: ['Node-RED, MySQL, chain check'], layer: 'L4 Processing' });
g += card({ x: 776, y: 340, w: 204, kind: 'P', ic: 'layout-dashboard', title: 'Dashboard', sub: ['Timeline, alerts, roles'], layer: 'L5 Application' });

// Security band
g += `<g><rect x="20" y="490" width="960" height="66" rx="16" fill="${C.secT}" stroke="${C.sec}" stroke-width="1.5"/>`;
g += icon('shield-lock', 36, 509, 28, C.sec);
g += `<text x="74" y="520" class="ct" fill="${C.sec}">L7 Security band</text><text x="74" y="539" class="cs" fill="${C.sec}">optional, across every layer</text>`;
let cx = 300;
['Tamper switch', 'PIN / RFID', 'TLS', 'HMAC + seq', 'Hash chain', 'Role-based access'].forEach((chip) => {
  const w = 22 + chip.length * 7;
  g += `<rect x="${cx}" y="510" width="${w}" height="26" rx="13" fill="#fff" stroke="${C.sec}"/><text x="${cx + w / 2}" y="527" text-anchor="middle" class="t" fill="${C.sec}">${chip}</text>`;
  cx += w + 10;
});
g += `</g>`;

// Key
let k = `<g transform="translate(20 590)">`;
k += badge('S', 10, 12) + `<text x="26" y="16" class="t">simulated in Tinkercad (solid)</text>`;
k += badge('P', 236, 12) + `<text x="252" y="16" class="t">proposed only (dashed)</text>`;
k += `<line x1="430" y1="12" x2="466" y2="12" stroke="${C.line}" stroke-width="1.6"/><text x="474" y="16" class="t">wired</text>`;
k += `<line x1="526" y1="12" x2="562" y2="12" stroke="${C.line}" stroke-width="2.6" stroke-dasharray="0.1 6" stroke-linecap="round"/><text x="570" y="16" class="t">network</text>`;
k += `<line x1="636" y1="12" x2="672" y2="12" stroke="${C.line}" stroke-width="1.6" stroke-dasharray="6 4"/><text x="680" y="16" class="t">optional / alert</text>`;
k += `<line x1="784" y1="12" x2="820" y2="12" stroke="${C.sec}" stroke-width="2.6" stroke-dasharray="0.1 6" stroke-linecap="round"/><text x="828" y="16" class="t">security-protected</text>`;
k += `</g>`;
g += k;

const defs = `<defs>
<marker id="a" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="${C.line}"/></marker>
<marker id="as" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="${C.sec}"/></marker>
</defs>`;

const style = `<style>
.hero-svg text{font-family:Inter,"Segoe UI",system-ui,Arial,sans-serif}
.hero-svg text:not([fill]){fill:${C.ink}}
.hero-svg .ct{font-size:14.5px;font-weight:600}
.hero-svg .cs{font-size:12px;fill:#4B5563}
.hero-svg .ht{font-size:18px;font-weight:600}
.hero-svg .hs{font-size:13px;fill:#374151}
.hero-svg .t{font-size:11.5px;font-weight:600}
.hero-svg .b{font-size:11px;font-weight:700}
</style>`;

const title = 'Hero block diagram: Exam Script Chain-of-Custody Scale';
const desc = 'Perception cards on the left (load cell and HX711 proposed; FSR stand-in and keypad simulated; tamper switch proposed) feed the Edge controller hub in the centre (simulated on an Arduino Uno; ESP32 proposed). The hub drives the LCD, LEDs and buzzer (simulated) and an offline buffer (proposed), and prints to the Serial Monitor (simulated stand-in for the network). A TLS-protected Wi-Fi and MQTT link (proposed) carries JSON records to the broker and server (proposed) and on to the dashboard (proposed), which can send alerts or configuration back. A security band runs under every layer: tamper switch, PIN or RFID, TLS, HMAC and sequence numbers, hash chain, role-based access.';

function svg(id) {
  return `<svg class="hero-svg" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${id}-t ${id}-d" xmlns="http://www.w3.org/2000/svg">
<title id="${id}-t">${title}</title>
<desc id="${id}-d">${desc}</desc>
${style}${defs}
<rect width="${W}" height="${H}" fill="#fff"/>
${g}
</svg>`;
}

fs.mkdirSync(path.join(ROOT, 'web/assets/diagrams'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'web/assets/diagrams/hero.svg'), '<?xml version="1.0" encoding="UTF-8"?>\n' + svg('hero-file') + '\n');

const idx = path.join(ROOT, 'web/index.html');
if (fs.existsSync(idx)) {
  const html = fs.readFileSync(idx, 'utf8');
  const re = /<!--HERO:START-->[\s\S]*?<!--HERO:END-->/;
  if (re.test(html)) {
    fs.writeFileSync(idx, html.replace(re, '<!--HERO:START-->\n' + svg('hero') + '\n<!--HERO:END-->'));
    console.log('inlined into web/index.html');
  }
}
console.log('wrote web/assets/diagrams/hero.svg');
