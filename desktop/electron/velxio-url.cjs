/* The Velxio address: what the user may set, and the one origin the panel may show. */
'use strict';

const DEFAULT_VELXIO_URL = 'http://127.0.0.1:3080/editor/';

// Plain http is only allowed for this computer and private networks.
function isPrivateHost(h) {
  if (h === 'localhost' || h.endsWith('.localhost') || h === '[::1]') return true;
  const m = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(h);
  if (!m) return false;
  const a = Number(m[1]), b = Number(m[2]);
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

/* "localhost:3080" -> { ok, url, origin }. A bare origin opens the editor page. */
function parseVelxioUrl(input) {
  let s = String(input || '').trim();
  if (!s) return { ok: false, error: 'Enter an address' };
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'http://' + s;
  let u;
  try { u = new URL(s); } catch { return { ok: false, error: 'This is not a valid address' }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, error: 'Use an http or https address' };
  if (u.username || u.password) return { ok: false, error: 'Leave user names and passwords out of the address' };
  if (u.protocol === 'http:' && !isPrivateHost(u.hostname)) return { ok: false, error: 'Use https for addresses outside this network' };
  if (u.pathname === '/') u.pathname = '/editor/';
  u.hash = '';
  return { ok: true, url: u.href, origin: u.origin };
}

function sameOrigin(url, origin) {
  try { return new URL(url).origin === origin; } catch { return false; }
}

module.exports = { DEFAULT_VELXIO_URL, parseVelxioUrl, sameOrigin };
