import { useEffect, useRef } from 'react';
import { CircleCheck, CircleX, TriangleAlert, ShieldAlert, Clock, Ruler, FlaskConical } from 'lucide-react';
import { rules } from '../lib/core.js';

/* One icon size and stroke across the app. */
export const icon = { size: 16, strokeWidth: 1.5, 'aria-hidden': true };

/* Result -> colour, icon and word. Colour is never the only signal. */
export const TONE = {
  OK: { fg: 'text-ok', bg: 'bg-ok', v: '--ecs-ok', Icon: CircleCheck, word: 'OK' },
  WITHIN: { fg: 'text-info', bg: 'bg-info', v: '--ecs-info', Icon: Ruler, word: 'Within tolerance' },
  MISSING: { fg: 'text-missing', bg: 'bg-missing', v: '--ecs-missing', Icon: CircleX, word: 'Missing' },
  EXTRA: { fg: 'text-check', bg: 'bg-check', v: '--ecs-check', Icon: TriangleAlert, word: 'Extra' },
  CHECK: { fg: 'text-check', bg: 'bg-check', v: '--ecs-check', Icon: TriangleAlert, word: 'Check' },
  RECAL: { fg: 'text-check', bg: 'bg-check', v: '--ecs-check', Icon: TriangleAlert, word: 'Weigh a new sample' },
  BAD_COUNT: { fg: 'text-check', bg: 'bg-check', v: '--ecs-check', Icon: TriangleAlert, word: 'Bad count' },
  WAIT: { fg: 'text-fg2', bg: 'bg-fg3', v: '--ecs-text-3', Icon: Clock, word: 'Hold still' },
  none: { fg: 'text-fg3', bg: 'bg-fg3', v: '--ecs-text-3', Icon: Clock, word: 'Not weighed' },
  sec: { fg: 'text-info', bg: 'bg-info', v: '--ecs-info', Icon: ShieldAlert, word: 'Security' },
  bad: { fg: 'text-missing', bg: 'bg-missing', v: '--ecs-missing', Icon: CircleX, word: 'Missing' },
  warn: { fg: 'text-check', bg: 'bg-check', v: '--ecs-check', Icon: TriangleAlert, word: 'Check' }
};
export const tone = (k) => TONE[k] || TONE.none;

/* "2 missing", "about 10 missing", "OK": what a verdict says in words. */
export function resultText(v) {
  if (!v || !v.result) return 'Not weighed';
  const about = v.mode === 'sheet' ? 'About ' : '';
  if (v.result === 'MISSING') return `${about}${v.missing || v.k} missing`;
  if (v.result === 'EXTRA') return `${about}${v.extra || v.k || v.count - v.expected} extra`;
  return tone(v.result).word;
}

export function Result({ v, className = '' }) {
  const t = tone(v ? v.result : 'none');
  return <span className={`inline-flex items-center gap-1.5 whitespace-nowrap align-top ${t.fg} ${className}`}><t.Icon {...icon} />{resultText(v)}</span>;
}

/* "39 of 40" or "EST 500 ±5 of 500". Loose sheets always carry their uncertainty. */
export function Count({ r }) {
  if (!r || r.count === null || r.count === undefined) return <span className="text-fg3">– of {r ? r.expected : '–'}</span>;
  return <span className="whitespace-nowrap">{rules.countText(r)} <span className="text-fg3">of {r.expected}</span></span>;
}

export function Card({ title, right, children, className = '', ...rest }) {
  return (
    <section className={`card ${className}`} {...rest}>
      {(title || right) && <div className="mb-4 flex min-h-8 items-center justify-between gap-3">{title && <h2 className="text-base">{title}</h2>}{right}</div>}
      {children}
    </section>
  );
}

export function Page({ title, sub, actions, children, fill }) {
  return (
    <div className={`mx-auto flex w-full max-w-[1560px] flex-col gap-5 px-6 pb-6 pt-5 ${fill ? 'h-full min-h-0' : ''}`}>
      <header className="flex min-h-9 flex-none flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3"><h1 className="text-2xl leading-8">{title}</h1>{sub && <p className="text-fg3">{sub}</p>}</div>
        <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>
      </header>
      {children}
    </div>
  );
}

export function Field({ label, error, hint, children, id, className = '' }) {
  return (
    <div className={className}>
      <label className="label" htmlFor={id}>{label}</label>
      {children}
      {error ? <p className="err" id={`${id}-err`} role="alert">{error}</p> : hint ? <p className="hint mt-1.5">{hint}</p> : null}
    </div>
  );
}

/* Number input that lets the user clear the box; empty becomes null. */
export function NumInput({ value, onChange, ...rest }) {
  return <input className="input" type="number" value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} {...rest} />;
}

export function Segment({ value, onChange, options, label }) {
  return (
    <div className="segment" role="group" aria-label={label}>
      {options.map(([v, text]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>{text}</button>)}
    </div>
  );
}

export function Dialog({ title, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => { const d = ref.current; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} className="sheet no-print" aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <h2 className="mb-5 text-lg leading-7">{title}</h2>
      {children}
    </dialog>
  );
}

export function Simulated({ children = 'Simulated' }) {
  return <span className="inline-flex flex-none items-center gap-1.5 whitespace-nowrap text-[13px] text-fg3"><FlaskConical {...icon} />{children}</span>;
}

export function Lcd({ lines, className = '' }) {
  return (
    <div className={`lcd rounded-md px-3 py-2 ${className}`} role="img" aria-label={`Display: ${lines.filter(Boolean).join(', ')}`}>
      {[0, 1].map((i) => <div key={i}>{(lines[i] || '').padEnd(16).slice(0, 16)}</div>)}
    </div>
  );
}

export function Leds({ v }) {
  const on = v ? v.led : 'none';
  return (
    <ul className="flex gap-4 text-[13px]" aria-label="Lights">
      {[['green', 'OK', 'bg-ok'], ['red', 'Missing', 'bg-missing'], ['yellow', 'Check', 'bg-check']].map(([k, text, bg]) => (
        <li key={k} className={`inline-flex items-center gap-2 ${on === k ? 'text-fg' : 'text-fg3'}`}>
          <span className={`size-2 rounded-full ${on === k ? bg : 'border border-line-strong'}`} aria-hidden="true" />{text}{on === k && <span className="sr-only">(on)</span>}
        </li>
      ))}
    </ul>
  );
}

const nf = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 });
export const fmtG = (g) => (typeof g === 'number' ? `${nf.format(g)} g` : '–');
const unit = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 3 });
export const fmtUnit = (g) => (typeof g === 'number' ? `${unit.format(g)} g` : '–');
export const fmtTime = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '');
export const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
export const shortHash = (h) => (h ? `${h.slice(0, 8)}…${h.slice(-4)}` : '–');
