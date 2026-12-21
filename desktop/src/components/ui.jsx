import { CircleCheck, CircleX, TriangleAlert, ShieldAlert, Clock } from 'lucide-react';

/* Dusk mountain backdrop (drawn, not a photo). */
export function Backdrop() {
  return (
    <div className="fixed inset-0 -z-10" aria-hidden="true">
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" className="size-full">
        <defs>
          <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2B3441" /><stop offset=".55" stopColor="#4A5565" /><stop offset="1" stopColor="#2A2F38" /></linearGradient>
          <linearGradient id="m1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5B3A40" /><stop offset="1" stopColor="#1E2128" /></linearGradient>
          <linearGradient id="m2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3A3E48" /><stop offset="1" stopColor="#181B21" /></linearGradient>
          <radialGradient id="glow" cx=".5" cy=".55" r=".5"><stop offset="0" stopColor="#C98B7A" stopOpacity=".35" /><stop offset="1" stopColor="#C98B7A" stopOpacity="0" /></radialGradient>
        </defs>
        <rect width="1600" height="900" fill="url(#sky)" />
        <ellipse cx="800" cy="470" rx="760" ry="260" fill="url(#glow)" />
        <path d="M0 330 L120 250 L210 300 L300 210 L380 280 L470 230 L560 330 L640 290 L760 380 L900 300 L1010 360 L1120 240 L1230 310 L1330 220 L1430 300 L1520 250 L1600 290 L1600 900 L0 900 Z" fill="url(#m2)" opacity=".9" />
        <path d="M0 520 L90 430 L170 470 L260 360 L360 470 L450 420 L560 540 L700 600 L860 560 L980 470 L1100 520 L1210 380 L1300 300 L1390 360 L1480 330 L1600 420 L1600 900 L0 900 Z" fill="url(#m1)" />
        <path d="M0 760 L180 700 L360 740 L560 690 L760 760 L980 720 L1180 770 L1400 710 L1600 750 L1600 900 L0 900 Z" fill="#14161B" />
      </svg>
    </div>
  );
}

/* Result -> muted tone. Colour is never the only signal: every use also shows a word or an icon. */
export const TONE = {
  OK: { fg: 'text-sage', bg: 'bg-sage', border: 'border-sage', hex: '#9DBFA6', Icon: CircleCheck, word: 'OK' },
  MISSING: { fg: 'text-rose', bg: 'bg-rose', border: 'border-rose', hex: '#D3A19C', Icon: CircleX, word: 'Missing' },
  EXTRA: { fg: 'text-sand', bg: 'bg-sand', border: 'border-sand', hex: '#DCC08F', Icon: TriangleAlert, word: 'Extra' },
  CHECK: { fg: 'text-sand', bg: 'bg-sand', border: 'border-sand', hex: '#DCC08F', Icon: TriangleAlert, word: 'Check' },
  WITHIN: { fg: 'text-mist', bg: 'bg-mist', border: 'border-mist', hex: '#A9BCD6', Icon: TriangleAlert, word: 'Within' },
  RECAL: { fg: 'text-sand', bg: 'bg-sand', border: 'border-sand', hex: '#DCC08F', Icon: TriangleAlert, word: 'Recalibrate' },
  WAIT: { fg: 'text-white/70', bg: 'bg-white/40', border: 'border-white/40', hex: '#BBBBBB', Icon: Clock, word: 'Wait' },
  BAD_COUNT: { fg: 'text-sand', bg: 'bg-sand', border: 'border-sand', hex: '#DCC08F', Icon: TriangleAlert, word: 'Bad count' },
  sec: { fg: 'text-clay', bg: 'bg-clay', border: 'border-clay', hex: '#D2AE8F', Icon: ShieldAlert, word: 'Security' },
  bad: { fg: 'text-rose', bg: 'bg-rose', border: 'border-rose', hex: '#D3A19C', Icon: CircleX, word: 'Alert' },
  warn: { fg: 'text-sand', bg: 'bg-sand', border: 'border-sand', hex: '#DCC08F', Icon: TriangleAlert, word: 'Warning' }
};
export const tone = (k) => TONE[k] || TONE.WAIT;

export function ResultChip({ result }) {
  const t = tone(result);
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold bg-ink ${t.fg}`}>
      <t.Icon size={13} strokeWidth={2.4} />{result}
    </span>
  );
}

export function Switch({ checked, onChange, label }) {
  return (
    <label className="inline-flex cursor-pointer items-center">
      <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
      <span className="relative h-6 w-11 rounded-full bg-white/25 transition peer-checked:bg-white/85 peer-focus-visible:outline peer-focus-visible:outline-3 peer-focus-visible:outline-[#E9D9AE]
        after:absolute after:left-0.5 after:top-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition peer-checked:after:translate-x-5 peer-checked:after:bg-ink" />
    </label>
  );
}

export function Tile({ className = '', title, right, children, ...rest }) {
  return (
    <section className={`tile ${className}`} {...rest}>
      {(title || right) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {title && <h3 className="tile-title">{title}</h3>}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

/* "S" / "P" badges from the house legend: simulated vs proposed. */
export function SimBadge({ children = 'simulated' }) {
  return <span className="label-s"><span className="inline-flex size-4 items-center justify-center rounded-full bg-mist/25 text-[0.62rem] text-mist">P</span>{children}</span>;
}

export const fmtG = (g) => (g === null || g === undefined ? '--' : `${Number(g).toLocaleString('en-GB', { maximumFractionDigits: 1 })} g`);
export const fmtTime = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '');
export const shortHash = (h) => (h ? `${h.slice(0, 8)}…${h.slice(-4)}` : '—');
