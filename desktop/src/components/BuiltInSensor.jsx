import { useEffect, useMemo, useState } from 'react';
import { Send, PackagePlus } from 'lucide-react';
import ScaleModel from './ScaleModel.jsx';
import { Field, NumInput, Leds, Result, fmtG, fmtUnit, icon } from './ui.jsx';
import { useStore, can } from '../lib/store.js';
import { papers, STAGES, STAGE_LABELS } from '../lib/core.js';
import * as sim from '../lib/sim.js';

/* The built-in scale. The same component fills the Sensor page and the floating window. */
export default function BuiltInSensor({ compact }) {
  const s = sim.useSim();
  const types = useStore((st) => st.types);
  const allowed = useStore((st) => can(st.role, 'sim'));
  const type = papers.findType(types, s.paper_type) || types[0];
  const v = useMemo(() => sim.preview(s), [s, types]);
  const [flash, setFlash] = useState(false);
  useEffect(() => { if (!flash) return undefined; const t = setTimeout(() => setFlash(false), 900); return () => clearTimeout(t); }, [flash]);
  const send = async () => { if (await sim.weigh()) setFlash(true); };
  const lcd = v.lcd;
  const max = Math.min(5200, Math.max(200, Math.ceil((s.expected || 1) * type.unit_g * 1.25)));
  const weight = (
    <input type="range" className="w-full" min="0" max={max} step={type.unit_g < 20 ? 0.5 : 5} value={Math.min(s.net_g || 0, max)} disabled={!allowed}
      onChange={(e) => sim.setSim({ net_g: Number(e.target.value) })} aria-label="Weight on the tray in grams" />
  );
  const button = <button className="btn btn-primary" disabled={!allowed || s.sending || s.net_g === null} onClick={send} data-testid="weigh"><Send {...icon} />Weigh and send</button>;

  if (compact) {
    return (
      <div className="flex h-full flex-col bg-navy px-4 pb-3 pt-1">
        <ScaleModel net={s.net_g || 0} lcd={lcd} sending={flash} loose={type.counting === 'estimate'} className="mx-auto min-h-0 flex-1" />
        <div className="flex items-center gap-3"><span className="w-[72px] flex-none whitespace-nowrap">{fmtG(s.net_g)}</span>{weight}{button}</div>
      </div>
    );
  }
  return (
    <div className="grid h-full grid-cols-[minmax(0,1.15fr)_minmax(280px,1fr)] overflow-y-auto">
      <div className="flex min-h-0 flex-col items-center justify-center gap-4 bg-navy p-6">
        <ScaleModel net={s.net_g || 0} lcd={lcd} sending={flash} loose={type.counting === 'estimate'} className="min-h-0 w-full max-w-[520px] flex-1" />
        <Leds v={v} />
      </div>
      <fieldset disabled={!allowed} className="flex flex-col gap-4 p-6">
        <legend className="sr-only">Sensor inputs</legend>
        <Field label="Paper type" id="s-type">
          <select id="s-type" className="input" value={type.slug} onChange={(e) => sim.pickType(e.target.value)}>{types.map((t) => <option key={t.slug} value={t.slug}>{t.label} ({fmtUnit(t.unit_g)})</option>)}</select>
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Expected count" id="s-exp"><NumInput id="s-exp" min="1" max={papers.maxExpected(type)} value={s.expected} onChange={(x) => sim.setSim({ expected: x })} /></Field>
          <Field label="Weight in grams" id="s-net"><NumInput id="s-net" min="0" max="5200" step="0.1" value={s.net_g} onChange={(x) => sim.setSim({ net_g: x })} /></Field>
        </div>
        {weight}
        <Field label="Handover" id="s-stage">
          <select id="s-stage" className="input" value={s.stage} onChange={(e) => sim.setSim({ stage: e.target.value })}>{STAGES.map((x) => <option key={x} value={x}>{STAGE_LABELS[x]}</option>)}</select>
        </Field>
        <label className="flex items-center gap-2"><input type="checkbox" checked={s.stable} onChange={(e) => sim.setSim({ stable: e.target.checked })} />Hands off the tray</label>
        <p className="flex min-h-5 flex-wrap items-center gap-x-3" aria-live="polite"><span className="text-fg3">The scale will read</span><Result v={v} /></p>
        <div className="mt-auto flex flex-wrap items-center gap-2">
          {button}
          <button type="button" className="btn" onClick={sim.newBundle}><PackagePlus {...icon} />New bundle</button>
        </div>
        <p className="hint">Bundle {s.bundle || 'starts with the first weighing'}</p>
      </fieldset>
    </div>
  );
}
