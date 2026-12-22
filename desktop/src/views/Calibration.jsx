import { useState } from 'react';
import { Check } from 'lucide-react';
import { Page, Field, NumInput, Simulated, icon, fmtG } from '../components/ui.jsx';
import { useStore, can, saveType } from '../lib/store.js';
import { papers, rules } from '../lib/core.js';

/* What the simulated HX711 really does. The wizard has to find these numbers again. */
const FACTOR = 420.7, OFFSET = 8421337;
const noise = (a) => (Math.random() - 0.5) * 2 * a;
const avgRaw = (g, n) => { let s = 0; for (let i = 0; i < n; i++) s += OFFSET + g * FACTOR + noise(60); return Math.round(s / n); };
const STEPS = ['Empty the tray', 'Place a known weight', 'Weigh a sample', 'Use the result'];

export default function Calibration() {
  const { types, role } = useStore();
  const [step, setStep] = useState(0);
  const [w, setW] = useState({ offset: null, factor: null, known: 1000, slug: 'answer-booklet', n: 10, sample_g: null, apw: null });
  const [err, setErr] = useState(null);
  const type = papers.findType(types, w.slug) || types[0];
  const est = type.counting === 'estimate';
  const put = (p) => setW((x) => ({ ...x, ...p }));
  const next = (p) => { put(p); setErr(null); setStep((s) => s + 1); };

  const tare = () => next({ offset: avgRaw(0, 20) });
  const factor = () => { if (!(w.known >= 100 && w.known <= 5000)) { setErr('Use a weight from 100 to 5,000 g'); return; } next({ factor: (avgRaw(w.known, 20) - w.offset) / w.known }); };
  const sample = () => {
    if (!(w.n >= papers.MIN_SAMPLE && w.n <= 200 && Number.isInteger(w.n))) { setErr(`Weigh ${papers.MIN_SAMPLE} to 200, counted by hand`); return; }
    const real = papers.findType(papers.defaultTypes(), type.slug) || type;      // the simulated stock
    let g = 0; for (let i = 0; i < w.n; i++) g += real.unit_g * (1 + noise(0.025));
    if (g > 5000) { setErr('That is more than the 5 kg the scale can hold'); return; }
    const sample_g = (avgRaw(g, 20) - w.offset) / w.factor;
    next({ sample_g, apw: sample_g / w.n });
  };
  const apply = () => { saveType({ ...type, unit_g: Math.round(w.apw * 1000) / 1000, n_sample: est ? w.n : type.n_sample }, type.slug); setStep(0); };

  const body = [
    <>
      <p className="text-fg2">Take everything off the tray. The scale averages 20 readings and calls that zero. On a real scale, let it warm up for 5 to 10 minutes first and tare again at every handover.</p>
      <button className="btn btn-primary" onClick={tare}>Set zero</button>
    </>,
    <>
      <p className="text-fg2">Use a calibration weight, or a 500 g bottle weighed on a good kitchen scale.</p>
      <Field label="Known weight (g)" id="c-known" error={err} className="max-w-60"><NumInput id="c-known" min="100" max="5000" value={w.known} onChange={(x) => put({ known: x })} /></Field>
      <button className="btn btn-primary" onClick={factor}>Read the weight</button>
    </>,
    <>
      <p className="text-fg2">Count out at least {papers.MIN_SAMPLE} from the stock used in this exam and put them on the tray. A larger sample gives a tighter result.</p>
      <div className="grid max-w-lg grid-cols-2 gap-4">
        <Field label="Paper type" id="c-type"><select id="c-type" className="input" value={type.slug} onChange={(e) => put({ slug: e.target.value, n: papers.findType(types, e.target.value).counting === 'estimate' ? 20 : 10 })}>{types.map((t) => <option key={t.slug} value={t.slug}>{t.label}</option>)}</select></Field>
        <Field label="Papers in the sample" id="c-n" error={err}><NumInput id="c-n" min="10" max="200" value={w.n} onChange={(x) => put({ n: x })} /></Field>
      </div>
      <button className="btn btn-primary" onClick={sample}>Weigh the sample</button>
    </>,
    <>
      <p className="text-[28px] font-semibold leading-9">{w.apw ? `${w.apw.toFixed(est ? 3 : 2)} g each` : ''}</p>
      <p className="text-fg2">{w.n} weighed {fmtG(w.sample_g)} together. {type.label} is set to {type.unit_g} g now. {w.apw && est ? `A stack of 500 would read EST 500 ±${Math.ceil(rules.sheetU95(500, w.n, w.apw))}.` : 'One missing paper changes the weight by that much.'}</p>
      <div className="flex gap-2"><button className="btn btn-primary" onClick={apply}>Use for {type.label.toLowerCase()}</button><button className="btn" onClick={() => setStep(0)}>Start again</button></div>
    </>
  ];
  return (
    <Page title="Calibration" actions={<Simulated>Proposed procedure, simulated readings</Simulated>}>
      <section className="card grid grid-cols-[260px_minmax(0,1fr)] gap-8 !p-6">
        <ol className="space-y-1">{STEPS.map((s, i) => (
          <li key={s} aria-current={i === step ? 'step' : undefined} className={`flex h-10 items-center gap-3 rounded-control px-3 ${i === step ? 'picked bg-raised font-semibold' : 'text-fg3'}`}>
            <span className="w-4 text-center">{i < step ? <Check {...icon} aria-label="Done" /> : i + 1}</span>{s}</li>))}</ol>
        <fieldset disabled={!can(role, 'calibrate')} className="min-h-64 max-w-[64ch] space-y-5" aria-live="polite"><h2 className="text-lg leading-7">{STEPS[step]}</h2>{body[step]}
          {(w.offset !== null && step > 0) && <p className="hint border-t border-line pt-4">Zero {w.offset}{w.factor ? `, ${w.factor.toFixed(2)} counts per gram` : ''}</p>}</fieldset>
      </section>
    </Page>
  );
}
