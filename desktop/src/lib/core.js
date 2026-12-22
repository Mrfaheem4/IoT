/* The shared logic from web/dashboard/js (also used by the Node tests).
   The files are UMD: loaded in this order they attach to self.ECS. */
import '@shared/rules.js';
import '@shared/schema.js';
import '@shared/sha256.js';
import '@shared/hashchain.js';
import '@shared/papers.js';

const ECS = self.ECS;
export const rules = ECS.rules;
export const schema = ECS.schema;
export const hashchain = ECS.hashchain;
export const papers = ECS.papers;

// Public demo key. It protects nothing; a real device keeps a per-device secret.
export const DEMO_KEY = 'demo-only-not-secure-ecs-2026';

export const STAGES = schema.STAGES;
export const STAGE_LABELS = schema.STAGE_LABELS;
export const SHORT = { hall: 'Hall', office_in: 'Office', faculty: 'Faculty', office_out: 'Return' };
export const isVelxio = (scaleId) => /^VELXIO/.test(scaleId || '');
export const scaleName = (id) => (id === 'VELXIO-PRO' ? 'Velxio advanced scale' : isVelxio(id) ? 'Velxio ESP32' : /^SIM-/.test(id || '') ? 'Built-in simulator' : id || 'Scale');

// The Velxio sketches publish to this broker only, so there is no fallback: on another broker
// the app would look connected and never receive a reading.
export const BROKER = { name: 'HiveMQ', url: 'wss://broker.hivemq.com:8884/mqtt' };

function randomHex(n) {
  const b = new Uint8Array(Math.ceil(n / 2));
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('').slice(0, n);
}

/* One topic prefix per installation, kept between runs so the Velxio sketch keeps working. */
export function loadPrefix() {
  let p = localStorage.getItem('ecs-prefix');
  if (!p || !/^ecs-demo-[0-9a-f]{10}$/.test(p)) {
    p = 'ecs-demo-' + randomHex(10);
    localStorage.setItem('ecs-prefix', p);
  }
  return p;
}

export function newPrefix() {
  const p = 'ecs-demo-' + randomHex(10);
  localStorage.setItem('ecs-prefix', p);
  return p;
}

export { randomHex };
