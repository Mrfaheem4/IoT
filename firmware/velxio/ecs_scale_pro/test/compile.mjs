// Compiles the sketch and both chips through Velxio's API.  node compile.mjs [base url]
import { createRequire } from 'node:module';
const { buildVlx } = createRequire(import.meta.url)('../make-vlx.js');
const base = process.argv[2] || 'http://localhost:3080', p = buildVlx('ecs-demo-0000000000');
const post = async (u, b) => (await fetch(base + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).json();
const chips = p.components.filter((c) => c.metadataId === 'custom-chip').map(async (c) => {
  const r = await post('/api/compile-chip/', { source: c.properties.sourceC, chip_json: c.properties.chipJson });
  console.log(c.id, r.success ? 'ok ' + r.byte_size + ' bytes' : r.error + '\n' + r.stderr); return r.success;
});
const sketch = (async () => {
  const r = await post('/api/compile/', { files: p.fileGroups['group-esp32'], board_fqbn: 'esp32:esp32:esp32', board_kind: 'esp32', libraries: p.boards[0].libraries, custom_wifi_ssids: ['Velxio-GUEST'] });
  const out = (r.stderr || '') + (r.stdout || '');
  console.log('sketch', r.success ? 'ok' : 'FAILED ' + (r.error || '') + '\n' + (out.split('\n').filter((l) => /error|No such file/i.test(l)).slice(0, 25).join('\n') || out.slice(-2500))); return r.success;
})();
process.exitCode = (await Promise.all([...chips, sketch])).every(Boolean) ? 0 : 1;
